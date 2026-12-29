import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DeliveryFailureReason,
  DeliveryJobStatus,
  DeliveryProofMethod,
  PermissionCode,
  RiderAssignmentStatus,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RoleCode,
  SellerOrderStatus,
} from '@dc/shared-types';
import {
  generateNumericOtp,
  hashOtp,
  verifyOtpConstantTime,
} from '../../common/crypto';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { AppEnvConfig } from '../../config/env';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import { PersistenceTx } from '../../persistence/repositories/interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  ICheckoutOrderRepository,
} from '../../persistence/repositories/phase4.interfaces';
import {
  DELIVERY_DISPATCH_REPOSITORY,
  IDeliveryDispatchRepository,
  IRiderManagementRepository,
  PersistedPhase5DeliveryJob,
  PersistedRiderProfile,
  RIDER_MANAGEMENT_REPOSITORY,
} from '../../persistence/repositories/phase5.interfaces';
import { MockNotificationAdapter, MockSmsAdapter } from '../adapters/adapters.module';
import { AuditService } from '../audit/audit.module';
import { deriveParentOrderGroupStatus } from '../checkout-fulfilment/order-fulfilment.service';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';
import { IObjectStorageAdapter, OBJECT_STORAGE_ADAPTER } from '../storage/storage.module';
import { RiderManagementService } from './rider-management.service';

export const MAX_DELIVERY_OTP_ATTEMPTS = 5;
export const DELIVERY_OTP_TTL_MINUTES = 45;

export const DELIVERY_JOB_TRANSITIONS: Record<DeliveryJobStatus, ReadonlySet<DeliveryJobStatus>> = {
  [DeliveryJobStatus.CREATED]: new Set([
    DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
    DeliveryJobStatus.ASSIGNED,
    DeliveryJobStatus.CANCELLED,
  ]),
  [DeliveryJobStatus.WAITING_FOR_ASSIGNMENT]: new Set([
    DeliveryJobStatus.ASSIGNED,
    DeliveryJobStatus.CANCELLED,
  ]),
  [DeliveryJobStatus.PENDING_ASSIGNMENT]: new Set([
    DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
    DeliveryJobStatus.ASSIGNED,
    DeliveryJobStatus.CANCELLED,
  ]),
  [DeliveryJobStatus.OFFERED]: new Set([
    DeliveryJobStatus.ACCEPTED,
    DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
    DeliveryJobStatus.CANCELLED,
  ]),
  [DeliveryJobStatus.ASSIGNED]: new Set([
    DeliveryJobStatus.ACCEPTED,
    DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
    DeliveryJobStatus.CANCELLED,
  ]),
  [DeliveryJobStatus.ACCEPTED]: new Set([
    DeliveryJobStatus.ARRIVED_AT_PICKUP,
    DeliveryJobStatus.PICKUP_CONFIRMED,
    DeliveryJobStatus.CANCELLED,
  ]),
  [DeliveryJobStatus.ARRIVED_AT_PICKUP]: new Set([
    DeliveryJobStatus.PICKUP_CONFIRMED,
    DeliveryJobStatus.CANCELLED,
  ]),
  [DeliveryJobStatus.PICKUP_CONFIRMED]: new Set([
    DeliveryJobStatus.IN_TRANSIT,
    DeliveryJobStatus.ARRIVED_AT_CUSTOMER,
    DeliveryJobStatus.DELIVERY_FAILED,
  ]),
  [DeliveryJobStatus.PICKED_UP]: new Set([
    DeliveryJobStatus.IN_TRANSIT,
    DeliveryJobStatus.ARRIVED_AT_CUSTOMER,
    DeliveryJobStatus.DELIVERY_FAILED,
  ]),
  [DeliveryJobStatus.IN_TRANSIT]: new Set([
    DeliveryJobStatus.ARRIVED_AT_CUSTOMER,
    DeliveryJobStatus.DELIVERY_FAILED,
  ]),
  [DeliveryJobStatus.ARRIVED_AT_CUSTOMER]: new Set([
    DeliveryJobStatus.DELIVERED,
    DeliveryJobStatus.DELIVERY_FAILED,
  ]),
  [DeliveryJobStatus.ARRIVED_AT_DROP]: new Set([
    DeliveryJobStatus.DELIVERED,
    DeliveryJobStatus.DELIVERY_FAILED,
  ]),
  [DeliveryJobStatus.DELIVERY_FAILED]: new Set([
    DeliveryJobStatus.IN_TRANSIT,
    DeliveryJobStatus.RETURN_REQUIRED,
  ]),
  [DeliveryJobStatus.FAILED]: new Set([
    DeliveryJobStatus.IN_TRANSIT,
    DeliveryJobStatus.RETURN_REQUIRED,
  ]),
  [DeliveryJobStatus.RETURN_REQUIRED]: new Set([DeliveryJobStatus.RETURN_IN_PROGRESS]),
  [DeliveryJobStatus.RETURN_IN_PROGRESS]: new Set([DeliveryJobStatus.RETURNED_TO_SELLER]),
  [DeliveryJobStatus.DELIVERED]: new Set(),
  [DeliveryJobStatus.RETURNED_TO_SELLER]: new Set(),
  [DeliveryJobStatus.RTO_COMPLETED]: new Set(),
  [DeliveryJobStatus.CANCELLED]: new Set(),
};

