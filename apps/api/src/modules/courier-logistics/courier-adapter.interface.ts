import { CourierNormalizedStatus } from '@dc/shared-types';

export interface CourierServiceabilityInput {
  pickupPincode: string;
  dropPincode: string;
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  declaredValueMinor: bigint;
  isCod: boolean;
  codAmountMinor: bigint;
  serviceCode?: string;
}

export interface CourierServiceabilityResult {
  providerCode: string;
  serviceCode: string;
  serviceable: boolean;
  codAvailable: boolean;
  estimatedChargeMinor: bigint;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  providerQuoteRef: string;
  failureReason: string | null;
  isMock: true;
  mockNotice: string;
}

export interface CourierCreateShipmentInput {
  shipmentId: string;
  sellerOrderId: string;
  serviceCode: string;
  pickupPincode: string;
  dropPincode: string;
  weightGrams: number;
  isCod: boolean;
  codAmountMinor: bigint;
  idempotencyKey: string;
  simulateProviderTimeoutAfterBooking?: boolean;
}

export interface CourierCreateShipmentResult {
  providerShipmentRef: string;
  awbNumber: string;
  trackingUrl: string;
  shippingChargeMinor: bigint;
  estimatedDeliveryAt: Date;
  isMock: true;
  mockNotice: string;
}

export interface CourierPickupScheduleInput {
  awbNumber: string;
  pickupPincode: string;
  scheduledWindowStart: Date;
  scheduledWindowEnd: Date;
  idempotencyKey: string;
  simulateFailure?: boolean;
}

export interface CourierPickupScheduleResult {
  providerPickupRef: string;
  scheduled: boolean;
  failureReason: string | null;
  rawSummary: Record<string, unknown>;
  isMock: true;
  mockNotice: string;
}

export interface CourierLabelResult {
  format: 'PDF';
  mockContentBase64: string;
  byteLength: number;
  generatedAt: Date;
  isMock: true;
  mockNotice: string;
}

export interface CourierTrackingPollResult {
  awbNumber: string;
  providerStatus: string;
  normalizedStatus: CourierNormalizedStatus;
  events: Array<{
    providerEventRef: string;
    providerStatus: string;
    normalizedStatus: CourierNormalizedStatus;
    eventTimestamp: Date;
    locationText: string | null;
    description: string;
  }>;
  isMock: true;
}

export interface CourierRemittanceQueryResult {
  awbNumber: string;
  remittances: Array<{
    providerRemittanceRef: string;
    remittedGrossMinor: bigint;
    deductionsMinor: bigint;
    bankUtr: string;
    remittedAt: Date;
  }>;
  isMock: true;
}

/**
 * Provider-Independent Third-Party Courier Adapter Contract.
 * Adding a new real or mock courier provider requires ONLY implementing this interface
 * and registering it in CourierAdapterRegistry — zero changes to order or fulfilment modules.
 */
export interface ICourierProviderAdapter {
  readonly adapterType: string;
  readonly defaultProviderCode: string;
  readonly isMock: true;

  checkServiceability(input: CourierServiceabilityInput): Promise<CourierServiceabilityResult>;
  calculateShippingRate(input: CourierServiceabilityInput): Promise<CourierServiceabilityResult>;
  createShipment(input: CourierCreateShipmentInput): Promise<CourierCreateShipmentResult>;
  cancelShipment(input: {
    awbNumber: string;
    reason: string;
  }): Promise<{ cancelled: boolean; providerRef: string; isMock: true; mockNotice: string }>;
  schedulePickup(input: CourierPickupScheduleInput): Promise<CourierPickupScheduleResult>;
  cancelPickup(input: {
    providerPickupRef: string;
    reason: string;
  }): Promise<{ cancelled: boolean; isMock: true; mockNotice: string }>;
  getTracking(awbNumber: string): Promise<CourierTrackingPollResult>;
  getLabel(input: { awbNumber: string; sellerOrderId: string }): Promise<CourierLabelResult>;
  getShipmentStatus(input: {
    idempotencyKey?: string;
    awbNumber?: string;
  }): Promise<{
    found: boolean;
    providerShipmentRef?: string;
    awbNumber?: string;
    trackingUrl?: string;
    shippingChargeMinor?: bigint;
    normalizedStatus?: CourierNormalizedStatus;
    isMock: true;
  }>;
  getCODRemittance(awbNumber: string): Promise<CourierRemittanceQueryResult>;
  verifyWebhook(input: {
    rawBody: string;
    signatureHex: string;
    timestampHeader: string | undefined;
    secret: string;
    maxSkewSeconds?: number;
  }): { signatureValid: boolean; timestampValid: boolean };
  normalizeProviderStatus(providerStatus: string): CourierNormalizedStatus;
}
