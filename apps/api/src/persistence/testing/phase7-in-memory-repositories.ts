import crypto from 'crypto';
import { ConflictException } from '@nestjs/common';
import { CarrierShipmentStatus } from '@prisma/client';
import {
  CourierCodStatus,
  CourierExceptionResolutionStatus,
  CourierNormalizedStatus,
  CourierPickupStatus,
  CourierRemittanceVerificationStatus,
  CourierWebhookStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../common/pagination';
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
} from '../repositories/phase7.interfaces';
import { InMemoryCodAndSettlementRepository } from './in-memory-repositories';
import { InMemoryCheckoutOrderRepository } from './phase4-in-memory-repositories';

/**
 * TEST-ONLY In-Memory Phase 7 Courier Logistics Repository.
 * Shares state seamlessly with InMemoryCheckoutOrderRepository & InMemoryCodAndSettlementRepository
 * so Phase 4 checkout shipments and Phase 6/7 Courier COD remittances stay synchronized.
 * NEVER bound in production AppModule.
 */
export class InMemoryPhase7CourierRepository implements IPhase7CourierRepository {
  private readonly providers = new Map<string, PersistedCourierProvider>();
  private readonly quotes = new Map<string, PersistedCourierRateQuote>();
  private readonly parcels = new Map<string, PersistedCourierParcel>();
  private readonly shipments = new Map<string, PersistedPhase7Shipment>();
  private readonly pickups = new Map<string, PersistedCourierPickup>();
  private readonly trackingEvents: PersistedCourierTrackingEvent[] = [];
  private readonly webhookEvents = new Map<string, PersistedCourierWebhookEvent>();
  private readonly exceptions = new Map<string, PersistedCourierException>();
  private readonly integrationLogs: PersistedCourierIntegrationLog[] = [];
  private readonly remittances = new Map<string, PersistedPhase7CourierRemittance>();