function serializeJobForRider(job: PersistedPhase5DeliveryJob) {
  return {
    id: job.id,
    orderGroupId: job.orderGroupId,
    fulfilmentGroupId: job.fulfilmentGroupId,
    sellerOrderId: job.sellerOrderId,
    jobType: job.jobType,
    status: job.status,
    priority: job.priority,
    otpRequired: job.otpRequired,
    otpVerified: job.deliveryOtpVerifiedAt !== null,
    otpAttemptsRemaining: Math.max(0, MAX_DELIVERY_OTP_ATTEMPTS - job.deliveryOtpAttempts),
    failureReason: job.failureReason,
    failureNote: job.failureNote,
    pickupAddress: job.pickupAddressJson,
    dropAddress: job.dropAddressJson,
    deliveryInstructions: job.deliveryInstructions,
    packageSummary: job.packageSummaryJson,
    assignedAt: job.assignedAt,
    pickedUpAt: job.pickedUpAt,
    deliveredAt: job.deliveredAt,
    returnInitiatedAt: job.returnInitiatedAt,
    returnedToSellerAt: job.returnedToSellerAt,
    attempts: job.attempts,
    proof: job.proof
      ? {
          id: job.proof.id,
          proofMethod: job.proof.proofMethod,
          otpVerified: job.proof.otpVerified,
          recipientName: job.proof.recipientName,
          hasPrivatePhoto: job.proof.photoObjectKey !== null,
          deliveryNotes: job.proof.deliveryNotes,
          deliveredAt: job.proof.deliveredAt,
        }
      : null,
    statusHistory: job.statusHistory,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

/**
 * Strictly sanitized seller-facing delivery job view.
 * NEVER exposes rider KYC documents, phone numbers, internal admin notes, or other sellers' data.
 */
function serializeJobForSeller(
  job: PersistedPhase5DeliveryJob,
  riderSummary?: { riderCode: string; displayName: string | null; vehicleType: string } | null,
) {
  return {
    id: job.id,
    orderGroupId: job.orderGroupId,
    sellerOrderId: job.sellerOrderId,
    branchId: job.branchId,
    jobType: job.jobType,
    status: job.status,
    riderAssigned: job.riderProfileId !== null,
    riderSummary: riderSummary ?? null,
    pickupConfirmed: job.pickedUpAt !== null,
    pickedUpAt: job.pickedUpAt,
    deliveredAt: job.deliveredAt,
    failureReason: job.failureReason,
    failureNote: job.failureNote,
    returnInitiatedAt: job.returnInitiatedAt,
    returnedToSellerAt: job.returnedToSellerAt,
    attemptCount: job.attempts.length,
    updatedAt: job.updatedAt,
  };
}

@Injectable()
export class DeliveryExecutionService {
  constructor(
    @Inject(DELIVERY_DISPATCH_REPOSITORY)
    private readonly dispatchRepo: IDeliveryDispatchRepository,
    @Inject(RIDER_MANAGEMENT_REPOSITORY)
    private readonly riderRepo: IRiderManagementRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY)
    private readonly orderRepo: ICheckoutOrderRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(RiderManagementService) private readonly riderMgmt: RiderManagementService,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(OBJECT_STORAGE_ADAPTER) private readonly storage: IObjectStorageAdapter,
    @Inject(MockSmsAdapter) private readonly smsAdapter: MockSmsAdapter,
    @Inject(MockNotificationAdapter)
    private readonly notificationAdapter: MockNotificationAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(AppEnvConfig) private readonly config: AppEnvConfig,
  ) {}

  private assertValidTransition(from: DeliveryJobStatus, to: DeliveryJobStatus): void {
    const allowed = DELIVERY_JOB_TRANSITIONS[from];
    if (!allowed || !allowed.has(to)) {
      throw new ConflictException({
        code: 'INVALID_DELIVERY_JOB_TRANSITION',
        message: `Cannot transition delivery job from ${from} to ${to}.`,
      });
    }
  }

  private async resolveOwnedRiderJob(
    principal: AuthenticatedPrincipal,
    jobId: string,
    options: { requireActiveRider?: boolean } = {},
    tx?: PersistenceTx,
  ): Promise<{ rider: PersistedRiderProfile; job: PersistedPhase5DeliveryJob }> {
    const rider = await this.riderMgmt.requireRiderForPrincipal(principal, tx);
    if (options.requireActiveRider) {
      if (
        !rider.isActive ||
        rider.onboardingStatus === RiderOnboardingStatus.SUSPENDED ||
        rider.dutyStatus === RiderDutyStatus.SUSPENDED
      ) {
        throw new ForbiddenException({
          code: 'RIDER_SUSPENDED',
          message: 'Suspended or inactive riders cannot perform delivery actions.',
        });
      }
      if (rider.onboardingStatus !== RiderOnboardingStatus.APPROVED) {
        throw new ForbiddenException({
          code: 'RIDER_NOT_APPROVED',
          message: 'Only approved riders may execute delivery jobs.',
        });
      }
    }

    const job = await this.dispatchRepo.findJobById(jobId, tx);
    if (!job) {
      throw new NotFoundException({
        code: 'DELIVERY_JOB_NOT_FOUND',
        message: 'Delivery job not found.',
      });
    }
    if (job.riderProfileId !== rider.id) {
      throw new ForbiddenException({
        code: 'RIDER_JOB_OWNERSHIP_DENIED',
        message: 'You are not assigned to this delivery job.',
      });
    }
    return { rider, job };
  }

  /* ============================================================================
   * 1. RIDER JOB LIST, DETAILS, ACCEPT & REJECT
   * ============================================================================ */

  async listRiderJobs(principal: AuthenticatedPrincipal, query: Record<string, unknown>) {
    const rider = await this.riderMgmt.requireRiderForPrincipal(principal);
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'priority', 'status'] as const,
      'createdAt',
    );
    const statusParam = typeof query.status === 'string' ? query.status.trim() : undefined;
    const statuses =
      statusParam && Object.values(DeliveryJobStatus).includes(statusParam as DeliveryJobStatus)
        ? [statusParam as DeliveryJobStatus]
        : undefined;

    const page = await this.dispatchRepo.listJobsPaginated(
      { riderProfileId: rider.id, statuses },
      pagination,
    );
    return {
      ...page,
      items: page.items.map(serializeJobForRider),
    };
  }

  async getRiderJobDetail(principal: AuthenticatedPrincipal, jobId: string) {
    const { job } = await this.resolveOwnedRiderJob(principal, jobId);
    return { job: serializeJobForRider(job) };
  }

  async acceptJob(principal: AuthenticatedPrincipal, jobId: string) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { rider, job } = await this.resolveOwnedRiderJob(
          principal,
          jobId,
          { requireActiveRider: true },
          tx,
        );

        if (job.status === DeliveryJobStatus.ACCEPTED) {
          return { job: serializeJobForRider(job), idempotentReplay: true };
        }
        this.assertValidTransition(job.status, DeliveryJobStatus.ACCEPTED);

        const activeAssign = await this.dispatchRepo.findActiveAssignmentForJob(job.id, tx);
        if (!activeAssign || activeAssign.riderProfileId !== rider.id) {
          throw new ForbiddenException({
            code: 'ASSIGNMENT_OWNERSHIP_DENIED',
            message: 'No active offer for your rider account exists on this job.',
          });
        }
        if (new Date(activeAssign.offerExpiresAt).getTime() < Date.now()) {
          throw new ConflictException({
            code: 'ASSIGNMENT_OFFER_EXPIRED',
            message: 'This delivery job offer has already expired.',
          });
        }

        const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          job.id,
          job.version,
          { status: DeliveryJobStatus.ACCEPTED },
          tx,
        );
        if (!updatedJob) {
          throw new ConflictException({
            code: 'CONCURRENT_ACCEPT_CONFLICT',
            message: 'Job was updated concurrently. Please refresh.',
          });
        }

        await this.dispatchRepo.updateAssignment(
          activeAssign.id,
          {
            status: RiderAssignmentStatus.ACCEPTED,
            respondedAt: new Date(),
          },
          tx,
        );

        const activeCount = await this.dispatchRepo.countActiveJobsForRider(rider.id, tx);
        if (activeCount >= rider.maxConcurrentJobs) {
          await this.riderRepo.updateRiderProfile(rider.id, { dutyStatus: RiderDutyStatus.BUSY }, tx);
        }

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: job.id,
            fromStatus: job.status,
            toStatus: DeliveryJobStatus.ACCEPTED,
            reason: `Accepted by rider ${rider.riderCode}`,
            actorUserId: principal.sub,
            actorRole: RoleCode.RIDER,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: RoleCode.RIDER,
            action: 'RIDER_JOB_ACCEPTED',
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            beforeJson: { status: job.status },
            afterJson: { status: DeliveryJobStatus.ACCEPTED, riderProfileId: rider.id },
          },
          tx,
        );

        return { job: serializeJobForRider(updatedJob), idempotentReplay: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async rejectJob(principal: AuthenticatedPrincipal, jobId: string, input: { reason: string }) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { rider, job } = await this.resolveOwnedRiderJob(
          principal,
          jobId,
          { requireActiveRider: true },
          tx,
        );
        this.assertValidTransition(job.status, DeliveryJobStatus.WAITING_FOR_ASSIGNMENT);

        const activeAssign = await this.dispatchRepo.findActiveAssignmentForJob(job.id, tx);
        if (!activeAssign || activeAssign.riderProfileId !== rider.id) {
          throw new ForbiddenException({
            code: 'ASSIGNMENT_OWNERSHIP_DENIED',
            message: 'No active offer for your rider account exists on this job.',
          });
        }

        await this.dispatchRepo.updateAssignment(
          activeAssign.id,
          {
            status: RiderAssignmentStatus.REJECTED,
            isActive: false,
            rejectionReason: input.reason,
            respondedAt: new Date(),
          },
          tx,
        );

        const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          job.id,
          job.version,
          {
            riderProfileId: null,
            status: DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
          },
          tx,
        );
        if (!updatedJob) {
          throw new ConflictException({
            code: 'CONCURRENT_REJECT_CONFLICT',
            message: 'Job was updated concurrently.',
          });
        }

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: job.id,
            fromStatus: job.status,
            toStatus: DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
            reason: `Rejected by ${rider.riderCode}: ${input.reason}`,
            actorUserId: principal.sub,
            actorRole: RoleCode.RIDER,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: RoleCode.RIDER,
            action: 'RIDER_JOB_REJECTED',
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            afterJson: { riderProfileId: rider.id, reason: input.reason },
          },
          tx,
        );

        return { job: serializeJobForRider(updatedJob) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 2. PICKUP CONFIRMATION, IN-TRANSIT, ARRIVED AT CUSTOMER
   * ============================================================================ */

  async confirmPickup(principal: AuthenticatedPrincipal, jobId: string) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { rider, job } = await this.resolveOwnedRiderJob(
          principal,
          jobId,
          { requireActiveRider: true },
          tx,
        );

        if (job.status === DeliveryJobStatus.PICKUP_CONFIRMED) {
          return { job: serializeJobForRider(job), idempotentReplay: true };
        }
        this.assertValidTransition(job.status, DeliveryJobStatus.PICKUP_CONFIRMED);

        // Generate single-use customer delivery OTP; NEVER store plaintext in DB!
        const otpCode = generateNumericOtp(6);
        const otpSalt = this.buildDeliveryOtpSalt(job.id);
        const otpHash = hashOtp(otpCode, otpSalt);
        const otpExpiresAt = new Date(Date.now() + DELIVERY_OTP_TTL_MINUTES * 60 * 1000);

        const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          job.id,
          job.version,
          {
            status: DeliveryJobStatus.PICKUP_CONFIRMED,
            pickedUpAt: new Date(),
            deliveryOtpHash: otpHash,
            deliveryOtpExpiresAt: otpExpiresAt,
            deliveryOtpAttempts: 0,
            deliveryOtpVerifiedAt: null,
            deliveryOtpConsumed: false,
          },
          tx,
        );
        if (!updatedJob) {
          throw new ConflictException({
            code: 'PICKUP_CONCURRENCY_CONFLICT',
            message: 'Concurrent update occurred during pickup confirmation.',
          });
        }

        // Preserve Phase 4 SellerOrder & FulfilmentGroup state machines cleanly
        if (job.sellerOrderId) {
          await this.orderRepo.updateSellerOrder(
            job.sellerOrderId,
            { status: SellerOrderStatus.DISPATCHED },
            tx,
          );
        }
        await this.orderRepo.updateFulfilmentGroupStatus(job.fulfilmentGroupId, 'IN_TRANSIT', tx);
        await this.orderRepo.appendTrackingEvent(
          {
            orderGroupId: job.orderGroupId,
            sellerOrderId: job.sellerOrderId,
            fulfilmentGroupId: job.fulfilmentGroupId,
            deliveryJobId: job.id,
            eventCode: 'RIDER_PICKUP_CONFIRMED',
            eventTitle: 'Order picked up by delivery partner',
            eventDescription: `Rider ${rider.riderCode} confirmed pickup.`,
          },
          tx,
        );

        const customerPhone = String(job.dropAddressJson?.phoneE164 ?? '+919000000030');
        await this.smsAdapter.sendOtp(customerPhone, otpCode, 'CUSTOMER_DELIVERY_POD_OTP');

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: job.id,
            fromStatus: job.status,
            toStatus: DeliveryJobStatus.PICKUP_CONFIRMED,
            reason: `Pickup confirmed by ${rider.riderCode}`,
            actorUserId: principal.sub,
            actorRole: RoleCode.RIDER,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: RoleCode.RIDER,
            action: 'DELIVERY_PICKUP_CONFIRMED',
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            beforeJson: { status: job.status },
            afterJson: { status: DeliveryJobStatus.PICKUP_CONFIRMED, otpGenerated: true },
          },
          tx,
        );

        return {
          job: serializeJobForRider(updatedJob),
          idempotentReplay: false,
          otpDispatchedMock: true,
          ...(this.config.NODE_ENV !== 'production' ? { devMockDeliveryOtpForLocalTest: otpCode } : {}),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async markArrivedAtCustomer(principal: AuthenticatedPrincipal, jobId: string) {
    return this.txManager.runInTransaction(async (tx) => {
      const { rider, job } = await this.resolveOwnedRiderJob(
        principal,
        jobId,
        { requireActiveRider: true },
        tx,
      );

      if (job.status === DeliveryJobStatus.ARRIVED_AT_CUSTOMER) {
        return { job: serializeJobForRider(job), idempotentReplay: true };
      }
      this.assertValidTransition(job.status, DeliveryJobStatus.ARRIVED_AT_CUSTOMER);

      const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
        job.id,
        job.version,
        { status: DeliveryJobStatus.ARRIVED_AT_CUSTOMER },
        tx,
      );
      if (!updatedJob) {
        throw new ConflictException({
          code: 'ARRIVED_CONCURRENCY_CONFLICT',
          message: 'Concurrent update occurred.',
        });
      }

      await this.dispatchRepo.appendStatusHistory(
        {
          deliveryJobId: job.id,
          fromStatus: job.status,
          toStatus: DeliveryJobStatus.ARRIVED_AT_CUSTOMER,
          reason: `Rider ${rider.riderCode} arrived at customer drop location`,
          actorUserId: principal.sub,
          actorRole: RoleCode.RIDER,
        },
        tx,
      );

      await this.orderRepo.appendTrackingEvent(
        {
          orderGroupId: job.orderGroupId,
          sellerOrderId: job.sellerOrderId,
          fulfilmentGroupId: job.fulfilmentGroupId,
          deliveryJobId: job.id,
          eventCode: 'RIDER_ARRIVED_AT_CUSTOMER',
          eventTitle: 'Delivery partner arrived at your location',
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: RoleCode.RIDER,
          action: 'DELIVERY_ARRIVED_AT_CUSTOMER',
          resourceType: 'DeliveryJob',
          resourceId: job.id,
          afterJson: { status: DeliveryJobStatus.ARRIVED_AT_CUSTOMER },
        },
        tx,
      );

      return { job: serializeJobForRider(updatedJob), idempotentReplay: false };
    });
  }

  /* ============================================================================
   * 3. HASHED CUSTOMER OTP VERIFICATION & PROOF OF DELIVERY
   * ============================================================================ */

  private buildDeliveryOtpSalt(jobId: string): string {
    return `${this.config.DC_WEBHOOK_HMAC_SECRET}:delivery-otp:${jobId}`;
  }

  async verifyDeliveryOtp(
    principal: AuthenticatedPrincipal,
    jobId: string,
    input: { otpCode: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { rider, job } = await this.resolveOwnedRiderJob(
          principal,
          jobId,
          { requireActiveRider: true },
          tx,
        );

        if (job.status === DeliveryJobStatus.CANCELLED) {
          throw new ConflictException({
            code: 'JOB_CANCELLED',
            message: 'Cancelled delivery jobs cannot verify customer OTP.',
          });
        }
        if (
          job.status !== DeliveryJobStatus.PICKUP_CONFIRMED &&
          job.status !== DeliveryJobStatus.IN_TRANSIT &&
          job.status !== DeliveryJobStatus.ARRIVED_AT_CUSTOMER
        ) {
          throw new ConflictException({
            code: 'PICKUP_REQUIRED_BEFORE_OTP',
            message: `Delivery OTP can only be verified after pickup confirmation (current: ${job.status}).`,
          });
        }

        if (job.deliveryOtpConsumed) {
          throw new ConflictException({
            code: 'DELIVERY_OTP_ALREADY_USED',
            message: 'Customer delivery OTP has already been verified and cannot be replayed.',
          });
        }
        if (!job.deliveryOtpHash || !job.deliveryOtpExpiresAt) {
          throw new BadRequestException({
            code: 'DELIVERY_OTP_NOT_GENERATED',
            message: 'No active delivery OTP exists for this job.',
          });
        }
        if (new Date(job.deliveryOtpExpiresAt).getTime() < Date.now()) {
          throw new BadRequestException({
            code: 'DELIVERY_OTP_EXPIRED',
            message: 'Customer delivery OTP has expired.',
          });
        }
        if (job.deliveryOtpAttempts >= MAX_DELIVERY_OTP_ATTEMPTS) {
          throw new HttpException(
            {
              code: 'DELIVERY_OTP_MAX_ATTEMPTS_EXCEEDED',
              message: 'Maximum customer OTP verification attempts exceeded.',
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }

        const isValid = verifyOtpConstantTime(
          input.otpCode,
          this.buildDeliveryOtpSalt(job.id),
          job.deliveryOtpHash,
        );

        if (!isValid) {
          const nextAttempts = job.deliveryOtpAttempts + 1;
          await this.dispatchRepo.updateDeliveryJobOptimistic(
            job.id,
            job.version,
            { deliveryOtpAttempts: nextAttempts },
            tx,
          );
          if (nextAttempts >= MAX_DELIVERY_OTP_ATTEMPTS) {
            throw new HttpException(
              {
                code: 'DELIVERY_OTP_MAX_ATTEMPTS_EXCEEDED',
                message: 'Maximum customer OTP verification attempts exceeded.',
              },
              HttpStatus.TOO_MANY_REQUESTS,
            );
          }
          throw new BadRequestException({
            code: 'INVALID_DELIVERY_OTP',
            message: `Invalid customer delivery OTP (${MAX_DELIVERY_OTP_ATTEMPTS - nextAttempts} attempt(s) remaining).`,
          });
        }

        const now = new Date();
        const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          job.id,
          job.version,
          {
            deliveryOtpAttempts: job.deliveryOtpAttempts + 1,
            deliveryOtpVerifiedAt: now,
            deliveryOtpConsumed: true,
          },
          tx,
        );
        if (!updatedJob) {
          throw new ConflictException({
            code: 'OTP_VERIFY_CONCURRENCY_CONFLICT',
            message: 'Concurrent update during OTP verification.',
          });
        }

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: RoleCode.RIDER,
            action: 'DELIVERY_OTP_VERIFIED',
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            afterJson: { riderProfileId: rider.id, verifiedAt: now.toISOString() },
          },
          tx,
        );

        return { otpVerified: true, job: serializeJobForRider(updatedJob) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async submitDeliveryProof(
    principal: AuthenticatedPrincipal,
    jobId: string,
    input: {
      proofMethod: DeliveryProofMethod;
      recipientName: string;
      otpCode?: string;
      photoMimeType?: string;
      photoFileSizeBytes?: number;
      deliveryNotes?: string;
      latitude?: number;
      longitude?: number;
    },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { rider, job } = await this.resolveOwnedRiderJob(
          principal,
          jobId,
          { requireActiveRider: true },
          tx,
        );

        if (job.status === DeliveryJobStatus.DELIVERED && job.proof) {
          return { job: serializeJobForRider(job), idempotentReplay: true };
        }
        this.assertValidTransition(job.status, DeliveryJobStatus.DELIVERED);

        // STRICT OTP ENFORCEMENT: Never allow bypassing OTP with a frontend flag!
        let workingJob = job;
        if (workingJob.otpRequired && !workingJob.deliveryOtpVerifiedAt) {
          if (!input.otpCode) {
            throw new ForbiddenException({
              code: 'DELIVERY_OTP_REQUIRED',
              message: 'Valid customer OTP verification is mandatory before completing this delivery.',
            });
          }
          if (workingJob.deliveryOtpConsumed) {
            throw new ConflictException({
              code: 'DELIVERY_OTP_ALREADY_USED',
              message: 'Delivery OTP was already consumed.',
            });
          }
          if (
            !workingJob.deliveryOtpHash ||
            !workingJob.deliveryOtpExpiresAt ||
            new Date(workingJob.deliveryOtpExpiresAt).getTime() < Date.now()
          ) {
            throw new BadRequestException({
              code: 'DELIVERY_OTP_EXPIRED',
              message: 'Customer delivery OTP has expired.',
            });
          }
          if (workingJob.deliveryOtpAttempts >= MAX_DELIVERY_OTP_ATTEMPTS) {
            throw new HttpException(
              {
                code: 'DELIVERY_OTP_MAX_ATTEMPTS_EXCEEDED',
                message: 'Maximum customer OTP attempts exceeded.',
              },
              HttpStatus.TOO_MANY_REQUESTS,
            );
          }
          const ok = verifyOtpConstantTime(
            input.otpCode,
            this.buildDeliveryOtpSalt(workingJob.id),
            workingJob.deliveryOtpHash,
          );
          if (!ok) {
            await this.dispatchRepo.updateDeliveryJobOptimistic(
              workingJob.id,
              workingJob.version,
              { deliveryOtpAttempts: workingJob.deliveryOtpAttempts + 1 },
              tx,
            );
            throw new BadRequestException({
              code: 'INVALID_DELIVERY_OTP',
              message: 'Invalid customer delivery OTP.',
            });
          }
          const verifiedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
            workingJob.id,
            workingJob.version,
            {
              deliveryOtpAttempts: workingJob.deliveryOtpAttempts + 1,
              deliveryOtpVerifiedAt: new Date(),
              deliveryOtpConsumed: true,
            },
            tx,
          );
          if (!verifiedJob) {
            throw new ConflictException({
              code: 'POD_CONCURRENCY_CONFLICT',
              message: 'Concurrent update while verifying OTP.',
            });
          }
          workingJob = verifiedJob;
        }

        // Optional private POD photo (strictly dc-private-kyc, never public!)
        let photoUpload: Awaited<ReturnType<IObjectStorageAdapter['createSignedUploadUrl']>> | null =
          null;
        if (input.photoMimeType && input.photoFileSizeBytes) {
          photoUpload = await this.storage.createSignedUploadUrl({
            purpose: 'POD_PHOTO',
            ownerId: workingJob.id,
            mimeType: input.photoMimeType,
            fileSizeBytes: input.photoFileSizeBytes,
          });
        }

        const now = new Date();
        const proof = await this.dispatchRepo.createProof(
          {
            deliveryJobId: workingJob.id,
            riderProfileId: rider.id,
            proofMethod: input.proofMethod,
            otpVerified: workingJob.deliveryOtpVerifiedAt !== null,
            recipientName: input.recipientName,
            photoStorageBucket: photoUpload ? 'dc-private-kyc' : null,
            photoObjectKey: photoUpload?.objectKey ?? null,
            photoMimeType: input.photoMimeType ?? null,
            photoFileSizeBytes: input.photoFileSizeBytes ?? null,
            deliveryNotes: input.deliveryNotes ?? null,
            latitude: input.latitude ?? null,
            longitude: input.longitude ?? null,
            deliveredAt: now,
          },
          tx,
        );

        await this.dispatchRepo.createAttempt(
          {
            deliveryJobId: workingJob.id,
            riderProfileId: rider.id,
            attemptNumber: workingJob.attempts.length + 1,
            outcome: 'DELIVERED',
            failureReason: null,
            failureNote: input.deliveryNotes ?? null,
            reattemptEligible: false,
          },
          tx,
        );

        const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          workingJob.id,
          workingJob.version,
          {
            status: DeliveryJobStatus.DELIVERED,
            deliveredAt: now,
          },
          tx,
        );
        if (!updatedJob) {
          throw new ConflictException({
            code: 'POD_CONCURRENCY_CONFLICT',
            message: 'Concurrent update while completing delivery.',
          });
        }

        const activeAssign = await this.dispatchRepo.findActiveAssignmentForJob(workingJob.id, tx);
        if (activeAssign) {
          await this.dispatchRepo.updateAssignment(
            activeAssign.id,
            {
              status: RiderAssignmentStatus.COMPLETED,
              isActive: false,
              respondedAt: now,
            },
            tx,
          );
        }

        // Restore rider availability if below capacity
        const remainingActive = await this.dispatchRepo.countActiveJobsForRider(rider.id, tx);
        if (rider.dutyStatus === RiderDutyStatus.BUSY && remainingActive < rider.maxConcurrentJobs) {
          await this.riderRepo.updateRiderProfile(
            rider.id,
            { dutyStatus: RiderDutyStatus.ONLINE },
            tx,
          );
        }

        // Update SellerOrder & FulfilmentGroup status cleanly WITHOUT touching Phase 6 financials/ledger!
        if (workingJob.sellerOrderId) {
          await this.orderRepo.updateSellerOrder(
            workingJob.sellerOrderId,
            { status: SellerOrderStatus.DELIVERED },
            tx,
          );
        }
        await this.orderRepo.updateFulfilmentGroupStatus(
          workingJob.fulfilmentGroupId,
          'DELIVERED',
          tx,
        );

        const group = await this.orderRepo.findOrderGroupById(workingJob.orderGroupId, tx);
        if (group) {
          const derived = deriveParentOrderGroupStatus(group.sellerOrders);
          if (derived !== group.status) {
            await this.orderRepo.updateOrderGroupStatus(group.id, derived, tx);
          }
        }

        await this.orderRepo.appendTrackingEvent(
          {
            orderGroupId: workingJob.orderGroupId,
            sellerOrderId: workingJob.sellerOrderId,
            fulfilmentGroupId: workingJob.fulfilmentGroupId,
            deliveryJobId: workingJob.id,
            eventCode: 'DELIVERED',
            eventTitle: `Delivered to ${input.recipientName}`,
            eventDescription: proof.otpVerified
              ? 'Customer OTP verified & proof of delivery recorded.'
              : 'Proof of delivery recorded.',
          },
          tx,
        );

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: workingJob.id,
            fromStatus: workingJob.status,
            toStatus: DeliveryJobStatus.DELIVERED,
            reason: `Delivered to ${input.recipientName} (OTP verified: ${proof.otpVerified})`,
            actorUserId: principal.sub,
            actorRole: RoleCode.RIDER,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: RoleCode.RIDER,
            action: 'DELIVERY_COMPLETED_WITH_PROOF',
            resourceType: 'DeliveryJob',
            resourceId: workingJob.id,
            afterJson: {
              proofId: proof.id,
              otpVerified: proof.otpVerified,
              hasPrivatePhoto: Boolean(photoUpload),
              financialBoundaryNote: 'Phase 5 does NOT settle COD or alter financial ledgers.',
            },
          },
          tx,
        );

        return {
          job: serializeJobForRider(updatedJob),
          proofPhotoUploadSession: photoUpload,
          idempotentReplay: false,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async getPrivateProofPhotoAccess(principal: AuthenticatedPrincipal, jobId: string) {
    const job = await this.dispatchRepo.findJobById(jobId);
    if (!job || !job.proof || !job.proof.photoObjectKey || !job.proof.photoStorageBucket) {
      throw new NotFoundException({
        code: 'PROOF_PHOTO_NOT_FOUND',
        message: 'No proof photograph exists for this delivery job.',
      });
    }

    const isOpsAdmin = principal.permissions.includes(PermissionCode.OPS_ORDERS_READ);
    let isAssignedRider = false;
    if (principal.roles.includes(RoleCode.RIDER)) {
      const rider = await this.riderRepo.findRiderByUserId(principal.sub);
      isAssignedRider = rider !== null && rider.id === job.riderProfileId;
    }

    if (!isOpsAdmin && !isAssignedRider) {
      throw new ForbiddenException({
        code: 'PRIVATE_PROOF_ACCESS_DENIED',
        message: 'Only the assigned rider or authorised Operations Admin may access private delivery proof photos.',
      });
    }

    return this.storage.createSignedPrivateReadUrl({
      bucket: job.proof.photoStorageBucket,
      objectKey: job.proof.photoObjectKey,
      actorId: principal.sub,
    });
  }

  /* ============================================================================
   * 4. FAILED DELIVERY & RETURN-TO-SELLER WORKFLOW (NO FINANCIAL LEDGER MUTATION)
   * ============================================================================ */

  async reportFailedDelivery(
    principal: AuthenticatedPrincipal,
    jobId: string,
    input: { reason: DeliveryFailureReason; note: string; reattemptEligible: boolean },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { rider, job } = await this.resolveOwnedRiderJob(
          principal,
          jobId,
          { requireActiveRider: true },
          tx,
        );
        this.assertValidTransition(job.status, DeliveryJobStatus.DELIVERY_FAILED);

        const attempt = await this.dispatchRepo.createAttempt(
          {
            deliveryJobId: job.id,
            riderProfileId: rider.id,
            attemptNumber: job.attempts.length + 1,
            outcome: 'FAILED',
            failureReason: input.reason,
            failureNote: input.note,
            reattemptEligible: input.reattemptEligible,
          },
          tx,
        );

        const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          job.id,
          job.version,
          {
            status: DeliveryJobStatus.DELIVERY_FAILED,
            failureReason: input.reason,
            failureNote: input.note,
          },
          tx,
        );
        if (!updatedJob) {
          throw new ConflictException({
            code: 'FAIL_CONCURRENCY_CONFLICT',
            message: 'Concurrent update while recording failed delivery.',
          });
        }

        await this.orderRepo.appendTrackingEvent(
          {
            orderGroupId: job.orderGroupId,
            sellerOrderId: job.sellerOrderId,
            fulfilmentGroupId: job.fulfilmentGroupId,
            deliveryJobId: job.id,
            eventCode: 'DELIVERY_FAILED',
            eventTitle: `Delivery attempt #${attempt.attemptNumber} failed`,
            eventDescription: `Reason: ${input.reason} — ${input.note}`,
          },
          tx,
        );

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: job.id,
            fromStatus: job.status,
            toStatus: DeliveryJobStatus.DELIVERY_FAILED,
            reason: `${input.reason}: ${input.note}`,
            actorUserId: principal.sub,
            actorRole: RoleCode.RIDER,
          },
          tx,
        );

        await this.notificationAdapter.sendPush({
          targetDeviceToken: `mock-seller-${job.sellerId ?? 'unknown'}`,
          channel: 'active_order_updates',
          title: 'Delivery attempt failed',
          body: `Job ${job.id.slice(0, 8)} failed (${input.reason}).`,
          eventId: `fail-${attempt.id}`,
        });

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: RoleCode.RIDER,
            action: 'DELIVERY_ATTEMPT_FAILED',
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            afterJson: {
              attemptNumber: attempt.attemptNumber,
              reason: input.reason,
              reattemptEligible: input.reattemptEligible,
              financialBoundaryNote: 'Phase 5 does NOT auto-issue refunds or alter ledgers.',
            },
          },
          tx,
        );

        return { job: serializeJobForRider(updatedJob), attempt };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async progressReturnWorkflow(
    principal: AuthenticatedPrincipal,
    jobId: string,
    input: {
      action: 'INITIATE_RETURN' | 'START_RETURN' | 'CONFIRM_RETURNED_TO_SELLER';
      note?: string;
    },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { rider, job } = await this.resolveOwnedRiderJob(
          principal,
          jobId,
          { requireActiveRider: true },
          tx,
        );

        const targetMap: Record<typeof input.action, DeliveryJobStatus> = {
          INITIATE_RETURN: DeliveryJobStatus.RETURN_REQUIRED,
          START_RETURN: DeliveryJobStatus.RETURN_IN_PROGRESS,
          CONFIRM_RETURNED_TO_SELLER: DeliveryJobStatus.RETURNED_TO_SELLER,
        };
        const targetStatus = targetMap[input.action];

        if (job.status === targetStatus) {
          return { job: serializeJobForRider(job), idempotentReplay: true };
        }
        this.assertValidTransition(job.status, targetStatus);

        const now = new Date();
        const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          job.id,
          job.version,
          {
            status: targetStatus,
            ...(input.action === 'INITIATE_RETURN' ? { returnInitiatedAt: now } : {}),
            ...(input.action === 'CONFIRM_RETURNED_TO_SELLER' ? { returnedToSellerAt: now } : {}),
          },
          tx,
        );
        if (!updatedJob) {
          throw new ConflictException({
            code: 'RETURN_CONCURRENCY_CONFLICT',
            message: 'Concurrent update while updating return status.',
          });
        }

        if (targetStatus === DeliveryJobStatus.RETURNED_TO_SELLER) {
          const activeAssign = await this.dispatchRepo.findActiveAssignmentForJob(job.id, tx);
          if (activeAssign) {
            await this.dispatchRepo.updateAssignment(
              activeAssign.id,
              { status: RiderAssignmentStatus.COMPLETED, isActive: false, respondedAt: now },
              tx,
            );
          }
          const remainingActive = await this.dispatchRepo.countActiveJobsForRider(rider.id, tx);
          if (rider.dutyStatus === RiderDutyStatus.BUSY && remainingActive < rider.maxConcurrentJobs) {
            await this.riderRepo.updateRiderProfile(
              rider.id,
              { dutyStatus: RiderDutyStatus.ONLINE },
              tx,
            );
          }
          if (job.sellerOrderId) {
            await this.orderRepo.updateSellerOrder(
              job.sellerOrderId,
              { status: SellerOrderStatus.RETURNED },
              tx,
            );
          }
          await this.orderRepo.updateFulfilmentGroupStatus(
            job.fulfilmentGroupId,
            'RTO_INITIATED',
            tx,
          );
          await this.notificationAdapter.sendPush({
            targetDeviceToken: `mock-seller-${job.sellerId ?? 'unknown'}`,
            channel: 'active_order_updates',
            title: 'Package returned to seller branch',
            body: `Job ${job.id.slice(0, 8)} returned by rider ${rider.riderCode}.`,
            eventId: `return-done-${job.id}`,
          });
        }

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: job.id,
            fromStatus: job.status,
            toStatus: targetStatus,
            reason: input.note ?? `Return action: ${input.action}`,
            actorUserId: principal.sub,
            actorRole: RoleCode.RIDER,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: RoleCode.RIDER,
            action: `DELIVERY_${input.action}`,
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            beforeJson: { status: job.status },
            afterJson: { status: targetStatus, note: input.note ?? null },
          },
          tx,
        );

        return { job: serializeJobForRider(updatedJob), idempotentReplay: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 5. SELLER READ-ONLY DELIVERY VISIBILITY (STRICT TENANT ISOLATION)
   * ============================================================================ */

  async listSellerDeliveryJobs(principal: AuthenticatedPrincipal, query: Record<string, unknown>) {
    const branchId =
      typeof query.branchId === 'string' && query.branchId.trim() ? query.branchId.trim() : undefined;
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_READ',
      allowSuspendedForRead: true,
      branchId,
    });
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'priority', 'status'] as const,
      'createdAt',
    );
    const page = await this.dispatchRepo.listJobsPaginated(
      {
        sellerId: access.sellerId,
        branchId,
        allowedBranchIds: access.allowedBranchIds,
      },
      pagination,
    );

    const items = await Promise.all(
      page.items.map(async (job) => {
        const rider = job.riderProfileId
          ? await this.riderRepo.findRiderById(job.riderProfileId)
          : null;
        return serializeJobForSeller(
          job,
          rider
            ? {
                riderCode: rider.riderCode,
                displayName: rider.fullName,
                vehicleType: rider.vehicleType,
              }
            : null,
        );
      }),
    );

    return { ...page, items };
  }

  async getSellerDeliveryJobDetail(principal: AuthenticatedPrincipal, jobId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_READ',
      allowSuspendedForRead: true,
    });
    const job = await this.dispatchRepo.findJobById(jobId);
    if (!job || job.sellerId !== access.sellerId) {
      throw new NotFoundException({
        code: 'SELLER_DELIVERY_JOB_NOT_FOUND',
        message: 'Delivery job not found for your seller account.',
      });
    }
    if (
      !access.allBranchesAccess &&
      job.branchId &&
      (!access.allowedBranchIds || !access.allowedBranchIds.includes(job.branchId))
    ) {
      throw new ForbiddenException({
        code: 'BRANCH_ACCESS_DENIED',
        message: 'You are not authorised to access delivery records for this branch.',
      });
    }
    const rider = job.riderProfileId
      ? await this.riderRepo.findRiderById(job.riderProfileId)
      : null;
    return {
      deliveryJob: serializeJobForSeller(
        job,
        rider
          ? {
              riderCode: rider.riderCode,
              displayName: rider.fullName,
              vehicleType: rider.vehicleType,
            }
          : null,
      ),
    };
  }
}
