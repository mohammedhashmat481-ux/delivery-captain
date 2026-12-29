import { CarrierShipmentStatus } from '@prisma/client';
import {
  CourierCodStatus,
  CourierExceptionResolutionStatus,
  CourierExceptionType,
  CourierNormalizedStatus,
  CourierPickupStatus,
  CourierRemittanceVerificationStatus,
  CourierWebhookStatus,
} from '@dc/shared-types';
import { PaginatedResult, PaginationParams } from '../../common/pagination';
import { PersistenceTx } from './interfaces';

export interface PersistedCourierProvider {
  id: string;
  code: string;
  name: string;
  adapterType: string;
  isActive: boolean;
  isMockProvider: boolean;
  supportedServices: string[];
  supportedRegions: string[];
  supportsCod: boolean;
  supportsPrepaid: boolean;
  supportsReversePickup: boolean;
  supportsTracking: boolean;
  maxWeightGrams: number;
  maxLengthCm: number;
  maxWidthCm: number;
  maxHeightCm: number;
  configVersion: number;
  credentialRef: string;
  webhookSecretRef: string;
  timeoutMs: number;
  maxRetries: number;
  rateLimitPerMinute: number;
  circuitState: string;
  consecutiveFailures: number;
  lastHealthCheckAt: string | null;
  lastHealthStatus: string | null;
  lastErrorMessage: string | null;
  lastErrorAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedCourierRateQuote {
  id: string;
  quoteCode: string;
  providerCode: string;
  serviceCode: string;
  sellerId: string | null;
  branchId: string | null;
  pickupPincode: string;
  dropPincode: string;
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  declaredValueMinor: bigint;
  isCod: boolean;
  codAmountMinor: bigint;
  serviceable: boolean;
  codAvailable: boolean;
  estimatedChargeMinor: bigint;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  failureReason: string | null;
  isMockQuote: boolean;
  providerQuoteRef: string | null;
  expiresAt: string;
  consumedByShipmentId: string | null;
  createdAt: string;
}

export interface PersistedCourierParcel {
  id: string;
  parcelReference: string;
  sellerOrderId: string;
  carrierShipmentId: string | null;
  sellerId: string;
  branchId: string | null;
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  packageCount: number;
  declaredValueMinor: bigint;
  itemDescription: string;
  shipmentCategory: string;
  handlingInstructions: string | null;
  isPackedConfirmed: boolean;
  packedAt: string | null;
  packedByUserId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedPhase7Shipment {
  id: string;
  orderGroupId: string;
  fulfilmentGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  branchId: string | null;
  providerId: string | null;
  carrierCode: string;
  serviceCode: string;
  quoteId: string | null;
  carrierAdapterName: string;
  isMockShipment: boolean;
  providerShipmentRef: string | null;
  awbNumber: string;
  idempotencyKey: string;
  bookingState: string;
  isCod: boolean;
  codAmountMinor: bigint;
  shippingChargeMinor: bigint;
  pickupAddressJson: Record<string, unknown> | null;
  dropAddressJson: Record<string, unknown> | null;
  packageSummaryJson: Record<string, unknown> | null;
  status: CarrierShipmentStatus;
  normalizedStatus: CourierNormalizedStatus;
  trackingUrl: string | null;
  labelBucket: string | null;
  labelObjectKey: string | null;
  labelFormat: string | null;
  labelGeneratedAt: string | null;
  estimatedDeliveryAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  rtoInitiatedAt: string | null;
  returnedToSellerAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  lastWebhookEventAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedCourierPickup {
  id: string;
  carrierShipmentId: string;
  providerCode: string;
  sellerId: string;
  branchId: string | null;
  idempotencyKey: string;
  providerPickupRef: string | null;
  scheduledWindowStart: string;
  scheduledWindowEnd: string;
  status: CourierPickupStatus;
  failureReason: string | null;
  pickedUpAt: string | null;
  cancelledAt: string | null;
  providerResponseJson: Record<string, unknown> | null;
  isMockPickup: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedCourierTrackingEvent {
  id: string;
  carrierShipmentId: string;
  providerCode: string;
  providerEventRef: string;
  originalProviderStatus: string;
  normalizedStatus: CourierNormalizedStatus;
  eventTimestamp: string;
  receivedAt: string;
  locationText: string | null;
  eventDescription: string | null;
  source: string;
  processingOutcome: string;
}

export interface PersistedCourierWebhookEvent {
  id: string;
  providerCode: string;
  providerEventId: string;
  carrierShipmentId: string | null;
  awbNumber: string | null;
  eventType: string;
  signatureVerified: boolean;
  timestampValid: boolean;
  payloadHash: string;
  payloadSummaryJson: Record<string, unknown>;
  status: CourierWebhookStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  correlationId: string;
  receivedAt: string;
  processedAt: string | null;
}

export interface PersistedCourierException {
  id: string;
  carrierShipmentId: string;
  sellerOrderId: string;
  sellerId: string;
  providerCode: string;
  exceptionType: CourierExceptionType;
  reason: string;
  providerReference: string | null;
  resolutionStatus: CourierExceptionResolutionStatus;
  resolutionNote: string | null;
  sellerNotified: boolean;
  resolvedByAdminId: string | null;
  occurredAt: string;
  resolvedAt: string | null;
}

export interface PersistedCourierIntegrationLog {
  id: string;
  providerCode: string;
  operation: string;
  correlationId: string;
  carrierShipmentId: string | null;
  success: boolean;
  httpStatus: number | null;
  latencyMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  isMock: boolean;
  createdAt: string;
}

export interface PersistedPhase7CourierRemittance {
  id: string;
  courierCodAccountId: string;
  carrierShipmentId: string;
  providerRemittanceRef: string;
  idempotencyKey: string;
  bankUtr: string | null;
  remittedGrossMinor: bigint;
  deductionsMinor: bigint;
  bankCreditMinor: bigint;
  remittanceStatus: CourierRemittanceVerificationStatus;
  evidenceRef: string | null;
  ledgerTransactionId: string | null;
  reversesRemittanceId: string | null;
  isReversal: boolean;
  disputeNote: string | null;
  reconciledByAdminId: string | null;
  verifiedByAdminId: string | null;
  remittedAt: string | null;
  reconciledAt: string | null;
  verifiedAt: string | null;
  version: number;
  createdAt: string;
}

export interface PersistedPhase7CourierCodAccount {
  id: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  carrierShipmentId: string;
  carrierCode: string;
  awbNumber: string;
  expectedCodMinor: bigint;
  shippingFeeMinor: bigint;
  commissionMinor: bigint;
  reportedCollectedMinor: bigint;
  totalRemittedGrossMinor: bigint;
  totalDeductionsMinor: bigint;
  totalBankCreditMinor: bigint;
  outstandingMinor: bigint;
  status: CourierCodStatus;
  remittances: PersistedPhase7CourierRemittance[];
  createdAt: string;
  updatedAt: string;
}

/* ============================================================================
 * Repository #22: PHASE7_COURIER_REPOSITORY
 * ============================================================================ */

export interface IPhase7CourierRepository {
  // Providers
  listProviders(filter?: { isActive?: boolean }, tx?: PersistenceTx): Promise<PersistedCourierProvider[]>;
  findProviderByCode(code: string, tx?: PersistenceTx): Promise<PersistedCourierProvider | null>;
  createProvider(
    input: Omit<
      PersistedCourierProvider,
      | 'id'
      | 'configVersion'
      | 'circuitState'
      | 'consecutiveFailures'
      | 'lastHealthCheckAt'
      | 'lastHealthStatus'
      | 'lastErrorMessage'
      | 'lastErrorAt'
      | 'createdAt'
      | 'updatedAt'
    >,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierProvider>;
  updateProvider(
    code: string,
    patch: Partial<
      Omit<PersistedCourierProvider, 'id' | 'code' | 'createdAt' | 'updatedAt'> & {
        incrementConfigVersion?: boolean;
      }
    >,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierProvider>;

  // Rate Quotes
  createRateQuote(
    input: Omit<PersistedCourierRateQuote, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierRateQuote>;
  findRateQuoteById(id: string, tx?: PersistenceTx): Promise<PersistedCourierRateQuote | null>;
  markQuoteConsumed(id: string, shipmentId: string, tx?: PersistenceTx): Promise<void>;
  listRateQuotes(
    filter: { sellerId?: string; providerCode?: string },
    pagination: PaginationParams<'createdAt' | 'estimatedChargeMinor'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierRateQuote>>;

  // Parcels
  createParcel(
    input: Omit<PersistedCourierParcel, 'id' | 'version' | 'createdAt' | 'updatedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierParcel>;
  findParcelById(id: string, tx?: PersistenceTx): Promise<PersistedCourierParcel | null>;
  listParcelsBySellerOrder(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierParcel[]>;
  updateParcelOptimistic(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      carrierShipmentId: string | null;
      weightGrams: number;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      packageCount: number;
      declaredValueMinor: bigint;
      itemDescription: string;
      shipmentCategory: string;
      handlingInstructions: string | null;
      isPackedConfirmed: boolean;
      packedAt: Date | null;
      packedByUserId: string | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierParcel>;

  // Shipments
  findShipmentById(id: string, tx?: PersistenceTx): Promise<PersistedPhase7Shipment | null>;
  findShipmentByAwb(awbNumber: string, tx?: PersistenceTx): Promise<PersistedPhase7Shipment | null>;
  findShipmentByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment | null>;
  findActiveShipmentBySellerOrderId(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment | null>;
  createShipment(
    input: Omit<PersistedPhase7Shipment, 'id' | 'version' | 'createdAt' | 'updatedAt'> & {
      id?: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment>;
  updateShipmentOptimistic(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      providerId: string | null;
      carrierCode: string;
      serviceCode: string;
      providerShipmentRef: string | null;
      awbNumber: string;
      bookingState: string;
      status: CarrierShipmentStatus;
      normalizedStatus: CourierNormalizedStatus;
      trackingUrl: string | null;
      labelBucket: string | null;
      labelObjectKey: string | null;
      labelFormat: string | null;
      labelGeneratedAt: Date | null;
      estimatedDeliveryAt: Date | null;
      dispatchedAt: Date | null;
      deliveredAt: Date | null;
      rtoInitiatedAt: Date | null;
      returnedToSellerAt: Date | null;
      cancelledAt: Date | null;
      cancellationReason: string | null;
      lastWebhookEventAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment>;
  listShipments(
    filter: {
      sellerId?: string;
      orderGroupId?: string;
      carrierCode?: string;
      normalizedStatus?: CourierNormalizedStatus;
      rtoOnly?: boolean;
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'normalizedStatus' | 'codAmountMinor'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase7Shipment>>;

  // Pickups
  createPickup(
    input: Omit<PersistedCourierPickup, 'id' | 'version' | 'createdAt' | 'updatedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierPickup>;
  findPickupById(id: string, tx?: PersistenceTx): Promise<PersistedCourierPickup | null>;
  findPickupByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierPickup | null>;
  updatePickupOptimistic(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      providerPickupRef: string | null;
      scheduledWindowStart: Date;
      scheduledWindowEnd: Date;
      status: CourierPickupStatus;
      failureReason: string | null;
      pickedUpAt: Date | null;
      cancelledAt: Date | null;
      providerResponseJson: Record<string, unknown> | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierPickup>;
  listPickups(
    filter: { sellerId?: string; carrierShipmentId?: string; status?: CourierPickupStatus },
    pagination: PaginationParams<'createdAt' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierPickup>>;

  // Tracking Events
  findTrackingEventByRef(
    carrierShipmentId: string,
    providerEventRef: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierTrackingEvent | null>;
  createTrackingEvent(
    input: Omit<PersistedCourierTrackingEvent, 'id' | 'receivedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierTrackingEvent>;
  listTrackingEvents(
    carrierShipmentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierTrackingEvent[]>;

  // Webhook Events
  findWebhookEventById(id: string, tx?: PersistenceTx): Promise<PersistedCourierWebhookEvent | null>;
  findWebhookEventByProviderRef(
    providerCode: string,
    providerEventId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierWebhookEvent | null>;
  createWebhookEvent(
    input: Omit<PersistedCourierWebhookEvent, 'id' | 'receivedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierWebhookEvent>;
  updateWebhookEvent(
    id: string,
    patch: Partial<{
      carrierShipmentId: string | null;
      status: CourierWebhookStatus;
      attempts: number;
      lastError: string | null;
      processedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierWebhookEvent>;
  listWebhookEvents(
    filter: { providerCode?: string; status?: CourierWebhookStatus; failedOnly?: boolean },
    pagination: PaginationParams<'receivedAt' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierWebhookEvent>>;

  // Exceptions
  createException(
    input: Omit<PersistedCourierException, 'id' | 'occurredAt' | 'resolvedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierException>;
  findExceptionById(id: string, tx?: PersistenceTx): Promise<PersistedCourierException | null>;
  updateException(
    id: string,
    patch: Partial<{
      resolutionStatus: CourierExceptionResolutionStatus;
      resolutionNote: string | null;
      sellerNotified: boolean;
      resolvedByAdminId: string | null;
      resolvedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierException>;
  listExceptions(
    filter: {
      sellerId?: string;
      carrierShipmentId?: string;
      resolutionStatus?: CourierExceptionResolutionStatus;
    },
    pagination: PaginationParams<'occurredAt' | 'resolutionStatus'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierException>>;

  // Integration Logs
  createIntegrationLog(
    input: Omit<PersistedCourierIntegrationLog, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierIntegrationLog>;
  listIntegrationLogs(
    filter: { providerCode?: string; successOnly?: boolean; failedOnly?: boolean },
    pagination: PaginationParams<'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierIntegrationLog>>;

  // Courier COD Accounts & 1:N Remittances (Two-Stage Verification)
  findCourierCodByShipmentId(
    carrierShipmentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierCodAccount | null>;
  listCourierCodAccounts(
    filter: { sellerId?: string; carrierCode?: string; status?: CourierCodStatus },
    pagination: PaginationParams<'createdAt' | 'outstandingMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase7CourierCodAccount>>;
  findRemittanceById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance | null>;
  findRemittanceByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance | null>;
  findRemittanceByProviderRef(
    ref: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance | null>;
  createCourierRemittanceRecord(
    input: Omit<PersistedPhase7CourierRemittance, 'id' | 'version' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance>;
  updateRemittanceOptimistic(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      bankUtr: string | null;
      remittanceStatus: CourierRemittanceVerificationStatus;
      ledgerTransactionId: string | null;
      disputeNote: string | null;
      reconciledByAdminId: string | null;
      verifiedByAdminId: string | null;
      reconciledAt: Date | null;
      verifiedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance>;
  listCourierRemittances(
    filter: {
      carrierShipmentId?: string;
      sellerId?: string;
      remittanceStatus?: CourierRemittanceVerificationStatus;
    },
    pagination: PaginationParams<'createdAt' | 'remittedGrossMinor' | 'remittanceStatus'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase7CourierRemittance>>;
}

export const PHASE7_COURIER_REPOSITORY = Symbol('DC_PHASE7_COURIER_REPOSITORY');
