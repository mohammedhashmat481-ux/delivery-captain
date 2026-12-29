import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BusinessCategory,
  DeliveryJobType,
  FulfilmentMode,
  InventoryReservationStatus,
  InventoryUnitType,
  OrderGroupStatus,
  PaymentMethodType,
  SellerOrderStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { PersistenceTx } from '../interfaces';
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
} from '../phase4.interfaces';

function toRecordOrNull(val: Prisma.JsonValue | null): Record<string, unknown> | null {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  return val as Record<string, unknown>;
}

function mapReservation(
  row: Prisma.InventoryReservationGetPayload<Record<string, never>>,
): PersistedInventoryReservation {
  return {
    id: row.id,
    inventoryId: row.inventoryId,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    branchId: row.branchId,
    variantId: row.variantId,
    quantity: row.quantity.toString(),
    status: row.status as InventoryReservationStatus,
    idempotencyKey: row.idempotencyKey,
    expiresAt: row.expiresAt.toISOString(),
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    releasedAt: row.releasedAt ? row.releasedAt.toISOString() : null,
    releaseReason: row.releaseReason,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapOrderItem(row: Prisma.OrderItemGetPayload<Record<string, never>>): PersistedOrderItem {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    branchId: row.branchId,
    productId: row.productId,
    variantId: row.variantId,
    productNameSnapshot: row.productNameSnapshot,
    variantNameSnapshot: row.variantNameSnapshot,
    skuSnapshot: row.skuSnapshot,
    unitType: row.unitType as InventoryUnitType,
    quantity: row.quantity.toString(),
    unitPriceMinor: row.unitPriceMinor,
    lineSubtotalMinor: row.lineSubtotalMinor,
    taxMinor: row.taxMinor,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapFulfilmentGroup(
  row: Prisma.FulfilmentGroupGetPayload<Record<string, never>>,
): PersistedFulfilmentGroupDetail {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    fulfilmentMode: row.fulfilmentMode as FulfilmentMode,
    deliveryFeeMinor: row.deliveryFeeMinor,
    codExpectedMinor: row.codExpectedMinor,
    status: row.status,
    promisedEtaAt: row.promisedEtaAt ? row.promisedEtaAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapDeliveryJob(
  row: Prisma.DeliveryJobGetPayload<Record<string, never>>,
): PersistedDeliveryJobDetail {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    fulfilmentGroupId: row.fulfilmentGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    branchId: row.branchId,
    jobType: row.jobType as DeliveryJobType,
    riderProfileId: row.riderProfileId,
    status: row.status,
    deliveryFeeMinor: row.deliveryFeeMinor,
    codAmountDueMinor: row.codAmountDueMinor,
    pickupAddressJson: toRecordOrNull(row.pickupAddressJson),
    dropAddressJson: toRecordOrNull(row.dropAddressJson),
    deliveryInstructions: row.deliveryInstructions,
    packageSummaryJson: toRecordOrNull(row.packageSummaryJson),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapCarrierShipment(
  row: Prisma.CarrierShipmentGetPayload<Record<string, never>>,
): PersistedCarrierShipmentDetail {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    fulfilmentGroupId: row.fulfilmentGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    branchId: row.branchId,
    carrierCode: row.carrierCode,
    carrierAdapterName: row.carrierAdapterName,
    isMockShipment: row.isMockShipment,
    awbNumber: row.awbNumber,
    idempotencyKey: row.idempotencyKey,
    isCod: row.isCod,
    codAmountMinor: row.codAmountMinor,
    shippingChargeMinor: row.shippingChargeMinor,
    pickupAddressJson: toRecordOrNull(row.pickupAddressJson),
    dropAddressJson: toRecordOrNull(row.dropAddressJson),
    packageSummaryJson: toRecordOrNull(row.packageSummaryJson),
    status: row.status,
    trackingUrl: row.trackingUrl,
    dispatchedAt: row.dispatchedAt ? row.dispatchedAt.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapPayment(
  row: Prisma.PaymentRecordGetPayload<Record<string, never>>,
): PersistedPaymentRecord {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    idempotencyKey: row.idempotencyKey,
    paymentMethod: row.paymentMethod as PaymentMethodType,
    providerCode: row.providerCode,
    providerOrderRef: row.providerOrderRef,
    providerPaymentRef: row.providerPaymentRef,
    amountMinor: row.amountMinor,
    currencyCode: row.currencyCode,
    status: row.status,
    capturedAt: row.capturedAt ? row.capturedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapRefund(row: Prisma.RefundRecordGetPayload<Record<string, never>>): PersistedRefundRecord {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    paymentRecordId: row.paymentRecordId,
    idempotencyKey: row.idempotencyKey,
    amountMinor: row.amountMinor,
    reason: row.reason,
    status: row.status,
    requestedByActorId: row.requestedByActorId,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapStatusHistory(
  row: Prisma.OrderStatusHistoryGetPayload<Record<string, never>>,
): PersistedOrderStatusHistory {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    entityType: row.entityType,
    entityId: row.entityId,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    reason: row.reason,
    actorUserId: row.actorUserId,
    actorRole: row.actorRole,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapTrackingEvent(
  row: Prisma.DeliveryTrackingEventGetPayload<Record<string, never>>,
): PersistedDeliveryTrackingEvent {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    fulfilmentGroupId: row.fulfilmentGroupId,
    deliveryJobId: row.deliveryJobId,
    carrierShipmentId: row.carrierShipmentId,
    eventCode: row.eventCode,
    eventTitle: row.eventTitle,
    eventDescription: row.eventDescription,
    locationText: row.locationText,
    isMockEvent: row.isMockEvent,
    occurredAt: row.occurredAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

const SELLER_ORDER_INCLUDE = {
  items: true,
  fulfilmentGroups: true,
  deliveryJobs: true,
  carrierShipments: true,
} as const;

type PrismaSellerOrderFull = Prisma.SellerOrderGetPayload<{
  include: typeof SELLER_ORDER_INCLUDE;
}>;

const ORDER_GROUP_INCLUDE = {
  sellerOrders: {
    include: SELLER_ORDER_INCLUDE,
    orderBy: { createdAt: 'asc' as const },
  },
  payments: { orderBy: { createdAt: 'asc' as const } },
  refunds: { orderBy: { createdAt: 'asc' as const } },
  statusHistory: { orderBy: { createdAt: 'desc' as const } },
  trackingEvents: { orderBy: { occurredAt: 'desc' as const } },
} as const;

type PrismaOrderGroupFull = Prisma.CustomerOrderGroupGetPayload<{
  include: typeof ORDER_GROUP_INCLUDE;
}>;

function mapSellerOrderFull(row: PrismaSellerOrderFull): PersistedPhase4SellerOrder {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerId: row.sellerId,
    sellerBranchId: row.sellerBranchId,
    sellerOrderCode: row.sellerOrderCode,
    businessCategory: row.businessCategory as BusinessCategory,
    fulfilmentMode: (row.fulfilmentMode as FulfilmentMode | null) ?? null,
    itemSubtotalMinor: row.itemSubtotalMinor,
    commissionMinor: row.commissionMinor,
    taxMinor: row.taxMinor,
    sellerNetExpectedMinor: row.sellerNetExpectedMinor,
    status: row.status as SellerOrderStatus,
    prepEstimateMinutes: row.prepEstimateMinutes,
    rejectionReason: row.rejectionReason,
    cancellationReason: row.cancellationReason,
    acceptedAt: row.acceptedAt ? row.acceptedAt.toISOString() : null,
    preparingAt: row.preparingAt ? row.preparingAt.toISOString() : null,
    packedAt: row.packedAt ? row.packedAt.toISOString() : null,
    readyAt: row.readyAt ? row.readyAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: row.items.map(mapOrderItem),
    fulfilmentGroups: row.fulfilmentGroups.map(mapFulfilmentGroup),
    deliveryJobs: row.deliveryJobs.map(mapDeliveryJob),
    carrierShipments: row.carrierShipments.map(mapCarrierShipment),
  };
}

function mapOrderGroupFull(row: PrismaOrderGroupFull): PersistedPhase4OrderGroup {
  return {
    id: row.id,
    orderGroupCode: row.orderGroupCode,
    externalSource: row.externalSource,
    externalOrderRef: row.externalOrderRef,
    customerRefId: row.customerRefId,
    idempotencyKey: row.idempotencyKey,
    currencyCode: row.currencyCode,
    itemsSubtotalMinor: row.itemsSubtotalMinor,
    deliveryFeeTotalMinor: row.deliveryFeeTotalMinor,
    taxTotalMinor: row.taxTotalMinor,
    grandTotalMinor: row.grandTotalMinor,
    paymentMethod: row.paymentMethod as PaymentMethodType,
    status: row.status as OrderGroupStatus,
    deliveryCity: row.deliveryCity,
    deliveryPincode: row.deliveryPincode,
    deliveryAddressJson: toRecordOrNull(row.deliveryAddressJson),
    deliveryInstructions: row.deliveryInstructions,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    sellerOrders: row.sellerOrders.map(mapSellerOrderFull),
    payments: row.payments.map(mapPayment),
    refunds: row.refunds.map(mapRefund),
    statusHistory: row.statusHistory.map(mapStatusHistory),
    trackingEvents: row.trackingEvents.map(mapTrackingEvent),
  };
}

/* ============================================================================
 * 1. PrismaInventoryReservationRepository (Repository 17)
 * ============================================================================ */

@Injectable()
export class PrismaInventoryReservationRepository implements IInventoryReservationRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.inventoryReservation.findUnique({ where: { idempotencyKey } });
    return row ? mapReservation(row) : null;
  }

  async createReservation(
    input: Parameters<IInventoryReservationRepository['createReservation']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.inventoryReservation.create({
      data: {
        inventoryId: input.inventoryId,
        orderGroupId: input.orderGroupId,
        sellerOrderId: input.sellerOrderId,
        sellerId: input.sellerId,
        branchId: input.branchId,
        variantId: input.variantId,
        quantity: new Prisma.Decimal(input.quantity),
        status: input.status,
        idempotencyKey: input.idempotencyKey,
        expiresAt: input.expiresAt,
      },
    });
    return mapReservation(row);
  }

  async listByOrderGroup(
    orderGroupId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.inventoryReservation.findMany({
      where: { orderGroupId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapReservation);
  }

  async listBySellerOrder(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.inventoryReservation.findMany({
      where: { sellerOrderId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapReservation);
  }

  async listExpiredActive(
    now: Date,
    limit = 100,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.inventoryReservation.findMany({
      where: {
        status: { in: [InventoryReservationStatus.PENDING, InventoryReservationStatus.RESERVED] },
        expiresAt: { lte: now },
      },
      orderBy: { expiresAt: 'asc' },
      take: limit,
    });
    return rows.map(mapReservation);
  }

  async updateReservationStatus(
    id: string,
    patch: {
      status: InventoryReservationStatus;
      confirmedAt?: Date | null;
      releasedAt?: Date | null;
      releaseReason?: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.inventoryReservation.update({
      where: { id },
      data: {
        status: patch.status,
        ...(patch.confirmedAt !== undefined ? { confirmedAt: patch.confirmedAt } : {}),
        ...(patch.releasedAt !== undefined ? { releasedAt: patch.releasedAt } : {}),
        ...(patch.releaseReason !== undefined ? { releaseReason: patch.releaseReason } : {}),
      },
    });
    return mapReservation(row);
  }
}

/* ============================================================================
 * 2. PrismaCheckoutOrderRepository (Repository 18)
 * ============================================================================ */

@Injectable()
export class PrismaCheckoutOrderRepository implements ICheckoutOrderRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findOrderGroupByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4OrderGroup | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerOrderGroup.findUnique({
      where: { idempotencyKey },
      include: ORDER_GROUP_INCLUDE,
    });
    return row ? mapOrderGroupFull(row) : null;
  }

  async findOrderGroupById(
    orderGroupId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4OrderGroup | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerOrderGroup.findUnique({
      where: { id: orderGroupId },
      include: ORDER_GROUP_INCLUDE,
    });
    return row ? mapOrderGroupFull(row) : null;
  }

  async listCustomerOrderGroupsPaginated(
    customerRefId: string,
    filter: { status?: OrderGroupStatus },
    pagination: PaginationParams<'createdAt' | 'grandTotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase4OrderGroup>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.CustomerOrderGroupWhereInput = {
      customerRefId,
      ...(filter.status ? { status: filter.status } : {}),
    };
    const [rows, total] = await Promise.all([
      db.customerOrderGroup.findMany({
        where,
        include: ORDER_GROUP_INCLUDE,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.customerOrderGroup.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapOrderGroupFull), total, pagination);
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
    const db = this.prisma.resolveClient();
    const where: Prisma.CustomerOrderGroupWhereInput = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.paymentMethod ? { paymentMethod: filter.paymentMethod } : {}),
      ...(filter.sellerId ? { sellerOrders: { some: { sellerId: filter.sellerId } } } : {}),
      ...(filter.search
        ? {
            OR: [
              { orderGroupCode: { contains: filter.search, mode: 'insensitive' } },
              { deliveryCity: { contains: filter.search, mode: 'insensitive' } },
              { deliveryPincode: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.customerOrderGroup.findMany({
        where,
        include: ORDER_GROUP_INCLUDE,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.customerOrderGroup.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapOrderGroupFull), total, pagination);
  }

  async createCheckoutOrderGraph(
    input: CreateCheckoutOrderGraphInput,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4OrderGroup> {
    const execute = async (client: ReturnType<PrismaService['resolveClient']>) => {
      const parent = await client.customerOrderGroup.create({
        data: {
          ...(input.id ? { id: input.id } : {}),
          orderGroupCode: input.orderGroupCode,
          externalSource: input.externalSource,
          externalOrderRef: input.externalOrderRef ?? null,
          customerRefId: input.customerRefId,
          idempotencyKey: input.idempotencyKey,
          itemsSubtotalMinor: input.itemsSubtotalMinor,
          deliveryFeeTotalMinor: input.deliveryFeeTotalMinor,
          taxTotalMinor: input.taxTotalMinor,
          grandTotalMinor: input.grandTotalMinor,
          paymentMethod: input.paymentMethod,
          status: input.status,
          deliveryCity: input.deliveryCity,
          deliveryPincode: input.deliveryPincode,
          deliveryAddressJson: input.deliveryAddressJson as Prisma.InputJsonValue,
          deliveryInstructions: input.deliveryInstructions,
        },
      });

      await client.paymentRecord.create({
        data: {
          orderGroupId: parent.id,
          idempotencyKey: input.paymentRecord.idempotencyKey,
          paymentMethod: input.paymentRecord.paymentMethod,
          providerCode: input.paymentRecord.providerCode,
          providerOrderRef: input.paymentRecord.providerOrderRef,
          amountMinor: input.paymentRecord.amountMinor,
          status: input.paymentRecord.status,
          capturedAt: input.paymentRecord.capturedAt,
        },
      });

      for (const soInput of input.sellerOrders) {
        const so = await client.sellerOrder.create({
          data: {
            id: soInput.id,
            orderGroupId: parent.id,
            sellerId: soInput.sellerId,
            sellerBranchId: soInput.sellerBranchId,
            sellerOrderCode: soInput.sellerOrderCode,
            businessCategory: soInput.businessCategory,
            fulfilmentMode: soInput.fulfilmentMode,
            itemSubtotalMinor: soInput.itemSubtotalMinor,
            commissionMinor: soInput.commissionMinor,
            taxMinor: soInput.taxMinor,
            sellerNetExpectedMinor: soInput.sellerNetExpectedMinor,
          },
        });

        for (const item of soInput.items) {
          await client.orderItem.create({
            data: {
              orderGroupId: parent.id,
              sellerOrderId: so.id,
              sellerId: soInput.sellerId,
              branchId: soInput.sellerBranchId,
              productId: item.productId,
              variantId: item.variantId,
              productNameSnapshot: item.productNameSnapshot,
              variantNameSnapshot: item.variantNameSnapshot,
              skuSnapshot: item.skuSnapshot,
              unitType: item.unitType,
              quantity: new Prisma.Decimal(item.quantity),
              unitPriceMinor: item.unitPriceMinor,
              lineSubtotalMinor: item.lineSubtotalMinor,
              taxMinor: item.taxMinor,
            },
          });
        }

        const fg = await client.fulfilmentGroup.create({
          data: {
            id: soInput.fulfilmentGroup.id,
            orderGroupId: parent.id,
            sellerOrderId: so.id,
            sellerId: soInput.sellerId,
            fulfilmentMode: soInput.fulfilmentGroup.fulfilmentMode,
            deliveryFeeMinor: soInput.fulfilmentGroup.deliveryFeeMinor,
            codExpectedMinor: soInput.fulfilmentGroup.codExpectedMinor,
            promisedEtaAt: soInput.fulfilmentGroup.promisedEtaAt,
          },
        });

        if (soInput.deliveryJob) {
          await client.deliveryJob.create({
            data: {
              id: soInput.deliveryJob.id,
              orderGroupId: parent.id,
              fulfilmentGroupId: fg.id,
              sellerOrderId: so.id,
              sellerId: soInput.sellerId,
              branchId: soInput.sellerBranchId,
              jobType: soInput.deliveryJob.jobType,
              deliveryFeeMinor: soInput.deliveryJob.deliveryFeeMinor,
              codAmountDueMinor: soInput.deliveryJob.codAmountDueMinor,
              pickupAddressJson: soInput.deliveryJob.pickupAddressJson as Prisma.InputJsonValue,
              dropAddressJson: soInput.deliveryJob.dropAddressJson as Prisma.InputJsonValue,
              deliveryInstructions: soInput.deliveryJob.deliveryInstructions,
              packageSummaryJson: soInput.deliveryJob.packageSummaryJson as Prisma.InputJsonValue,
            },
          });
        }

        if (soInput.carrierShipment) {
          await client.carrierShipment.create({
            data: {
              id: soInput.carrierShipment.id,
              orderGroupId: parent.id,
              fulfilmentGroupId: fg.id,
              sellerOrderId: so.id,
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
              pickupAddressJson: soInput.carrierShipment.pickupAddressJson as Prisma.InputJsonValue,
              dropAddressJson: soInput.carrierShipment.dropAddressJson as Prisma.InputJsonValue,
              packageSummaryJson: soInput.carrierShipment.packageSummaryJson as Prisma.InputJsonValue,
              trackingUrl: soInput.carrierShipment.trackingUrl,
            },
          });
        }
      }

      const full = await client.customerOrderGroup.findUniqueOrThrow({
        where: { id: parent.id },
        include: ORDER_GROUP_INCLUDE,
      });
      return mapOrderGroupFull(full);
    };

    if (tx) return execute(this.prisma.resolveClient(tx));
    return this.prisma.runInTransaction((innerTx) => execute(innerTx));
  }

  async findSellerOrderByIdForSeller(
    sellerId: string,
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4SellerOrder | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerOrder.findFirst({
      where: { id: sellerOrderId, sellerId },
      include: SELLER_ORDER_INCLUDE,
    });
    return row ? mapSellerOrderFull(row) : null;
  }

  async findSellerOrderById(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4SellerOrder | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      include: SELLER_ORDER_INCLUDE,
    });
    return row ? mapSellerOrderFull(row) : null;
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
    const db = this.prisma.resolveClient();
    const where: Prisma.SellerOrderWhereInput = {
      sellerId,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.fulfilmentMode ? { fulfilmentMode: filter.fulfilmentMode } : {}),
      ...(filter.branchId
        ? { sellerBranchId: filter.branchId }
        : filter.allowedBranchIds
          ? { sellerBranchId: { in: filter.allowedBranchIds } }
          : {}),
    };
    const [rows, total] = await Promise.all([
      db.sellerOrder.findMany({
        where,
        include: SELLER_ORDER_INCLUDE,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.sellerOrder.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapSellerOrderFull), total, pagination);
  }

  async updateSellerOrder(
    sellerOrderId: string,
    patch: Parameters<ICheckoutOrderRepository['updateSellerOrder']>[1],
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4SellerOrder> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerOrder.update({
      where: { id: sellerOrderId },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.prepEstimateMinutes !== undefined
          ? { prepEstimateMinutes: patch.prepEstimateMinutes }
          : {}),
        ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
        ...(patch.cancellationReason !== undefined
          ? { cancellationReason: patch.cancellationReason }
          : {}),
        ...(patch.acceptedAt !== undefined ? { acceptedAt: patch.acceptedAt } : {}),
        ...(patch.preparingAt !== undefined ? { preparingAt: patch.preparingAt } : {}),
        ...(patch.packedAt !== undefined ? { packedAt: patch.packedAt } : {}),
        ...(patch.readyAt !== undefined ? { readyAt: patch.readyAt } : {}),
        ...(patch.cancelledAt !== undefined ? { cancelledAt: patch.cancelledAt } : {}),
      },
      include: SELLER_ORDER_INCLUDE,
    });
    return mapSellerOrderFull(row);
  }

  async updateOrderGroupStatus(
    orderGroupId: string,
    status: OrderGroupStatus,
    tx?: PersistenceTx,
  ): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.customerOrderGroup.update({ where: { id: orderGroupId }, data: { status } });
  }

  async updateFulfilmentGroupStatus(
    fulfilmentGroupId: string,
    status: string,
    tx?: PersistenceTx,
  ): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.fulfilmentGroup.update({
      where: { id: fulfilmentGroupId },
      data: { status: status as Prisma.EnumFulfilmentGroupStatusFieldUpdateOperationsInput['set'] },
    });
  }

  async updateDeliveryJobStatus(
    deliveryJobId: string,
    status: string,
    tx?: PersistenceTx,
  ): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.deliveryJob.update({
      where: { id: deliveryJobId },
      data: {
        status: status as Prisma.EnumDeliveryJobStatusFieldUpdateOperationsInput['set'],
        version: { increment: 1 },
      },
    });
  }

  async updateCarrierShipment(
    carrierShipmentId: string,
    patch: Partial<{ status: string; dispatchedAt: Date | null; deliveredAt: Date | null }>,
    tx?: PersistenceTx,
  ): Promise<PersistedCarrierShipmentDetail> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.carrierShipment.update({
      where: { id: carrierShipmentId },
      data: {
        ...(patch.status !== undefined
          ? {
              status:
                patch.status as Prisma.EnumCarrierShipmentStatusFieldUpdateOperationsInput['set'],
            }
          : {}),
        ...(patch.dispatchedAt !== undefined ? { dispatchedAt: patch.dispatchedAt } : {}),
        ...(patch.deliveredAt !== undefined ? { deliveredAt: patch.deliveredAt } : {}),
      },
    });
    return mapCarrierShipment(row);
  }

  async createRefundRecord(
    input: Parameters<ICheckoutOrderRepository['createRefundRecord']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedRefundRecord> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.refundRecord.create({
      data: {
        orderGroupId: input.orderGroupId,
        sellerOrderId: input.sellerOrderId,
        paymentRecordId: input.paymentRecordId,
        idempotencyKey: input.idempotencyKey,
        amountMinor: input.amountMinor,
        reason: input.reason,
        status: input.status,
        requestedByActorId: input.requestedByActorId,
      },
    });
    return mapRefund(row);
  }

  async appendStatusHistory(
    input: Parameters<ICheckoutOrderRepository['appendStatusHistory']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedOrderStatusHistory> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.orderStatusHistory.create({
      data: {
        orderGroupId: input.orderGroupId,
        entityType: input.entityType,
        entityId: input.entityId,
        fromStatus: input.fromStatus,
        toStatus: input.toStatus,
        reason: input.reason,
        actorUserId: input.actorUserId,
        actorRole: input.actorRole,
      },
    });
    return mapStatusHistory(row);
  }

  async appendTrackingEvent(
    input: Parameters<ICheckoutOrderRepository['appendTrackingEvent']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryTrackingEvent> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.deliveryTrackingEvent.create({
      data: {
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
        occurredAt: input.occurredAt ?? new Date(),
      },
    });
    return mapTrackingEvent(row);
  }
}
