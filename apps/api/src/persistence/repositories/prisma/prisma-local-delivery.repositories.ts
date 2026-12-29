import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  DeliveryFailureReason,
  DeliveryJobStatus,
  DeliveryJobType,
  DeliveryProofMethod,
  FulfilmentMode,
  RiderAssignmentStatus,
  RiderDocumentStatus,
  RiderDocumentType,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { PersistenceTx } from '../interfaces';
import {
  IDeliveryDispatchRepository,
  IRiderManagementRepository,
  PersistedDeliveryAttempt,
  PersistedDeliveryProof,
  PersistedDeliveryStatusHistory,
  PersistedPhase5DeliveryJob,
  PersistedRiderAssignment,
  PersistedRiderDocument,
  PersistedRiderNotification,
  PersistedRiderOnboardingReview,
  PersistedRiderProfile,
  PersistedRiderServiceArea,
} from '../phase5.interfaces';

function toRecordOrNull(val: Prisma.JsonValue | null): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
}

const RIDER_PROFILE_INCLUDE = {
  documents: { orderBy: { createdAt: 'desc' as const } },
  serviceAreas: { orderBy: { createdAt: 'asc' as const } },
  reviews: { orderBy: { createdAt: 'desc' as const } },
} as const;

type PrismaRiderFull = Prisma.RiderProfileGetPayload<{ include: typeof RIDER_PROFILE_INCLUDE }>;