  constructor(
    private readonly codRepo: InMemoryCodAndSettlementRepository,
    private readonly checkoutRepo?: InMemoryCheckoutOrderRepository,
  ) {
    const now = new Date().toISOString();
    // Seed 2 deterministic mock providers by default
    const defaults: PersistedCourierProvider[] = [
      {
        id: 'prov-mock-air',
        code: 'MOCK_EXPRESS_AIR',
        name: 'Mock Express Air (Local Only)',
        adapterType: 'MOCK_EXPRESS_AIR',
        isActive: true,
        isMockProvider: true,
        supportedServices: ['EXPRESS_AIR', 'STANDARD'],
        supportedRegions: ['ALL_INDIA'],
        supportsCod: true,
        supportsPrepaid: true,
        supportsReversePickup: true,
        supportsTracking: true,
        maxWeightGrams: 15000,
        maxLengthCm: 100,
        maxWidthCm: 100,
        maxHeightCm: 100,
        configVersion: 1,
        credentialRef: 'ENV_MOCK_AIR_CRED_REF',
        webhookSecretRef: 'ENV_DC_WEBHOOK_HMAC_SECRET',
        timeoutMs: 5000,
        maxRetries: 2,
        rateLimitPerMinute: 120,
        circuitState: 'CLOSED',
        consecutiveFailures: 0,
        lastHealthCheckAt: now,
        lastHealthStatus: 'HEALTHY_MOCK',
        lastErrorMessage: null,
        lastErrorAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'prov-mock-surface',
        code: 'MOCK_SURFACE_LOGISTICS',
        name: 'Mock Surface Logistics (Local Only)',
        adapterType: 'MOCK_SURFACE_LOGISTICS',
        isActive: true,
        isMockProvider: true,
        supportedServices: ['SURFACE', 'STANDARD'],
        supportedRegions: ['ALL_INDIA'],
        supportsCod: true,
        supportsPrepaid: true,
        supportsReversePickup: true,
        supportsTracking: true,
        maxWeightGrams: 30000,
        maxLengthCm: 150,
        maxWidthCm: 150,
        maxHeightCm: 150,
        configVersion: 1,
        credentialRef: 'ENV_MOCK_SURFACE_CRED_REF',
        webhookSecretRef: 'ENV_DC_WEBHOOK_HMAC_SECRET',
        timeoutMs: 5000,
        maxRetries: 2,
        rateLimitPerMinute: 120,
        circuitState: 'CLOSED',
        consecutiveFailures: 0,
        lastHealthCheckAt: now,
        lastHealthStatus: 'HEALTHY_MOCK',
        lastErrorMessage: null,
        lastErrorAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ];
    for (const p of defaults) this.providers.set(p.code, p);
  }

  /** Sync any Phase 4 Checkout-created CarrierShipments into the Phase 7 store seamlessly. */
  private syncCheckoutShipments(): void {
    if (!this.checkoutRepo) return;
    const rawShipments = (
      this.checkoutRepo as unknown as {
        carrierShipments?: Map<
          string,
          {
            id: string;
            orderGroupId: string;
            fulfilmentGroupId: string;
            sellerOrderId: string;
            sellerId: string;
            branchId: string | null;
            carrierCode: string;
            carrierAdapterName: string;
            isMockShipment: boolean;
            awbNumber: string;
            idempotencyKey: string;
            isCod: boolean;
            codAmountMinor: bigint;
            shippingChargeMinor: bigint;
            pickupAddressJson: Record<string, unknown> | null;
            dropAddressJson: Record<string, unknown> | null;
            packageSummaryJson: Record<string, unknown> | null;
            status: CarrierShipmentStatus;
            trackingUrl: string | null;
            dispatchedAt: string | null;
            deliveredAt: string | null;
            createdAt: string;
          }
        >;
      }
    ).carrierShipments;
    if (!rawShipments) return;
    for (const cs of rawShipments.values()) {
      if (!this.shipments.has(cs.id)) {
        this.shipments.set(cs.id, {
          id: cs.id,
          orderGroupId: cs.orderGroupId,
          fulfilmentGroupId: cs.fulfilmentGroupId,
          sellerOrderId: cs.sellerOrderId,
          sellerId: cs.sellerId,
          branchId: cs.branchId,
          providerId: null,
          carrierCode: cs.carrierCode,
          serviceCode: 'STANDARD',
          quoteId: null,
          carrierAdapterName: cs.carrierAdapterName,
          isMockShipment: cs.isMockShipment,
          providerShipmentRef: `PHASE4-${cs.awbNumber}`,
          awbNumber: cs.awbNumber,
          idempotencyKey: cs.idempotencyKey,
          bookingState: 'BOOKED',
          isCod: cs.isCod,
          codAmountMinor: cs.codAmountMinor,
          shippingChargeMinor: cs.shippingChargeMinor,
          pickupAddressJson: cs.pickupAddressJson,
          dropAddressJson: cs.dropAddressJson,
          packageSummaryJson: cs.packageSummaryJson,
          status: cs.status,
          normalizedStatus: CourierNormalizedStatus.SHIPMENT_BOOKED,
          trackingUrl: cs.trackingUrl,
          labelBucket: null,
          labelObjectKey: null,
          labelFormat: null,
          labelGeneratedAt: null,
          estimatedDeliveryAt: null,
          dispatchedAt: cs.dispatchedAt,
          deliveredAt: cs.deliveredAt,
          rtoInitiatedAt: null,
          returnedToSellerAt: null,
          cancelledAt: null,
          cancellationReason: null,
          lastWebhookEventAt: null,
          version: 1,
          createdAt: cs.createdAt,
          updatedAt: cs.createdAt,
        });
      }
    }
  }

  /* --- Providers --- */

  async listProviders(filter?: { isActive?: boolean }): Promise<PersistedCourierProvider[]> {
    return Array.from(this.providers.values())
      .filter((p) => (filter?.isActive !== undefined ? p.isActive === filter.isActive : true))
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  async findProviderByCode(code: string): Promise<PersistedCourierProvider | null> {
    return this.providers.get(code) ?? null;
  }

  async createProvider(
    input: Parameters<IPhase7CourierRepository['createProvider']>[0],
  ): Promise<PersistedCourierProvider> {
    if (this.providers.has(input.code)) {
      throw new ConflictException({
        code: 'DUPLICATE_PROVIDER_CODE',
        message: `Courier provider ${input.code} already exists.`,
      });
    }
    const now = new Date().toISOString();
    const rec: PersistedCourierProvider = {
      id: crypto.randomUUID(),
      ...input,
      supportedServices: [...input.supportedServices],
      supportedRegions: [...input.supportedRegions],
      configVersion: 1,
      circuitState: 'CLOSED',
      consecutiveFailures: 0,
      lastHealthCheckAt: null,
      lastHealthStatus: null,
      lastErrorMessage: null,
      lastErrorAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.providers.set(rec.code, rec);
    return rec;
  }

  async updateProvider(
    code: string,
    patch: Parameters<IPhase7CourierRepository['updateProvider']>[1],
  ): Promise<PersistedCourierProvider> {
    const existing = this.providers.get(code);
    if (!existing) throw new ConflictException({ code: 'PROVIDER_NOT_FOUND', message: 'Not found' });
    const { incrementConfigVersion, ...rest } = patch;
    const updated: PersistedCourierProvider = {
      ...existing,
      ...rest,
      configVersion: existing.configVersion + (incrementConfigVersion ? 1 : 0),
      updatedAt: new Date().toISOString(),
    };
    this.providers.set(code, updated);
    return updated;
  }

  /* --- Rate Quotes --- */

  async createRateQuote(
    input: Parameters<IPhase7CourierRepository['createRateQuote']>[0],
  ): Promise<PersistedCourierRateQuote> {
    const rec: PersistedCourierRateQuote = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.quotes.set(rec.id, rec);
    return rec;
  }

  async findRateQuoteById(id: string): Promise<PersistedCourierRateQuote | null> {
    return this.quotes.get(id) ?? null;
  }

  async markQuoteConsumed(id: string, shipmentId: string): Promise<void> {
    const q = this.quotes.get(id);
    if (q) q.consumedByShipmentId = shipmentId;
  }

  async listRateQuotes(
    filter: { sellerId?: string; providerCode?: string },
    pagination: PaginationParams<'createdAt' | 'estimatedChargeMinor'>,
  ): Promise<PaginatedResult<PersistedCourierRateQuote>> {
    const all = Array.from(this.quotes.values()).filter((q) => {
      if (filter.sellerId && q.sellerId !== filter.sellerId) return false;
      if (filter.providerCode && q.providerCode !== filter.providerCode) return false;
      return true;
    });
    all.sort((a, b) =>
      pagination.sortBy === 'estimatedChargeMinor'
        ? Number(
            pagination.sortOrder === 'asc'
              ? a.estimatedChargeMinor - b.estimatedChargeMinor
              : b.estimatedChargeMinor - a.estimatedChargeMinor,
          )
        : pagination.sortOrder === 'asc'
          ? a.createdAt.localeCompare(b.createdAt)
          : b.createdAt.localeCompare(a.createdAt),
    );
    return buildPaginatedResult(
      all.slice(pagination.skip, pagination.skip + pagination.limit),
      all.length,
      pagination,
    );
  }

  /* --- Parcels --- */

  async createParcel(
    input: Parameters<IPhase7CourierRepository['createParcel']>[0],
  ): Promise<PersistedCourierParcel> {
    const now = new Date().toISOString();
    const rec: PersistedCourierParcel = {
      id: crypto.randomUUID(),
      ...input,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.parcels.set(rec.id, rec);
    return rec;
  }

  async findParcelById(id: string): Promise<PersistedCourierParcel | null> {
    return this.parcels.get(id) ?? null;
  }

  async listParcelsBySellerOrder(sellerOrderId: string): Promise<PersistedCourierParcel[]> {
    return Array.from(this.parcels.values())
      .filter((p) => p.sellerOrderId === sellerOrderId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async updateParcelOptimistic(
    id: string,
    expectedVersion: number,
    patch: Parameters<IPhase7CourierRepository['updateParcelOptimistic']>[2],
  ): Promise<PersistedCourierParcel> {
    const existing = this.parcels.get(id);
    if (!existing || existing.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_PARCEL_MODIFICATION',
        message: 'Parcel was modified concurrently.',
      });
    }
    const updated: PersistedCourierParcel = {
      ...existing,
      ...(patch.carrierShipmentId !== undefined ? { carrierShipmentId: patch.carrierShipmentId } : {}),
      ...(patch.weightGrams !== undefined ? { weightGrams: patch.weightGrams } : {}),
      ...(patch.lengthCm !== undefined ? { lengthCm: patch.lengthCm } : {}),
      ...(patch.widthCm !== undefined ? { widthCm: patch.widthCm } : {}),
      ...(patch.heightCm !== undefined ? { heightCm: patch.heightCm } : {}),
      ...(patch.packageCount !== undefined ? { packageCount: patch.packageCount } : {}),
      ...(patch.declaredValueMinor !== undefined
        ? { declaredValueMinor: patch.declaredValueMinor }
        : {}),
      ...(patch.itemDescription !== undefined ? { itemDescription: patch.itemDescription } : {}),
      ...(patch.shipmentCategory !== undefined ? { shipmentCategory: patch.shipmentCategory } : {}),
      ...(patch.handlingInstructions !== undefined
        ? { handlingInstructions: patch.handlingInstructions }
        : {}),
      ...(patch.isPackedConfirmed !== undefined
        ? { isPackedConfirmed: patch.isPackedConfirmed }
        : {}),
      ...(patch.packedAt !== undefined
        ? { packedAt: patch.packedAt ? patch.packedAt.toISOString() : null }
        : {}),
      ...(patch.packedByUserId !== undefined ? { packedByUserId: patch.packedByUserId } : {}),
      version: existing.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.parcels.set(id, updated);
    return updated;
  }

  /* --- Shipments --- */

  async findShipmentById(id: string): Promise<PersistedPhase7Shipment | null> {
    this.syncCheckoutShipments();
    return this.shipments.get(id) ?? null;
  }

  async findShipmentByAwb(awbNumber: string): Promise<PersistedPhase7Shipment | null> {
    this.syncCheckoutShipments();
    for (const s of this.shipments.values()) {
      if (s.awbNumber === awbNumber) return s;
    }
    return null;
  }

  async findShipmentByIdempotencyKey(key: string): Promise<PersistedPhase7Shipment | null> {
    this.syncCheckoutShipments();
    for (const s of this.shipments.values()) {
      if (s.idempotencyKey === key) return s;
    }
    return null;
  }

  async findActiveShipmentBySellerOrderId(
    sellerOrderId: string,
  ): Promise<PersistedPhase7Shipment | null> {
    this.syncCheckoutShipments();
    for (const s of this.shipments.values()) {
      if (s.sellerOrderId === sellerOrderId && s.normalizedStatus !== CourierNormalizedStatus.CANCELLED) {
        return s;
      }
    }
    return null;
  }

  async createShipment(
    input: Parameters<IPhase7CourierRepository['createShipment']>[0],
  ): Promise<PersistedPhase7Shipment> {
    this.syncCheckoutShipments();
    const now = new Date().toISOString();
    const rec: PersistedPhase7Shipment = {
      ...input,
      id: input.id ?? crypto.randomUUID(),
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.shipments.set(rec.id, rec);
    return rec;
  }

  async updateShipmentOptimistic(
    id: string,
    expectedVersion: number,
    patch: Parameters<IPhase7CourierRepository['updateShipmentOptimistic']>[2],
  ): Promise<PersistedPhase7Shipment> {
    this.syncCheckoutShipments();
    const existing = this.shipments.get(id);
    if (!existing || existing.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_SHIPMENT_MODIFICATION',
        message: 'Carrier shipment was modified concurrently.',
      });
    }
    const updated: PersistedPhase7Shipment = {
      ...existing,
      ...(patch.providerId !== undefined ? { providerId: patch.providerId } : {}),
      ...(patch.carrierCode !== undefined ? { carrierCode: patch.carrierCode } : {}),
      ...(patch.serviceCode !== undefined ? { serviceCode: patch.serviceCode } : {}),
      ...(patch.providerShipmentRef !== undefined
        ? { providerShipmentRef: patch.providerShipmentRef }
        : {}),
      ...(patch.awbNumber !== undefined ? { awbNumber: patch.awbNumber } : {}),
      ...(patch.bookingState !== undefined ? { bookingState: patch.bookingState } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.normalizedStatus !== undefined ? { normalizedStatus: patch.normalizedStatus } : {}),
      ...(patch.trackingUrl !== undefined ? { trackingUrl: patch.trackingUrl } : {}),
      ...(patch.labelBucket !== undefined ? { labelBucket: patch.labelBucket } : {}),
      ...(patch.labelObjectKey !== undefined ? { labelObjectKey: patch.labelObjectKey } : {}),
      ...(patch.labelFormat !== undefined ? { labelFormat: patch.labelFormat } : {}),
      ...(patch.labelGeneratedAt !== undefined
        ? { labelGeneratedAt: patch.labelGeneratedAt ? patch.labelGeneratedAt.toISOString() : null }
        : {}),
      ...(patch.estimatedDeliveryAt !== undefined
        ? {
            estimatedDeliveryAt: patch.estimatedDeliveryAt
              ? patch.estimatedDeliveryAt.toISOString()
              : null,
          }
        : {}),
      ...(patch.dispatchedAt !== undefined
        ? { dispatchedAt: patch.dispatchedAt ? patch.dispatchedAt.toISOString() : null }
        : {}),
      ...(patch.deliveredAt !== undefined
        ? { deliveredAt: patch.deliveredAt ? patch.deliveredAt.toISOString() : null }
        : {}),
      ...(patch.rtoInitiatedAt !== undefined
        ? { rtoInitiatedAt: patch.rtoInitiatedAt ? patch.rtoInitiatedAt.toISOString() : null }
        : {}),
      ...(patch.returnedToSellerAt !== undefined
        ? {
            returnedToSellerAt: patch.returnedToSellerAt
              ? patch.returnedToSellerAt.toISOString()
              : null,
          }
        : {}),
      ...(patch.cancelledAt !== undefined
        ? { cancelledAt: patch.cancelledAt ? patch.cancelledAt.toISOString() : null }
        : {}),
      ...(patch.cancellationReason !== undefined
        ? { cancellationReason: patch.cancellationReason }
        : {}),
      ...(patch.lastWebhookEventAt !== undefined
        ? {
            lastWebhookEventAt: patch.lastWebhookEventAt
              ? patch.lastWebhookEventAt.toISOString()
              : null,
          }
        : {}),
      version: existing.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.shipments.set(id, updated);
    return updated;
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
  ): Promise<PaginatedResult<PersistedPhase7Shipment>> {
    this.syncCheckoutShipments();
    const rtoSet = new Set([
      CourierNormalizedStatus.RTO_INITIATED,
      CourierNormalizedStatus.RTO_IN_TRANSIT,
      CourierNormalizedStatus.RETURNED_TO_SELLER,
    ]);
    const all = Array.from(this.shipments.values()).filter((s) => {
      if (filter.sellerId && s.sellerId !== filter.sellerId) return false;
      if (filter.orderGroupId && s.orderGroupId !== filter.orderGroupId) return false;
      if (filter.carrierCode && s.carrierCode !== filter.carrierCode) return false;
      if (filter.normalizedStatus && s.normalizedStatus !== filter.normalizedStatus) return false;
      if (filter.rtoOnly && !rtoSet.has(s.normalizedStatus)) return false;
      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hay = `${s.awbNumber} ${s.orderGroupId} ${s.sellerOrderId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    all.sort((a, b) =>
      pagination.sortBy === 'codAmountMinor'
        ? Number(
            pagination.sortOrder === 'asc'
              ? a.codAmountMinor - b.codAmountMinor
              : b.codAmountMinor - a.codAmountMinor,
          )
        : pagination.sortOrder === 'asc'
          ? String(a[pagination.sortBy]).localeCompare(String(b[pagination.sortBy]))
          : String(b[pagination.sortBy]).localeCompare(String(a[pagination.sortBy])),
    );
    return buildPaginatedResult(
      all.slice(pagination.skip, pagination.skip + pagination.limit),
      all.length,
      pagination,
    );
  }

  /* --- Pickups --- */

  async createPickup(
    input: Parameters<IPhase7CourierRepository['createPickup']>[0],
  ): Promise<PersistedCourierPickup> {
    const now = new Date().toISOString();
    const rec: PersistedCourierPickup = {
      id: crypto.randomUUID(),
      ...input,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.pickups.set(rec.id, rec);
    return rec;
  }

  async findPickupById(id: string): Promise<PersistedCourierPickup | null> {
    return this.pickups.get(id) ?? null;
  }

  async findPickupByIdempotencyKey(key: string): Promise<PersistedCourierPickup | null> {
    for (const p of this.pickups.values()) {
      if (p.idempotencyKey === key) return p;
    }
    return null;
  }

  async updatePickupOptimistic(
    id: string,
    expectedVersion: number,
    patch: Parameters<IPhase7CourierRepository['updatePickupOptimistic']>[2],
  ): Promise<PersistedCourierPickup> {
    const existing = this.pickups.get(id);
    if (!existing || existing.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_PICKUP_MODIFICATION',
        message: 'Courier pickup was modified concurrently.',
      });
    }
    const updated: PersistedCourierPickup = {
      ...existing,
      ...(patch.providerPickupRef !== undefined ? { providerPickupRef: patch.providerPickupRef } : {}),
      ...(patch.scheduledWindowStart !== undefined
        ? { scheduledWindowStart: patch.scheduledWindowStart.toISOString() }
        : {}),
      ...(patch.scheduledWindowEnd !== undefined
        ? { scheduledWindowEnd: patch.scheduledWindowEnd.toISOString() }
        : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.failureReason !== undefined ? { failureReason: patch.failureReason } : {}),
      ...(patch.pickedUpAt !== undefined
        ? { pickedUpAt: patch.pickedUpAt ? patch.pickedUpAt.toISOString() : null }
        : {}),
      ...(patch.cancelledAt !== undefined
        ? { cancelledAt: patch.cancelledAt ? patch.cancelledAt.toISOString() : null }
        : {}),
      ...(patch.providerResponseJson !== undefined
        ? { providerResponseJson: patch.providerResponseJson }
        : {}),
      version: existing.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.pickups.set(id, updated);
    return updated;
  }

  async listPickups(
    filter: { sellerId?: string; carrierShipmentId?: string; status?: CourierPickupStatus },
    pagination: PaginationParams<'createdAt' | 'status'>,
  ): Promise<PaginatedResult<PersistedCourierPickup>> {
    const all = Array.from(this.pickups.values()).filter((p) => {
      if (filter.sellerId && p.sellerId !== filter.sellerId) return false;
      if (filter.carrierShipmentId && p.carrierShipmentId !== filter.carrierShipmentId) return false;
      if (filter.status && p.status !== filter.status) return false;
      return true;
    });
    all.sort((a, b) =>
      pagination.sortOrder === 'asc'
        ? String(a[pagination.sortBy]).localeCompare(String(b[pagination.sortBy]))
        : String(b[pagination.sortBy]).localeCompare(String(a[pagination.sortBy])),
    );
    return buildPaginatedResult(
      all.slice(pagination.skip, pagination.skip + pagination.limit),
      all.length,
      pagination,
    );
  }

  /* --- Tracking Events --- */

  async findTrackingEventByRef(
    carrierShipmentId: string,
    providerEventRef: string,
  ): Promise<PersistedCourierTrackingEvent | null> {
    return (
      this.trackingEvents.find(
        (e) =>
          e.carrierShipmentId === carrierShipmentId && e.providerEventRef === providerEventRef,
      ) ?? null
    );
  }

  async createTrackingEvent(
    input: Parameters<IPhase7CourierRepository['createTrackingEvent']>[0],
  ): Promise<PersistedCourierTrackingEvent> {
    const rec: PersistedCourierTrackingEvent = {
      id: crypto.randomUUID(),
      ...input,
      receivedAt: new Date().toISOString(),
    };
    this.trackingEvents.push(rec);
    return rec;
  }

  async listTrackingEvents(carrierShipmentId: string): Promise<PersistedCourierTrackingEvent[]> {
    return this.trackingEvents
      .filter((e) => e.carrierShipmentId === carrierShipmentId)
      .sort((a, b) => b.eventTimestamp.localeCompare(a.eventTimestamp));
  }

  /* --- Webhook Events --- */

  async findWebhookEventById(id: string): Promise<PersistedCourierWebhookEvent | null> {
    return this.webhookEvents.get(id) ?? null;
  }

  async findWebhookEventByProviderRef(
    providerCode: string,
    providerEventId: string,
  ): Promise<PersistedCourierWebhookEvent | null> {
    for (const ev of this.webhookEvents.values()) {
      if (ev.providerCode === providerCode && ev.providerEventId === providerEventId) return ev;
    }
    return null;
  }

  async createWebhookEvent(
    input: Parameters<IPhase7CourierRepository['createWebhookEvent']>[0],
  ): Promise<PersistedCourierWebhookEvent> {
    const rec: PersistedCourierWebhookEvent = {
      id: crypto.randomUUID(),
      ...input,
      receivedAt: new Date().toISOString(),
    };
    this.webhookEvents.set(rec.id, rec);
    return rec;
  }

  async updateWebhookEvent(
    id: string,
    patch: Parameters<IPhase7CourierRepository['updateWebhookEvent']>[1],
  ): Promise<PersistedCourierWebhookEvent> {
    const existing = this.webhookEvents.get(id)!;
    const updated: PersistedCourierWebhookEvent = {
      ...existing,
      ...(patch.carrierShipmentId !== undefined ? { carrierShipmentId: patch.carrierShipmentId } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.attempts !== undefined ? { attempts: patch.attempts } : {}),
      ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
      ...(patch.processedAt !== undefined
        ? { processedAt: patch.processedAt ? patch.processedAt.toISOString() : null }
        : {}),
    };
    this.webhookEvents.set(id, updated);
    return updated;
  }

  async listWebhookEvents(
    filter: { providerCode?: string; status?: CourierWebhookStatus; failedOnly?: boolean },
    pagination: PaginationParams<'receivedAt' | 'status'>,
  ): Promise<PaginatedResult<PersistedCourierWebhookEvent>> {
    const all = Array.from(this.webhookEvents.values()).filter((e) => {
      if (filter.providerCode && e.providerCode !== filter.providerCode) return false;
      if (filter.status && e.status !== filter.status) return false;
      if (
        filter.failedOnly &&
        e.status !== CourierWebhookStatus.FAILED &&
        e.status !== CourierWebhookStatus.DEAD_LETTERED
      ) {
        return false;
      }
      return true;
    });
    all.sort((a, b) =>
      pagination.sortOrder === 'asc'
        ? String(a[pagination.sortBy]).localeCompare(String(b[pagination.sortBy]))
        : String(b[pagination.sortBy]).localeCompare(String(a[pagination.sortBy])),
    );
    return buildPaginatedResult(
      all.slice(pagination.skip, pagination.skip + pagination.limit),
      all.length,
      pagination,
    );
  }

  /* --- Exceptions --- */

  async createException(
    input: Parameters<IPhase7CourierRepository['createException']>[0],
  ): Promise<PersistedCourierException> {
    const rec: PersistedCourierException = {
      id: crypto.randomUUID(),
      ...input,
      occurredAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.exceptions.set(rec.id, rec);
    return rec;
  }

  async findExceptionById(id: string): Promise<PersistedCourierException | null> {
    return this.exceptions.get(id) ?? null;
  }

  async updateException(
    id: string,
    patch: Parameters<IPhase7CourierRepository['updateException']>[1],
  ): Promise<PersistedCourierException> {
    const existing = this.exceptions.get(id)!;
    const updated: PersistedCourierException = {
      ...existing,
      ...(patch.resolutionStatus !== undefined ? { resolutionStatus: patch.resolutionStatus } : {}),
      ...(patch.resolutionNote !== undefined ? { resolutionNote: patch.resolutionNote } : {}),
      ...(patch.sellerNotified !== undefined ? { sellerNotified: patch.sellerNotified } : {}),
      ...(patch.resolvedByAdminId !== undefined ? { resolvedByAdminId: patch.resolvedByAdminId } : {}),
      ...(patch.resolvedAt !== undefined
        ? { resolvedAt: patch.resolvedAt ? patch.resolvedAt.toISOString() : null }
        : {}),
    };
    this.exceptions.set(id, updated);
    return updated;
  }

  async listExceptions(
    filter: {
      sellerId?: string;
      carrierShipmentId?: string;
      resolutionStatus?: CourierExceptionResolutionStatus;
    },
    pagination: PaginationParams<'occurredAt' | 'resolutionStatus'>,
  ): Promise<PaginatedResult<PersistedCourierException>> {
    const all = Array.from(this.exceptions.values()).filter((e) => {
      if (filter.sellerId && e.sellerId !== filter.sellerId) return false;
      if (filter.carrierShipmentId && e.carrierShipmentId !== filter.carrierShipmentId) return false;
      if (filter.resolutionStatus && e.resolutionStatus !== filter.resolutionStatus) return false;
      return true;
    });
    all.sort((a, b) =>
      pagination.sortOrder === 'asc'
        ? String(a[pagination.sortBy]).localeCompare(String(b[pagination.sortBy]))
        : String(b[pagination.sortBy]).localeCompare(String(a[pagination.sortBy])),
    );
    return buildPaginatedResult(
      all.slice(pagination.skip, pagination.skip + pagination.limit),
      all.length,
      pagination,
    );
  }

  /* --- Integration Logs --- */

  async createIntegrationLog(
    input: Parameters<IPhase7CourierRepository['createIntegrationLog']>[0],
  ): Promise<PersistedCourierIntegrationLog> {
    const rec: PersistedCourierIntegrationLog = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.integrationLogs.unshift(rec);
    return rec;
  }

  async listIntegrationLogs(
    filter: { providerCode?: string; successOnly?: boolean; failedOnly?: boolean },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedCourierIntegrationLog>> {
    const all = this.integrationLogs.filter((l) => {
      if (filter.providerCode && l.providerCode !== filter.providerCode) return false;
      if (filter.successOnly && !l.success) return false;
      if (filter.failedOnly && l.success) return false;
      return true;
    });
    return buildPaginatedResult(
      all.slice(pagination.skip, pagination.skip + pagination.limit),
      all.length,
      pagination,
    );
  }

  /* --- Courier COD Accounts & 1:N Remittances --- */

  private toCodAccount(
    acc: ReturnType<InMemoryCodAndSettlementRepository['inspectCourierCodAccounts']>[number],
  ): PersistedPhase7CourierCodAccount {
    const remits = Array.from(this.remittances.values())
      .filter((r) => r.courierCodAccountId === acc.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const now = new Date().toISOString();
    return {
      id: acc.id,
      orderGroupId: acc.orderGroupId,
      sellerOrderId: acc.sellerOrderId,
      sellerId: acc.sellerId,
      carrierShipmentId: acc.carrierShipmentId,
      carrierCode: acc.carrierCode,
      awbNumber: acc.awbNumber,
      expectedCodMinor: acc.expectedCodMinor,
      shippingFeeMinor: acc.shippingFeeMinor,
      commissionMinor: acc.commissionMinor,
      reportedCollectedMinor: acc.reportedCollectedMinor,
      totalRemittedGrossMinor: acc.totalRemittedGrossMinor,
      totalDeductionsMinor: acc.totalDeductionsMinor,
      totalBankCreditMinor: acc.totalBankCreditMinor,
      outstandingMinor: acc.outstandingMinor,
      status: acc.status,
      remittances: remits,
      createdAt: now,
      updatedAt: now,
    };
  }

  async findCourierCodByShipmentId(
    carrierShipmentId: string,
  ): Promise<PersistedPhase7CourierCodAccount | null> {
    const acc = await this.codRepo.findCourierCodByShipmentId(carrierShipmentId);
    return acc ? this.toCodAccount(acc) : null;
  }

  async listCourierCodAccounts(
    filter: { sellerId?: string; carrierCode?: string; status?: CourierCodStatus },
    pagination: PaginationParams<'createdAt' | 'outstandingMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase7CourierCodAccount>> {
    const all = this.codRepo
      .inspectCourierCodAccounts()
      .map((a) => this.toCodAccount(a))
      .filter((a) => {
        if (filter.sellerId && a.sellerId !== filter.sellerId) return false;
        if (filter.carrierCode && a.carrierCode !== filter.carrierCode) return false;
        if (filter.status && a.status !== filter.status) return false;
        return true;
      });
    all.sort((a, b) =>
      pagination.sortBy === 'outstandingMinor'
        ? Number(
            pagination.sortOrder === 'asc'
              ? a.outstandingMinor - b.outstandingMinor
              : b.outstandingMinor - a.outstandingMinor,
          )
        : pagination.sortOrder === 'asc'
          ? String(a[pagination.sortBy]).localeCompare(String(b[pagination.sortBy]))
          : String(b[pagination.sortBy]).localeCompare(String(a[pagination.sortBy])),
    );
    return buildPaginatedResult(
      all.slice(pagination.skip, pagination.skip + pagination.limit),
      all.length,
      pagination,
    );
  }

  async findRemittanceById(id: string): Promise<PersistedPhase7CourierRemittance | null> {
    return this.remittances.get(id) ?? null;
  }

  async findRemittanceByIdempotencyKey(
    key: string,
  ): Promise<PersistedPhase7CourierRemittance | null> {
    for (const r of this.remittances.values()) {
      if (r.idempotencyKey === key) return r;
    }
    return null;
  }

  async findRemittanceByProviderRef(
    ref: string,
  ): Promise<PersistedPhase7CourierRemittance | null> {
    for (const r of this.remittances.values()) {
      if (r.providerRemittanceRef === ref) return r;
    }
    return null;
  }

  async createCourierRemittanceRecord(
    input: Parameters<IPhase7CourierRepository['createCourierRemittanceRecord']>[0],
  ): Promise<PersistedPhase7CourierRemittance> {
    const rec: PersistedPhase7CourierRemittance = {
      id: crypto.randomUUID(),
      ...input,
      version: 1,
      createdAt: new Date().toISOString(),
    };
    this.remittances.set(rec.id, rec);
    return rec;
  }

  async updateRemittanceOptimistic(
    id: string,
    expectedVersion: number,
    patch: Parameters<IPhase7CourierRepository['updateRemittanceOptimistic']>[2],
  ): Promise<PersistedPhase7CourierRemittance> {
    const existing = this.remittances.get(id);
    if (!existing || existing.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_REMITTANCE_MODIFICATION',
        message: 'Courier remittance transaction was modified concurrently.',
      });
    }
    const updated: PersistedPhase7CourierRemittance = {
      ...existing,
      ...(patch.bankUtr !== undefined ? { bankUtr: patch.bankUtr } : {}),
      ...(patch.remittanceStatus !== undefined ? { remittanceStatus: patch.remittanceStatus } : {}),
      ...(patch.ledgerTransactionId !== undefined
        ? { ledgerTransactionId: patch.ledgerTransactionId }
        : {}),
      ...(patch.disputeNote !== undefined ? { disputeNote: patch.disputeNote } : {}),
      ...(patch.reconciledByAdminId !== undefined
        ? { reconciledByAdminId: patch.reconciledByAdminId }
        : {}),
      ...(patch.verifiedByAdminId !== undefined ? { verifiedByAdminId: patch.verifiedByAdminId } : {}),
      ...(patch.reconciledAt !== undefined
        ? { reconciledAt: patch.reconciledAt ? patch.reconciledAt.toISOString() : null }
        : {}),
      ...(patch.verifiedAt !== undefined
        ? { verifiedAt: patch.verifiedAt ? patch.verifiedAt.toISOString() : null }
        : {}),
      version: existing.version + 1,
    };
    this.remittances.set(id, updated);
    return updated;
  }

  async listCourierRemittances(
    filter: {
      carrierShipmentId?: string;
      sellerId?: string;
      remittanceStatus?: CourierRemittanceVerificationStatus;
    },
    pagination: PaginationParams<'createdAt' | 'remittedGrossMinor' | 'remittanceStatus'>,
  ): Promise<PaginatedResult<PersistedPhase7CourierRemittance>> {
    const sellerAccountIds = filter.sellerId
      ? new Set(
          this.codRepo
            .inspectCourierCodAccounts()
            .filter((a) => a.sellerId === filter.sellerId)
            .map((a) => a.id),
        )
      : null;

    const all = Array.from(this.remittances.values()).filter((r) => {
      if (filter.carrierShipmentId && r.carrierShipmentId !== filter.carrierShipmentId) return false;
      if (filter.remittanceStatus && r.remittanceStatus !== filter.remittanceStatus) return false;
      if (sellerAccountIds && !sellerAccountIds.has(r.courierCodAccountId)) return false;
      return true;
    });
    all.sort((a, b) =>
      pagination.sortBy === 'remittedGrossMinor'
        ? Number(
            pagination.sortOrder === 'asc'
              ? a.remittedGrossMinor - b.remittedGrossMinor
              : b.remittedGrossMinor - a.remittedGrossMinor,
          )
        : pagination.sortOrder === 'asc'
          ? String(a[pagination.sortBy]).localeCompare(String(b[pagination.sortBy]))
          : String(b[pagination.sortBy]).localeCompare(String(a[pagination.sortBy])),
    );
    return buildPaginatedResult(
      all.slice(pagination.skip, pagination.skip + pagination.limit),
      all.length,
      pagination,
    );
  }
}
