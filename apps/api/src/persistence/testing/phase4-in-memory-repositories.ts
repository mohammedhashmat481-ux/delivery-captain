/**
 * CONTROLLED TEST-ONLY PHASE 4 IN-MEMORY REPOSITORY ADAPTERS
 *
 * STRICT SEPARATION RULE:
 * - NEVER imported by production AppModule or PrismaModule.
 * - Used strictly by isolated unit tests and explicit NestJS Test `.overrideProvider(...)` suites.
 */
import crypto from 'crypto';
import {
  FulfilmentMode,
  InventoryReservationStatus,
  OrderGroupStatus,
  PaymentMethodType,
  SellerOrderStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../common/pagination';
import {
  CreateCheckoutOrderGraphInput,
  ICheckoutOrderRepository,
  IInventoryReservationRepository,
  PersistedCarrierShipmentDetail,
  PersistedDeliveryJobDetail,
  PersistedDeliveryTrackingEvent,
  PersistedFulfilmentGroupDetail,
  PersistedInventoryReservation,
  PersistedOrderItem,
  PersistedOrderStatusHistory,
  PersistedPaymentRecord,
  PersistedPhase4OrderGroup,
  PersistedPhase4SellerOrder,
  PersistedRefundRecord,
} from '../repositories/phase4.interfaces';

export class InMemoryInventoryReservationRepository implements IInventoryReservationRepository {
  private readonly reservations = new Map<string, PersistedInventoryReservation>();

  async findByIdempotencyKey(idempotencyKey: string): Promise<PersistedInventoryReservation | null> {
    for (const r of this.reservations.values()) {
      if (r.idempotencyKey === idempotencyKey) return { ...r };
    }
    return null;
  }

  async createReservation(
    input: Parameters<IInventoryReservationRepository['createReservation']>[0],
  ): Promise<PersistedInventoryReservation> {
    for (const r of this.reservations.values()) {
      if (r.idempotencyKey === input.idempotencyKey) {
        throw new Error(`Unique constraint violation on idempotency_key: ${input.idempotencyKey}`);
      }
    }
    const now = new Date().toISOString();
    const rec: PersistedInventoryReservation = {
      id: crypto.randomUUID(),
      inventoryId: input.inventoryId,
      orderGroupId: input.orderGroupId,
      sellerOrderId: input.sellerOrderId,
      sellerId: input.sellerId,
      branchId: input.branchId,
      variantId: input.variantId,
      quantity: input.quantity,
      status: input.status,
      idempotencyKey: input.idempotencyKey,
      expiresAt: input.expiresAt.toISOString(),
      confirmedAt: null,
      releasedAt: null,
      releaseReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.reservations.set(rec.id, rec);
    return { ...rec };
  }

  async listByOrderGroup(orderGroupId: string): Promise<PersistedInventoryReservation[]> {
    return Array.from(this.reservations.values())
      .filter((r) => r.orderGroupId === orderGroupId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((r) => ({ ...r }));
  }

  async listBySellerOrder(sellerOrderId: string): Promise<PersistedInventoryReservation[]> {
    return Array.from(this.reservations.values())
      .filter((r) => r.sellerOrderId === sellerOrderId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((r) => ({ ...r }));
  }

  async listExpiredActive(now: Date, limit = 100): Promise<PersistedInventoryReservation[]> {
    const cutoff = now.getTime();
    return Array.from(this.reservations.values())
      .filter(
        (r) =>
          (r.status === InventoryReservationStatus.PENDING ||
            r.status === InventoryReservationStatus.RESERVED) &&
          new Date(r.expiresAt).getTime() <= cutoff,
      )
      .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
      .slice(0, limit)
      .map((r) => ({ ...r }));
  }

  async updateReservationStatus(
    id: string,
    patch: {
      status: InventoryReservationStatus;
      confirmedAt?: Date | null;
      releasedAt?: Date | null;
      releaseReason?: string | null;
    },
  ): Promise<PersistedInventoryReservation> {
    const existing = this.reservations.get(id)!;
    const updated: PersistedInventoryReservation = {
      ...existing,
      status: patch.status,
      confirmedAt:
        patch.confirmedAt !== undefined
          ? (patch.confirmedAt?.toISOString() ?? null)
          : existing.confirmedAt,
      releasedAt:
        patch.releasedAt !== undefined
          ? (patch.releasedAt?.toISOString() ?? null)
          : existing.releasedAt,
      releaseReason:
        patch.releaseReason !== undefined ? patch.releaseReason : existing.releaseReason,
      updatedAt: new Date().toISOString(),
    };
    this.reservations.set(id, updated);
    return { ...updated };
  }
}

export class InMemoryCheckoutOrderRepository implements ICheckoutOrderRepository {
  private readonly groups = new Map<string, PersistedPhase4OrderGroup>();
  private readonly sellerOrders = new Map<string, PersistedPhase4SellerOrder>();
  private readonly fulfilmentGroups = new Map<string, PersistedFulfilmentGroupDetail>();
  private readonly deliveryJobs = new Map<string, PersistedDeliveryJobDetail>();
  private readonly carrierShipments = new Map<string, PersistedCarrierShipmentDetail>();

  private rebuildGroup(orderGroupId: string): PersistedPhase4OrderGroup | null {
    const g = this.groups.get(orderGroupId);
    if (!g) return null;
    const sos = g.sellerOrders.map((so) => this.rebuildSellerOrder(so.id)!);
    return {
      ...g,
      sellerOrders: sos,
      payments: g.payments.map((p) => ({ ...p })),
      refunds: g.refunds.map((r) => ({ ...r })),
      statusHistory: [...g.statusHistory].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      trackingEvents: [...g.trackingEvents].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    };
  }

  private rebuildSellerOrder(sellerOrderId: string): PersistedPhase4SellerOrder | null {
    const so = this.sellerOrders.get(sellerOrderId);
    if (!so) return null;
    return {
      ...so,
      items: so.items.map((i) => ({ ...i })),
      fulfilmentGroups: so.fulfilmentGroups.map((fg) => ({ ...this.fulfilmentGroups.get(fg.id)! })),
      deliveryJobs: so.deliveryJobs.map((dj) => ({ ...this.deliveryJobs.get(dj.id)! })),
      carrierShipments: so.carrierShipments.map((cs) => ({ ...this.carrierShipments.get(cs.id)! })),
    };
  }

  async findOrderGroupByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<PersistedPhase4OrderGroup | null> {
    for (const g of this.groups.values()) {
      if (g.idempotencyKey === idempotencyKey) return this.rebuildGroup(g.id);
    }
    return null;
  }

  async findOrderGroupById(orderGroupId: string): Promise<PersistedPhase4OrderGroup | null> {
    return this.rebuildGroup(orderGroupId);
  }

  async listCustomerOrderGroupsPaginated(
    customerRefId: string,
    filter: { status?: OrderGroupStatus },
    pagination: PaginationParams<'createdAt' | 'grandTotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase4OrderGroup>> {
    const list = Array.from(this.groups.values())
      .filter((g) => g.customerRefId === customerRefId)
      .filter((g) => !filter.status || g.status === filter.status)
      .map((g) => this.rebuildGroup(g.id)!);

    list.sort((a, b) => {
      const av = a[pagination.sortBy];
      const bv = b[pagination.sortBy];
      const cmp =
        typeof av === 'bigint' && typeof bv === 'bigint'
          ? av < bv
            ? -1
            : av > bv
              ? 1
              : 0
          : String(av).localeCompare(String(bv));
      return pagination.sortOrder === 'asc' ? cmp : -cmp;
    });

    const sliced = list.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(sliced, list.length, pagination);
  }

  async listAdminOrderGroupsPaginated(
    filter: {
      status?: OrderGroupStatus;
      paymentMethod?: PaymentMethodType;
      sellerId?: string;
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'grandTotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase4OrderGroup>> {
    const list = Array.from(this.groups.values())
      .map((g) => this.rebuildGroup(g.id)!)
      .filter((g) => {
        if (filter.status && g.status !== filter.status) return false;
        if (filter.paymentMethod && g.paymentMethod !== filter.paymentMethod) return false;
        if (filter.sellerId && !g.sellerOrders.some((so) => so.sellerId === filter.sellerId)) {
          return false;
        }
        if (filter.search) {
          const q = filter.search.toLowerCase();
          if (
            !g.orderGroupCode.toLowerCase().includes(q) &&
            !g.deliveryCity.toLowerCase().includes(q) &&
            !g.deliveryPincode.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      });

    list.sort((a, b) => {
      const av = a[pagination.sortBy];
      const bv = b[pagination.sortBy];
      const cmp =
        typeof av === 'bigint' && typeof bv === 'bigint'
          ? av < bv
            ? -1
            : av > bv
              ? 1
              : 0
          : String(av).localeCompare(String(bv));
      return pagination.sortOrder === 'asc' ? cmp : -cmp;
    });

    const sliced = list.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(sliced, list.length, pagination);
  }

  async createCheckoutOrderGraph(
    input: CreateCheckoutOrderGraphInput,
  ): Promise<PersistedPhase4OrderGroup> {
    for (const g of this.groups.values()) {
      if (g.idempotencyKey === input.idempotencyKey) {
        throw new Error(`Unique constraint violation on idempotency_key: ${input.idempotencyKey}`);
      }
    }
    const now = new Date().toISOString();
    const orderGroupId = input.id ?? crypto.randomUUID();

    const payment: PersistedPaymentRecord = {
      id: crypto.randomUUID(),
      orderGroupId,
      idempotencyKey: input.paymentRecord.idempotencyKey,
      paymentMethod: input.paymentRecord.paymentMethod,
      providerCode: input.paymentRecord.providerCode,
      providerOrderRef: input.paymentRecord.providerOrderRef,
      providerPaymentRef: null,
      amountMinor: input.paymentRecord.amountMinor,
      currencyCode: 'INR',
      status: input.paymentRecord.status,
      capturedAt: input.paymentRecord.capturedAt?.toISOString() ?? null,
      createdAt: now,
    };

    const createdSellerOrders: PersistedPhase4SellerOrder[] = [];

    for (const soInput of input.sellerOrders) {
      const items: PersistedOrderItem[] = soInput.items.map((item) => ({
        id: crypto.randomUUID(),
        orderGroupId,
        sellerOrderId: soInput.id,
        sellerId: soInput.sellerId,
        branchId: soInput.sellerBranchId,
        productId: item.productId,
        variantId: item.variantId,
        productNameSnapshot: item.productNameSnapshot,
        variantNameSnapshot: item.variantNameSnapshot,
        skuSnapshot: item.skuSnapshot,
        unitType: item.unitType,
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        lineSubtotalMinor: item.lineSubtotalMinor,
        taxMinor: item.taxMinor,
        createdAt: now,
      }));

      const fg: PersistedFulfilmentGroupDetail = {
        id: soInput.fulfilmentGroup.id,
        orderGroupId,
        sellerOrderId: soInput.id,
        sellerId: soInput.sellerId,
        fulfilmentMode: soInput.fulfilmentGroup.fulfilmentMode,
        deliveryFeeMinor: soInput.fulfilmentGroup.deliveryFeeMinor,
        codExpectedMinor: soInput.fulfilmentGroup.codExpectedMinor,
        status: 'PLANNED',
        promisedEtaAt: soInput.fulfilmentGroup.promisedEtaAt?.toISOString() ?? null,
        createdAt: now,
        updatedAt: now,
      };
      this.fulfilmentGroups.set(fg.id, fg);

      const djs: PersistedDeliveryJobDetail[] = [];
      if (soInput.deliveryJob) {
        const dj: PersistedDeliveryJobDetail = {
          id: soInput.deliveryJob.id,
          orderGroupId,
          fulfilmentGroupId: fg.id,
          sellerOrderId: soInput.id,
          sellerId: soInput.sellerId,
          branchId: soInput.sellerBranchId,
          jobType: soInput.deliveryJob.jobType,
          riderProfileId: null,
          status: 'PENDING_ASSIGNMENT',
          deliveryFeeMinor: soInput.deliveryJob.deliveryFeeMinor,
          codAmountDueMinor: soInput.deliveryJob.codAmountDueMinor,
          pickupAddressJson: soInput.deliveryJob.pickupAddressJson,
          dropAddressJson: soInput.deliveryJob.dropAddressJson,
          deliveryInstructions: soInput.deliveryJob.deliveryInstructions,
          packageSummaryJson: soInput.deliveryJob.packageSummaryJson,
          version: 1,
          createdAt: now,
          updatedAt: now,
        };
        this.deliveryJobs.set(dj.id, dj);
        djs.push(dj);
      }

      const css: PersistedCarrierShipmentDetail[] = [];
      if (soInput.carrierShipment) {
        const cs: PersistedCarrierShipmentDetail = {
          id: soInput.carrierShipment.id,
          orderGroupId,
          fulfilmentGroupId: fg.id,
          sellerOrderId: soInput.id,
          sellerId: soInput.sellerId,
          branchId: soInput.sellerBranchId,
          carrierCode: soInput.carrierShipment.carrierCode,
          carrierAdapterName: soInput.carrierShipment.carrierAdapterName,
          isMockShipment: soInput.carrierShipment.isMockShipment,
          awbNumber: soInput.carrierShipment.awbNumber,
          idempotencyKey: soInput.carrierShipment.idempotencyKey,
          isCod: soInput.carrierShipment.isCod,
          codAmountMinor: soInput.carrierShipment.codAmountMinor,
          shippingChargeMinor: soInput.carrierShipment.shippingChargeMinor,
          pickupAddressJson: soInput.carrierShipment.pickupAddressJson,
          dropAddressJson: soInput.carrierShipment.dropAddressJson,
          packageSummaryJson: soInput.carrierShipment.packageSummaryJson,
          status: 'CREATED',
          trackingUrl: soInput.carrierShipment.trackingUrl,
          dispatchedAt: null,
          deliveredAt: null,
          createdAt: now,
          updatedAt: now,
        };
        this.carrierShipments.set(cs.id, cs);
        css.push(cs);
      }

      const so: PersistedPhase4SellerOrder = {
        id: soInput.id,
        orderGroupId,
        sellerId: soInput.sellerId,
        sellerBranchId: soInput.sellerBranchId,
        sellerOrderCode: soInput.sellerOrderCode,
        businessCategory: soInput.businessCategory,
        fulfilmentMode: soInput.fulfilmentMode,
        itemSubtotalMinor: soInput.itemSubtotalMinor,
        commissionMinor: soInput.commissionMinor,
        taxMinor: soInput.taxMinor,
        sellerNetExpectedMinor: soInput.sellerNetExpectedMinor,
        status: SellerOrderStatus.PENDING_ACCEPTANCE,
        prepEstimateMinutes: null,
        rejectionReason: null,
        cancellationReason: null,
        acceptedAt: null,
        preparingAt: null,
        packedAt: null,
        readyAt: null,
        cancelledAt: null,
        createdAt: now,
        updatedAt: now,
        items,
        fulfilmentGroups: [fg],
        deliveryJobs: djs,
        carrierShipments: css,
      };
      this.sellerOrders.set(so.id, so);
      createdSellerOrders.push(so);
    }

    const group: PersistedPhase4OrderGroup = {
      id: orderGroupId,
      orderGroupCode: input.orderGroupCode,
      externalSource: input.externalSource,
      externalOrderRef: input.externalOrderRef ?? null,
      customerRefId: input.customerRefId,
      idempotencyKey: input.idempotencyKey,
      currencyCode: 'INR',
      itemsSubtotalMinor: input.itemsSubtotalMinor,
      deliveryFeeTotalMinor: input.deliveryFeeTotalMinor,
      taxTotalMinor: input.taxTotalMinor,
      grandTotalMinor: input.grandTotalMinor,
      paymentMethod: input.paymentMethod,
      status: input.status,
      deliveryCity: input.deliveryCity,
      deliveryPincode: input.deliveryPincode,
      deliveryAddressJson: input.deliveryAddressJson,
      deliveryInstructions: input.deliveryInstructions,
      createdAt: now,
      updatedAt: now,
      sellerOrders: createdSellerOrders,
      payments: [payment],
      refunds: [],
      statusHistory: [],
      trackingEvents: [],
    };
    this.groups.set(orderGroupId, group);
    return this.rebuildGroup(orderGroupId)!;
  }

  async findSellerOrderByIdForSeller(
    sellerId: string,
    sellerOrderId: string,
  ): Promise<PersistedPhase4SellerOrder | null> {
    const so = this.sellerOrders.get(sellerOrderId);
    if (!so || so.sellerId !== sellerId) return null;
    return this.rebuildSellerOrder(sellerOrderId);
  }

  async findSellerOrderById(sellerOrderId: string): Promise<PersistedPhase4SellerOrder | null> {
    return this.rebuildSellerOrder(sellerOrderId);
  }

  async listSellerOrdersForSellerPaginated(
    sellerId: string,
    filter: {
      status?: SellerOrderStatus;
      branchId?: string;
      allowedBranchIds?: string[];
      fulfilmentMode?: FulfilmentMode;
    },
    pagination: PaginationParams<'createdAt' | 'itemSubtotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase4SellerOrder>> {
    const list = Array.from(this.sellerOrders.values())
      .filter((so) => so.sellerId === sellerId)
      .filter((so) => !filter.status || so.status === filter.status)
      .filter((so) => !filter.fulfilmentMode || so.fulfilmentMode === filter.fulfilmentMode)
      .filter((so) => {
        if (filter.branchId) return so.sellerBranchId === filter.branchId;
        if (filter.allowedBranchIds) {
          return so.sellerBranchId !== null && filter.allowedBranchIds.includes(so.sellerBranchId);
        }
        return true;
      })
      .map((so) => this.rebuildSellerOrder(so.id)!);

    list.sort((a, b) => {
      const av = a[pagination.sortBy];
      const bv = b[pagination.sortBy];
      const cmp =
        typeof av === 'bigint' && typeof bv === 'bigint'
          ? av < bv
            ? -1
            : av > bv
              ? 1
              : 0
          : String(av).localeCompare(String(bv));
      return pagination.sortOrder === 'asc' ? cmp : -cmp;
    });

    const sliced = list.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(sliced, list.length, pagination);
  }

  async updateSellerOrder(
    sellerOrderId: string,
    patch: Parameters<ICheckoutOrderRepository['updateSellerOrder']>[1],
  ): Promise<PersistedPhase4SellerOrder> {
    const existing = this.sellerOrders.get(sellerOrderId)!;
    const updated: PersistedPhase4SellerOrder = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.prepEstimateMinutes !== undefined
        ? { prepEstimateMinutes: patch.prepEstimateMinutes }
        : {}),
      ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
      ...(patch.cancellationReason !== undefined
        ? { cancellationReason: patch.cancellationReason }
        : {}),
      ...(patch.acceptedAt !== undefined
        ? { acceptedAt: patch.acceptedAt?.toISOString() ?? null }
        : {}),
      ...(patch.preparingAt !== undefined
        ? { preparingAt: patch.preparingAt?.toISOString() ?? null }
        : {}),
      ...(patch.packedAt !== undefined ? { packedAt: patch.packedAt?.toISOString() ?? null } : {}),
      ...(patch.readyAt !== undefined ? { readyAt: patch.readyAt?.toISOString() ?? null } : {}),
      ...(patch.cancelledAt !== undefined
        ? { cancelledAt: patch.cancelledAt?.toISOString() ?? null }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.sellerOrders.set(sellerOrderId, updated);
    return this.rebuildSellerOrder(sellerOrderId)!;
  }

  async updateOrderGroupStatus(orderGroupId: string, status: OrderGroupStatus): Promise<void> {
    const g = this.groups.get(orderGroupId);
    if (g) {
      g.status = status;
      g.updatedAt = new Date().toISOString();
    }
  }

  async updateFulfilmentGroupStatus(fulfilmentGroupId: string, status: string): Promise<void> {
    const fg = this.fulfilmentGroups.get(fulfilmentGroupId);
    if (fg) {
      fg.status = status;
      fg.updatedAt = new Date().toISOString();
    }
  }

  async updateDeliveryJobStatus(deliveryJobId: string, status: string): Promise<void> {
    const dj = this.deliveryJobs.get(deliveryJobId);
    if (dj) {
      dj.status = status;
      dj.version += 1;
      dj.updatedAt = new Date().toISOString();
    }
  }

  async updateCarrierShipment(
    carrierShipmentId: string,
    patch: Partial<{ status: string; dispatchedAt: Date | null; deliveredAt: Date | null }>,
  ): Promise<PersistedCarrierShipmentDetail> {
    const cs = this.carrierShipments.get(carrierShipmentId)!;
    const updated: PersistedCarrierShipmentDetail = {
      ...cs,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.dispatchedAt !== undefined
        ? { dispatchedAt: patch.dispatchedAt?.toISOString() ?? null }
        : {}),
      ...(patch.deliveredAt !== undefined
        ? { deliveredAt: patch.deliveredAt?.toISOString() ?? null }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.carrierShipments.set(carrierShipmentId, updated);
    return { ...updated };
  }

  async createRefundRecord(
    input: Parameters<ICheckoutOrderRepository['createRefundRecord']>[0],
  ): Promise<PersistedRefundRecord> {
    const g = this.groups.get(input.orderGroupId)!;
    const rec: PersistedRefundRecord = {
      id: crypto.randomUUID(),
      orderGroupId: input.orderGroupId,
      sellerOrderId: input.sellerOrderId,
      paymentRecordId: input.paymentRecordId,
      idempotencyKey: input.idempotencyKey,
      amountMinor: input.amountMinor,
      reason: input.reason,
      status: input.status,
      requestedByActorId: input.requestedByActorId,
      createdAt: new Date().toISOString(),
    };
    g.refunds.push(rec);
    return { ...rec };
  }

  async appendStatusHistory(
    input: Parameters<ICheckoutOrderRepository['appendStatusHistory']>[0],
  ): Promise<PersistedOrderStatusHistory> {
    const g = this.groups.get(input.orderGroupId)!;
    const rec: PersistedOrderStatusHistory = {
      id: crypto.randomUUID(),
      orderGroupId: input.orderGroupId,
      entityType: input.entityType,
      entityId: input.entityId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      reason: input.reason,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      createdAt: new Date().toISOString(),
    };
    g.statusHistory.push(rec);
    return { ...rec };
  }

  async appendTrackingEvent(
    input: Parameters<ICheckoutOrderRepository['appendTrackingEvent']>[0],
  ): Promise<PersistedDeliveryTrackingEvent> {
    const g = this.groups.get(input.orderGroupId)!;
    const now = new Date().toISOString();
    const rec: PersistedDeliveryTrackingEvent = {
      id: crypto.randomUUID(),
      orderGroupId: input.orderGroupId,
      sellerOrderId: input.sellerOrderId ?? null,
      fulfilmentGroupId: input.fulfilmentGroupId ?? null,
      deliveryJobId: input.deliveryJobId ?? null,
      carrierShipmentId: input.carrierShipmentId ?? null,
      eventCode: input.eventCode,
      eventTitle: input.eventTitle,
      eventDescription: input.eventDescription ?? null,
      locationText: input.locationText ?? null,
      isMockEvent: input.isMockEvent ?? false,
      occurredAt: (input.occurredAt ?? new Date()).toISOString(),
      createdAt: now,
    };
    g.trackingEvents.push(rec);
    return { ...rec };
  }
}
