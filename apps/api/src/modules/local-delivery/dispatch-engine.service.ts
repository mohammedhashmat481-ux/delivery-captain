import crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DeliveryJobStatus,
  DeliveryJobType,
  FulfilmentMode,
  RiderAssignmentStatus,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
  SellerOrderStatus,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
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
import { MockNotificationAdapter } from '../adapters/adapters.module';
import { AuditService } from '../audit/audit.module';

const INSTANT_FOOD_VEHICLES = new Set<RiderVehicleType>([
  RiderVehicleType.BICYCLE,
  RiderVehicleType.ELECTRIC_SCOOTER,
  RiderVehicleType.MOTORCYCLE,
]);

const LOCAL_STORE_VEHICLES = new Set<RiderVehicleType>([
  RiderVehicleType.BICYCLE,
  RiderVehicleType.ELECTRIC_SCOOTER,
  RiderVehicleType.MOTORCYCLE,
  RiderVehicleType.THREE_WHEELER,
  RiderVehicleType.MINI_VAN,
]);

const TERMINAL_JOB_STATUSES = new Set<DeliveryJobStatus>([
  DeliveryJobStatus.DELIVERED,
  DeliveryJobStatus.CANCELLED,
  DeliveryJobStatus.RETURNED_TO_SELLER,
  DeliveryJobStatus.RTO_COMPLETED,
]);

/**
 * Deterministic mock Haversine distance in km (LOCAL TEST DATA ONLY).
 * NEVER claims real-time GPS routing or live map ETAs.
 */
