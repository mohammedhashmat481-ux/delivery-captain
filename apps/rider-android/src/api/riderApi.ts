import {
  DeliveryFailureReason,
  DeliveryJobStatus,
  DeliveryProofMethod,
  RiderDocumentType,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
} from '@dc/shared-types';

export class RiderApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RiderApiError';
  }
}

export interface RiderSession {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    fullName: string;
    phoneE164: string | null;
    roles: string[];
  };
}

export interface RiderProfileView {
  id: string;
  riderCode: string;
  fullName: string | null;
  phoneE164: string | null;
  phoneVerified: boolean;
  addressLine1: string | null;
  serviceCity: string;
  pincode: string | null;
  emergencyContactName: string | null;
  emergencyContactPhoneE164: string | null;
  vehicleType: RiderVehicleType;
  vehicleRegistration: string | null;
  drivingLicenceNumberMasked: string | null;
  onboardingStatus: RiderOnboardingStatus;
  dutyStatus: RiderDutyStatus;
  maxConcurrentJobs: number;
  rejectionReason: string | null;
  additionalInfoRequiredNote: string | null;
  documents: Array<{
    id: string;
    documentType: RiderDocumentType;
    status: string;
    storageBucket: string;
    mimeType: string;
    createdAt: string;
  }>;
  serviceAreas: Array<{
    id: string;
    city: string;
    pincodes: string[];
    isActive: boolean;
  }>;
}

export interface RiderApplicationStatusView {
  riderId: string;
  riderCode: string;
  onboardingStatus: RiderOnboardingStatus;
  dutyStatus: RiderDutyStatus;
  phoneVerified: boolean;
  rejectionReason: string | null;
  additionalInfoRequiredNote: string | null;
  requiredDocTypes: RiderDocumentType[];
  missingDocTypes: RiderDocumentType[];
  readyToGoOnline: boolean;
}

export interface RiderDeliveryJobView {
  id: string;
  orderGroupId: string;
  sellerOrderId: string | null;
  jobType: string;
  status: DeliveryJobStatus;
  priority: number;
  otpRequired: boolean;
  otpVerified: boolean;
  otpAttemptsRemaining: number;
  failureReason: DeliveryFailureReason | null;
  failureNote: string | null;
  pickupAddress: Record<string, unknown> | null;
  dropAddress: Record<string, unknown> | null;
  deliveryInstructions: string | null;
  packageSummary: Record<string, unknown> | null;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  returnInitiatedAt: string | null;
  returnedToSellerAt: string | null;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    outcome: string;
    failureReason: string | null;
    failureNote: string | null;
  }>;
  proof: {
    id: string;
    proofMethod: DeliveryProofMethod;
    otpVerified: boolean;
    recipientName: string;
    hasPrivatePhoto: boolean;
    deliveredAt: string;
  } | null;
}

export interface RiderNotificationView {
  id: string;
  channel: string;
  eventType: string;
  title: string;
  body: string;
  referenceId: string | null;
  isRead: boolean;
  createdAt: string;
}

/**
 * Real API-connected Rider Android HTTP Client (`/api/dc/v1`).
 * Never fakes completed deliveries or earnings; surfaces honest offline/API errors.
 */
function resolveRiderApiBaseUrl(): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const configured = proc?.env?.EXPO_PUBLIC_DC_API_URL?.trim();
  return (configured || 'http://10.0.2.2:5100/api/dc/v1').replace(/\/+$/, '');
}

