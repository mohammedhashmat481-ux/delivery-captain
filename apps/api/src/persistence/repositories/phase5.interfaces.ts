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
import { PaginatedResult, PaginationParams } from '../../common/pagination';
import { PersistenceTx } from './interfaces';

/* ============================================================================
 * 1. Rider Management, Documents, Service Areas & Notifications Repository
 * ============================================================================ */

export interface PersistedRiderDocument {
  id: string;
  riderProfileId: string;
  documentType: RiderDocumentType;
  documentNumberMasked: string | null;
  storageBucket: 'dc-private-kyc';
  objectKey: string;
  mimeType: string;
  fileSizeBytes: number;
  isPublic: false;
  status: RiderDocumentStatus;
  reviewNote: string | null;
  uploadedByUserId: string | null;
  reviewedByAdminId: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface PersistedRiderOnboardingReview {
  id: string;
  riderProfileId: string;
  fromStatus: RiderOnboardingStatus;
  toStatus: RiderOnboardingStatus;
  decision: string;
  riderVisibleFeedback: string | null;
  internalNote: string | null;
  reviewedByAdminId: string;
  createdAt: string;
}

export interface PersistedRiderServiceArea {
  id: string;
  riderProfileId: string;
  city: string;
  pincodes: string[];
  branchIds: string[];
  serviceRadiusMeters: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedRiderNotification {
  id: string;
  riderProfileId: string;
  channel: string;
  eventType: string;
  title: string;
  body: string;
  referenceId: string | null;
  isRead: boolean;
  isMockPush: boolean;
  createdAt: string;
}

export interface PersistedRiderProfile {
  id: string;
  userId: string;
  riderCode: string;
  fullName: string | null;
  phoneE164: string | null;
  phoneVerified: boolean;
  email: string | null;
  addressLine1: string | null;
  stateCode: string | null;
  pincode: string | null;
  emergencyContactName: string | null;
  emergencyContactPhoneE164: string | null;
  vehicleType: RiderVehicleType;
  vehicleRegistration: string | null;
  drivingLicenceNumberMasked: string | null;
  verificationStatus: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  onboardingStatus: RiderOnboardingStatus;
  dutyStatus: RiderDutyStatus;
  serviceCity: string;
  maxConcurrentJobs: number;
  supportedFulfilmentModes: FulfilmentMode[];
  rejectionReason: string | null;
  additionalInfoRequiredNote: string | null;
  internalAdminNotes: string | null;
  isActive: boolean;
  submittedAt: string | null;
  approvedAt: string | null;
  suspendedAt: string | null;
  lastLatitude: number | null;
  lastLongitude: number | null;
  lastLocationAt: string | null;
  documents: PersistedRiderDocument[];
  serviceAreas: PersistedRiderServiceArea[];
  reviews: PersistedRiderOnboardingReview[];
  createdAt: string;
  updatedAt: string;
}

export interface IRiderManagementRepository {
  findRiderById(riderId: string, tx?: PersistenceTx): Promise<PersistedRiderProfile | null>;
  findRiderByUserId(userId: string, tx?: PersistenceTx): Promise<PersistedRiderProfile | null>;
  createRiderProfile(
    input: {
      id?: string;
      userId: string;
      riderCode: string;
      fullName: string;
      phoneE164: string;
      phoneVerified?: boolean;
      email: string | null;
      addressLine1: string;
      serviceCity: string;
      stateCode: string;
      pincode: string;
      emergencyContactName: string;
      emergencyContactPhoneE164: string;
      vehicleType: RiderVehicleType;
      vehicleRegistration: string | null;
      drivingLicenceNumberMasked: string | null;
      onboardingStatus: RiderOnboardingStatus;
      supportedFulfilmentModes: FulfilmentMode[];
      maxConcurrentJobs: number;
      submittedAt: Date | null;
      initialServicePincodes: string[];
    },
    tx?: PersistenceTx,
  ): Promise<PersistedRiderProfile>;
  updateRiderProfile(
    riderId: string,
    patch: Partial<{
      fullName: string;
      phoneVerified: boolean;
      addressLine1: string;
      emergencyContactName: string;
      emergencyContactPhoneE164: string;
      vehicleType: RiderVehicleType;
      vehicleRegistration: string | null;
      drivingLicenceNumberMasked: string | null;
      serviceCity: string;
      verificationStatus: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
      onboardingStatus: RiderOnboardingStatus;
      dutyStatus: RiderDutyStatus;
      maxConcurrentJobs: number;
      supportedFulfilmentModes: FulfilmentMode[];
      rejectionReason: string | null;
      additionalInfoRequiredNote: string | null;
      internalAdminNotes: string | null;
      isActive: boolean;
      submittedAt: Date | null;
      approvedAt: Date | null;
      suspendedAt: Date | null;
      lastLatitude: number | null;
      lastLongitude: number | null;
      lastLocationAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderProfile>;
  listRidersPaginated(
    filter: {
      onboardingStatus?: RiderOnboardingStatus;
      dutyStatus?: RiderDutyStatus;
      serviceCity?: string;
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'riderCode' | 'onboardingStatus'>,
  ): Promise<PaginatedResult<PersistedRiderProfile>>;
  listApprovedOnlineRiders(
    filter: { serviceCity?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedRiderProfile[]>;
  addDocument(
    input: {
      riderProfileId: string;
      documentType: RiderDocumentType;
      documentNumberMasked: string | null;
      objectKey: string;
      mimeType: string;
      fileSizeBytes: number;
      uploadedByUserId: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedRiderDocument>;
  findDocumentById(docId: string, tx?: PersistenceTx): Promise<PersistedRiderDocument | null>;
  createReviewRecord(
    input: {
      riderProfileId: string;
      fromStatus: RiderOnboardingStatus;
      toStatus: RiderOnboardingStatus;
      decision: string;
      riderVisibleFeedback: string | null;
      internalNote: string | null;
      reviewedByAdminId: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedRiderOnboardingReview>;
  upsertServiceArea(
    input: {
      riderProfileId: string;
      city: string;
      pincodes: string[];
      branchIds: string[];
      serviceRadiusMeters: number;
      isActive: boolean;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedRiderServiceArea>;
  createNotification(
    input: {
      riderProfileId: string;
      channel: string;
      eventType: string;
      title: string;
      body: string;
      referenceId?: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedRiderNotification>;
  listNotifications(riderProfileId: string, limit?: number): Promise<PersistedRiderNotification[]>;
}

export const RIDER_MANAGEMENT_REPOSITORY = Symbol('DC_RIDER_MANAGEMENT_REPOSITORY');

/* ============================================================================
 * 2. Local Delivery Dispatch, Assignments, Attempts, Proof & History Repository
 * ============================================================================ */

export interface PersistedRiderAssignment {
  id: string;
  deliveryJobId: string;
  riderProfileId: string;
  assignmentType: 'MANUAL' | 'AUTO';
  status: RiderAssignmentStatus;
  isActive: boolean;
  idempotencyKey: string;
  assignedByActorId: string | null;
  selectionReason: string | null;
  scoringBreakdownJson: Record<string, unknown> | null;
  rejectionReason: string | null;
  offerExpiresAt: string;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedDeliveryAttempt {
  id: string;
  deliveryJobId: string;
  riderProfileId: string;
  attemptNumber: number;
  outcome: 'DELIVERED' | 'FAILED';
  failureReason: DeliveryFailureReason | null;
  failureNote: string | null;
  reattemptEligible: boolean;
  attemptedAt: string;
}

export interface PersistedDeliveryProof {
  id: string;
  deliveryJobId: string;
  riderProfileId: string;
  proofMethod: DeliveryProofMethod;
  otpVerified: boolean;
  recipientName: string;
  photoStorageBucket: 'dc-private-kyc' | null;
  photoObjectKey: string | null;
  photoMimeType: string | null;
  photoFileSizeBytes: number | null;
  deliveryNotes: string | null;
  latitude: number | null;
  longitude: number | null;
  deliveredAt: string;
  createdAt: string;
}

export interface PersistedDeliveryStatusHistory {
  id: string;
  deliveryJobId: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  actorUserId: string | null;
  actorRole: string | null;
  createdAt: string;
}

export interface PersistedPhase5DeliveryJob {
  id: string;
  orderGroupId: string;
  fulfilmentGroupId: string;
  sellerOrderId: string | null;
  sellerId: string | null;
  branchId: string | null;
  idempotencyKey: string | null;
  jobType: DeliveryJobType;
  riderProfileId: string | null;
  status: DeliveryJobStatus;
  priority: number;
  deliveryFeeMinor: bigint;
  codAmountDueMinor: bigint;
  otpRequired: boolean;
  deliveryOtpHash: string | null;
  deliveryOtpExpiresAt: string | null;
  deliveryOtpAttempts: number;
  deliveryOtpVerifiedAt: string | null;
  deliveryOtpConsumed: boolean;
  failureReason: DeliveryFailureReason | null;
  failureNote: string | null;
  pickupAddressJson: Record<string, unknown> | null;
  dropAddressJson: Record<string, unknown> | null;
  deliveryInstructions: string | null;
  packageSummaryJson: Record<string, unknown> | null;
  pickupLatitude: number | null;
  pickupLongitude: number | null;
  dropLatitude: number | null;
  dropLongitude: number | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  returnInitiatedAt: string | null;
  returnedToSellerAt: string | null;
  version: number;
  assignments: PersistedRiderAssignment[];
  attempts: PersistedDeliveryAttempt[];
  proof: PersistedDeliveryProof | null;
  statusHistory: PersistedDeliveryStatusHistory[];
  createdAt: string;
  updatedAt: string;
}

export interface IDeliveryDispatchRepository {
  findJobById(jobId: string, tx?: PersistenceTx): Promise<PersistedPhase5DeliveryJob | null>;
  findJobByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob | null>;
  findJobByFulfilmentGroupId(
    fulfilmentGroupId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob | null>;
  createDeliveryJob(
    input: {
      id?: string;
      orderGroupId: string;
      fulfilmentGroupId: string;
      sellerOrderId: string;
      sellerId: string;
      branchId: string;
      idempotencyKey: string;
      jobType: DeliveryJobType;
      status: DeliveryJobStatus;
      priority: number;
      deliveryFeeMinor: bigint;
      codAmountDueMinor: bigint;
      otpRequired: boolean;
      pickupAddressJson: Record<string, unknown>;
      dropAddressJson: Record<string, unknown>;
      deliveryInstructions: string | null;
      packageSummaryJson: Record<string, unknown>;
      pickupLatitude: number | null;
      pickupLongitude: number | null;
      dropLatitude: number | null;
      dropLongitude: number | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob>;
  updateDeliveryJobOptimistic(
    jobId: string,
    expectedVersion: number,
    patch: Partial<{
      riderProfileId: string | null;
      status: DeliveryJobStatus;
      deliveryOtpHash: string | null;
      deliveryOtpExpiresAt: Date | null;
      deliveryOtpAttempts: number;
      deliveryOtpVerifiedAt: Date | null;
      deliveryOtpConsumed: boolean;
      failureReason: DeliveryFailureReason | null;
      failureNote: string | null;
      assignedAt: Date | null;
      pickedUpAt: Date | null;
      deliveredAt: Date | null;
      returnInitiatedAt: Date | null;
      returnedToSellerAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase5DeliveryJob | null>;
  listJobsPaginated(
    filter: {
      statuses?: DeliveryJobStatus[];
      riderProfileId?: string;
      sellerId?: string;
      branchId?: string;
      allowedBranchIds?: string[];
      unassignedOnly?: boolean;
    },
    pagination: PaginationParams<'createdAt' | 'priority' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase5DeliveryJob>>;
  countActiveJobsForRider(riderProfileId: string, tx?: PersistenceTx): Promise<number>;
  findActiveAssignmentForJob(
    deliveryJobId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment | null>;
  findAssignmentByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment | null>;
  createAssignment(
    input: {
      deliveryJobId: string;
      riderProfileId: string;
      assignmentType: 'MANUAL' | 'AUTO';
      status: RiderAssignmentStatus;
      isActive: boolean;
      idempotencyKey: string;
      assignedByActorId: string | null;
      selectionReason: string | null;
      scoringBreakdownJson: Record<string, unknown> | null;
      offerExpiresAt: Date;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment>;
  updateAssignment(
    assignmentId: string,
    patch: Partial<{
      status: RiderAssignmentStatus;
      isActive: boolean;
      rejectionReason: string | null;
      respondedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment>;
  listExpiredOfferedAssignments(
    now: Date,
    limit?: number,
    tx?: PersistenceTx,
  ): Promise<PersistedRiderAssignment[]>;
  createAttempt(
    input: {
      deliveryJobId: string;
      riderProfileId: string;
      attemptNumber: number;
      outcome: 'DELIVERED' | 'FAILED';
      failureReason: DeliveryFailureReason | null;
      failureNote: string | null;
      reattemptEligible: boolean;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryAttempt>;
  createProof(
    input: {
      deliveryJobId: string;
      riderProfileId: string;
      proofMethod: DeliveryProofMethod;
      otpVerified: boolean;
      recipientName: string;
      photoStorageBucket: 'dc-private-kyc' | null;
      photoObjectKey: string | null;
      photoMimeType: string | null;
      photoFileSizeBytes: number | null;
      deliveryNotes: string | null;
      latitude: number | null;
      longitude: number | null;
      deliveredAt: Date;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryProof>;
  findProofByJobId(
    deliveryJobId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryProof | null>;
  appendStatusHistory(
    input: {
      deliveryJobId: string;
      fromStatus: string | null;
      toStatus: string;
      reason: string | null;
      actorUserId: string | null;
      actorRole: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryStatusHistory>;
}

export const DELIVERY_DISPATCH_REPOSITORY = Symbol('DC_DELIVERY_DISPATCH_REPOSITORY');