export function computeMockHaversineKm(
  lat1: number | null,
  lon1: number | null,
  lat2: number | null,
  lon2: number | null,
): number {
  if (lat1 === null || lon1 === null || lat2 === null || lon2 === null) {
    return 2.5; // Neutral deterministic fallback when coordinates are absent
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
}

export interface ScoredEligibleRider {
  riderProfileId: string;
  riderCode: string;
  fullName: string | null;
  vehicleType: RiderVehicleType;
  dutyStatus: RiderDutyStatus;
  activeJobs: number;
  maxConcurrentJobs: number;
  mockDistanceKm: number;
  score: number;
  scoringBreakdown: {
    baseScore: number;
    workloadPenalty: number;
    distancePenalty: number;
    priorityBonus: number;
    distanceMethod: 'MOCK_HAVERSINE_LOCAL_TEST_ONLY';
  };
}

@Injectable()
export class DispatchEngineService {
  constructor(
    @Inject(DELIVERY_DISPATCH_REPOSITORY)
    private readonly dispatchRepo: IDeliveryDispatchRepository,
    @Inject(RIDER_MANAGEMENT_REPOSITORY)
    private readonly riderRepo: IRiderManagementRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY)
    private readonly orderRepo: ICheckoutOrderRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(MockNotificationAdapter)
    private readonly notificationAdapter: MockNotificationAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /* ============================================================================
   * 1. SAFE DELIVERY JOB GENERATION FROM ELIGIBLE FULFILMENT GROUPS
   * ============================================================================ */

  async generateDeliveryJobFromFulfilmentGroup(
    actor: AuthenticatedPrincipal,
    input: { orderGroupId: string; fulfilmentGroupId: string; priority?: number },
  ): Promise<{ job: PersistedPhase5DeliveryJob; duplicatePrevented: boolean }> {
    return this.txManager.runInTransaction(
      async (tx) => {
        const idempotencyKey = `fg-job-${input.fulfilmentGroupId}`;
        const existingByKey = await this.dispatchRepo.findJobByIdempotencyKey(idempotencyKey, tx);
        if (existingByKey) {
          return { job: existingByKey, duplicatePrevented: true };
        }
        const existingByFg = await this.dispatchRepo.findJobByFulfilmentGroupId(
          input.fulfilmentGroupId,
          tx,
        );
        if (existingByFg) {
          return { job: existingByFg, duplicatePrevented: true };
        }

        const group = await this.orderRepo.findOrderGroupById(input.orderGroupId, tx);
        if (!group) {
          throw new NotFoundException({
            code: 'ORDER_GROUP_NOT_FOUND',
            message: 'Parent customer order group not found.',
          });
        }

        const sellerOrder = group.sellerOrders.find((so) =>
          so.fulfilmentGroups.some((fg) => fg.id === input.fulfilmentGroupId),
        );
        if (!sellerOrder || !sellerOrder.sellerBranchId) {
          throw new NotFoundException({
            code: 'FULFILMENT_GROUP_NOT_FOUND',
            message: 'Fulfilment group not found in this parent order.',
          });
        }
        const fg = sellerOrder.fulfilmentGroups.find((f) => f.id === input.fulfilmentGroupId)!;

        // Strictly reject cancelled, rejected, or non-local (Mode C / Mode D) fulfilment groups
        if (
          sellerOrder.status === SellerOrderStatus.CANCELLED ||
          sellerOrder.status === SellerOrderStatus.REJECTED ||
          fg.status === 'CANCELLED'
        ) {
          throw new BadRequestException({
            code: 'FULFILMENT_GROUP_CANCELLED_OR_INELIGIBLE',
            message: 'Cannot create a local delivery job for a cancelled or rejected fulfilment group.',
          });
        }
        if (
          fg.fulfilmentMode !== FulfilmentMode.INSTANT_DELIVERY &&
          fg.fulfilmentMode !== FulfilmentMode.LOCAL_STORE_DELIVERY
        ) {
          throw new BadRequestException({
            code: 'NON_LOCAL_FULFILMENT_MODE',
            message: `Local delivery jobs only apply to Mode A (INSTANT_DELIVERY) and Mode B (LOCAL_STORE_DELIVERY), not ${fg.fulfilmentMode}.`,
          });
        }

        const jobType =
          fg.fulfilmentMode === FulfilmentMode.INSTANT_DELIVERY
            ? DeliveryJobType.INSTANT_FOOD
            : DeliveryJobType.LOCAL_STORE;

        const job = await this.dispatchRepo.createDeliveryJob(
          {
            orderGroupId: group.id,
            fulfilmentGroupId: fg.id,
            sellerOrderId: sellerOrder.id,
            sellerId: sellerOrder.sellerId,
            branchId: sellerOrder.sellerBranchId,
            idempotencyKey,
            jobType,
            status: DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
            priority: input.priority ?? (fg.fulfilmentMode === FulfilmentMode.INSTANT_DELIVERY ? 2 : 1),
            deliveryFeeMinor: fg.deliveryFeeMinor,
            codAmountDueMinor: fg.codExpectedMinor,
            otpRequired: true,
            pickupAddressJson: {
              branchId: sellerOrder.sellerBranchId,
              city: group.deliveryCity,
              pincode: group.deliveryPincode,
            },
            dropAddressJson: group.deliveryAddressJson ?? {
              city: group.deliveryCity,
              pincode: group.deliveryPincode,
            },
            deliveryInstructions: group.deliveryInstructions,
            packageSummaryJson: {
              sellerOrderCode: sellerOrder.sellerOrderCode,
              itemCount: sellerOrder.items.length,
            },
            pickupLatitude: null,
            pickupLongitude: null,
            dropLatitude: null,
            dropLongitude: null,
          },
          tx,
        );

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: job.id,
            fromStatus: null,
            toStatus: job.status,
            reason: `Generated from fulfilment group ${fg.id} (${fg.fulfilmentMode})`,
            actorUserId: actor.sub,
            actorRole: actor.roles[0] ?? 'OPERATIONS_ADMIN',
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: actor.sub,
            actorRole: actor.roles[0] ?? 'OPERATIONS_ADMIN',
            action: 'DELIVERY_JOB_GENERATED',
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            afterJson: {
              orderGroupId: group.id,
              sellerOrderId: sellerOrder.id,
              fulfilmentGroupId: fg.id,
              jobType,
            },
          },
          tx,
        );

        return { job, duplicatePrevented: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 2. ELIGIBILITY & DETERMINISTIC TRANSPARENT SCORING
   * ============================================================================ */

  async evaluateRiderEligibility(
    rider: PersistedRiderProfile,
    job: PersistedPhase5DeliveryJob,
    tx?: PersistenceTx,
  ): Promise<{ eligible: boolean; reason?: string; scored?: ScoredEligibleRider }> {
    if (!rider.isActive || rider.onboardingStatus !== RiderOnboardingStatus.APPROVED) {
      return {
        eligible: false,
        reason: `Rider is not APPROVED/active (status: ${rider.onboardingStatus})`,
      };
    }
    if (
      rider.dutyStatus !== RiderDutyStatus.ONLINE &&
      rider.dutyStatus !== RiderDutyStatus.ONLINE_AVAILABLE
    ) {
      return {
        eligible: false,
        reason: `Rider is not ONLINE (dutyStatus: ${rider.dutyStatus})`,
      };
    }

    const activeJobs = await this.dispatchRepo.countActiveJobsForRider(rider.id, tx);
    if (activeJobs >= rider.maxConcurrentJobs) {
      return {
        eligible: false,
        reason: `Rider at capacity (${activeJobs}/${rider.maxConcurrentJobs})`,
      };
    }

    const requiredMode =
      job.jobType === DeliveryJobType.INSTANT_FOOD
        ? FulfilmentMode.INSTANT_DELIVERY
        : FulfilmentMode.LOCAL_STORE_DELIVERY;

    if (!rider.supportedFulfilmentModes.includes(requiredMode)) {
      return {
        eligible: false,
        reason: `Rider does not support fulfilment mode ${requiredMode}`,
      };
    }

    const allowedVehicles =
      requiredMode === FulfilmentMode.INSTANT_DELIVERY
        ? INSTANT_FOOD_VEHICLES
        : LOCAL_STORE_VEHICLES;
    if (!allowedVehicles.has(rider.vehicleType)) {
      return {
        eligible: false,
        reason: `Vehicle ${rider.vehicleType} is incompatible with ${requiredMode}`,
      };
    }

    const pickupCity = String(job.pickupAddressJson?.city ?? '').trim();
    const pickupPin = String(job.pickupAddressJson?.pincode ?? '').trim();
    const activeAreas = rider.serviceAreas.filter((a) => a.isActive);

    if (activeAreas.length > 0) {
      const areaMatch = activeAreas.some((area) => {
        const cityOk =
          !pickupCity || area.city.trim().toLowerCase() === pickupCity.toLowerCase();
        const pinOk =
          !pickupPin || area.pincodes.length === 0 || area.pincodes.includes(pickupPin);
        const branchOk =
          !job.branchId || area.branchIds.length === 0 || area.branchIds.includes(job.branchId);
        return cityOk && pinOk && branchOk;
      });
      if (!areaMatch) {
        return {
          eligible: false,
          reason: `Pickup area (${pickupCity} ${pickupPin}) is outside rider configured service areas`,
        };
      }
    } else if (
      pickupCity &&
      rider.serviceCity.trim().toLowerCase() !== pickupCity.toLowerCase()
    ) {
      return {
        eligible: false,
        reason: `Rider city (${rider.serviceCity}) does not match pickup city (${pickupCity})`,
      };
    }

    const mockDistanceKm = computeMockHaversineKm(
      rider.lastLatitude,
      rider.lastLongitude,
      job.pickupLatitude,
      job.pickupLongitude,
    );
    const baseScore = 100;
    const workloadPenalty = activeJobs * 25;
    const distancePenalty = Math.round(mockDistanceKm * 5);
    const priorityBonus = Math.min(20, job.priority * 5);
    const score = baseScore - workloadPenalty - distancePenalty + priorityBonus;

    return {
      eligible: true,
      scored: {
        riderProfileId: rider.id,
        riderCode: rider.riderCode,
        fullName: rider.fullName,
        vehicleType: rider.vehicleType,
        dutyStatus: rider.dutyStatus,
        activeJobs,
        maxConcurrentJobs: rider.maxConcurrentJobs,
        mockDistanceKm,
        score,
        scoringBreakdown: {
          baseScore,
          workloadPenalty,
          distancePenalty,
          priorityBonus,
          distanceMethod: 'MOCK_HAVERSINE_LOCAL_TEST_ONLY',
        },
      },
    };
  }

  async findEligibleRidersForJob(jobId: string, tx?: PersistenceTx): Promise<ScoredEligibleRider[]> {
    const job = await this.dispatchRepo.findJobById(jobId, tx);
    if (!job) {
      throw new NotFoundException({ code: 'DELIVERY_JOB_NOT_FOUND', message: 'Delivery job not found.' });
    }
    const pickupCity = String(job.pickupAddressJson?.city ?? '').trim() || undefined;
    const candidates = await this.riderRepo.listApprovedOnlineRiders({ serviceCity: pickupCity }, tx);
    const scoredList: ScoredEligibleRider[] = [];

    for (const rider of candidates) {
      const check = await this.evaluateRiderEligibility(rider, job, tx);
      if (check.eligible && check.scored) {
        scoredList.push(check.scored);
      }
    }

    scoredList.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.activeJobs !== b.activeJobs) return a.activeJobs - b.activeJobs;
      return a.riderCode.localeCompare(b.riderCode);
    });
    return scoredList;
  }

  /* ============================================================================
   * 3. MANUAL & AUTOMATIC DISPATCH, REASSIGNMENT & TIMEOUT SWEEPER
   * ============================================================================ */

  async assignJob(
    admin: AuthenticatedPrincipal,
    jobId: string,
    input: {
      riderProfileId?: string;
      mode: 'MANUAL' | 'AUTO';
      offerTimeoutSeconds: number;
      idempotencyKey?: string;
      reason?: string;
    },
  ) {
    const idemKey =
      input.idempotencyKey ?? `assign-${jobId}-${input.mode}-${input.riderProfileId ?? 'auto'}`;

    return this.txManager.runInTransaction(
      async (tx) => {
        const existingAssign = await this.dispatchRepo.findAssignmentByIdempotencyKey(idemKey, tx);
        if (existingAssign) {
          const job = await this.dispatchRepo.findJobById(jobId, tx);
          return {
            assigned: true,
            duplicatePrevented: true,
            assignment: existingAssign,
            job: job ? serializeJobForAdmin(job) : null,
          };
        }

        const job = await this.dispatchRepo.findJobById(jobId, tx);
        if (!job) {
          throw new NotFoundException({
            code: 'DELIVERY_JOB_NOT_FOUND',
            message: 'Delivery job not found.',
          });
        }
        if (TERMINAL_JOB_STATUSES.has(job.status)) {
          throw new ConflictException({
            code: 'JOB_TERMINAL_CANNOT_ASSIGN',
            message: `Cannot assign a rider to a job in terminal status ${job.status}.`,
          });
        }

        const activeAssignment = await this.dispatchRepo.findActiveAssignmentForJob(job.id, tx);
        if (activeAssignment) {
          throw new ConflictException({
            code: 'JOB_ALREADY_HAS_ACTIVE_ASSIGNMENT',
            message: `Job ${job.id} already has an active assignment (${activeAssignment.id}). Use reassign instead.`,
          });
        }

        let targetRider: PersistedRiderProfile;
        let selectionReason: string;
        let scoringBreakdown: Record<string, unknown> | null = null;

        if (input.mode === 'AUTO') {
          const eligible = await this.findEligibleRidersForJob(job.id, tx);
          if (eligible.length === 0) {
            return {
              assigned: false,
              fallbackToManual: true,
              reason: 'NO_ELIGIBLE_RIDER_AVAILABLE',
              job: serializeJobForAdmin(job),
            };
          }
          const best = eligible[0]!;
          targetRider = (await this.riderRepo.findRiderById(best.riderProfileId, tx))!;
          selectionReason = `AUTO_DISPATCH selected ${best.riderCode} (score=${best.score}, activeJobs=${best.activeJobs}, mockDistKm=${best.mockDistanceKm})`;
          scoringBreakdown = best.scoringBreakdown as unknown as Record<string, unknown>;
        } else {
          if (!input.riderProfileId) {
            throw new BadRequestException({
              code: 'RIDER_ID_REQUIRED_FOR_MANUAL_DISPATCH',
              message: 'riderProfileId is required for MANUAL dispatch.',
            });
          }
          const found = await this.riderRepo.findRiderById(input.riderProfileId, tx);
          if (!found) {
            throw new NotFoundException({
              code: 'RIDER_NOT_FOUND',
              message: 'Target rider profile not found.',
            });
          }
          const check = await this.evaluateRiderEligibility(found, job, tx);
          if (!check.eligible) {
            throw new BadRequestException({
              code: 'RIDER_INELIGIBLE_FOR_DISPATCH',
              message: check.reason ?? 'Rider is not eligible for this delivery job.',
            });
          }
          targetRider = found;
          selectionReason =
            input.reason ??
            `MANUAL_DISPATCH by admin to ${found.riderCode} (score=${check.scored?.score ?? 0})`;
          scoringBreakdown = (check.scored?.scoringBreakdown ?? null) as Record<
            string,
            unknown
          > | null;
        }

        const now = new Date();
        const offerExpiresAt = new Date(now.getTime() + input.offerTimeoutSeconds * 1000);

        const updatedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          job.id,
          job.version,
          {
            riderProfileId: targetRider.id,
            status: DeliveryJobStatus.ASSIGNED,
            assignedAt: now,
          },
          tx,
        );
        if (!updatedJob) {
          throw new ConflictException({
            code: 'DISPATCH_CONCURRENCY_CONFLICT',
            message: 'Delivery job was modified concurrently during dispatch. Please retry.',
          });
        }

        const assignment = await this.dispatchRepo.createAssignment(
          {
            deliveryJobId: job.id,
            riderProfileId: targetRider.id,
            assignmentType: input.mode,
            status: RiderAssignmentStatus.OFFERED,
            isActive: true,
            idempotencyKey: idemKey,
            assignedByActorId: admin.sub,
            selectionReason,
            scoringBreakdownJson: scoringBreakdown,
            offerExpiresAt,
          },
          tx,
        );

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: job.id,
            fromStatus: job.status,
            toStatus: DeliveryJobStatus.ASSIGNED,
            reason: selectionReason,
            actorUserId: admin.sub,
            actorRole: admin.roles[0] ?? 'OPERATIONS_ADMIN',
          },
          tx,
        );

        await this.riderRepo.createNotification(
          {
            riderProfileId: targetRider.id,
            channel: 'order_offers_urgent',
            eventType: 'DELIVERY_JOB_OFFERED',
            title: 'New delivery job assigned',
            body: `Job ${job.id.slice(0, 8)} assigned (${job.jobType}). Accept before ${offerExpiresAt.toISOString()}.`,
            referenceId: job.id,
          },
          tx,
        );

        await this.notificationAdapter.sendPush({
          targetDeviceToken: `mock-device-${targetRider.id}`,
          channel: 'order_offers_urgent',
          title: 'New delivery job assigned',
          body: `Pickup at ${String(job.pickupAddressJson?.branchName ?? 'Store')}`,
          eventId: `offer-${assignment.id}`,
        });

        await this.audit.record(
          {
            actorId: admin.sub,
            actorRole: admin.roles[0] ?? 'OPERATIONS_ADMIN',
            action: 'DISPATCH_JOB_ASSIGNED',
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            afterJson: {
              assignmentId: assignment.id,
              riderProfileId: targetRider.id,
              mode: input.mode,
              selectionReason,
            },
          },
          tx,
        );

        return {
          assigned: true,
          duplicatePrevented: false,
          assignment,
          job: serializeJobForAdmin(updatedJob),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async reassignJob(
    admin: AuthenticatedPrincipal,
    jobId: string,
    input: {
      riderProfileId?: string;
      mode: 'MANUAL' | 'AUTO';
      reason: string;
      offerTimeoutSeconds: number;
      idempotencyKey?: string;
    },
  ) {
    const idemKey =
      input.idempotencyKey ?? `reassign-${jobId}-${crypto.randomBytes(6).toString('hex')}`;

    return this.txManager.runInTransaction(
      async (tx) => {
        const job = await this.dispatchRepo.findJobById(jobId, tx);
        if (!job) {
          throw new NotFoundException({
            code: 'DELIVERY_JOB_NOT_FOUND',
            message: 'Delivery job not found.',
          });
        }
        if (
          TERMINAL_JOB_STATUSES.has(job.status) ||
          job.status === DeliveryJobStatus.PICKUP_CONFIRMED ||
          job.status === DeliveryJobStatus.PICKED_UP ||
          job.status === DeliveryJobStatus.IN_TRANSIT ||
          job.status === DeliveryJobStatus.ARRIVED_AT_CUSTOMER
        ) {
          throw new ConflictException({
            code: 'JOB_CANNOT_BE_REASSIGNED_AFTER_PICKUP',
            message: `Cannot reassign job in status ${job.status}.`,
          });
        }

        const prevAssignment = await this.dispatchRepo.findActiveAssignmentForJob(job.id, tx);
        if (prevAssignment) {
          await this.dispatchRepo.updateAssignment(
            prevAssignment.id,
            {
              status: RiderAssignmentStatus.REASSIGNED,
              isActive: false,
              rejectionReason: input.reason,
              respondedAt: new Date(),
            },
            tx,
          );
          // Notify previous rider
          await this.riderRepo.createNotification(
            {
              riderProfileId: prevAssignment.riderProfileId,
              channel: 'active_order_updates',
              eventType: 'DELIVERY_JOB_REASSIGNED',
              title: 'Delivery job reassigned by operations',
              body: `Job ${job.id.slice(0, 8)} was reassigned: ${input.reason}`,
              referenceId: job.id,
            },
            tx,
          );
        }

        // Release job temporarily before re-assigning inside the SAME Serializable transaction
        const clearedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          job.id,
          job.version,
          {
            riderProfileId: null,
            status: DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
          },
          tx,
        );
        if (!clearedJob) {
          throw new ConflictException({
            code: 'REASSIGN_CONCURRENCY_CONFLICT',
            message: 'Concurrent update occurred while reassigning job.',
          });
        }

        // Restore previous rider to ONLINE if they were BUSY and now have capacity
        if (prevAssignment) {
          const prevRider = await this.riderRepo.findRiderById(prevAssignment.riderProfileId, tx);
          if (prevRider && prevRider.dutyStatus === RiderDutyStatus.BUSY) {
            const activeCount = await this.dispatchRepo.countActiveJobsForRider(prevRider.id, tx);
            if (activeCount < prevRider.maxConcurrentJobs) {
              await this.riderRepo.updateRiderProfile(
                prevRider.id,
                { dutyStatus: RiderDutyStatus.ONLINE },
                tx,
              );
            }
          }
        }

        // Select replacement rider
        let nextRider: PersistedRiderProfile | null = null;
        let selectionReason = `REASSIGNED: ${input.reason}`;
        let scoringBreakdown: Record<string, unknown> | null = null;

        if (input.mode === 'AUTO') {
          const eligible = (await this.findEligibleRidersForJob(job.id, tx)).filter(
            (r) => r.riderProfileId !== prevAssignment?.riderProfileId,
          );
          if (eligible.length === 0) {
            return {
              reassigned: false,
              fallbackToManual: true,
              reason: 'NO_ALTERNATE_ELIGIBLE_RIDER_AVAILABLE',
              job: serializeJobForAdmin(clearedJob),
            };
          }
          const best = eligible[0]!;
          nextRider = (await this.riderRepo.findRiderById(best.riderProfileId, tx))!;
          selectionReason = `AUTO_REASSIGN to ${best.riderCode} (${input.reason})`;
          scoringBreakdown = best.scoringBreakdown as unknown as Record<string, unknown>;
        } else {
          if (!input.riderProfileId) {
            throw new BadRequestException({
              code: 'RIDER_ID_REQUIRED_FOR_MANUAL_REASSIGN',
              message: 'riderProfileId is required for manual reassignment.',
            });
          }
          const candidate = await this.riderRepo.findRiderById(input.riderProfileId, tx);
          if (!candidate) {
            throw new NotFoundException({
              code: 'RIDER_NOT_FOUND',
              message: 'Replacement rider profile not found.',
            });
          }
          const check = await this.evaluateRiderEligibility(candidate, clearedJob, tx);
          if (!check.eligible) {
            throw new BadRequestException({
              code: 'RIDER_INELIGIBLE_FOR_DISPATCH',
              message: check.reason ?? 'Replacement rider is not eligible.',
            });
          }
          nextRider = candidate;
          scoringBreakdown = (check.scored?.scoringBreakdown ?? null) as Record<
            string,
            unknown
          > | null;
        }

        const now = new Date();
        const offerExpiresAt = new Date(now.getTime() + input.offerTimeoutSeconds * 1000);
        const reassignedJob = await this.dispatchRepo.updateDeliveryJobOptimistic(
          clearedJob.id,
          clearedJob.version,
          {
            riderProfileId: nextRider.id,
            status: DeliveryJobStatus.ASSIGNED,
            assignedAt: now,
          },
          tx,
        );
        if (!reassignedJob) {
          throw new ConflictException({
            code: 'REASSIGN_CONCURRENCY_CONFLICT',
            message: 'Concurrent update prevented reassignment.',
          });
        }

        const newAssignment = await this.dispatchRepo.createAssignment(
          {
            deliveryJobId: job.id,
            riderProfileId: nextRider.id,
            assignmentType: input.mode,
            status: RiderAssignmentStatus.OFFERED,
            isActive: true,
            idempotencyKey: idemKey,
            assignedByActorId: admin.sub,
            selectionReason,
            scoringBreakdownJson: scoringBreakdown,
            offerExpiresAt,
          },
          tx,
        );

        await this.dispatchRepo.appendStatusHistory(
          {
            deliveryJobId: job.id,
            fromStatus: job.status,
            toStatus: DeliveryJobStatus.ASSIGNED,
            reason: selectionReason,
            actorUserId: admin.sub,
            actorRole: admin.roles[0] ?? 'OPERATIONS_ADMIN',
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: admin.sub,
            actorRole: admin.roles[0] ?? 'OPERATIONS_ADMIN',
            action: 'DISPATCH_JOB_REASSIGNED',
            resourceType: 'DeliveryJob',
            resourceId: job.id,
            beforeJson: { previousRiderId: prevAssignment?.riderProfileId ?? null },
            afterJson: {
              newRiderId: nextRider.id,
              newAssignmentId: newAssignment.id,
              reason: input.reason,
            },
          },
          tx,
        );

        return {
          reassigned: true,
          assignment: newAssignment,
          job: serializeJobForAdmin(reassignedJob),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * Expires timed-out OFFERED assignments atomically so no stale active assignment remains.
   */
  async expireTimedOutAssignments(now = new Date()): Promise<number> {
    const expired = await this.dispatchRepo.listExpiredOfferedAssignments(now, 100);
    let timedOutCount = 0;

    for (const assignment of expired) {
      await this.txManager.runInTransaction(async (tx) => {
        const job = await this.dispatchRepo.findJobById(assignment.deliveryJobId, tx);
        await this.dispatchRepo.updateAssignment(
          assignment.id,
          {
            status: RiderAssignmentStatus.TIMED_OUT,
            isActive: false,
            respondedAt: now,
            rejectionReason: 'OFFER_ACCEPTANCE_TIMEOUT',
          },
          tx,
        );

        if (job && job.riderProfileId === assignment.riderProfileId && job.status === DeliveryJobStatus.ASSIGNED) {
          await this.dispatchRepo.updateDeliveryJobOptimistic(
            job.id,
            job.version,
            {
              riderProfileId: null,
              status: DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
            },
            tx,
          );
          await this.dispatchRepo.appendStatusHistory(
            {
              deliveryJobId: job.id,
              fromStatus: job.status,
              toStatus: DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
              reason: `Assignment ${assignment.id} timed out after offer expiry`,
              actorUserId: 'system-dispatch-timeout',
              actorRole: 'SYSTEM',
            },
            tx,
          );
        }
        timedOutCount += 1;
      });
    }

    return timedOutCount;
  }

  /* ============================================================================
   * 4. ADMIN DISPATCH BOARD & MONITORING QUERIES
   * ============================================================================ */

  async listUnassignedJobs(query: Record<string, unknown>) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'priority', 'status'] as const,
      'createdAt',
    );
    const page = await this.dispatchRepo.listJobsPaginated({ unassignedOnly: true }, pagination);
    return { ...page, items: page.items.map(serializeJobForAdmin) };
  }

  async listJobsByStatuses(statuses: DeliveryJobStatus[], query: Record<string, unknown>) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'priority', 'status'] as const,
      'createdAt',
    );
    const page = await this.dispatchRepo.listJobsPaginated({ statuses }, pagination);
    return { ...page, items: page.items.map(serializeJobForAdmin) };
  }
}

export function serializeJobForAdmin(job: PersistedPhase5DeliveryJob) {
  return {
    id: job.id,
    orderGroupId: job.orderGroupId,
    fulfilmentGroupId: job.fulfilmentGroupId,
    sellerOrderId: job.sellerOrderId,
    sellerId: job.sellerId,
    branchId: job.branchId,
    jobType: job.jobType,
    riderProfileId: job.riderProfileId,
    status: job.status,
    priority: job.priority,
    deliveryFeeMinor: job.deliveryFeeMinor.toString(),
    codAmountDueMinor: job.codAmountDueMinor.toString(),
    otpRequired: job.otpRequired,
    otpVerified: job.deliveryOtpVerifiedAt !== null,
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
    assignments: job.assignments,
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
