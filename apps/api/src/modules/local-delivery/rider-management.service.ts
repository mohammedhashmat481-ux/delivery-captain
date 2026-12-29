import crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AccountStatus,
  FulfilmentMode,
  RiderDocumentType,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
  RoleCode,
} from '@dc/shared-types';
import {
  generateNumericOtp,
  hashOtp,
  verifyOtpConstantTime,
} from '../../common/crypto';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { hashPassword } from '../../common/password';
import { AppEnvConfig } from '../../config/env';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import { IUserRepository, USER_REPOSITORY } from '../../persistence/repositories/interfaces';
import {
  DELIVERY_DISPATCH_REPOSITORY,
  IDeliveryDispatchRepository,
  IRiderManagementRepository,
  PersistedRiderProfile,
  RIDER_MANAGEMENT_REPOSITORY,
} from '../../persistence/repositories/phase5.interfaces';
import { MockNotificationAdapter, MockSmsAdapter } from '../adapters/adapters.module';
import { AuditService } from '../audit/audit.module';
import { RedisSecurityService } from '../redis-security/redis-security.module';
import { IObjectStorageAdapter, OBJECT_STORAGE_ADAPTER } from '../storage/storage.module';

const ALLOWED_RIDER_ONBOARDING_TRANSITIONS: Record<
  RiderOnboardingStatus,
  ReadonlySet<RiderOnboardingStatus>
> = {
  [RiderOnboardingStatus.APPLICATION_DRAFT]: new Set([
    RiderOnboardingStatus.APPLICATION_SUBMITTED,
  ]),
  [RiderOnboardingStatus.APPLICATION_SUBMITTED]: new Set([
    RiderOnboardingStatus.UNDER_REVIEW,
    RiderOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED,
    RiderOnboardingStatus.APPROVED,
    RiderOnboardingStatus.REJECTED,
  ]),
  [RiderOnboardingStatus.UNDER_REVIEW]: new Set([
    RiderOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED,
    RiderOnboardingStatus.APPROVED,
    RiderOnboardingStatus.REJECTED,
  ]),
  [RiderOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED]: new Set([
    RiderOnboardingStatus.APPLICATION_SUBMITTED,
    RiderOnboardingStatus.APPROVED,
    RiderOnboardingStatus.REJECTED,
  ]),
  [RiderOnboardingStatus.APPROVED]: new Set([
    RiderOnboardingStatus.SUSPENDED,
    RiderOnboardingStatus.INACTIVE,
  ]),
  [RiderOnboardingStatus.REJECTED]: new Set([RiderOnboardingStatus.APPLICATION_SUBMITTED]),
  [RiderOnboardingStatus.SUSPENDED]: new Set([
    RiderOnboardingStatus.APPROVED,
    RiderOnboardingStatus.INACTIVE,
  ]),
  [RiderOnboardingStatus.INACTIVE]: new Set([RiderOnboardingStatus.APPROVED]),
};

/**
 * Strips internal administrative notes before returning profile data to riders.
 */
export function sanitizeRiderForSelf(rider: PersistedRiderProfile) {
  return {
    id: rider.id,
    userId: rider.userId,
    riderCode: rider.riderCode,
    fullName: rider.fullName,
    phoneE164: rider.phoneE164,
    phoneVerified: rider.phoneVerified,
    email: rider.email,
    addressLine1: rider.addressLine1,
    stateCode: rider.stateCode,
    pincode: rider.pincode,
    emergencyContactName: rider.emergencyContactName,
    emergencyContactPhoneE164: rider.emergencyContactPhoneE164,
    vehicleType: rider.vehicleType,
    vehicleRegistration: rider.vehicleRegistration,
    drivingLicenceNumberMasked: rider.drivingLicenceNumberMasked,
    verificationStatus: rider.verificationStatus,
    onboardingStatus: rider.onboardingStatus,
    dutyStatus: rider.dutyStatus,
    serviceCity: rider.serviceCity,
    maxConcurrentJobs: rider.maxConcurrentJobs,
    supportedFulfilmentModes: rider.supportedFulfilmentModes,
    rejectionReason: rider.rejectionReason,
    additionalInfoRequiredNote: rider.additionalInfoRequiredNote,
    isActive: rider.isActive,
    submittedAt: rider.submittedAt,
    approvedAt: rider.approvedAt,
    suspendedAt: rider.suspendedAt,
    documents: rider.documents.map((d) => ({
      id: d.id,
      documentType: d.documentType,
      documentNumberMasked: d.documentNumberMasked,
      storageBucket: d.storageBucket,
      mimeType: d.mimeType,
      fileSizeBytes: d.fileSizeBytes,
      status: d.status,
      reviewNote: d.reviewNote,
      createdAt: d.createdAt,
    })),
    serviceAreas: rider.serviceAreas,
    reviews: rider.reviews.map((rev) => ({
      id: rev.id,
      fromStatus: rev.fromStatus,
      toStatus: rev.toStatus,
      decision: rev.decision,
      feedback: rev.riderVisibleFeedback,
      createdAt: rev.createdAt,
    })),
    createdAt: rider.createdAt,
    updatedAt: rider.updatedAt,
  };
}

