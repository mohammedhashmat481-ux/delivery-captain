/**
 * CONTROLLED TEST-ONLY PHASE 5 IN-MEMORY REPOSITORY ADAPTERS
 *
 * STRICT SEPARATION RULE:
 * - NEVER imported by production AppModule or PrismaModule.
 * - Used strictly by isolated unit tests and explicit NestJS Test `.overrideProvider(...)` suites.
 */
import crypto from 'crypto';
import {
  DeliveryJobStatus,
  FulfilmentMode,
  RiderAssignmentStatus,
  RiderDocumentStatus,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../common/pagination';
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
} from '../repositories/phase5.interfaces';
import { InMemoryCheckoutOrderRepository } from './phase4-in-memory-repositories';

const ACTIVE_JOB_STATUSES = new Set<DeliveryJobStatus>([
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
]);

export class InMemoryRiderManagementRepository implements IRiderManagementRepository {
  private readonly riders = new Map<string, PersistedRiderProfile>();
  private readonly documents = new Map<string, PersistedRiderDocument>();
  private readonly notifications = new Map<string, PersistedRiderNotification[]>();

  constructor() {
    const now = new Date().toISOString();
    // Seed synthetic approved rider for usr-rider-1 (from InMemoryUserRepository)
    const rider1: PersistedRiderProfile = {
      id: 'rider-profile-1',
      userId: 'usr-rider-1',
      riderCode: 'DC-RDR-001',
      fullName: 'Synthetic Rider One',
      phoneE164: '+919000000020',
      phoneVerified: true,
      email: null,
      addressLine1: '10 Station Road, Ballari',
      stateCode: 'KA',
      pincode: '583101',
      emergencyContactName: 'Emergency One',
      emergencyContactPhoneE164: '+919000000090',
      vehicleType: RiderVehicleType.MOTORCYCLE,
      vehicleRegistration: 'KA34AB1234',
      drivingLicenceNumberMasked: 'KA34****5678',
      verificationStatus: 'APPROVED',
      onboardingStatus: RiderOnboardingStatus.APPROVED,
      dutyStatus: RiderDutyStatus.OFFLINE,
      serviceCity: 'Ballari',
      maxConcurrentJobs: 2,
      supportedFulfilmentModes: [
        FulfilmentMode.INSTANT_DELIVERY,
        FulfilmentMode.LOCAL_STORE_DELIVERY,
      ],
      rejectionReason: null,
      additionalInfoRequiredNote: null,
      internalAdminNotes: 'CONFIDENTIAL_RIDER_ADMIN_NOTE',
      isActive: true,
      submittedAt: now,
      approvedAt: now,
      suspendedAt: null,
      lastLatitude: 15.1394,
      lastLongitude: 76.9214,
      lastLocationAt: now,
      documents: [],
      serviceAreas: [
        {
          id: 'area-r1-ballari',
          riderProfileId: 'rider-profile-1',
          city: 'Ballari',
          pincodes: ['583101', '583102'],
          branchIds: [],
          serviceRadiusMeters: 8000,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ],
      reviews: [],
      createdAt: now,
      updatedAt: now,
    };
    this.riders.set(rider1.id, rider1);
  }

  private clone(r: PersistedRiderProfile): PersistedRiderProfile {
    return {
      ...r,
      supportedFulfilmentModes: [...r.supportedFulfilmentModes],
      documents: r.documents.map((d) => ({ ...d })),
      serviceAreas: r.serviceAreas.map((a) => ({
        ...a,
        pincodes: [...a.pincodes],
        branchIds: [...a.branchIds],
      })),
      reviews: r.reviews.map((rev) => ({ ...rev })),
    };
  }

  async findRiderById(riderId: string): Promise<PersistedRiderProfile | null> {
    const r = this.riders.get(riderId);
    return r ? this.clone(r) : null;
  }

  async findRiderByUserId(userId: string): Promise<PersistedRiderProfile | null> {
    for (const r of this.riders.values()) {
      if (r.userId === userId) return this.clone(r);
    }
    return null;
  }

  async createRiderProfile(
    input: Parameters<IRiderManagementRepository['createRiderProfile']>[0],
  ): Promise<PersistedRiderProfile> {
    const now = new Date().toISOString();
    const id = input.id ?? crypto.randomUUID();
    const areas: PersistedRiderServiceArea[] =
      input.initialServicePincodes.length > 0
        ? [
            {
              id: crypto.randomUUID(),
              riderProfileId: id,
              city: input.serviceCity,
              pincodes: [...input.initialServicePincodes],
              branchIds: [],
              serviceRadiusMeters: 8000,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            },
          ]
        : [];
    const rec: PersistedRiderProfile = {
      id,
      userId: input.userId,
      riderCode: input.riderCode,
      fullName: input.fullName,
      phoneE164: input.phoneE164,
      phoneVerified: input.phoneVerified ?? false,
      email: input.email,
      addressLine1: input.addressLine1,
      stateCode: input.stateCode,
      pincode: input.pincode,
      emergencyContactName: input.emergencyContactName,
      emergencyContactPhoneE164: input.emergencyContactPhoneE164,
      vehicleType: input.vehicleType,
      vehicleRegistration: input.vehicleRegistration,
      drivingLicenceNumberMasked: input.drivingLicenceNumberMasked,
      verificationStatus:
        input.onboardingStatus === RiderOnboardingStatus.APPLICATION_SUBMITTED
          ? 'UNDER_REVIEW'
          : 'PENDING',
      onboardingStatus: input.onboardingStatus,
      dutyStatus: RiderDutyStatus.OFFLINE,
      serviceCity: input.serviceCity,
      maxConcurrentJobs: input.maxConcurrentJobs,
      supportedFulfilmentModes: [...input.supportedFulfilmentModes],
      rejectionReason: null,
      additionalInfoRequiredNote: null,
      internalAdminNotes: null,
      isActive: true,
      submittedAt: input.submittedAt?.toISOString() ?? null,
      approvedAt: null,
      suspendedAt: null,
      lastLatitude: null,
      lastLongitude: null,
      lastLocationAt: null,
      documents: [],
      serviceAreas: areas,
      reviews: [],
      createdAt: now,
      updatedAt: now,
    };
    this.riders.set(id, rec);
    return this.clone(rec);
  }

  async updateRiderProfile(
    riderId: string,
    patch: Parameters<IRiderManagementRepository['updateRiderProfile']>[1],
  ): Promise<PersistedRiderProfile> {
    const existing = this.riders.get(riderId)!;
    const updated: PersistedRiderProfile = {
      ...existing,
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
      ...(patch.onboardingStatus !== undefined ? { onboardingStatus: patch.onboardingStatus } : {}),
      ...(patch.dutyStatus !== undefined ? { dutyStatus: patch.dutyStatus } : {}),
      ...(patch.maxConcurrentJobs !== undefined ? { maxConcurrentJobs: patch.maxConcurrentJobs } : {}),
      ...(patch.supportedFulfilmentModes !== undefined
        ? { supportedFulfilmentModes: [...patch.supportedFulfilmentModes] }
        : {}),
      ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
      ...(patch.additionalInfoRequiredNote !== undefined
        ? { additionalInfoRequiredNote: patch.additionalInfoRequiredNote }
        : {}),
      ...(patch.internalAdminNotes !== undefined
        ? { internalAdminNotes: patch.internalAdminNotes }
        : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
      ...(patch.submittedAt !== undefined
        ? { submittedAt: patch.submittedAt?.toISOString() ?? null }
        : {}),
      ...(patch.approvedAt !== undefined
        ? { approvedAt: patch.approvedAt?.toISOString() ?? null }
        : {}),
      ...(patch.suspendedAt !== undefined
        ? { suspendedAt: patch.suspendedAt?.toISOString() ?? null }
        : {}),
      ...(patch.lastLatitude !== undefined ? { lastLatitude: patch.lastLatitude } : {}),
      ...(patch.lastLongitude !== undefined ? { lastLongitude: patch.lastLongitude } : {}),
      ...(patch.lastLocationAt !== undefined
        ? { lastLocationAt: patch.lastLocationAt?.toISOString() ?? null }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.riders.set(riderId, updated);
    return this.clone(updated);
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
    const items = Array.from(this.riders.values())
      .filter((r) => !filter.onboardingStatus || r.onboardingStatus === filter.onboardingStatus)
      .filter((r) => !filter.dutyStatus || r.dutyStatus === filter.dutyStatus)
      .filter(
        (r) =>
          !filter.serviceCity ||
          r.serviceCity.toLowerCase() === filter.serviceCity.toLowerCase(),
      )
      .filter((r) => {
        if (!filter.search) return true;
        const q = filter.search.toLowerCase();
        return (
          r.riderCode.toLowerCase().includes(q) ||
          (r.fullName?.toLowerCase().includes(q) ?? false) ||
          (r.phoneE164?.toLowerCase().includes(q) ?? false)
        );
      })
      .map((r) => this.clone(r));

    items.sort((a, b) => {
      const cmp = String(a[pagination.sortBy]).localeCompare(String(b[pagination.sortBy]));
      return pagination.sortOrder === 'asc' ? cmp : -cmp;
    });
    return buildPaginatedResult(
      items.slice(pagination.skip, pagination.skip + pagination.limit),
      items.length,
      pagination,
    );
  }

  async listApprovedOnlineRiders(filter: {
    serviceCity?: string;
  }): Promise<PersistedRiderProfile[]> {
    return Array.from(this.riders.values())
      .filter(
        (r) =>
          r.isActive &&
          r.onboardingStatus === RiderOnboardingStatus.APPROVED &&
          (r.dutyStatus === RiderDutyStatus.ONLINE ||
            r.dutyStatus === RiderDutyStatus.ONLINE_AVAILABLE),
      )
      .filter(
        (r) =>
          !filter.serviceCity ||
          r.serviceCity.toLowerCase() === filter.serviceCity.toLowerCase(),
      )
      .map((r) => this.clone(r));
  }

  async addDocument(
    input: Parameters<IRiderManagementRepository['addDocument']>[0],
  ): Promise<PersistedRiderDocument> {
    const now = new Date().toISOString();
    const doc: PersistedRiderDocument = {
      id: crypto.randomUUID(),
      riderProfileId: input.riderProfileId,
      documentType: input.documentType,
      documentNumberMasked: input.documentNumberMasked,
      storageBucket: 'dc-private-kyc',
      objectKey: input.objectKey,
      mimeType: input.mimeType,
      fileSizeBytes: input.fileSizeBytes,
      isPublic: false,
      status: RiderDocumentStatus.SUBMITTED,
      reviewNote: null,
      uploadedByUserId: input.uploadedByUserId,
      reviewedByAdminId: null,
      reviewedAt: null,
      createdAt: now,
    };
    this.documents.set(doc.id, doc);
    const rider = this.riders.get(input.riderProfileId);
    if (rider) rider.documents.push(doc);
    return { ...doc };
  }

  async findDocumentById(docId: string): Promise<PersistedRiderDocument | null> {
    const d = this.documents.get(docId);
    return d ? { ...d } : null;
  }

  async createReviewRecord(
    input: Parameters<IRiderManagementRepository['createReviewRecord']>[0],
  ): Promise<PersistedRiderOnboardingReview> {
    const rev: PersistedRiderOnboardingReview = {
      id: crypto.randomUUID(),
      riderProfileId: input.riderProfileId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      decision: input.decision,
      riderVisibleFeedback: input.riderVisibleFeedback,
      internalNote: input.internalNote,
      reviewedByAdminId: input.reviewedByAdminId,
      createdAt: new Date().toISOString(),
    };
    const rider = this.riders.get(input.riderProfileId);
    if (rider) rider.reviews.unshift(rev);
    return { ...rev };
  }

  async upsertServiceArea(
    input: Parameters<IRiderManagementRepository['upsertServiceArea']>[0],
  ): Promise<PersistedRiderServiceArea> {
    const now = new Date().toISOString();
    const rider = this.riders.get(input.riderProfileId)!;
    const existing = rider.serviceAreas.find(
      (a) => a.city.toLowerCase() === input.city.toLowerCase(),
    );
    if (existing) {
      existing.pincodes = [...input.pincodes];
      existing.branchIds = [...input.branchIds];
      existing.serviceRadiusMeters = input.serviceRadiusMeters;
      existing.isActive = input.isActive;
      existing.updatedAt = now;
      return { ...existing };
    }
    const created: PersistedRiderServiceArea = {
      id: crypto.randomUUID(),
      riderProfileId: input.riderProfileId,
      city: input.city,
      pincodes: [...input.pincodes],
      branchIds: [...input.branchIds],
      serviceRadiusMeters: input.serviceRadiusMeters,
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    };
    rider.serviceAreas.push(created);
    return { ...created };
  }

  async createNotification(
    input: Parameters<IRiderManagementRepository['createNotification']>[0],
  ): Promise<PersistedRiderNotification> {
    const n: PersistedRiderNotification = {
      id: crypto.randomUUID(),
      riderProfileId: input.riderProfileId,
      channel: input.channel,
      eventType: input.eventType,
      title: input.title,
      body: input.body,
      referenceId: input.referenceId ?? null,
      isRead: false,
      isMockPush: true,
      createdAt: new Date().toISOString(),
    };
    const arr = this.notifications.get(input.riderProfileId) ?? [];
    arr.unshift(n);
    this.notifications.set(input.riderProfileId, arr);
    return { ...n };
  }

  async listNotifications(riderProfileId: string, limit = 50): Promise<PersistedRiderNotification[]> {
    return (this.notifications.get(riderProfileId) ?? []).slice(0, limit).map((n) => ({ ...n }));
  }
}

export class InMemoryDeliveryDispatchRepository implements IDeliveryDispatchRepository {
  private readonly jobs = new Map<string, PersistedPhase5DeliveryJob>();
  private readonly assignments = new Map<string, PersistedRiderAssignment>();
  private readonly attempts = new Map<string, PersistedDeliveryAttempt[]>();
  private readonly proofs = new Map<string, PersistedDeliveryProof>();
  private readonly histories = new Map<string, PersistedDeliveryStatusHistory[]>();

  constructor(private readonly checkoutOrderRepo?: InMemoryCheckoutOrderRepository) {}

  private hydrateJob(job: PersistedPhase5DeliveryJob): PersistedPhase5DeliveryJob {
    const jobAssignments = Array.from(this.assignments.values())
      .filter((a) => a.deliveryJobId === job.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({ ...a }));
    const jobAttempts = (this.attempts.get(job.id) ?? []).map((at) => ({ ...at }));
    const proof = this.proofs.get(job.id);
    const history = (this.histories.get(job.id) ?? []).map((h) => ({ ...h }));
    return {
      ...job,
      assignments: jobAssignments,
      attempts: jobAttempts,
      proof: proof ? { ...proof } : null,
      statusHistory: history,
    };
  }

  /**
   * Synchronizes any DeliveryJob created via Phase 4 InMemoryCheckoutOrderRepository
   * so Phase 4 checkout -> Phase 5 dispatch flows share state seamlessly in hermetic tests.
   */
  private async syncFromCheckoutRepoIfNeeded(): Promise<void> {
    if (!this.checkoutOrderRepo) return;
    const all = await this.checkoutOrderRepo.listAdminOrderGroupsPaginated(
      {},
      { page: 1, limit: 200, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
    );
    for (const og of all.items) {
      for (const so of og.sellerOrders) {
        for (const dj of so.deliveryJobs) {
          if (!this.jobs.has(dj.id)) {
            this.jobs.set(dj.id, {
              id: dj.id,
              orderGroupId: dj.orderGroupId,
              fulfilmentGroupId: dj.fulfilmentGroupId,
              sellerOrderId: dj.sellerOrderId,
              sellerId: dj.sellerId,
              branchId: dj.branchId,
              idempotencyKey: `fg-job-${dj.fulfilmentGroupId}`,
              jobType: dj.jobType,
              riderProfileId: dj.riderProfileId,
              status: dj.status as DeliveryJobStatus,
              priority: 1,
              deliveryFeeMinor: dj.deliveryFeeMinor,
              codAmountDueMinor: dj.codAmountDueMinor,
              otpRequired: true,
              deliveryOtpHash: null,
              deliveryOtpExpiresAt: null,
              deliveryOtpAttempts: 0,
              deliveryOtpVerifiedAt: null,
              deliveryOtpConsumed: false,
              failureReason: null,
              failureNote: null,
              pickupAddressJson: dj.pickupAddressJson,
              dropAddressJson: dj.dropAddressJson,
              deliveryInstructions: dj.deliveryInstructions,
              packageSummaryJson: dj.packageSummaryJson,
              pickupLatitude: 15.1394,
              pickupLongitude: 76.9214,
              dropLatitude: 15.145,
              dropLongitude: 76.928,
              assignedAt: null,
              pickedUpAt: null,
              deliveredAt: null,
              returnInitiatedAt: null,
              returnedToSellerAt: null,
              version: dj.version,
              assignments: [],
              attempts: [],
              proof: null,
              statusHistory: [],
              createdAt: dj.createdAt,
              updatedAt: dj.updatedAt,
            });
          } else {
            // Reflect external cancellation from Phase 4 cancel flows
            const current = this.jobs.get(dj.id)!;
            if (dj.status === 'CANCELLED' && current.status !== DeliveryJobStatus.CANCELLED) {
              current.status = DeliveryJobStatus.CANCELLED;
            }
          }
        }
      }
    }
  }

  async findJobById(jobId: string): Promise<PersistedPhase5DeliveryJob | null> {
    await this.syncFromCheckoutRepoIfNeeded();
    const job = this.jobs.get(jobId);
    return job ? this.hydrateJob(job) : null;
  }

  async findJobByIdempotencyKey(idempotencyKey: string): Promise<PersistedPhase5DeliveryJob | null> {
    await this.syncFromCheckoutRepoIfNeeded();
    for (const j of this.jobs.values()) {
      if (j.idempotencyKey === idempotencyKey) return this.hydrateJob(j);
    }
    return null;
  }

  async findJobByFulfilmentGroupId(
    fulfilmentGroupId: string,
  ): Promise<PersistedPhase5DeliveryJob | null> {
    await this.syncFromCheckoutRepoIfNeeded();
    for (const j of this.jobs.values()) {
      if (j.fulfilmentGroupId === fulfilmentGroupId) return this.hydrateJob(j);
    }
    return null;
  }

  async createDeliveryJob(
    input: Parameters<IDeliveryDispatchRepository['createDeliveryJob']>[0],
  ): Promise<PersistedPhase5DeliveryJob> {
    for (const j of this.jobs.values()) {
      if (j.idempotencyKey === input.idempotencyKey) {
        throw new Error(`Unique constraint violation on idempotency_key: ${input.idempotencyKey}`);
      }
    }
    const now = new Date().toISOString();
    const id = input.id ?? crypto.randomUUID();
    const job: PersistedPhase5DeliveryJob = {
      id,
      orderGroupId: input.orderGroupId,
      fulfilmentGroupId: input.fulfilmentGroupId,
      sellerOrderId: input.sellerOrderId,
      sellerId: input.sellerId,
      branchId: input.branchId,
      idempotencyKey: input.idempotencyKey,
      jobType: input.jobType,
      riderProfileId: null,
      status: input.status,
      priority: input.priority,
      deliveryFeeMinor: input.deliveryFeeMinor,
      codAmountDueMinor: input.codAmountDueMinor,
      otpRequired: input.otpRequired,
      deliveryOtpHash: null,
      deliveryOtpExpiresAt: null,
      deliveryOtpAttempts: 0,
      deliveryOtpVerifiedAt: null,
      deliveryOtpConsumed: false,
      failureReason: null,
      failureNote: null,
      pickupAddressJson: input.pickupAddressJson,
      dropAddressJson: input.dropAddressJson,
      deliveryInstructions: input.deliveryInstructions,
      packageSummaryJson: input.packageSummaryJson,
      pickupLatitude: input.pickupLatitude,
      pickupLongitude: input.pickupLongitude,
      dropLatitude: input.dropLatitude,
      dropLongitude: input.dropLongitude,
      assignedAt: null,
      pickedUpAt: null,
      deliveredAt: null,
      returnInitiatedAt: null,
      returnedToSellerAt: null,
      version: 1,
      assignments: [],
      attempts: [],
      proof: null,
      statusHistory: [],
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(id, job);
    return this.hydrateJob(job);
  }

  async updateDeliveryJobOptimistic(
    jobId: string,
    expectedVersion: number,
    patch: Parameters<IDeliveryDispatchRepository['updateDeliveryJobOptimistic']>[2],
  ): Promise<PersistedPhase5DeliveryJob | null> {
    await this.syncFromCheckoutRepoIfNeeded();
    const existing = this.jobs.get(jobId);
    if (!existing || existing.version !== expectedVersion) {
      return null;
    }
    const updated: PersistedPhase5DeliveryJob = {
      ...existing,
      ...(patch.riderProfileId !== undefined ? { riderProfileId: patch.riderProfileId } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.deliveryOtpHash !== undefined ? { deliveryOtpHash: patch.deliveryOtpHash } : {}),
      ...(patch.deliveryOtpExpiresAt !== undefined
        ? { deliveryOtpExpiresAt: patch.deliveryOtpExpiresAt?.toISOString() ?? null }
        : {}),
      ...(patch.deliveryOtpAttempts !== undefined
        ? { deliveryOtpAttempts: patch.deliveryOtpAttempts }
        : {}),
      ...(patch.deliveryOtpVerifiedAt !== undefined
        ? { deliveryOtpVerifiedAt: patch.deliveryOtpVerifiedAt?.toISOString() ?? null }
        : {}),
      ...(patch.deliveryOtpConsumed !== undefined
        ? { deliveryOtpConsumed: patch.deliveryOtpConsumed }
        : {}),
      ...(patch.failureReason !== undefined ? { failureReason: patch.failureReason } : {}),
      ...(patch.failureNote !== undefined ? { failureNote: patch.failureNote } : {}),
      ...(patch.assignedAt !== undefined
        ? { assignedAt: patch.assignedAt?.toISOString() ?? null }
        : {}),
      ...(patch.pickedUpAt !== undefined
        ? { pickedUpAt: patch.pickedUpAt?.toISOString() ?? null }
        : {}),
      ...(patch.deliveredAt !== undefined
        ? { deliveredAt: patch.deliveredAt?.toISOString() ?? null }
        : {}),
      ...(patch.returnInitiatedAt !== undefined
        ? { returnInitiatedAt: patch.returnInitiatedAt?.toISOString() ?? null }
        : {}),
      ...(patch.returnedToSellerAt !== undefined
        ? { returnedToSellerAt: patch.returnedToSellerAt?.toISOString() ?? null }
        : {}),
      version: existing.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.jobs.set(jobId, updated);
    return this.hydrateJob(updated);
  }

  async listJobsPaginated(
    filter: Parameters<IDeliveryDispatchRepository['listJobsPaginated']>[0],
    pagination: PaginationParams<'createdAt' | 'priority' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase5DeliveryJob>> {
    await this.syncFromCheckoutRepoIfNeeded();
    const list = Array.from(this.jobs.values())
      .filter((j) => !filter.statuses || filter.statuses.includes(j.status))
      .filter((j) => !filter.riderProfileId || j.riderProfileId === filter.riderProfileId)
      .filter((j) => !filter.sellerId || j.sellerId === filter.sellerId)
      .filter((j) => {
        if (filter.branchId) return j.branchId === filter.branchId;
        if (filter.allowedBranchIds) {
          return j.branchId !== null && filter.allowedBranchIds.includes(j.branchId);
        }
        return true;
      })
      .filter(
        (j) =>
          !filter.unassignedOnly ||
          (j.riderProfileId === null &&
            (j.status === DeliveryJobStatus.PENDING_ASSIGNMENT ||
              j.status === DeliveryJobStatus.WAITING_FOR_ASSIGNMENT ||
              j.status === DeliveryJobStatus.CREATED)),
      )
      .map((j) => this.hydrateJob(j));

    list.sort((a, b) => {
      const av = a[pagination.sortBy];
      const bv = b[pagination.sortBy];
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return pagination.sortOrder === 'asc' ? cmp : -cmp;
    });
    return buildPaginatedResult(
      list.slice(pagination.skip, pagination.skip + pagination.limit),
      list.length,
      pagination,
    );
  }

  async countActiveJobsForRider(riderProfileId: string): Promise<number> {
    await this.syncFromCheckoutRepoIfNeeded();
    let count = 0;
    for (const j of this.jobs.values()) {
      if (j.riderProfileId === riderProfileId && ACTIVE_JOB_STATUSES.has(j.status)) {
        count += 1;
      }
    }
    return count;
  }

  async findActiveAssignmentForJob(
    deliveryJobId: string,
  ): Promise<PersistedRiderAssignment | null> {
    for (const a of this.assignments.values()) {
      if (a.deliveryJobId === deliveryJobId && a.isActive) return { ...a };
    }
    return null;
  }

  async findAssignmentByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<PersistedRiderAssignment | null> {
    for (const a of this.assignments.values()) {
      if (a.idempotencyKey === idempotencyKey) return { ...a };
    }
    return null;
  }

  async createAssignment(
    input: Parameters<IDeliveryDispatchRepository['createAssignment']>[0],
  ): Promise<PersistedRiderAssignment> {
    // Enforce partial unique index: at most 1 active assignment per deliveryJobId!
    if (input.isActive) {
      for (const existing of this.assignments.values()) {
        if (existing.deliveryJobId === input.deliveryJobId && existing.isActive) {
          throw new Error(
            `Unique active assignment violation on delivery_job_id: ${input.deliveryJobId}`,
          );
        }
      }
    }
    const now = new Date().toISOString();
    const rec: PersistedRiderAssignment = {
      id: crypto.randomUUID(),
      deliveryJobId: input.deliveryJobId,
      riderProfileId: input.riderProfileId,
      assignmentType: input.assignmentType,
      status: input.status,
      isActive: input.isActive,
      idempotencyKey: input.idempotencyKey,
      assignedByActorId: input.assignedByActorId,
      selectionReason: input.selectionReason,
      scoringBreakdownJson: input.scoringBreakdownJson,
      rejectionReason: null,
      offerExpiresAt: input.offerExpiresAt.toISOString(),
      respondedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.assignments.set(rec.id, rec);
    return { ...rec };
  }

  async updateAssignment(
    assignmentId: string,
    patch: Parameters<IDeliveryDispatchRepository['updateAssignment']>[1],
  ): Promise<PersistedRiderAssignment> {
    const existing = this.assignments.get(assignmentId)!;
    const updated: PersistedRiderAssignment = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
      ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
      ...(patch.respondedAt !== undefined
        ? { respondedAt: patch.respondedAt?.toISOString() ?? null }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.assignments.set(assignmentId, updated);
    return { ...updated };
  }

  async listExpiredOfferedAssignments(
    now: Date,
    limit = 100,
  ): Promise<PersistedRiderAssignment[]> {
    const cutoff = now.getTime();
    return Array.from(this.assignments.values())
      .filter(
        (a) =>
          a.isActive &&
          a.status === RiderAssignmentStatus.OFFERED &&
          new Date(a.offerExpiresAt).getTime() <= cutoff,
      )
      .slice(0, limit)
      .map((a) => ({ ...a }));
  }

  async createAttempt(
    input: Parameters<IDeliveryDispatchRepository['createAttempt']>[0],
  ): Promise<PersistedDeliveryAttempt> {
    const rec: PersistedDeliveryAttempt = {
      id: crypto.randomUUID(),
      deliveryJobId: input.deliveryJobId,
      riderProfileId: input.riderProfileId,
      attemptNumber: input.attemptNumber,
      outcome: input.outcome,
      failureReason: input.failureReason,
      failureNote: input.failureNote,
      reattemptEligible: input.reattemptEligible,
      attemptedAt: new Date().toISOString(),
    };
    const arr = this.attempts.get(input.deliveryJobId) ?? [];
    arr.push(rec);
    this.attempts.set(input.deliveryJobId, arr);
    return { ...rec };
  }

  async createProof(
    input: Parameters<IDeliveryDispatchRepository['createProof']>[0],
  ): Promise<PersistedDeliveryProof> {
    const rec: PersistedDeliveryProof = {
      id: crypto.randomUUID(),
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
      latitude: input.latitude,
      longitude: input.longitude,
      deliveredAt: input.deliveredAt.toISOString(),
      createdAt: new Date().toISOString(),
    };
    this.proofs.set(input.deliveryJobId, rec);
    return { ...rec };
  }

  async findProofByJobId(deliveryJobId: string): Promise<PersistedDeliveryProof | null> {
    const p = this.proofs.get(deliveryJobId);
    return p ? { ...p } : null;
  }

  async appendStatusHistory(
    input: Parameters<IDeliveryDispatchRepository['appendStatusHistory']>[0],
  ): Promise<PersistedDeliveryStatusHistory> {
    const rec: PersistedDeliveryStatusHistory = {
      id: crypto.randomUUID(),
      deliveryJobId: input.deliveryJobId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      reason: input.reason,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      createdAt: new Date().toISOString(),
    };
    const arr = this.histories.get(input.deliveryJobId) ?? [];
    arr.unshift(rec);
    this.histories.set(input.deliveryJobId, arr);
    return { ...rec };
  }
}
