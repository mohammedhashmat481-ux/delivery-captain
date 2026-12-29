import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { CarrierShipmentStatus, Prisma } from '@prisma/client';
import {
  CourierCodStatus,
  CourierExceptionResolutionStatus,
  CourierExceptionType,
  CourierNormalizedStatus,
  CourierPickupStatus,
  CourierRemittanceVerificationStatus,
  CourierWebhookStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { PersistenceTx } from '../interfaces';
import {
  IPhase7CourierRepository,
  PersistedCourierException,
  PersistedCourierIntegrationLog,
  PersistedCourierParcel,
  PersistedCourierPickup,
  PersistedCourierProvider,
  PersistedCourierRateQuote,
  PersistedCourierTrackingEvent,
  PersistedCourierWebhookEvent,
  PersistedPhase7CourierCodAccount,
  PersistedPhase7CourierRemittance,
  PersistedPhase7Shipment,
} from '../phase7.interfaces';

function toStrArray(val: Prisma.JsonValue): string[] {
  return Array.isArray(val) ? val.map((v) => String(v)) : [];
}

function toRecord(val: Prisma.JsonValue | null): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
}

function mapProvider(
  r: Prisma.CourierProviderGetPayload<Record<string, never>>,
): PersistedCourierProvider {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    adapterType: r.adapterType,
    isActive: r.isActive,
    isMockProvider: r.isMockProvider,
    supportedServices: toStrArray(r.supportedServicesJson),
    supportedRegions: toStrArray(r.supportedRegionsJson),
    supportsCod: r.supportsCod,
    supportsPrepaid: r.supportsPrepaid,
    supportsReversePickup: r.supportsReversePickup,
    supportsTracking: r.supportsTracking,
    maxWeightGrams: r.maxWeightGrams,
    maxLengthCm: Number(r.maxLengthCm),
    maxWidthCm: Number(r.maxWidthCm),
    maxHeightCm: Number(r.maxHeightCm),
    configVersion: r.configVersion,
    credentialRef: r.credentialRef,
    webhookSecretRef: r.webhookSecretRef,
    timeoutMs: r.timeoutMs,
    maxRetries: r.maxRetries,
    rateLimitPerMinute: r.rateLimitPerMinute,
    circuitState: r.circuitState,
    consecutiveFailures: r.consecutiveFailures,
    lastHealthCheckAt: r.lastHealthCheckAt ? r.lastHealthCheckAt.toISOString() : null,
    lastHealthStatus: r.lastHealthStatus,
    lastErrorMessage: r.lastErrorMessage,
    lastErrorAt: r.lastErrorAt ? r.lastErrorAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapQuote(
  r: Prisma.CourierRateQuoteGetPayload<Record<string, never>>,
): PersistedCourierRateQuote {
  return {
    id: r.id,
    quoteCode: r.quoteCode,
    providerCode: r.providerCode,
    serviceCode: r.serviceCode,
    sellerId: r.sellerId,
    branchId: r.branchId,
    pickupPincode: r.pickupPincode,
    dropPincode: r.dropPincode,
    weightGrams: r.weightGrams,
    lengthCm: Number(r.lengthCm),
    widthCm: Number(r.widthCm),
    heightCm: Number(r.heightCm),
    declaredValueMinor: r.declaredValueMinor,
    isCod: r.isCod,
    codAmountMinor: r.codAmountMinor,
    serviceable: r.serviceable,
    codAvailable: r.codAvailable,
    estimatedChargeMinor: r.estimatedChargeMinor,
    estimatedDaysMin: r.estimatedDaysMin,
    estimatedDaysMax: r.estimatedDaysMax,
    failureReason: r.failureReason,
    isMockQuote: r.isMockQuote,
    providerQuoteRef: r.providerQuoteRef,
    expiresAt: r.expiresAt.toISOString(),
    consumedByShipmentId: r.consumedByShipmentId,
    createdAt: r.createdAt.toISOString(),
  };
}

function mapParcel(
  r: Prisma.CourierParcelGetPayload<Record<string, never>>,
): PersistedCourierParcel {
  return {
    id: r.id,
    parcelReference: r.parcelReference,
    sellerOrderId: r.sellerOrderId,
    carrierShipmentId: r.carrierShipmentId,
    sellerId: r.sellerId,
    branchId: r.branchId,
    weightGrams: r.weightGrams,
    lengthCm: Number(r.lengthCm),
    widthCm: Number(r.widthCm),
    heightCm: Number(r.heightCm),
    packageCount: r.packageCount,
    declaredValueMinor: r.declaredValueMinor,
    itemDescription: r.itemDescription,
    shipmentCategory: r.shipmentCategory,
    handlingInstructions: r.handlingInstructions,
    isPackedConfirmed: r.isPackedConfirmed,
    packedAt: r.packedAt ? r.packedAt.toISOString() : null,
    packedByUserId: r.packedByUserId,
    version: r.version,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapShipment(
  r: Prisma.CarrierShipmentGetPayload<Record<string, never>>,
): PersistedPhase7Shipment {
  return {
    id: r.id,
    orderGroupId: r.orderGroupId,
    fulfilmentGroupId: r.fulfilmentGroupId,
    sellerOrderId: r.sellerOrderId,
    sellerId: r.sellerId,
    branchId: r.branchId,
    providerId: r.providerId,
    carrierCode: r.carrierCode,
    serviceCode: r.serviceCode,
    quoteId: r.quoteId,
    carrierAdapterName: r.carrierAdapterName,
    isMockShipment: r.isMockShipment,
    providerShipmentRef: r.providerShipmentRef,
    awbNumber: r.awbNumber,
    idempotencyKey: r.idempotencyKey,
    bookingState: r.bookingState,
    isCod: r.isCod,
    codAmountMinor: r.codAmountMinor,
    shippingChargeMinor: r.shippingChargeMinor,
    pickupAddressJson: toRecord(r.pickupAddressJson),
    dropAddressJson: toRecord(r.dropAddressJson),
    packageSummaryJson: toRecord(r.packageSummaryJson),
    status: r.status as CarrierShipmentStatus,
    normalizedStatus: r.normalizedStatus as CourierNormalizedStatus,
    trackingUrl: r.trackingUrl,
    labelBucket: r.labelBucket,
    labelObjectKey: r.labelObjectKey,
    labelFormat: r.labelFormat,
    labelGeneratedAt: r.labelGeneratedAt ? r.labelGeneratedAt.toISOString() : null,
    estimatedDeliveryAt: r.estimatedDeliveryAt ? r.estimatedDeliveryAt.toISOString() : null,
    dispatchedAt: r.dispatchedAt ? r.dispatchedAt.toISOString() : null,
    deliveredAt: r.deliveredAt ? r.deliveredAt.toISOString() : null,
    rtoInitiatedAt: r.rtoInitiatedAt ? r.rtoInitiatedAt.toISOString() : null,
    returnedToSellerAt: r.returnedToSellerAt ? r.returnedToSellerAt.toISOString() : null,
    cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
    cancellationReason: r.cancellationReason,
    lastWebhookEventAt: r.lastWebhookEventAt ? r.lastWebhookEventAt.toISOString() : null,
    version: r.version,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapPickup(
  r: Prisma.CourierPickupGetPayload<Record<string, never>>,
): PersistedCourierPickup {
  return {
    id: r.id,
    carrierShipmentId: r.carrierShipmentId,
    providerCode: r.providerCode,
    sellerId: r.sellerId,
    branchId: r.branchId,
    idempotencyKey: r.idempotencyKey,
    providerPickupRef: r.providerPickupRef,
    scheduledWindowStart: r.scheduledWindowStart.toISOString(),
    scheduledWindowEnd: r.scheduledWindowEnd.toISOString(),
    status: r.status as CourierPickupStatus,
    failureReason: r.failureReason,
    pickedUpAt: r.pickedUpAt ? r.pickedUpAt.toISOString() : null,
    cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
    providerResponseJson: toRecord(r.providerResponseJson),
    isMockPickup: r.isMockPickup,
    version: r.version,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapTracking(
  r: Prisma.CourierTrackingEventGetPayload<Record<string, never>>,
): PersistedCourierTrackingEvent {
  return {
    id: r.id,
    carrierShipmentId: r.carrierShipmentId,
    providerCode: r.providerCode,
    providerEventRef: r.providerEventRef,
    originalProviderStatus: r.originalProviderStatus,
    normalizedStatus: r.normalizedStatus as CourierNormalizedStatus,
    eventTimestamp: r.eventTimestamp.toISOString(),
    receivedAt: r.receivedAt.toISOString(),
    locationText: r.locationText,
    eventDescription: r.eventDescription,
    source: r.source,
    processingOutcome: r.processingOutcome,
  };
}

function mapWebhook(
  r: Prisma.CourierWebhookEventGetPayload<Record<string, never>>,
): PersistedCourierWebhookEvent {
  return {
    id: r.id,
    providerCode: r.providerCode,
    providerEventId: r.providerEventId,
    carrierShipmentId: r.carrierShipmentId,
    awbNumber: r.awbNumber,
    eventType: r.eventType,
    signatureVerified: r.signatureVerified,
    timestampValid: r.timestampValid,
    payloadHash: r.payloadHash,
    payloadSummaryJson: toRecord(r.payloadSummaryJson) ?? {},
    status: r.status as CourierWebhookStatus,
    attempts: r.attempts,
    maxAttempts: r.maxAttempts,
    lastError: r.lastError,
    correlationId: r.correlationId,
    receivedAt: r.receivedAt.toISOString(),
    processedAt: r.processedAt ? r.processedAt.toISOString() : null,
  };
}

function mapException(
  r: Prisma.CourierShipmentExceptionGetPayload<Record<string, never>>,
): PersistedCourierException {
  return {
    id: r.id,
    carrierShipmentId: r.carrierShipmentId,
    sellerOrderId: r.sellerOrderId,
    sellerId: r.sellerId,
    providerCode: r.providerCode,
    exceptionType: r.exceptionType as CourierExceptionType,
    reason: r.reason,
    providerReference: r.providerReference,
    resolutionStatus: r.resolutionStatus as CourierExceptionResolutionStatus,
    resolutionNote: r.resolutionNote,
    sellerNotified: r.sellerNotified,
    resolvedByAdminId: r.resolvedByAdminId,
    occurredAt: r.occurredAt.toISOString(),
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
  };
}

function mapLog(
  r: Prisma.CourierIntegrationLogGetPayload<Record<string, never>>,
): PersistedCourierIntegrationLog {
  return {
    id: r.id,
    providerCode: r.providerCode,
    operation: r.operation,
    correlationId: r.correlationId,
    carrierShipmentId: r.carrierShipmentId,
    success: r.success,
    httpStatus: r.httpStatus,
    latencyMs: r.latencyMs,
    errorCode: r.errorCode,
    errorMessage: r.errorMessage,
    isMock: r.isMock,
    createdAt: r.createdAt.toISOString(),
  };
}

function mapRemittance(
  r: Prisma.CourierRemittanceTransactionGetPayload<Record<string, never>>,
): PersistedPhase7CourierRemittance {
  return {
    id: r.id,
    courierCodAccountId: r.courierCodAccountId,
    carrierShipmentId: r.carrierShipmentId,
    providerRemittanceRef: r.providerRemittanceRef,
    idempotencyKey: r.idempotencyKey,
    bankUtr: r.bankUtr,
    remittedGrossMinor: r.remittedGrossMinor,
    deductionsMinor: r.deductionsMinor,
    bankCreditMinor: r.bankCreditMinor,
    remittanceStatus: r.remittanceStatus as CourierRemittanceVerificationStatus,
    evidenceRef: r.evidenceRef,
    ledgerTransactionId: r.ledgerTransactionId,
    reversesRemittanceId: r.reversesRemittanceId,
    isReversal: r.isReversal,
    disputeNote: r.disputeNote,
    reconciledByAdminId: r.reconciledByAdminId,
    verifiedByAdminId: r.verifiedByAdminId,
    remittedAt: r.remittedAt ? r.remittedAt.toISOString() : null,
    reconciledAt: r.reconciledAt ? r.reconciledAt.toISOString() : null,
    verifiedAt: r.verifiedAt ? r.verifiedAt.toISOString() : null,
    version: r.version,
    createdAt: r.createdAt.toISOString(),
  };
}

function mapCodAccount(
  r: Prisma.CourierCodAccountGetPayload<{ include: { remittanceTransactions: true } }>,
): PersistedPhase7CourierCodAccount {
  return {
    id: r.id,
    orderGroupId: r.orderGroupId,
    sellerOrderId: r.sellerOrderId,
    sellerId: r.sellerId,
    carrierShipmentId: r.carrierShipmentId,
    carrierCode: r.carrierCode,
    awbNumber: r.awbNumber,
    expectedCodMinor: r.expectedCodMinor,
    shippingFeeMinor: r.shippingFeeMinor,
    commissionMinor: r.commissionMinor,
    reportedCollectedMinor: r.reportedCollectedMinor,
    totalRemittedGrossMinor: r.totalRemittedGrossMinor,
    totalDeductionsMinor: r.totalDeductionsMinor,
    totalBankCreditMinor: r.totalBankCreditMinor,
    outstandingMinor: r.outstandingMinor,
    status: r.status as CourierCodStatus,
    remittances: r.remittanceTransactions.map(mapRemittance),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrismaPhase7CourierRepository implements IPhase7CourierRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /* --- Providers --- */

  async listProviders(
    filter?: { isActive?: boolean },
    tx?: PersistenceTx,
  ): Promise<PersistedCourierProvider[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.courierProvider.findMany({
      where: filter?.isActive !== undefined ? { isActive: filter.isActive } : {},
      orderBy: { code: 'asc' },
    });
    return rows.map(mapProvider);
  }

  async findProviderByCode(
    code: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierProvider | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierProvider.findUnique({ where: { code } });
    return row ? mapProvider(row) : null;
  }

  async createProvider(
    input: Parameters<IPhase7CourierRepository['createProvider']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierProvider> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierProvider.create({
      data: {
        code: input.code,
        name: input.name,
        adapterType: input.adapterType,
        isActive: input.isActive,
        isMockProvider: input.isMockProvider,
        supportedServicesJson: input.supportedServices as Prisma.InputJsonValue,
        supportedRegionsJson: input.supportedRegions as Prisma.InputJsonValue,
        supportsCod: input.supportsCod,
        supportsPrepaid: input.supportsPrepaid,
        supportsReversePickup: input.supportsReversePickup,
        supportsTracking: input.supportsTracking,
        maxWeightGrams: input.maxWeightGrams,
        maxLengthCm: input.maxLengthCm,
        maxWidthCm: input.maxWidthCm,
        maxHeightCm: input.maxHeightCm,
        credentialRef: input.credentialRef,
        webhookSecretRef: input.webhookSecretRef,
        timeoutMs: input.timeoutMs,
        maxRetries: input.maxRetries,
        rateLimitPerMinute: input.rateLimitPerMinute,
      },
    });
    return mapProvider(row);
  }

  async updateProvider(
    code: string,
    patch: Parameters<IPhase7CourierRepository['updateProvider']>[1],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierProvider> {
    const db = this.prisma.resolveClient(tx);
    const { incrementConfigVersion, supportedServices, supportedRegions, ...rest } = patch;
    const row = await db.courierProvider.update({
      where: { code },
      data: {
        ...(rest.name !== undefined ? { name: rest.name } : {}),
        ...(rest.adapterType !== undefined ? { adapterType: rest.adapterType } : {}),
        ...(rest.isActive !== undefined ? { isActive: rest.isActive } : {}),
        ...(supportedServices !== undefined
          ? { supportedServicesJson: supportedServices as Prisma.InputJsonValue }
          : {}),
        ...(supportedRegions !== undefined
          ? { supportedRegionsJson: supportedRegions as Prisma.InputJsonValue }
          : {}),
        ...(rest.supportsCod !== undefined ? { supportsCod: rest.supportsCod } : {}),
        ...(rest.supportsPrepaid !== undefined ? { supportsPrepaid: rest.supportsPrepaid } : {}),
        ...(rest.supportsReversePickup !== undefined
          ? { supportsReversePickup: rest.supportsReversePickup }
          : {}),
        ...(rest.supportsTracking !== undefined ? { supportsTracking: rest.supportsTracking } : {}),
        ...(rest.maxWeightGrams !== undefined ? { maxWeightGrams: rest.maxWeightGrams } : {}),
        ...(rest.maxLengthCm !== undefined ? { maxLengthCm: rest.maxLengthCm } : {}),
        ...(rest.maxWidthCm !== undefined ? { maxWidthCm: rest.maxWidthCm } : {}),
        ...(rest.maxHeightCm !== undefined ? { maxHeightCm: rest.maxHeightCm } : {}),
        ...(rest.credentialRef !== undefined ? { credentialRef: rest.credentialRef } : {}),
        ...(rest.webhookSecretRef !== undefined ? { webhookSecretRef: rest.webhookSecretRef } : {}),
        ...(rest.timeoutMs !== undefined ? { timeoutMs: rest.timeoutMs } : {}),
        ...(rest.maxRetries !== undefined ? { maxRetries: rest.maxRetries } : {}),
        ...(rest.rateLimitPerMinute !== undefined
          ? { rateLimitPerMinute: rest.rateLimitPerMinute }
          : {}),
        ...(rest.circuitState !== undefined ? { circuitState: rest.circuitState } : {}),
        ...(rest.consecutiveFailures !== undefined
          ? { consecutiveFailures: rest.consecutiveFailures }
          : {}),
        ...(rest.lastHealthCheckAt !== undefined
          ? { lastHealthCheckAt: rest.lastHealthCheckAt ? new Date(rest.lastHealthCheckAt) : null }
          : {}),
        ...(rest.lastHealthStatus !== undefined ? { lastHealthStatus: rest.lastHealthStatus } : {}),
        ...(rest.lastErrorMessage !== undefined ? { lastErrorMessage: rest.lastErrorMessage } : {}),
        ...(rest.lastErrorAt !== undefined
          ? { lastErrorAt: rest.lastErrorAt ? new Date(rest.lastErrorAt) : null }
          : {}),
        ...(incrementConfigVersion ? { configVersion: { increment: 1 } } : {}),
      },
    });
    return mapProvider(row);
  }

  /* --- Rate Quotes --- */

  async createRateQuote(
    input: Parameters<IPhase7CourierRepository['createRateQuote']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierRateQuote> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRateQuote.create({
      data: {
        quoteCode: input.quoteCode,
        providerCode: input.providerCode,
        serviceCode: input.serviceCode,
        sellerId: input.sellerId,
        branchId: input.branchId,
        pickupPincode: input.pickupPincode,
        dropPincode: input.dropPincode,
        weightGrams: input.weightGrams,
        lengthCm: input.lengthCm,
        widthCm: input.widthCm,
        heightCm: input.heightCm,
        declaredValueMinor: input.declaredValueMinor,
        isCod: input.isCod,
        codAmountMinor: input.codAmountMinor,
        serviceable: input.serviceable,
        codAvailable: input.codAvailable,
        estimatedChargeMinor: input.estimatedChargeMinor,
        estimatedDaysMin: input.estimatedDaysMin,
        estimatedDaysMax: input.estimatedDaysMax,
        failureReason: input.failureReason,
        isMockQuote: input.isMockQuote,
        providerQuoteRef: input.providerQuoteRef,
        expiresAt: new Date(input.expiresAt),
        consumedByShipmentId: input.consumedByShipmentId,
      },
    });
    return mapQuote(row);
  }

  async findRateQuoteById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierRateQuote | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRateQuote.findUnique({ where: { id } });
    return row ? mapQuote(row) : null;
  }

  async markQuoteConsumed(id: string, shipmentId: string, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.courierRateQuote.update({
      where: { id },
      data: { consumedByShipmentId: shipmentId },
    });
  }

  async listRateQuotes(
    filter: { sellerId?: string; providerCode?: string },
    pagination: PaginationParams<'createdAt' | 'estimatedChargeMinor'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierRateQuote>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CourierRateQuoteWhereInput = {
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.providerCode ? { providerCode: filter.providerCode } : {}),
    };
    const [rows, total] = await Promise.all([
      db.courierRateQuote.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.courierRateQuote.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapQuote), total, pagination);
  }

  /* --- Parcels --- */

  async createParcel(
    input: Parameters<IPhase7CourierRepository['createParcel']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierParcel> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierParcel.create({
      data: {
        parcelReference: input.parcelReference,
        sellerOrderId: input.sellerOrderId,
        carrierShipmentId: input.carrierShipmentId,
        sellerId: input.sellerId,
        branchId: input.branchId,
        weightGrams: input.weightGrams,
        lengthCm: input.lengthCm,
        widthCm: input.widthCm,
        heightCm: input.heightCm,
        packageCount: input.packageCount,
        declaredValueMinor: input.declaredValueMinor,
        itemDescription: input.itemDescription,
        shipmentCategory: input.shipmentCategory,
        handlingInstructions: input.handlingInstructions,
        isPackedConfirmed: input.isPackedConfirmed,
        packedAt: input.packedAt ? new Date(input.packedAt) : null,
        packedByUserId: input.packedByUserId,
      },
    });
    return mapParcel(row);
  }

  async findParcelById(id: string, tx?: PersistenceTx): Promise<PersistedCourierParcel | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierParcel.findUnique({ where: { id } });
    return row ? mapParcel(row) : null;
  }

  async listParcelsBySellerOrder(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierParcel[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.courierParcel.findMany({
      where: { sellerOrderId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapParcel);
  }

  async updateParcelOptimistic(
    id: string,
    expectedVersion: number,
    patch: Parameters<IPhase7CourierRepository['updateParcelOptimistic']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierParcel> {
    const db = this.prisma.resolveClient(tx);
    const updated = await db.courierParcel.updateMany({
      where: { id, version: expectedVersion },
      data: { ...patch, version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: 'CONCURRENT_PARCEL_MODIFICATION',
        message: 'Parcel was modified concurrently. Refresh and retry.',
      });
    }
    const row = await db.courierParcel.findUniqueOrThrow({ where: { id } });
    return mapParcel(row);
  }

  /* --- Shipments --- */

  async findShipmentById(id: string, tx?: PersistenceTx): Promise<PersistedPhase7Shipment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.carrierShipment.findUnique({ where: { id } });
    return row ? mapShipment(row) : null;
  }

  async findShipmentByAwb(
    awbNumber: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.carrierShipment.findUnique({ where: { awbNumber } });
    return row ? mapShipment(row) : null;
  }

  async findShipmentByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.carrierShipment.findUnique({ where: { idempotencyKey: key } });
    return row ? mapShipment(row) : null;
  }

  async findActiveShipmentBySellerOrderId(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.carrierShipment.findFirst({
      where: {
        sellerOrderId,
        normalizedStatus: { not: 'CANCELLED' },
      },
      orderBy: { createdAt: 'desc' },
    });
    return row ? mapShipment(row) : null;
  }

  async createShipment(
    input: Parameters<IPhase7CourierRepository['createShipment']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.carrierShipment.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        orderGroupId: input.orderGroupId,
        fulfilmentGroupId: input.fulfilmentGroupId,
        sellerOrderId: input.sellerOrderId,
        sellerId: input.sellerId,
        branchId: input.branchId,
        providerId: input.providerId,
        carrierCode: input.carrierCode,
        serviceCode: input.serviceCode,
        quoteId: input.quoteId,
        carrierAdapterName: input.carrierAdapterName,
        isMockShipment: input.isMockShipment,
        providerShipmentRef: input.providerShipmentRef,
        awbNumber: input.awbNumber,
        idempotencyKey: input.idempotencyKey,
        bookingState: input.bookingState,
        isCod: input.isCod,
        codAmountMinor: input.codAmountMinor,
        shippingChargeMinor: input.shippingChargeMinor,
        pickupAddressJson: (input.pickupAddressJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        dropAddressJson: (input.dropAddressJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        packageSummaryJson: (input.packageSummaryJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        status: input.status,
        normalizedStatus: input.normalizedStatus,
        trackingUrl: input.trackingUrl,
        labelBucket: input.labelBucket,
        labelObjectKey: input.labelObjectKey,
        labelFormat: input.labelFormat,
        labelGeneratedAt: input.labelGeneratedAt ? new Date(input.labelGeneratedAt) : null,
        estimatedDeliveryAt: input.estimatedDeliveryAt ? new Date(input.estimatedDeliveryAt) : null,
      },
    });
    return mapShipment(row);
  }

  async updateShipmentOptimistic(
    id: string,
    expectedVersion: number,
    patch: Parameters<IPhase7CourierRepository['updateShipmentOptimistic']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7Shipment> {
    const db = this.prisma.resolveClient(tx);
    const updated = await db.carrierShipment.updateMany({
      where: { id, version: expectedVersion },
      data: { ...patch, version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: 'CONCURRENT_SHIPMENT_MODIFICATION',
        message: 'Carrier shipment was modified concurrently. Refresh and retry.',
      });
    }
    const row = await db.carrierShipment.findUniqueOrThrow({ where: { id } });
    return mapShipment(row);
  }

  async listShipments(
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
  ): Promise<PaginatedResult<PersistedPhase7Shipment>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CarrierShipmentWhereInput = {
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.orderGroupId ? { orderGroupId: filter.orderGroupId } : {}),
      ...(filter.carrierCode ? { carrierCode: filter.carrierCode } : {}),
      ...(filter.normalizedStatus ? { normalizedStatus: filter.normalizedStatus } : {}),
      ...(filter.rtoOnly
        ? { normalizedStatus: { in: ['RTO_INITIATED', 'RTO_IN_TRANSIT', 'RETURNED_TO_SELLER'] } }
        : {}),
      ...(filter.search
        ? {
            OR: [
              { awbNumber: { contains: filter.search, mode: 'insensitive' } },
              { orderGroupId: { contains: filter.search, mode: 'insensitive' } },
              { sellerOrderId: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.carrierShipment.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.carrierShipment.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapShipment), total, pagination);
  }

  /* --- Pickups --- */

  async createPickup(
    input: Parameters<IPhase7CourierRepository['createPickup']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierPickup> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierPickup.create({
      data: {
        carrierShipmentId: input.carrierShipmentId,
        providerCode: input.providerCode,
        sellerId: input.sellerId,
        branchId: input.branchId,
        idempotencyKey: input.idempotencyKey,
        providerPickupRef: input.providerPickupRef,
        scheduledWindowStart: new Date(input.scheduledWindowStart),
        scheduledWindowEnd: new Date(input.scheduledWindowEnd),
        status: input.status,
        failureReason: input.failureReason,
        pickedUpAt: input.pickedUpAt ? new Date(input.pickedUpAt) : null,
        cancelledAt: input.cancelledAt ? new Date(input.cancelledAt) : null,
        providerResponseJson: (input.providerResponseJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        isMockPickup: input.isMockPickup,
      },
    });
    return mapPickup(row);
  }

  async findPickupById(id: string, tx?: PersistenceTx): Promise<PersistedCourierPickup | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierPickup.findUnique({ where: { id } });
    return row ? mapPickup(row) : null;
  }

  async findPickupByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierPickup | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierPickup.findUnique({ where: { idempotencyKey: key } });
    return row ? mapPickup(row) : null;
  }

  async updatePickupOptimistic(
    id: string,
    expectedVersion: number,
    patch: Parameters<IPhase7CourierRepository['updatePickupOptimistic']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierPickup> {
    const db = this.prisma.resolveClient(tx);
    const { providerResponseJson, ...rest } = patch;
    const updated = await db.courierPickup.updateMany({
      where: { id, version: expectedVersion },
      data: {
        ...rest,
        ...(providerResponseJson !== undefined
          ? { providerResponseJson: (providerResponseJson ?? Prisma.JsonNull) as Prisma.InputJsonValue }
          : {}),
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: 'CONCURRENT_PICKUP_MODIFICATION',
        message: 'Courier pickup was modified concurrently.',
      });
    }
    const row = await db.courierPickup.findUniqueOrThrow({ where: { id } });
    return mapPickup(row);
  }

  async listPickups(
    filter: { sellerId?: string; carrierShipmentId?: string; status?: CourierPickupStatus },
    pagination: PaginationParams<'createdAt' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierPickup>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CourierPickupWhereInput = {
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.carrierShipmentId ? { carrierShipmentId: filter.carrierShipmentId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    };
    const [rows, total] = await Promise.all([
      db.courierPickup.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.courierPickup.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapPickup), total, pagination);
  }

  /* --- Tracking Events --- */

  async findTrackingEventByRef(
    carrierShipmentId: string,
    providerEventRef: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierTrackingEvent | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierTrackingEvent.findUnique({
      where: { carrierShipmentId_providerEventRef: { carrierShipmentId, providerEventRef } },
    });
    return row ? mapTracking(row) : null;
  }

  async createTrackingEvent(
    input: Parameters<IPhase7CourierRepository['createTrackingEvent']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierTrackingEvent> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierTrackingEvent.create({
      data: {
        carrierShipmentId: input.carrierShipmentId,
        providerCode: input.providerCode,
        providerEventRef: input.providerEventRef,
        originalProviderStatus: input.originalProviderStatus,
        normalizedStatus: input.normalizedStatus,
        eventTimestamp: new Date(input.eventTimestamp),
        locationText: input.locationText,
        eventDescription: input.eventDescription,
        source: input.source,
        processingOutcome: input.processingOutcome,
      },
    });
    return mapTracking(row);
  }

  async listTrackingEvents(
    carrierShipmentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierTrackingEvent[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.courierTrackingEvent.findMany({
      where: { carrierShipmentId },
      orderBy: { eventTimestamp: 'desc' },
    });
    return rows.map(mapTracking);
  }

  /* --- Webhook Events --- */

  async findWebhookEventById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierWebhookEvent | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierWebhookEvent.findUnique({ where: { id } });
    return row ? mapWebhook(row) : null;
  }

  async findWebhookEventByProviderRef(
    providerCode: string,
    providerEventId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierWebhookEvent | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierWebhookEvent.findUnique({
      where: { providerCode_providerEventId: { providerCode, providerEventId } },
    });
    return row ? mapWebhook(row) : null;
  }

  async createWebhookEvent(
    input: Parameters<IPhase7CourierRepository['createWebhookEvent']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierWebhookEvent> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierWebhookEvent.create({
      data: {
        providerCode: input.providerCode,
        providerEventId: input.providerEventId,
        carrierShipmentId: input.carrierShipmentId,
        awbNumber: input.awbNumber,
        eventType: input.eventType,
        signatureVerified: input.signatureVerified,
        timestampValid: input.timestampValid,
        payloadHash: input.payloadHash,
        payloadSummaryJson: input.payloadSummaryJson as Prisma.InputJsonValue,
        status: input.status,
        attempts: input.attempts,
        maxAttempts: input.maxAttempts,
        lastError: input.lastError,
        correlationId: input.correlationId,
        processedAt: input.processedAt ? new Date(input.processedAt) : null,
      },
    });
    return mapWebhook(row);
  }

  async updateWebhookEvent(
    id: string,
    patch: Parameters<IPhase7CourierRepository['updateWebhookEvent']>[1],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierWebhookEvent> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierWebhookEvent.update({ where: { id }, data: patch });
    return mapWebhook(row);
  }

  async listWebhookEvents(
    filter: { providerCode?: string; status?: CourierWebhookStatus; failedOnly?: boolean },
    pagination: PaginationParams<'receivedAt' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierWebhookEvent>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CourierWebhookEventWhereInput = {
      ...(filter.providerCode ? { providerCode: filter.providerCode } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.failedOnly ? { status: { in: ['FAILED', 'DEAD_LETTERED'] } } : {}),
    };
    const [rows, total] = await Promise.all([
      db.courierWebhookEvent.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.courierWebhookEvent.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapWebhook), total, pagination);
  }

  /* --- Exceptions --- */

  async createException(
    input: Parameters<IPhase7CourierRepository['createException']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierException> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierShipmentException.create({
      data: {
        carrierShipmentId: input.carrierShipmentId,
        sellerOrderId: input.sellerOrderId,
        sellerId: input.sellerId,
        providerCode: input.providerCode,
        exceptionType: input.exceptionType,
        reason: input.reason,
        providerReference: input.providerReference,
        resolutionStatus: input.resolutionStatus,
        resolutionNote: input.resolutionNote,
        sellerNotified: input.sellerNotified,
        resolvedByAdminId: input.resolvedByAdminId,
      },
    });
    return mapException(row);
  }

  async findExceptionById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierException | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierShipmentException.findUnique({ where: { id } });
    return row ? mapException(row) : null;
  }

  async updateException(
    id: string,
    patch: Parameters<IPhase7CourierRepository['updateException']>[1],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierException> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierShipmentException.update({ where: { id }, data: patch });
    return mapException(row);
  }

  async listExceptions(
    filter: {
      sellerId?: string;
      carrierShipmentId?: string;
      resolutionStatus?: CourierExceptionResolutionStatus;
    },
    pagination: PaginationParams<'occurredAt' | 'resolutionStatus'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierException>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CourierShipmentExceptionWhereInput = {
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.carrierShipmentId ? { carrierShipmentId: filter.carrierShipmentId } : {}),
      ...(filter.resolutionStatus ? { resolutionStatus: filter.resolutionStatus } : {}),
    };
    const [rows, total] = await Promise.all([
      db.courierShipmentException.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.courierShipmentException.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapException), total, pagination);
  }

  /* --- Integration Logs --- */

  async createIntegrationLog(
    input: Parameters<IPhase7CourierRepository['createIntegrationLog']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedCourierIntegrationLog> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierIntegrationLog.create({ data: input });
    return mapLog(row);
  }

  async listIntegrationLogs(
    filter: { providerCode?: string; successOnly?: boolean; failedOnly?: boolean },
    pagination: PaginationParams<'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedCourierIntegrationLog>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CourierIntegrationLogWhereInput = {
      ...(filter.providerCode ? { providerCode: filter.providerCode } : {}),
      ...(filter.successOnly ? { success: true } : {}),
      ...(filter.failedOnly ? { success: false } : {}),
    };
    const [rows, total] = await Promise.all([
      db.courierIntegrationLog.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.courierIntegrationLog.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapLog), total, pagination);
  }

  /* --- Courier COD & 1:N Remittances --- */

  async findCourierCodByShipmentId(
    carrierShipmentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierCodAccount | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierCodAccount.findUnique({
      where: { carrierShipmentId },
      include: { remittanceTransactions: { orderBy: { createdAt: 'asc' } } },
    });
    return row ? mapCodAccount(row) : null;
  }

  async listCourierCodAccounts(
    filter: { sellerId?: string; carrierCode?: string; status?: CourierCodStatus },
    pagination: PaginationParams<'createdAt' | 'outstandingMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase7CourierCodAccount>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CourierCodAccountWhereInput = {
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.carrierCode ? { carrierCode: filter.carrierCode } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    };
    const [rows, total] = await Promise.all([
      db.courierCodAccount.findMany({
        where,
        include: { remittanceTransactions: { orderBy: { createdAt: 'asc' } } },
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.courierCodAccount.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapCodAccount), total, pagination);
  }

  async findRemittanceById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRemittanceTransaction.findUnique({ where: { id } });
    return row ? mapRemittance(row) : null;
  }

  async findRemittanceByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRemittanceTransaction.findUnique({ where: { idempotencyKey: key } });
    return row ? mapRemittance(row) : null;
  }

  async findRemittanceByProviderRef(
    ref: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRemittanceTransaction.findUnique({
      where: { providerRemittanceRef: ref },
    });
    return row ? mapRemittance(row) : null;
  }

  async createCourierRemittanceRecord(
    input: Parameters<IPhase7CourierRepository['createCourierRemittanceRecord']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRemittanceTransaction.create({
      data: {
        courierCodAccountId: input.courierCodAccountId,
        carrierShipmentId: input.carrierShipmentId,
        providerRemittanceRef: input.providerRemittanceRef,
        idempotencyKey: input.idempotencyKey,
        bankUtr: input.bankUtr,
        remittedGrossMinor: input.remittedGrossMinor,
        deductionsMinor: input.deductionsMinor,
        bankCreditMinor: input.bankCreditMinor,
        remittanceStatus: input.remittanceStatus,
        evidenceRef: input.evidenceRef,
        ledgerTransactionId: input.ledgerTransactionId,
        reversesRemittanceId: input.reversesRemittanceId,
        isReversal: input.isReversal,
        disputeNote: input.disputeNote,
        reconciledByAdminId: input.reconciledByAdminId,
        verifiedByAdminId: input.verifiedByAdminId,
        remittedAt: input.remittedAt ? new Date(input.remittedAt) : null,
        reconciledAt: input.reconciledAt ? new Date(input.reconciledAt) : null,
        verifiedAt: input.verifiedAt ? new Date(input.verifiedAt) : null,
      },
    });
    return mapRemittance(row);
  }

  async updateRemittanceOptimistic(
    id: string,
    expectedVersion: number,
    patch: Parameters<IPhase7CourierRepository['updateRemittanceOptimistic']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedPhase7CourierRemittance> {
    const db = this.prisma.resolveClient(tx);
    const updated = await db.courierRemittanceTransaction.updateMany({
      where: { id, version: expectedVersion },
      data: { ...patch, version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: 'CONCURRENT_REMITTANCE_MODIFICATION',
        message: 'Courier remittance transaction was modified concurrently.',
      });
    }
    const row = await db.courierRemittanceTransaction.findUniqueOrThrow({ where: { id } });
    return mapRemittance(row);
  }

  async listCourierRemittances(
    filter: {
      carrierShipmentId?: string;
      sellerId?: string;
      remittanceStatus?: CourierRemittanceVerificationStatus;
    },
    pagination: PaginationParams<'createdAt' | 'remittedGrossMinor' | 'remittanceStatus'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase7CourierRemittance>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CourierRemittanceTransactionWhereInput = {
      ...(filter.carrierShipmentId ? { carrierShipmentId: filter.carrierShipmentId } : {}),
      ...(filter.remittanceStatus ? { remittanceStatus: filter.remittanceStatus } : {}),
      ...(filter.sellerId ? { courierCodAccount: { sellerId: filter.sellerId } } : {}),
    };
    const [rows, total] = await Promise.all([
      db.courierRemittanceTransaction.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.courierRemittanceTransaction.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapRemittance), total, pagination);
  }
}