export class RiderApiClient {
  constructor(
    private readonly baseUrl = resolveRiderApiBaseUrl(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async request<T>(
    path: string,
    options: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers: {
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch {
      throw new RiderApiError(
        0,
        'OFFLINE_OR_UNREACHABLE',
        'Unable to reach DeliveryCaptain API. Check your local network connection.',
      );
    }

    const json = (await res.json().catch(() => ({}))) as {
      data?: T;
      error?: { code?: string; message?: string };
    };
    if (!res.ok || json.data === undefined) {
      throw new RiderApiError(
        res.status,
        json.error?.code ?? 'API_ERROR',
        json.error?.message ?? `Request failed with status ${res.status}`,
      );
    }
    return json.data;
  }

  login(identifier: string, password: string) {
    return this.request<RiderSession>('/auth/login', {
      method: 'POST',
      body: { identifier, password },
    });
  }

  submitNewApplication(payload: Record<string, unknown>, token?: string) {
    return this.request<{ rider: RiderProfileView }>('/rider/applications', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  requestPhoneOtp(token: string) {
    return this.request<{ sent: boolean; isMock: boolean; devMockOtpForLocalTest?: string }>(
      '/rider/phone-otp/request',
      { method: 'POST', token },
    );
  }

  verifyPhoneOtp(token: string, otpCode: string) {
    return this.request<{ rider: RiderProfileView }>('/rider/phone-otp/verify', {
      method: 'POST',
      token,
      body: { otpCode },
    });
  }

  getProfile(token: string) {
    return this.request<{ rider: RiderProfileView }>('/rider/profile', { token });
  }

  updateProfile(token: string, patch: Record<string, unknown>) {
    return this.request<{ rider: RiderProfileView }>('/rider/profile', {
      method: 'PATCH',
      token,
      body: patch,
    });
  }

  getApplicationStatus(token: string) {
    return this.request<RiderApplicationStatusView>('/rider/application/status', { token });
  }

  submitApplicationForReview(token: string) {
    return this.request<{ rider: RiderProfileView }>('/rider/application/submit', {
      method: 'POST',
      token,
    });
  }

  submitDocument(
    token: string,
    payload: {
      documentType: RiderDocumentType;
      documentNumberMasked?: string;
      mimeType: string;
      fileSizeBytes: number;
    },
  ) {
    return this.request<{ document: { id: string; documentType: string; status: string } }>(
      '/rider/documents',
      { method: 'POST', token, body: payload },
    );
  }

  updateAvailability(
    token: string,
    dutyStatus: RiderDutyStatus.OFFLINE | RiderDutyStatus.ONLINE | RiderDutyStatus.PAUSED,
  ) {
    return this.request<{ rider: RiderProfileView }>('/rider/availability', {
      method: 'PATCH',
      token,
      body: { dutyStatus },
    });
  }

  listJobs(token: string, status?: DeliveryJobStatus) {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request<{ items: RiderDeliveryJobView[] }>(`/rider/delivery-jobs${qs}`, { token });
  }

  getJobDetail(token: string, jobId: string) {
    return this.request<{ job: RiderDeliveryJobView }>(`/rider/delivery-jobs/${jobId}`, { token });
  }

  acceptJob(token: string, jobId: string) {
    return this.request<{ job: RiderDeliveryJobView }>(`/rider/delivery-jobs/${jobId}/accept`, {
      method: 'POST',
      token,
    });
  }

  rejectJob(token: string, jobId: string, reason: string) {
    return this.request<{ job: RiderDeliveryJobView }>(`/rider/delivery-jobs/${jobId}/reject`, {
      method: 'POST',
      token,
      body: { reason },
    });
  }

  confirmPickup(token: string, jobId: string) {
    return this.request<{
      job: RiderDeliveryJobView;
      devMockDeliveryOtpForLocalTest?: string;
    }>(`/rider/delivery-jobs/${jobId}/pickup`, { method: 'POST', token });
  }

  markArrived(token: string, jobId: string) {
    return this.request<{ job: RiderDeliveryJobView }>(`/rider/delivery-jobs/${jobId}/arrived`, {
      method: 'POST',
      token,
    });
  }

  verifyDeliveryOtp(token: string, jobId: string, otpCode: string) {
    return this.request<{ otpVerified: boolean; job: RiderDeliveryJobView }>(
      `/rider/delivery-jobs/${jobId}/verify-otp`,
      { method: 'POST', token, body: { otpCode } },
    );
  }

  submitProofOfDelivery(
    token: string,
    jobId: string,
    payload: {
      proofMethod: DeliveryProofMethod;
      recipientName: string;
      otpCode?: string;
      photoMimeType?: string;
      photoFileSizeBytes?: number;
      deliveryNotes?: string;
    },
  ) {
    return this.request<{ job: RiderDeliveryJobView }>(`/rider/delivery-jobs/${jobId}/proof`, {
      method: 'POST',
      token,
      body: payload,
    });
  }

  reportFailedDelivery(
    token: string,
    jobId: string,
    payload: { reason: DeliveryFailureReason; note: string; reattemptEligible: boolean },
  ) {
    return this.request<{ job: RiderDeliveryJobView }>(`/rider/delivery-jobs/${jobId}/fail`, {
      method: 'POST',
      token,
      body: payload,
    });
  }

  progressReturn(
    token: string,
    jobId: string,
    action: 'INITIATE_RETURN' | 'START_RETURN' | 'CONFIRM_RETURNED_TO_SELLER',
    note?: string,
  ) {
    return this.request<{ job: RiderDeliveryJobView }>(`/rider/delivery-jobs/${jobId}/return`, {
      method: 'POST',
      token,
      body: { action, ...(note ? { note } : {}) },
    });
  }

  listNotifications(token: string) {
    return this.request<{ notifications: RiderNotificationView[] }>('/rider/notifications', {
      token,
    });
  }

  /* Phase 6: Rider COD Collection & Cash Handover */
  getCodSummary(token: string) {
    return this.request<RiderCodSummaryView>('/rider/cod/summary', { token });
  }

  listCodCollections(token: string, status?: string) {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request<{ items: RiderCodCollectionView[] }>(`/rider/cod/collections${qs}`, {
      token,
    });
  }

  collectCod(
    token: string,
    deliveryJobId: string,
    payload: {
      collectedAmountMinor: string;
      exceptionType: 'NONE' | 'PARTIAL_COLLECTION' | 'CASH_NOT_COLLECTED' | 'CUSTOMER_PAYMENT_DISPUTE';
      exceptionNote?: string;
      allowPartialByPolicy?: boolean;
      idempotencyKey: string;
    },
  ) {
    return this.request<{ collection: RiderCodCollectionView; duplicatePrevented: boolean }>(
      `/rider/cod/collections/${deliveryJobId}/collect`,
      { method: 'POST', token, body: payload },
    );
  }

  submitHandover(
    token: string,
    payload: {
      collectionIds: string[];
      depositReference?: string;
      idempotencyKey: string;
    },
  ) {
    return this.request<{ batch: RiderHandoverBatchView; duplicatePrevented: boolean }>(
      '/rider/cod/handovers',
      { method: 'POST', token, body: payload },
    );
  }

  listHandovers(token: string) {
    return this.request<{ items: RiderHandoverBatchView[] }>('/rider/cod/handovers', { token });
  }
}

export interface RiderCodSummaryView {
  riderProfileId: string;
  riderCode: string;
  riderName: string | null;
  isRiderIncome: false;
  disclaimer: string;
  customerCashExpectedPendingMinor: string;
  customerCashCollectedTotalMinor: string;
  cashHeldByRiderMinor: string;
  cashSubmittedForHandoverMinor: string;
  cashVerifiedByOpsMinor: string;
  shortageDisputedMinor: string;
  maxOutstandingCodLimitMinor: string;
  collectionsCount: number;
}

export interface RiderCodCollectionView {
  id: string;
  orderGroupId: string;
  deliveryJobId: string;
  collectionReference: string | null;
  expectedAmountMinor: string;
  collectedAmountMinor: string;
  verifiedAmountMinor: string;
  shortageAmountMinor: string;
  exceptionType: string;
  exceptionNote: string | null;
  status: string;
  handoverBatchId: string | null;
  collectionInstructions: string;
  collectedAt: string | null;
}

export interface RiderHandoverBatchView {
  id: string;
  batchCode: string;
  collectionIds: string[];
  declaredTotalMinor: string;
  verifiedTotalMinor: string | null;
  shortageTotalMinor: string;
  status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
  depositReference: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export const riderApi = new RiderApiClient();