function mapRiderDoc(
  row: Prisma.RiderDocumentGetPayload<Record<string, never>>,
): PersistedRiderDocument {
  return {
    id: row.id,
    riderProfileId: row.riderProfileId,
    documentType: row.documentType as RiderDocumentType,
    documentNumberMasked: row.documentNumberMasked,
    storageBucket: 'dc-private-kyc',
    objectKey: row.objectKey,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    isPublic: false,
    status: row.status as RiderDocumentStatus,
    reviewNote: row.reviewNote,
    uploadedByUserId: row.uploadedByUserId,
    reviewedByAdminId: row.reviewedByAdminId,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapRiderReview(
  row: Prisma.RiderOnboardingReviewGetPayload<Record<string, never>>,
): PersistedRiderOnboardingReview {
  return {
    id: row.id,
    riderProfileId: row.riderProfileId,
    fromStatus: row.fromStatus as RiderOnboardingStatus,
    toStatus: row.toStatus as RiderOnboardingStatus,
    decision: row.decision,
    riderVisibleFeedback: row.riderVisibleFeedback,
    internalNote: row.internalNote,
    reviewedByAdminId: row.reviewedByAdminId,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapServiceArea(
  row: Prisma.RiderServiceAreaGetPayload<Record<string, never>>,
): PersistedRiderServiceArea {
  return {
    id: row.id,
    riderProfileId: row.riderProfileId,
    city: row.city,
    pincodes: [...row.pincodes],
    branchIds: [...row.branchIds],
    serviceRadiusMeters: row.serviceRadiusMeters,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapRiderProfile(row: PrismaRiderFull): PersistedRiderProfile {
  return {
    id: row.id,
    userId: row.userId,
    riderCode: row.riderCode,
    fullName: row.fullName,
    phoneE164: row.phoneE164,
    phoneVerified: row.phoneVerified,
    email: row.email,
    addressLine1: row.addressLine1,
    stateCode: row.stateCode,
    pincode: row.pincode,
    emergencyContactName: row.emergencyContactName,
    emergencyContactPhoneE164: row.emergencyContactPhoneE164,
    vehicleType: row.vehicleType as RiderVehicleType,
    vehicleRegistration: row.vehicleRegistration,
    drivingLicenceNumberMasked: row.drivingLicenceNumberMasked,
    verificationStatus: row.verificationStatus,
    onboardingStatus: row.onboardingStatus as RiderOnboardingStatus,
    dutyStatus: row.dutyStatus as RiderDutyStatus,
    serviceCity: row.serviceCity,
    maxConcurrentJobs: row.maxConcurrentJobs,
    supportedFulfilmentModes: row.supportedFulfilmentModes as FulfilmentMode[],
    rejectionReason: row.rejectionReason,
    additionalInfoRequiredNote: row.additionalInfoRequiredNote,
    internalAdminNotes: row.internalAdminNotes,
    isActive: row.isActive,
    submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    suspendedAt: row.suspendedAt ? row.suspendedAt.toISOString() : null,
    lastLatitude: row.lastLatitude ? Number(row.lastLatitude) : null,
    lastLongitude: row.lastLongitude ? Number(row.lastLongitude) : null,
    lastLocationAt: row.lastLocationAt ? row.lastLocationAt.toISOString() : null,
    documents: row.documents.map(mapRiderDoc),
    serviceAreas: row.serviceAreas.map(mapServiceArea),
    reviews: row.reviews.map(mapRiderReview),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const DELIVERY_JOB_INCLUDE = {
  assignments: { orderBy: { createdAt: 'desc' as const } },
  attempts: { orderBy: { attemptNumber: 'asc' as const } },
  proof: true,
  statusHistory: { orderBy: { createdAt: 'desc' as const } },
} as const;

type PrismaDeliveryJobFull = Prisma.DeliveryJobGetPayload<{
  include: typeof DELIVERY_JOB_INCLUDE;
}>;

function mapAssignment(
  row: Prisma.RiderAssignmentGetPayload<Record<string, never>>,
): PersistedRiderAssignment {
  return {
    id: row.id,
    deliveryJobId: row.deliveryJobId,
    riderProfileId: row.riderProfileId,
    assignmentType: row.assignmentType === 'AUTO' ? 'AUTO' : 'MANUAL',
    status: row.status as RiderAssignmentStatus,
    isActive: row.isActive,
    idempotencyKey: row.idempotencyKey,
    assignedByActorId: row.assignedByActorId,
    selectionReason: row.selectionReason,
    scoringBreakdownJson: toRecordOrNull(row.scoringBreakdownJson),
    rejectionReason: row.rejectionReason,
    offerExpiresAt: row.offerExpiresAt.toISOString(),
    respondedAt: row.respondedAt ? row.respondedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapAttempt(
  row: Prisma.DeliveryAttemptGetPayload<Record<string, never>>,
): PersistedDeliveryAttempt {
  return {
    id: row.id,
    deliveryJobId: row.deliveryJobId,
    riderProfileId: row.riderProfileId,
    attemptNumber: row.attemptNumber,
    outcome: row.outcome === 'DELIVERED' ? 'DELIVERED' : 'FAILED',
    failureReason: (row.failureReason as DeliveryFailureReason | null) ?? null,
    failureNote: row.failureNote,
    reattemptEligible: row.reattemptEligible,
    attemptedAt: row.attemptedAt.toISOString(),
  };
}

function mapProof(
  row: Prisma.DeliveryProofGetPayload<Record<string, never>>,
): PersistedDeliveryProof {
  return {
    id: row.id,
    deliveryJobId: row.deliveryJobId,
    riderProfileId: row.riderProfileId,
    proofMethod: row.proofMethod as DeliveryProofMethod,
    otpVerified: row.otpVerified,
    recipientName: row.recipientName,
    photoStorageBucket: row.photoStorageBucket ? 'dc-private-kyc' : null,
    photoObjectKey: row.photoObjectKey,
    photoMimeType: row.photoMimeType,
    photoFileSizeBytes: row.photoFileSizeBytes,
    deliveryNotes: row.deliveryNotes,
    latitude: row.latitude ? Number(row.latitude) : null,
    longitude: row.longitude ? Number(row.longitude) : null,
    deliveredAt: row.deliveredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function mapStatusHistory(
  row: Prisma.DeliveryStatusHistoryGetPayload<Record<string, never>>,
): PersistedDeliveryStatusHistory {
  return {
    id: row.id,
    deliveryJobId: row.deliveryJobId,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    reason: row.reason,
    actorUserId: row.actorUserId,
    actorRole: row.actorRole,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapDeliveryJobFull(row: PrismaDeliveryJobFull): PersistedPhase5DeliveryJob {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    fulfilmentGroupId: row.fulfilmentGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    branchId: row.branchId,
    idempotencyKey: row.idempotencyKey,
    jobType: row.jobType as DeliveryJobType,
    riderProfileId: row.riderProfileId,
    status: row.status as DeliveryJobStatus,
    priority: row.priority,
    deliveryFeeMinor: row.deliveryFeeMinor,
    codAmountDueMinor: row.codAmountDueMinor,
    otpRequired: row.otpRequired,
    deliveryOtpHash: row.deliveryOtpHash,
    deliveryOtpExpiresAt: row.deliveryOtpExpiresAt ? row.deliveryOtpExpiresAt.toISOString() : null,
    deliveryOtpAttempts: row.deliveryOtpAttempts,
    deliveryOtpVerifiedAt: row.deliveryOtpVerifiedAt ? row.deliveryOtpVerifiedAt.toISOString() : null,
    deliveryOtpConsumed: row.deliveryOtpConsumed,
    failureReason: (row.failureReason as DeliveryFailureReason | null) ?? null,
    failureNote: row.failureNote,
    pickupAddressJson: toRecordOrNull(row.pickupAddressJson),
    dropAddressJson: toRecordOrNull(row.dropAddressJson),
    deliveryInstructions: row.deliveryInstructions,
    packageSummaryJson: toRecordOrNull(row.packageSummaryJson),
    pickupLatitude: row.pickupLatitude ? Number(row.pickupLatitude) : null,
    pickupLongitude: row.pickupLongitude ? Number(row.pickupLongitude) : null,
    dropLatitude: row.dropLatitude ? Number(row.dropLatitude) : null,
    dropLongitude: row.dropLongitude ? Number(row.dropLongitude) : null,
    assignedAt: row.assignedAt ? row.assignedAt.toISOString() : null,
    pickedUpAt: row.pickedUpAt ? row.pickedUpAt.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    returnInitiatedAt: row.returnInitiatedAt ? row.returnInitiatedAt.toISOString() : null,
    returnedToSellerAt: row.returnedToSellerAt ? row.returnedToSellerAt.toISOString() : null,
    version: row.version,
    assignments: row.assignments.map(mapAssignment),
    attempts: row.attempts.map(mapAttempt),
    proof: row.proof ? mapProof(row.proof) : null,
    statusHistory: row.statusHistory.map(mapStatusHistory),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/* ============================================================================
 * 1. PrismaRiderManagementRepository (Repository 19)
 * ============================================================================ */

@Injectable()
export class PrismaRiderManagementRepository implements IRiderManagementRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findRiderById(
    riderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderProfile | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderProfile.findUnique({
      where: { id: riderId },
      include: RIDER_PROFILE_INCLUDE,
    });
    return row ? mapRiderProfile(row) : null;
  }

  async findRiderByUserId(
    userId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderProfile | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderProfile.findUnique({
      where: { userId },
      include: RIDER_PROFILE_INCLUDE,
    });
    return row ? mapRiderProfile(row) : null;
  }

  async createRiderProfile(
    input: Parameters<IRiderManagementRepository['createRiderProfile']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedRiderProfile> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderProfile.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        userId: input.userId,
        riderCode: input.riderCode,
        fullName: input.fullName,
        phoneE164: input.phoneE164,
        phoneVerified: input.phoneVerified ?? false,
        email: input.email,
        addressLine1: input.addressLine1,
        serviceCity: input.serviceCity,
        stateCode: input.stateCode,
        pincode: input.pincode,
        emergencyContactName: input.emergencyContactName,
        emergencyContactPhoneE164: input.emergencyContactPhoneE164,
        vehicleType: input.vehicleType,
        vehicleRegistration: input.vehicleRegistration,
        drivingLicenceNumberMasked: input.drivingLicenceNumberMasked,
        onboardingStatus: input.onboardingStatus,
        verificationStatus:
          input.onboardingStatus === RiderOnboardingStatus.APPLICATION_SUBMITTED
            ? 'UNDER_REVIEW'
            : 'PENDING',
        supportedFulfilmentModes: input.supportedFulfilmentModes,
        maxConcurrentJobs: input.maxConcurrentJobs,
        submittedAt: input.submittedAt,
        ...(input.initialServicePincodes.length > 0
          ? {
              serviceAreas: {
                create: {
                  city: input.serviceCity,
                  pincodes: input.initialServicePincodes,
                  branchIds: [],
                  serviceRadiusMeters: 8000,
                  isActive: true,
                },
              },
            }
          : {}),
      },
      include: RIDER_PROFILE_INCLUDE,
    });
    return mapRiderProfile(row);
  }

  async updateRiderProfile(
    riderId: string,
    patch: Parameters<IRiderManagementRepository['updateRiderProfile']>[1],
    tx?: PersistenceTx,
  ): Promise<PersistedRiderProfile> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderProfile.update({
      where: { id: riderId },
      data: {
        ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
        ...(patch.phoneVerified !== undefined ? { phoneVerified: patch.phoneVerified } : {}),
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
        ...(patch.verificationStatus !== undefined
          ? { verificationStatus: patch.verificationStatus }
          : {}),
        ...(patch.onboardingStatus !== undefined
          ? { onboardingStatus: patch.onboardingStatus }
          : {}),
        ...(patch.dutyStatus !== undefined ? { dutyStatus: patch.dutyStatus } : {}),
        ...(patch.maxConcurrentJobs !== undefined
          ? { maxConcurrentJobs: patch.maxConcurrentJobs }
          : {}),
        ...(patch.supportedFulfilmentModes !== undefined
          ? { supportedFulfilmentModes: patch.supportedFulfilmentModes }
          : {}),
        ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
        ...(patch.additionalInfoRequiredNote !== undefined
          ? { additionalInfoRequiredNote: patch.additionalInfoRequiredNote }
          : {}),
        ...(patch.internalAdminNotes !== undefined
          ? { internalAdminNotes: patch.internalAdminNotes }
          : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
        ...(patch.submittedAt !== undefined ? { submittedAt: patch.submittedAt } : {}),
        ...(patch.approvedAt !== undefined ? { approvedAt: patch.approvedAt } : {}),
        ...(patch.suspendedAt !== undefined ? { suspendedAt: patch.suspendedAt } : {}),
        ...(patch.lastLatitude !== undefined
          ? {
              lastLatitude:
                patch.lastLatitude !== null ? new Prisma.Decimal(patch.lastLatitude) : null,
            }
          : {}),
        ...(patch.lastLongitude !== undefined
          ? {
              lastLongitude:
                patch.lastLongitude !== null ? new Prisma.Decimal(patch.lastLongitude) : null,
            }
          : {}),
        ...(patch.lastLocationAt !== undefined ? { lastLocationAt: patch.lastLocationAt } : {}),
      },
      include: RIDER_PROFILE_INCLUDE,
    });
    return mapRiderProfile(row);
  }

  async listRidersPaginated(
    filter: {
      onboardingStatus?: RiderOnboardingStatus;
      dutyStatus?: RiderDutyStatus;
      serviceCity?: string;
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'riderCode' | 'onboardingStatus'>,
  ): Promise<PaginatedResult<PersistedRiderProfile>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.RiderProfileWhereInput = {
      ...(filter.onboardingStatus ? { onboardingStatus: filter.onboardingStatus } : {}),
      ...(filter.dutyStatus ? { dutyStatus: filter.dutyStatus } : {}),
      ...(filter.serviceCity
        ? { serviceCity: { equals: filter.serviceCity, mode: 'insensitive' } }
        : {}),
      ...(filter.search
        ? {
            OR: [
              { riderCode: { contains: filter.search, mode: 'insensitive' } },
              { fullName: { contains: filter.search, mode: 'insensitive' } },
              { phoneE164: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.riderProfile.findMany({
        where,
        include: RIDER_PROFILE_INCLUDE,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.riderProfile.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapRiderProfile), total, pagination);
  }

  async listApprovedOnlineRiders(
    filter: { serviceCity?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedRiderProfile[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.riderProfile.findMany({
      where: {
        isActive: true,
        onboardingStatus: RiderOnboardingStatus.APPROVED,
        dutyStatus: { in: [RiderDutyStatus.ONLINE, RiderDutyStatus.ONLINE_AVAILABLE] },
        ...(filter.serviceCity
          ? { serviceCity: { equals: filter.serviceCity, mode: 'insensitive' } }
          : {}),
      },
      include: RIDER_PROFILE_INCLUDE,
    });
    return rows.map(mapRiderProfile);
  }

  async addDocument(
    input: Parameters<IRiderManagementRepository['addDocument']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedRiderDocument> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderDocument.create({
      data: {
        riderProfileId: input.riderProfileId,
        documentType: input.documentType,
        documentNumberMasked: input.documentNumberMasked,
        storageBucket: 'dc-private-kyc',
        objectKey: input.objectKey,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        isPublic: false,
        uploadedByUserId: input.uploadedByUserId,
      },
    });
    return mapRiderDoc(row);
  }

  async findDocumentById(
    docId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderDocument | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderDocument.findUnique({ where: { id: docId } });
    return row ? mapRiderDoc(row) : null;
  }

  async createReviewRecord(
    input: Parameters<IRiderManagementRepository['createReviewRecord']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedRiderOnboardingReview> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderOnboardingReview.create({ data: input });
    return mapRiderReview(row);
  }

  async upsertServiceArea(
    input: Parameters<IRiderManagementRepository['upsertServiceArea']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedRiderServiceArea> {
    const db = this.prisma.resolveClient(tx);
    const existing = await db.riderServiceArea.findFirst({
      where: {
        riderProfileId: input.riderProfileId,
        city: { equals: input.city, mode: 'insensitive' },
      },
    });
    const row = existing
      ? await db.riderServiceArea.update({
          where: { id: existing.id },
          data: {
            pincodes: input.pincodes,
            branchIds: input.branchIds,
            serviceRadiusMeters: input.serviceRadiusMeters,
            isActive: input.isActive,
          },
        })
      : await db.riderServiceArea.create({
          data: {
            riderProfileId: input.riderProfileId,
            city: input.city,
            pincodes: input.pincodes,
            branchIds: input.branchIds,
            serviceRadiusMeters: input.serviceRadiusMeters,
            isActive: input.isActive,
          },
        });
    return mapServiceArea(row);
  }

  async createNotification(
    input: Parameters<IRiderManagementRepository['createNotification']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedRiderNotification> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderNotification.create({
      data: {
        riderProfileId: input.riderProfileId,
        channel: input.channel,
        eventType: input.eventType,
        title: input.title,
        body: input.body,
        referenceId: input.referenceId ?? null,
        isMockPush: true,
      },
    });
    return {
      id: row.id,
      riderProfileId: row.riderProfileId,
      channel: row.channel,
      eventType: row.eventType,
      title: row.title,
      body: row.body,
      referenceId: row.referenceId,
      isRead: row.isRead,
      isMockPush: row.isMockPush,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listNotifications(
    riderProfileId: string,
    limit = 50,
  ): Promise<PersistedRiderNotification[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.riderNotification.findMany({
      where: { riderProfileId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((row) => ({
      id: row.id,
      riderProfileId: row.riderProfileId,
      channel: row.channel,
      eventType: row.eventType,
      title: row.title,
      body: row.body,
      referenceId: row.referenceId,
      isRead: row.isRead,
      isMockPush: row.isMockPush,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

/* ============================================================================
 * 2. PrismaDeliveryDispatchRepository (Repository 20)
 * ============================================================================ */

@Injectable()
export class PrismaDeliveryDispatchRepository implements IDeliveryDispatchRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findJobById(
    jobId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryJob.findUnique({
      where: { id: jobId },
      include: DELIVERY_JOB_INCLUDE,
    });
    return row ? mapDeliveryJobFull(row) : null;
  }

  async findJobByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryJob.findUnique({
      where: { idempotencyKey },
      include: DELIVERY_JOB_INCLUDE,
    });
    return row ? mapDeliveryJobFull(row) : null;
  }

  async findJobByFulfilmentGroupId(
    fulfilmentGroupId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryJob.findFirst({
      where: { fulfilmentGroupId },
      include: DELIVERY_JOB_INCLUDE,
    });
    return row ? mapDeliveryJobFull(row) : null;
  }

  async createDeliveryJob(
    input: Parameters<IDeliveryDispatchRepository['createDeliveryJob']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryJob.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        orderGroupId: input.orderGroupId,
        fulfilmentGroupId: input.fulfilmentGroupId,
        sellerOrderId: input.sellerOrderId,
        sellerId: input.sellerId,
        branchId: input.branchId,
        idempotencyKey: input.idempotencyKey,
        jobType: input.jobType,
        status: input.status,
        priority: input.priority,
        deliveryFeeMinor: input.deliveryFeeMinor,
        codAmountDueMinor: input.codAmountDueMinor,
        otpRequired: input.otpRequired,
        pickupAddressJson: input.pickupAddressJson as Prisma.InputJsonValue,
        dropAddressJson: input.dropAddressJson as Prisma.InputJsonValue,
        deliveryInstructions: input.deliveryInstructions,
        packageSummaryJson: input.packageSummaryJson as Prisma.InputJsonValue,
        pickupLatitude:
          input.pickupLatitude !== null ? new Prisma.Decimal(input.pickupLatitude) : null,
        pickupLongitude:
          input.pickupLongitude !== null ? new Prisma.Decimal(input.pickupLongitude) : null,
        dropLatitude: input.dropLatitude !== null ? new Prisma.Decimal(input.dropLatitude) : null,
        dropLongitude:
          input.dropLongitude !== null ? new Prisma.Decimal(input.dropLongitude) : null,
      },
      include: DELIVERY_JOB_INCLUDE,
    });
    return mapDeliveryJobFull(row);
  }

  async updateDeliveryJobOptimistic(
    jobId: string,
    expectedVersion: number,
    patch: Parameters<IDeliveryDispatchRepository['updateDeliveryJobOptimistic']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob | null> {
    const db = this.prisma.resolveClient(tx);
    const res = await db.deliveryJob.updateMany({
      where: { id: jobId, version: expectedVersion },
      data: {
        ...(patch.riderProfileId !== undefined ? { riderProfileId: patch.riderProfileId } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.deliveryOtpHash !== undefined ? { deliveryOtpHash: patch.deliveryOtpHash } : {}),
        ...(patch.deliveryOtpExpiresAt !== undefined
          ? { deliveryOtpExpiresAt: patch.deliveryOtpExpiresAt }
          : {}),
        ...(patch.deliveryOtpAttempts !== undefined
          ? { deliveryOtpAttempts: patch.deliveryOtpAttempts }
          : {}),
        ...(patch.deliveryOtpVerifiedAt !== undefined
          ? { deliveryOtpVerifiedAt: patch.deliveryOtpVerifiedAt }
          : {}),
        ...(patch.deliveryOtpConsumed !== undefined
          ? { deliveryOtpConsumed: patch.deliveryOtpConsumed }
          : {}),
        ...(patch.failureReason !== undefined ? { failureReason: patch.failureReason } : {}),
        ...(patch.failureNote !== undefined ? { failureNote: patch.failureNote } : {}),
        ...(patch.assignedAt !== undefined ? { assignedAt: patch.assignedAt } : {}),
        ...(patch.pickedUpAt !== undefined ? { pickedUpAt: patch.pickedUpAt } : {}),
        ...(patch.deliveredAt !== undefined ? { deliveredAt: patch.deliveredAt } : {}),
        ...(patch.returnInitiatedAt !== undefined
          ? { returnInitiatedAt: patch.returnInitiatedAt }
          : {}),
        ...(patch.returnedToSellerAt !== undefined
          ? { returnedToSellerAt: patch.returnedToSellerAt }
          : {}),
        version: { increment: 1 },
      },
    });
    if (res.count === 0) return null;
    return this.findJobById(jobId, tx);
  }

  async listJobsPaginated(
    filter: Parameters<IDeliveryDispatchRepository['listJobsPaginated']>[0],
    pagination: PaginationParams<'createdAt' | 'priority' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase5DeliveryJob>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.DeliveryJobWhereInput = {
      ...(filter.statuses ? { status: { in: filter.statuses } } : {}),
      ...(filter.riderProfileId ? { riderProfileId: filter.riderProfileId } : {}),
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.branchId
        ? { branchId: filter.branchId }
        : filter.allowedBranchIds
          ? { branchId: { in: filter.allowedBranchIds } }
          : {}),
      ...(filter.unassignedOnly
        ? {
            riderProfileId: null,
            status: {
              in: [
                DeliveryJobStatus.PENDING_ASSIGNMENT,
                DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
                DeliveryJobStatus.CREATED,
              ],
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.deliveryJob.findMany({
        where,
        include: DELIVERY_JOB_INCLUDE,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.deliveryJob.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapDeliveryJobFull), total, pagination);
  }

  async countActiveJobsForRider(riderProfileId: string, tx?: PersistenceTx): Promise<number> {
    const db = this.prisma.resolveClient(tx);
    return db.deliveryJob.count({
      where: {
        riderProfileId,
        status: {
          in: [
            DeliveryJobStatus.OFFERED,
            DeliveryJobStatus.ASSIGNED,
            DeliveryJobStatus.ACCEPTED,
            DeliveryJobStatus.ARRIVED_AT_PICKUP,
            DeliveryJobStatus.PICKUP_CONFIRMED,
            DeliveryJobStatus.PICKED_UP,
            DeliveryJobStatus.IN_TRANSIT,
            DeliveryJobStatus.ARRIVED_AT_CUSTOMER,
            DeliveryJobStatus.ARRIVED_AT_DROP,
            DeliveryJobStatus.RETURN_IN_PROGRESS,
          ],
        },
      },
    });
  }

  async findActiveAssignmentForJob(
    deliveryJobId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderAssignment.findFirst({
      where: { deliveryJobId, isActive: true },
    });
    return row ? mapAssignment(row) : null;
  }

  async findAssignmentByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderAssignment.findUnique({ where: { idempotencyKey } });
    return row ? mapAssignment(row) : null;
  }

  async createAssignment(
    input: Parameters<IDeliveryDispatchRepository['createAssignment']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderAssignment.create({
      data: {
        deliveryJobId: input.deliveryJobId,
        riderProfileId: input.riderProfileId,
        assignmentType: input.assignmentType,
        status: input.status,
        isActive: input.isActive,
        idempotencyKey: input.idempotencyKey,
        assignedByActorId: input.assignedByActorId,
        selectionReason: input.selectionReason,
        scoringBreakdownJson: (input.scoringBreakdownJson ?? undefined) as
          | Prisma.InputJsonValue
          | undefined,
        offerExpiresAt: input.offerExpiresAt,
      },
    });
    return mapAssignment(row);
  }

  async updateAssignment(
    assignmentId: string,
    patch: Parameters<IDeliveryDispatchRepository['updateAssignment']>[1],
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.riderAssignment.update({
      where: { id: assignmentId },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
        ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
        ...(patch.respondedAt !== undefined ? { respondedAt: patch.respondedAt } : {}),
      },
    });
    return mapAssignment(row);
  }

  async listExpiredOfferedAssignments(
    now: Date,
    limit = 100,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.riderAssignment.findMany({
      where: {
        isActive: true,
        status: RiderAssignmentStatus.OFFERED,
        offerExpiresAt: { lte: now },
      },
      orderBy: { offerExpiresAt: 'asc' },
      take: limit,
    });
    return rows.map(mapAssignment);
  }

  async createAttempt(
    input: Parameters<IDeliveryDispatchRepository['createAttempt']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryAttempt> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryAttempt.create({ data: input });
    return mapAttempt(row);
  }

  async createProof(
    input: Parameters<IDeliveryDispatchRepository['createProof']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryProof> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryProof.create({
      data: {
        deliveryJobId: input.deliveryJobId,
        riderProfileId: input.riderProfileId,
        proofMethod: input.proofMethod,
        otpVerified: input.otpVerified,
        recipientName: input.recipientName,
        photoStorageBucket: input.photoStorageBucket,
        photoObjectKey: input.photoObjectKey,
        photoMimeType: input.photoMimeType,
        photoFileSizeBytes: input.photoFileSizeBytes,
        deliveryNotes: input.deliveryNotes,
        latitude: input.latitude !== null ? new Prisma.Decimal(input.latitude) : null,
        longitude: input.longitude !== null ? new Prisma.Decimal(input.longitude) : null,
        deliveredAt: input.deliveredAt,
      },
    });
    return mapProof(row);
  }

  async findProofByJobId(
    deliveryJobId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryProof | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryProof.findUnique({ where: { deliveryJobId } });
    return row ? mapProof(row) : null;
  }

  async appendStatusHistory(
    input: Parameters<IDeliveryDispatchRepository['appendStatusHistory']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryStatusHistory> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryStatusHistory.create({ data: input });
    return mapStatusHistory(row);
  }
}