interface PendingPhoneOtp {
  otpHash: string;
  salt: string;
  expiresAtMs: number;
  attempts: number;
}

@Injectable()
export class RiderManagementService {
  private readonly pendingPhoneOtps = new Map<string, PendingPhoneOtp>();

  constructor(
    @Inject(RIDER_MANAGEMENT_REPOSITORY)
    private readonly riderRepo: IRiderManagementRepository,
    @Inject(DELIVERY_DISPATCH_REPOSITORY)
    private readonly dispatchRepo: IDeliveryDispatchRepository,
    @Inject(USER_REPOSITORY) private readonly userRepo: IUserRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(OBJECT_STORAGE_ADAPTER) private readonly storage: IObjectStorageAdapter,
    @Inject(MockSmsAdapter) private readonly smsAdapter: MockSmsAdapter,
    @Inject(MockNotificationAdapter)
    private readonly notificationAdapter: MockNotificationAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(AppEnvConfig) private readonly config: AppEnvConfig,
    @Inject(RedisSecurityService) private readonly redisSecurity: RedisSecurityService,
  ) {}

  /* ============================================================================
   * 1. RIDER APPLICATION, MOCK PHONE OTP, PROFILE & PRIVATE KYC DOCUMENTS
   * ============================================================================ */

  async createRiderApplication(
    principal: AuthenticatedPrincipal | undefined,
    body: {
      fullName: string;
      phoneE164: string;
      email?: string;
      password?: string;
      addressLine1: string;
      serviceCity: string;
      stateCode: string;
      pincode: string;
      emergencyContactName: string;
      emergencyContactPhoneE164: string;
      vehicleType: RiderVehicleType;
      vehicleRegistration?: string;
      drivingLicenceNumberMasked?: string;
      servicePincodes: string[];
      supportedFulfilmentModes: FulfilmentMode[];
      maxConcurrentJobs: number;
      submitImmediately: boolean;
    },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        let userId: string;

        if (principal) {
          if (!principal.roles.includes(RoleCode.RIDER)) {
            throw new ForbiddenException({
              code: 'RIDER_ROLE_REQUIRED',
              message: 'Only rider accounts can submit a rider onboarding application.',
            });
          }
          userId = principal.sub;
        } else {
          if (!body.password) {
            throw new BadRequestException({
              code: 'PASSWORD_REQUIRED',
              message: 'Password is required for self-registration.',
            });
          }
          const existingUser = await this.userRepo.findByIdentifier(body.phoneE164, tx);
          if (existingUser) {
            throw new ConflictException({
              code: 'RIDER_PHONE_ALREADY_REGISTERED',
              message: 'A user account with this mobile number already exists.',
            });
          }
          const createdUser = await this.userRepo.create(
            {
              email: body.email ?? null,
              phoneE164: body.phoneE164,
              fullName: body.fullName,
              passwordHash: await hashPassword(body.password),
              status: AccountStatus.ACTIVE,
              roleCode: RoleCode.RIDER,
            },
            tx,
          );
          userId = createdUser.id;
        }

        const existingRider = await this.riderRepo.findRiderByUserId(userId, tx);
        if (existingRider) {
          throw new ConflictException({
            code: 'RIDER_APPLICATION_EXISTS',
            message: 'A rider profile already exists for this user account.',
          });
        }

        const onboardingStatus = body.submitImmediately
          ? RiderOnboardingStatus.APPLICATION_SUBMITTED
          : RiderOnboardingStatus.APPLICATION_DRAFT;

        const riderCode = `DC-RDR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const created = await this.riderRepo.createRiderProfile(
          {
            userId,
            riderCode,
            fullName: body.fullName,
            phoneE164: body.phoneE164,
            phoneVerified: false,
            email: body.email ?? null,
            addressLine1: body.addressLine1,
            serviceCity: body.serviceCity,
            stateCode: body.stateCode,
            pincode: body.pincode,
            emergencyContactName: body.emergencyContactName,
            emergencyContactPhoneE164: body.emergencyContactPhoneE164,
            vehicleType: body.vehicleType,
            vehicleRegistration: body.vehicleRegistration ?? null,
            drivingLicenceNumberMasked: body.drivingLicenceNumberMasked ?? null,
            onboardingStatus,
            supportedFulfilmentModes: body.supportedFulfilmentModes,
            maxConcurrentJobs: body.maxConcurrentJobs,
            submittedAt: body.submitImmediately ? new Date() : null,
            initialServicePincodes:
              body.servicePincodes.length > 0 ? body.servicePincodes : [body.pincode],
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: userId,
            actorRole: RoleCode.RIDER,
            action: 'RIDER_APPLICATION_CREATED',
            resourceType: 'RiderProfile',
            resourceId: created.id,
            afterJson: {
              riderCode: created.riderCode,
              onboardingStatus: created.onboardingStatus,
              vehicleType: created.vehicleType,
              serviceCity: created.serviceCity,
            },
          },
          tx,
        );

        return { rider: sanitizeRiderForSelf(created) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async requestPhoneVerificationOtp(principal: AuthenticatedPrincipal) {
    const rider = await this.requireRiderForPrincipal(principal);
    if (!rider.phoneE164) {
      throw new BadRequestException({
        code: 'RIDER_PHONE_MISSING',
        message: 'Rider phone number is not configured.',
      });
    }
    const otp = generateNumericOtp(6);
    const salt = `rider-phone-${rider.id}-${crypto.randomBytes(8).toString('hex')}`;
    this.pendingPhoneOtps.set(rider.id, {
      otpHash: hashOtp(otp, salt),
      salt,
      expiresAtMs: Date.now() + 10 * 60 * 1000,
      attempts: 0,
    });
    const smsResult = await this.smsAdapter.sendOtp(
      rider.phoneE164,
      otp,
      'RIDER_PHONE_VERIFICATION',
    );
    return {
      sent: smsResult.delivered,
      messageId: smsResult.messageId,
      isMock: true,
      mockNotice: smsResult.mockNotice,
      ...(this.config.NODE_ENV !== 'production' ? { devMockOtpForLocalTest: otp } : {}),
    };
  }

  async verifyPhoneOtp(principal: AuthenticatedPrincipal, otpCode: string) {
    const rider = await this.requireRiderForPrincipal(principal);
    const pending = this.pendingPhoneOtps.get(rider.id);
    if (!pending) {
      throw new BadRequestException({
        code: 'PHONE_OTP_NOT_REQUESTED',
        message: 'No active phone verification OTP found. Request a new code.',
      });
    }
    if (Date.now() > pending.expiresAtMs) {
      this.pendingPhoneOtps.delete(rider.id);
      throw new BadRequestException({
        code: 'PHONE_OTP_EXPIRED',
        message: 'Phone verification OTP has expired.',
      });
    }
    if (pending.attempts >= 5) {
      this.pendingPhoneOtps.delete(rider.id);
      throw new ForbiddenException({
        code: 'PHONE_OTP_MAX_ATTEMPTS',
        message: 'Maximum phone OTP verification attempts exceeded.',
      });
    }

    pending.attempts += 1;
    if (!verifyOtpConstantTime(otpCode, pending.salt, pending.otpHash)) {
      throw new BadRequestException({
        code: 'INVALID_PHONE_OTP',
        message: 'Invalid verification OTP code.',
      });
    }

    this.pendingPhoneOtps.delete(rider.id);
    const updated = await this.riderRepo.updateRiderProfile(rider.id, { phoneVerified: true });
    await this.audit.record({
      actorId: principal.sub,
      actorRole: RoleCode.RIDER,
      action: 'RIDER_PHONE_VERIFIED',
      resourceType: 'RiderProfile',
      resourceId: rider.id,
      afterJson: { phoneVerified: true },
    });
    return { rider: sanitizeRiderForSelf(updated) };
  }

  async getOwnProfile(principal: AuthenticatedPrincipal) {
    const rider = await this.requireRiderForPrincipal(principal);
    return { rider: sanitizeRiderForSelf(rider) };
  }

  async getApplicationStatus(principal: AuthenticatedPrincipal) {
    const rider = await this.requireRiderForPrincipal(principal);
    const requiredDocTypes = this.getRequiredDocumentsForVehicle(rider.vehicleType);
    const uploadedTypes = new Set(rider.documents.map((d) => d.documentType));
    const missingDocTypes = requiredDocTypes.filter((dt) => !uploadedTypes.has(dt));
    return {
      riderId: rider.id,
      riderCode: rider.riderCode,
      onboardingStatus: rider.onboardingStatus,
      verificationStatus: rider.verificationStatus,
      dutyStatus: rider.dutyStatus,
      phoneVerified: rider.phoneVerified,
      rejectionReason: rider.rejectionReason,
      additionalInfoRequiredNote: rider.additionalInfoRequiredNote,
      requiredDocTypes,
      missingDocTypes,
      readyToGoOnline:
        rider.onboardingStatus === RiderOnboardingStatus.APPROVED && rider.isActive,
    };
  }

  async updateOwnProfile(
    principal: AuthenticatedPrincipal,
    patch: {
      fullName?: string;
      addressLine1?: string;
      emergencyContactName?: string;
      emergencyContactPhoneE164?: string;
      vehicleType?: RiderVehicleType;
      vehicleRegistration?: string;
      drivingLicenceNumberMasked?: string;
      serviceCity?: string;
      servicePincodes?: string[];
    },
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const rider = await this.requireRiderForPrincipal(principal, tx);
      if (rider.onboardingStatus === RiderOnboardingStatus.SUSPENDED) {
        throw new ForbiddenException({
          code: 'RIDER_SUSPENDED',
          message: 'Suspended rider accounts cannot edit profile details.',
        });
      }

      // Field-level protection: verified vehicle registration & driving licence cannot be silently altered after approval
      const isApproved = rider.onboardingStatus === RiderOnboardingStatus.APPROVED;
      if (
        isApproved &&
        (patch.vehicleRegistration !== undefined ||
          patch.drivingLicenceNumberMasked !== undefined ||
          patch.vehicleType !== undefined)
      ) {
        throw new ForbiddenException({
          code: 'VERIFIED_VEHICLE_FIELDS_LOCKED',
          message:
            'Verified vehicle type, registration, and driving licence details require Operations Admin review to change after approval.',
        });
      }

      const updated = await this.riderRepo.updateRiderProfile(
        rider.id,
        {
          ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
          ...(patch.addressLine1 !== undefined ? { addressLine1: patch.addressLine1 } : {}),
          ...(patch.emergencyContactName !== undefined
            ? { emergencyContactName: patch.emergencyContactName }
            : {}),
          ...(patch.emergencyContactPhoneE164 !== undefined
            ? { emergencyContactPhoneE164: patch.emergencyContactPhoneE164 }
            : {}),
          ...(patch.vehicleType !== undefined ? { vehicleType: patch.vehicleType } : {}),
          ...(patch.vehicleRegistration !== undefined
            ? { vehicleRegistration: patch.vehicleRegistration }
            : {}),
          ...(patch.drivingLicenceNumberMasked !== undefined
            ? { drivingLicenceNumberMasked: patch.drivingLicenceNumberMasked }
            : {}),
          ...(patch.serviceCity !== undefined ? { serviceCity: patch.serviceCity } : {}),
        },
        tx,
      );

      if (patch.servicePincodes && patch.servicePincodes.length > 0) {
        await this.riderRepo.upsertServiceArea(
          {
            riderProfileId: rider.id,
            city: updated.serviceCity,
            pincodes: patch.servicePincodes,
            branchIds: [],
            serviceRadiusMeters: 8000,
            isActive: true,
          },
          tx,
        );
      }

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: RoleCode.RIDER,
          action: 'RIDER_PROFILE_UPDATED',
          resourceType: 'RiderProfile',
          resourceId: rider.id,
          afterJson: {
            fullName: updated.fullName,
            serviceCity: updated.serviceCity,
          },
        },
        tx,
      );

      const refreshed = (await this.riderRepo.findRiderById(rider.id, tx)) ?? updated;
      return { rider: sanitizeRiderForSelf(refreshed) };
    });
  }

  async submitRiderDocument(
    principal: AuthenticatedPrincipal,
    input: {
      documentType: RiderDocumentType;
      documentNumberMasked?: string;
      mimeType: string;
      fileSizeBytes: number;
    },
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const rider = await this.requireRiderForPrincipal(principal, tx);
      if (rider.onboardingStatus === RiderOnboardingStatus.SUSPENDED) {
        throw new ForbiddenException({
          code: 'RIDER_SUSPENDED',
          message: 'Suspended riders cannot upload onboarding documents.',
        });
      }

      const prepared = await this.storage.createSignedUploadUrl({
        purpose: 'RIDER_KYC',
        ownerId: rider.id,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
      });

      const doc = await this.riderRepo.addDocument(
        {
          riderProfileId: rider.id,
          documentType: input.documentType,
          documentNumberMasked: input.documentNumberMasked ?? null,
          objectKey: prepared.objectKey,
          mimeType: input.mimeType,
          fileSizeBytes: input.fileSizeBytes,
          uploadedByUserId: principal.sub,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: RoleCode.RIDER,
          action: 'RIDER_DOCUMENT_SUBMITTED',
          resourceType: 'RiderDocument',
          resourceId: doc.id,
          afterJson: {
            riderProfileId: rider.id,
            documentType: doc.documentType,
            storageBucket: doc.storageBucket,
            isPublic: false,
          },
        },
        tx,
      );

      return {
        document: {
          id: doc.id,
          documentType: doc.documentType,
          storageBucket: doc.storageBucket,
          status: doc.status,
          mimeType: doc.mimeType,
          fileSizeBytes: doc.fileSizeBytes,
          createdAt: doc.createdAt,
        },
        uploadSession: prepared,
      };
    });
  }

  async submitApplication(principal: AuthenticatedPrincipal) {
    return this.txManager.runInTransaction(async (tx) => {
      const rider = await this.requireRiderForPrincipal(principal, tx);
      const allowed = ALLOWED_RIDER_ONBOARDING_TRANSITIONS[rider.onboardingStatus];
      if (!allowed?.has(RiderOnboardingStatus.APPLICATION_SUBMITTED)) {
        throw new ConflictException({
          code: 'INVALID_RIDER_ONBOARDING_TRANSITION',
          message: `Cannot submit rider application from status ${rider.onboardingStatus}.`,
        });
      }

      const updated = await this.riderRepo.updateRiderProfile(
        rider.id,
        {
          onboardingStatus: RiderOnboardingStatus.APPLICATION_SUBMITTED,
          verificationStatus: 'UNDER_REVIEW',
          submittedAt: new Date(),
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: RoleCode.RIDER,
          action: 'RIDER_APPLICATION_SUBMITTED',
          resourceType: 'RiderProfile',
          resourceId: rider.id,
          beforeJson: { onboardingStatus: rider.onboardingStatus },
          afterJson: { onboardingStatus: RiderOnboardingStatus.APPLICATION_SUBMITTED },
        },
        tx,
      );

      return { rider: sanitizeRiderForSelf(updated) };
    });
  }

  /* ============================================================================
   * 2. RIDER AVAILABILITY (ONLINE / OFFLINE / PAUSED)
   * ============================================================================ */

  async updateAvailability(
    principal: AuthenticatedPrincipal,
    input: {
      dutyStatus: RiderDutyStatus.OFFLINE | RiderDutyStatus.ONLINE | RiderDutyStatus.PAUSED;
      latitude?: number;
      longitude?: number;
    },
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const rider = await this.requireRiderForPrincipal(principal, tx);

      if (
        rider.onboardingStatus === RiderOnboardingStatus.SUSPENDED ||
        rider.dutyStatus === RiderDutyStatus.SUSPENDED ||
        !rider.isActive
      ) {
        throw new ForbiddenException({
          code: 'RIDER_SUSPENDED',
          message: 'Suspended or inactive riders cannot change availability status.',
        });
      }

      if (
        input.dutyStatus === RiderDutyStatus.ONLINE &&
        rider.onboardingStatus !== RiderOnboardingStatus.APPROVED
      ) {
        throw new ForbiddenException({
          code: 'RIDER_NOT_APPROVED',
          message: `Rider must be APPROVED before going ONLINE (current status: ${rider.onboardingStatus}).`,
        });
      }

      if (input.dutyStatus === RiderDutyStatus.OFFLINE) {
        const activeJobs = await this.dispatchRepo.countActiveJobsForRider(rider.id, tx);
        if (activeJobs > 0) {
          throw new ConflictException({
            code: 'RIDER_HAS_ACTIVE_DELIVERIES',
            message: `Cannot go OFFLINE while ${activeJobs} active delivery job(s) are assigned.`,
          });
        }
      }

      const updated = await this.riderRepo.updateRiderProfile(
        rider.id,
        {
          dutyStatus: input.dutyStatus,
          ...(input.latitude !== undefined ? { lastLatitude: input.latitude } : {}),
          ...(input.longitude !== undefined ? { lastLongitude: input.longitude } : {}),
          ...(input.latitude !== undefined && input.longitude !== undefined
            ? { lastLocationAt: new Date() }
            : {}),
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: RoleCode.RIDER,
          action: 'RIDER_AVAILABILITY_UPDATED',
          resourceType: 'RiderProfile',
          resourceId: rider.id,
          beforeJson: { dutyStatus: rider.dutyStatus },
          afterJson: {
            dutyStatus: updated.dutyStatus,
            locationNotice:
              'Device-reported coordinates are operational metadata only — never verified identity or proof of delivery.',
          },
        },
        tx,
      );

      return { rider: sanitizeRiderForSelf(updated) };
    });
  }

  async listOwnNotifications(principal: AuthenticatedPrincipal) {
    const rider = await this.requireRiderForPrincipal(principal);
    const notifications = await this.riderRepo.listNotifications(rider.id, 50);
    return { notifications };
  }

  /* ============================================================================
   * 3. OPERATIONS ADMIN RIDER GOVERNANCE (RBAC + MFA ENFORCED)
   * ============================================================================ */

  async listRidersAdmin(query: Record<string, unknown>) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'riderCode', 'onboardingStatus'] as const,
      'createdAt',
    );
    const onboardingStatus =
      typeof query.onboardingStatus === 'string' &&
      Object.values(RiderOnboardingStatus).includes(
        query.onboardingStatus as RiderOnboardingStatus,
      )
        ? (query.onboardingStatus as RiderOnboardingStatus)
        : undefined;
    const dutyStatus =
      typeof query.dutyStatus === 'string' &&
      Object.values(RiderDutyStatus).includes(query.dutyStatus as RiderDutyStatus)
        ? (query.dutyStatus as RiderDutyStatus)
        : undefined;
    const serviceCity =
      typeof query.serviceCity === 'string' && query.serviceCity.trim()
        ? query.serviceCity.trim()
        : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;

    return this.riderRepo.listRidersPaginated(
      { onboardingStatus, dutyStatus, serviceCity, search },
      pagination,
    );
  }

  async getRiderDetailAdmin(riderId: string) {
    const rider = await this.riderRepo.findRiderById(riderId);
    if (!rider) {
      throw new NotFoundException({ code: 'RIDER_NOT_FOUND', message: 'Rider profile not found.' });
    }
    const activeJobsCount = await this.dispatchRepo.countActiveJobsForRider(rider.id);
    return { rider, activeJobsCount };
  }

  async getPrivateDocumentReadUrlAdmin(
    admin: AuthenticatedPrincipal,
    riderId: string,
    docId: string,
  ) {
    const doc = await this.riderRepo.findDocumentById(docId);
    if (!doc || doc.riderProfileId !== riderId) {
      throw new NotFoundException({
        code: 'RIDER_DOCUMENT_NOT_FOUND',
        message: 'Rider document not found.',
      });
    }
    const access = await this.storage.createSignedPrivateReadUrl({
      bucket: doc.storageBucket,
      objectKey: doc.objectKey,
      actorId: admin.sub,
    });
    await this.audit.record({
      actorId: admin.sub,
      actorRole: admin.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'RIDER_KYC_DOCUMENT_ACCESSED',
      resourceType: 'RiderDocument',
      resourceId: doc.id,
      afterJson: { riderId, documentType: doc.documentType },
    });
    return { documentId: doc.id, access };
  }

  async adminDecideRider(
    admin: AuthenticatedPrincipal,
    riderId: string,
    decision: 'APPROVE' | 'REJECT' | 'REQUEST_INFO' | 'SUSPEND' | 'REACTIVATE',
    input: { reason?: string; internalNote?: string; maxConcurrentJobs?: number },
  ) {
    if (
      (decision === 'REJECT' || decision === 'REQUEST_INFO' || decision === 'SUSPEND') &&
      (!input.reason || input.reason.trim().length < 5)
    ) {
      throw new BadRequestException({
        code: 'ADMIN_REASON_REQUIRED',
        message: `A clear reason (5+ characters) is required to ${decision.toLowerCase()} a rider.`,
      });
    }

    return this.txManager.runInTransaction(
      async (tx) => {
        const rider = await this.riderRepo.findRiderById(riderId, tx);
        if (!rider) {
          throw new NotFoundException({
            code: 'RIDER_NOT_FOUND',
            message: 'Rider profile not found.',
          });
        }

        const targetStatusMap: Record<typeof decision, RiderOnboardingStatus> = {
          APPROVE: RiderOnboardingStatus.APPROVED,
          REJECT: RiderOnboardingStatus.REJECTED,
          REQUEST_INFO: RiderOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED,
          SUSPEND: RiderOnboardingStatus.SUSPENDED,
          REACTIVATE: RiderOnboardingStatus.APPROVED,
        };
        const targetStatus = targetStatusMap[decision];
        const allowed = ALLOWED_RIDER_ONBOARDING_TRANSITIONS[rider.onboardingStatus];
        if (!allowed?.has(targetStatus)) {
          throw new ConflictException({
            code: 'INVALID_RIDER_ONBOARDING_TRANSITION',
            message: `Cannot transition rider from ${rider.onboardingStatus} to ${targetStatus}.`,
          });
        }

        const now = new Date();
        const updated = await this.riderRepo.updateRiderProfile(
          rider.id,
          {
            onboardingStatus: targetStatus,
            verificationStatus:
              targetStatus === RiderOnboardingStatus.APPROVED
                ? 'APPROVED'
                : targetStatus === RiderOnboardingStatus.REJECTED
                  ? 'REJECTED'
                  : targetStatus === RiderOnboardingStatus.SUSPENDED
                    ? 'SUSPENDED'
                    : 'UNDER_REVIEW',
            ...(decision === 'SUSPEND'
              ? { dutyStatus: RiderDutyStatus.SUSPENDED, isActive: false, suspendedAt: now }
              : {}),
            ...(decision === 'REACTIVATE'
              ? { dutyStatus: RiderDutyStatus.OFFLINE, isActive: true, suspendedAt: null }
              : {}),
            ...(decision === 'APPROVE'
              ? {
                  approvedAt: now,
                  isActive: true,
                  rejectionReason: null,
                  additionalInfoRequiredNote: null,
                  ...(input.maxConcurrentJobs !== undefined
                    ? { maxConcurrentJobs: input.maxConcurrentJobs }
                    : {}),
                }
              : {}),
            ...(decision === 'REJECT' ? { rejectionReason: input.reason ?? null } : {}),
            ...(decision === 'REQUEST_INFO'
              ? { additionalInfoRequiredNote: input.reason ?? null }
              : {}),
            ...(input.internalNote !== undefined ? { internalAdminNotes: input.internalNote } : {}),
          },
          tx,
        );

        await this.riderRepo.createReviewRecord(
          {
            riderProfileId: rider.id,
            fromStatus: rider.onboardingStatus,
            toStatus: targetStatus,
            decision,
            riderVisibleFeedback: input.reason ?? null,
            internalNote: input.internalNote ?? null,
            reviewedByAdminId: admin.sub,
          },
          tx,
        );

        await this.riderRepo.createNotification(
          {
            riderProfileId: rider.id,
            channel: 'account_and_payouts',
            eventType: `RIDER_${decision}`,
            title: `Rider account update: ${targetStatus.replace(/_/g, ' ')}`,
            body: input.reason ?? `Your rider account status is now ${targetStatus}.`,
            referenceId: rider.id,
          },
          tx,
        );

        await this.notificationAdapter.sendPush({
          targetDeviceToken: `mock-device-${rider.id}`,
          channel: 'account_and_payouts',
          title: `Rider account update: ${targetStatus}`,
          body: input.reason ?? `Status updated to ${targetStatus}`,
          eventId: `rider-${decision}-${rider.id}-${now.getTime()}`,
        });

        await this.audit.record(
          {
            actorId: admin.sub,
            actorRole: admin.roles[0] ?? 'OPERATIONS_ADMIN',
            action: `ADMIN_RIDER_${decision}`,
            resourceType: 'RiderProfile',
            resourceId: rider.id,
            beforeJson: {
              onboardingStatus: rider.onboardingStatus,
              dutyStatus: rider.dutyStatus,
            },
            afterJson: {
              onboardingStatus: updated.onboardingStatus,
              dutyStatus: updated.dutyStatus,
              reason: input.reason ?? null,
            },
          },
          tx,
        );

        if (decision === 'SUSPEND' && rider.userId) {
          await this.redisSecurity.revokeUserTokens(rider.userId);
        }

        return { rider: updated };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async configureServiceAreaAdmin(
    admin: AuthenticatedPrincipal,
    riderId: string,
    input: {
      city: string;
      pincodes: string[];
      branchIds: string[];
      serviceRadiusMeters: number;
      isActive: boolean;
    },
  ) {
    const rider = await this.riderRepo.findRiderById(riderId);
    if (!rider) {
      throw new NotFoundException({ code: 'RIDER_NOT_FOUND', message: 'Rider profile not found.' });
    }
    const area = await this.riderRepo.upsertServiceArea({
      riderProfileId: rider.id,
      ...input,
    });
    await this.audit.record({
      actorId: admin.sub,
      actorRole: admin.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'ADMIN_RIDER_SERVICE_AREA_UPDATED',
      resourceType: 'RiderServiceArea',
      resourceId: area.id,
      afterJson: {
        riderId: rider.id,
        city: area.city,
        pincodeCount: area.pincodes.length,
        isActive: area.isActive,
      },
    });
    return { serviceArea: area };
  }

  async requireRiderForPrincipal(
    principal: AuthenticatedPrincipal,
    tx?: unknown,
  ): Promise<PersistedRiderProfile> {
    const rider = await this.riderRepo.findRiderByUserId(principal.sub, tx);
    if (!rider) {
      throw new NotFoundException({
        code: 'RIDER_PROFILE_NOT_FOUND',
        message: 'No rider profile exists for this authenticated user.',
      });
    }
    return rider;
  }

  private getRequiredDocumentsForVehicle(vehicleType: RiderVehicleType): RiderDocumentType[] {
    if (vehicleType === RiderVehicleType.BICYCLE) {
      return [RiderDocumentType.IDENTITY_PROOF, RiderDocumentType.ADDRESS_PROOF];
    }
    return [
      RiderDocumentType.IDENTITY_PROOF,
      RiderDocumentType.DRIVING_LICENCE,
      RiderDocumentType.VEHICLE_REGISTRATION,
    ];
  }
}
