import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CourierCodStatus,
  FulfilmentMode,
  InventoryReservationStatus,
  LocalCodStatus,
  OrderGroupStatus,
  PaymentMethodType,
  RoleCode,
  SellerOrderStatus,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  COD_SETTLEMENT_REPOSITORY,
  ICodAndSettlementRepository,
  IOutboxRepository,
  OUTBOX_REPOSITORY,
  PersistenceTx,
} from '../../persistence/repositories/interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  ICheckoutOrderRepository,
  PersistedPhase4OrderGroup,
  PersistedPhase4SellerOrder,
} from '../../persistence/repositories/phase4.interfaces';
import { MockCarrierAdapter } from '../adapters/adapters.module';
import { AuditService } from '../audit/audit.module';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';
import { CheckoutService } from './checkout.service';
import { InventoryReservationService } from './inventory-reservation.service';

export const SELLER_ORDER_TRANSITIONS: Record<SellerOrderStatus, ReadonlySet<SellerOrderStatus>> = {
  [SellerOrderStatus.PENDING_ACCEPTANCE]: new Set([
    SellerOrderStatus.ACCEPTED,
    SellerOrderStatus.REJECTED,
    SellerOrderStatus.CANCELLED,
  ]),
  [SellerOrderStatus.ACCEPTED]: new Set([
    SellerOrderStatus.PREPARING,
    SellerOrderStatus.PACKED,
    SellerOrderStatus.READY_FOR_PICKUP,
    SellerOrderStatus.CANCELLED,
  ]),
  [SellerOrderStatus.PREPARING]: new Set([
    SellerOrderStatus.PACKED,
    SellerOrderStatus.READY_FOR_PICKUP,
    SellerOrderStatus.CANCELLED,
  ]),
  [SellerOrderStatus.PACKED]: new Set([
    SellerOrderStatus.READY_FOR_PICKUP,
    SellerOrderStatus.DISPATCHED,
    SellerOrderStatus.CANCELLED,
  ]),
  [SellerOrderStatus.READY_FOR_PICKUP]: new Set([
    SellerOrderStatus.DISPATCHED,
    SellerOrderStatus.CANCELLED,
  ]),
  [SellerOrderStatus.DISPATCHED]: new Set([
    SellerOrderStatus.DELIVERED,
    SellerOrderStatus.RETURNED,
  ]),
  [SellerOrderStatus.DELIVERED]: new Set([SellerOrderStatus.RETURNED]),
  [SellerOrderStatus.REJECTED]: new Set(),
  [SellerOrderStatus.CANCELLED]: new Set(),
  [SellerOrderStatus.RETURNED]: new Set(),
};

export function deriveParentOrderGroupStatus(
  sellerOrders: ReadonlyArray<{ status: SellerOrderStatus }>,
): OrderGroupStatus {
  if (sellerOrders.length === 0) return OrderGroupStatus.CONFIRMED;
  const statuses = sellerOrders.map((s) => s.status);
  const allCancelledOrRejected = statuses.every(
    (s) => s === SellerOrderStatus.CANCELLED || s === SellerOrderStatus.REJECTED,
  );
  if (allCancelledOrRejected) return OrderGroupStatus.CANCELLED;

  const allDelivered = statuses.every((s) => s === SellerOrderStatus.DELIVERED);
  if (allDelivered) return OrderGroupStatus.DELIVERED;

  const anyDelivered = statuses.some((s) => s === SellerOrderStatus.DELIVERED);
  if (anyDelivered) return OrderGroupStatus.PARTIALLY_DELIVERED;

  const anyCancelledOrRejected = statuses.some(
    (s) => s === SellerOrderStatus.CANCELLED || s === SellerOrderStatus.REJECTED,
  );
  if (anyCancelledOrRejected) return OrderGroupStatus.PARTIALLY_CANCELLED;

  const anyProgressed = statuses.some(
    (s) =>
      s === SellerOrderStatus.ACCEPTED ||
      s === SellerOrderStatus.PREPARING ||
      s === SellerOrderStatus.PACKED ||
      s === SellerOrderStatus.READY_FOR_PICKUP ||
      s === SellerOrderStatus.DISPATCHED,
  );
  if (anyProgressed) return OrderGroupStatus.IN_PROGRESS;

  return OrderGroupStatus.CONFIRMED;
}

/**
 * Sanitizes a CustomerOrderGroup for Customer consumption.
 * NEVER leaks seller commissions, net payouts, internal ledger refs, or internal admin notes.
 */
function serializeForCustomer(orderGroup: PersistedPhase4OrderGroup) {
  return {
    id: orderGroup.id,
    orderGroupCode: orderGroup.orderGroupCode,
    status: orderGroup.status,
    paymentMethod: orderGroup.paymentMethod,
    currencyCode: orderGroup.currencyCode,
    itemsSubtotalMinor: orderGroup.itemsSubtotalMinor.toString(),
    deliveryFeeTotalMinor: orderGroup.deliveryFeeTotalMinor.toString(),
    taxTotalMinor: orderGroup.taxTotalMinor.toString(),
    grandTotalMinor: orderGroup.grandTotalMinor.toString(),
    deliveryCity: orderGroup.deliveryCity,
    deliveryPincode: orderGroup.deliveryPincode,
    deliveryAddress: orderGroup.deliveryAddressJson,
    deliveryInstructions: orderGroup.deliveryInstructions,
    separateDeliveriesCount: orderGroup.sellerOrders.length,
    honestDeliveryNotice:
      orderGroup.sellerOrders.length > 1
        ? `This checkout has ${orderGroup.sellerOrders.length} separate deliveries. Items from different sellers or branches arrive independently.`
        : 'Single delivery.',
    createdAt: orderGroup.createdAt,
    updatedAt: orderGroup.updatedAt,
    deliveries: orderGroup.sellerOrders.map((so) => {
      const fg = so.fulfilmentGroups[0];
      const dj = so.deliveryJobs[0];
      const cs = so.carrierShipments[0];
      return {
        sellerOrderId: so.id,
        sellerOrderCode: so.sellerOrderCode,
        sellerId: so.sellerId,
        branchId: so.sellerBranchId,
        businessCategory: so.businessCategory,
        fulfilmentMode: so.fulfilmentMode,
        status: so.status,
        prepEstimateMinutes: so.prepEstimateMinutes,
        rejectionReason: so.rejectionReason,
        cancellationReason: so.cancellationReason,
        itemSubtotalMinor: so.itemSubtotalMinor.toString(),
        deliveryFeeMinor: (fg?.deliveryFeeMinor ?? 0n).toString(),
        codPayableOnDeliveryMinor: (fg?.codExpectedMinor ?? 0n).toString(),
        promisedEtaAt: fg?.promisedEtaAt ?? null,
        items: so.items.map((i) => ({
          id: i.id,
          productId: i.productId,
          variantId: i.variantId,
          productName: i.productNameSnapshot,
          variantName: i.variantNameSnapshot,
          sku: i.skuSnapshot,
          unitType: i.unitType,
          quantity: i.quantity,
          unitPriceMinor: i.unitPriceMinor.toString(),
          lineSubtotalMinor: i.lineSubtotalMinor.toString(),
        })),
        localDeliveryJob: dj
          ? {
              id: dj.id,
              jobType: dj.jobType,
              status: dj.status,
              riderAssigned: dj.riderProfileId !== null,
              codAmountDueMinor: dj.codAmountDueMinor.toString(),
            }
          : null,
        carrierShipment: cs
          ? {
              id: cs.id,
              carrierCode: cs.carrierCode,
              isMockShipment: cs.isMockShipment,
              awbNumber: cs.awbNumber,
              status: cs.status,
              isCod: cs.isCod,
              codAmountMinor: cs.codAmountMinor.toString(),
              trackingUrl: cs.trackingUrl,
            }
          : null,
      };
    }),
    payments: orderGroup.payments.map((p) => ({
      id: p.id,
      paymentMethod: p.paymentMethod,
      providerCode: p.providerCode,
      amountMinor: p.amountMinor.toString(),
      status: p.status,
      capturedAt: p.capturedAt,
    })),
    refunds: orderGroup.refunds.map((r) => ({
      id: r.id,
      sellerOrderId: r.sellerOrderId,
      amountMinor: r.amountMinor.toString(),
      reason: r.reason,
      status: r.status,
      createdAt: r.createdAt,
    })),
  };
}

/**
 * Sanitizes a SellerOrder strictly for its owning Seller tenant.
 * NEVER leaks sibling sellers' orders from the same parent CustomerOrderGroup.
 */
function serializeForSeller(so: PersistedPhase4SellerOrder) {
  return {
    id: so.id,
    orderGroupId: so.orderGroupId,
    sellerId: so.sellerId,
    sellerBranchId: so.sellerBranchId,
    sellerOrderCode: so.sellerOrderCode,
    businessCategory: so.businessCategory,
    fulfilmentMode: so.fulfilmentMode,
    itemSubtotalMinor: so.itemSubtotalMinor.toString(),
    commissionMinor: so.commissionMinor.toString(),
    taxMinor: so.taxMinor.toString(),
    sellerNetExpectedMinor: so.sellerNetExpectedMinor.toString(),
    status: so.status,
    prepEstimateMinutes: so.prepEstimateMinutes,
    rejectionReason: so.rejectionReason,
    cancellationReason: so.cancellationReason,
    acceptedAt: so.acceptedAt,
    preparingAt: so.preparingAt,
    packedAt: so.packedAt,
    readyAt: so.readyAt,
    cancelledAt: so.cancelledAt,
    createdAt: so.createdAt,
    updatedAt: so.updatedAt,
    items: so.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      variantId: i.variantId,
      productName: i.productNameSnapshot,
      variantName: i.variantNameSnapshot,
      sku: i.skuSnapshot,
      unitType: i.unitType,
      quantity: i.quantity,
      unitPriceMinor: i.unitPriceMinor.toString(),
      lineSubtotalMinor: i.lineSubtotalMinor.toString(),
    })),
    fulfilmentGroups: so.fulfilmentGroups.map((fg) => ({
      id: fg.id,
      fulfilmentMode: fg.fulfilmentMode,
      deliveryFeeMinor: fg.deliveryFeeMinor.toString(),
      codExpectedMinor: fg.codExpectedMinor.toString(),
      status: fg.status,
      promisedEtaAt: fg.promisedEtaAt,
    })),
    deliveryJobs: so.deliveryJobs.map((dj) => ({
      id: dj.id,
      jobType: dj.jobType,
      status: dj.status,
      riderAssigned: dj.riderProfileId !== null,
      deliveryFeeMinor: dj.deliveryFeeMinor.toString(),
      codAmountDueMinor: dj.codAmountDueMinor.toString(),
      pickupAddress: dj.pickupAddressJson,
      dropAddress: dj.dropAddressJson,
      deliveryInstructions: dj.deliveryInstructions,
    })),
    carrierShipments: so.carrierShipments.map((cs) => ({
      id: cs.id,
      carrierCode: cs.carrierCode,
      carrierAdapterName: cs.carrierAdapterName,
      isMockShipment: cs.isMockShipment,
      awbNumber: cs.awbNumber,
      status: cs.status,
      isCod: cs.isCod,
      codAmountMinor: cs.codAmountMinor.toString(),
      shippingChargeMinor: cs.shippingChargeMinor.toString(),
      trackingUrl: cs.trackingUrl,
    })),
  };
}

@Injectable()
export class OrderFulfilmentService {
  constructor(
    @Inject(CHECKOUT_ORDER_REPOSITORY)
    private readonly orderRepo: ICheckoutOrderRepository,
    @Inject(COD_SETTLEMENT_REPOSITORY) private readonly codRepo: ICodAndSettlementRepository,
    @Inject(OUTBOX_REPOSITORY) private readonly outboxRepo: IOutboxRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(InventoryReservationService)
    private readonly reservationService: InventoryReservationService,
    @Inject(CheckoutService) private readonly checkoutService: CheckoutService,
    @Inject(MockCarrierAdapter) private readonly carrierAdapter: MockCarrierAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private assertValidSellerTransition(from: SellerOrderStatus, to: SellerOrderStatus): void {
    const allowed = SELLER_ORDER_TRANSITIONS[from];
    if (!allowed || !allowed.has(to)) {
      throw new ConflictException({
        code: 'INVALID_SELLER_ORDER_TRANSITION',
        message: `Cannot transition seller order from ${from} to ${to}.`,
      });
    }
  }

  private async syncParentOrderStatusInTx(
    orderGroupId: string,
    actorUserId: string | null,
    actorRole: string | null,
    reason: string,
    tx: PersistenceTx,
  ): Promise<OrderGroupStatus> {
    const group = await this.orderRepo.findOrderGroupById(orderGroupId, tx);
    if (!group) return OrderGroupStatus.CONFIRMED;
    const derived = deriveParentOrderGroupStatus(group.sellerOrders);
    if (derived !== group.status) {
      await this.orderRepo.updateOrderGroupStatus(orderGroupId, derived, tx);
      await this.orderRepo.appendStatusHistory(
        {
          orderGroupId,
          entityType: 'ORDER_GROUP',
          entityId: orderGroupId,
          fromStatus: group.status,
          toStatus: derived,
          reason,
          actorUserId,
          actorRole,
        },
        tx,
      );
    }
    return derived;
  }

  /* ============================================================================
   * 1. SELLER ORDER LISTING, DETAILS & STATE MACHINE WORKFLOWS
   * ============================================================================ */

  async listSellerOrders(principal: AuthenticatedPrincipal, query: Record<string, unknown>) {
    const branchId =
      typeof query.branchId === 'string' && query.branchId.trim() ? query.branchId.trim() : undefined;

    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_READ',
      allowSuspendedForRead: true,
      branchId,
    });

    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'itemSubtotalMinor', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' &&
      Object.values(SellerOrderStatus).includes(query.status as SellerOrderStatus)
        ? (query.status as SellerOrderStatus)
        : undefined;
    const fulfilmentMode =
      typeof query.fulfilmentMode === 'string' &&
      Object.values(FulfilmentMode).includes(query.fulfilmentMode as FulfilmentMode)
        ? (query.fulfilmentMode as FulfilmentMode)
        : undefined;

    const page = await this.orderRepo.listSellerOrdersForSellerPaginated(
      access.sellerId,
      {
        status,
        branchId,
        allowedBranchIds: access.allowedBranchIds,
        fulfilmentMode,
      },
      pagination,
    );

    return {
      ...page,
      items: page.items.map(serializeForSeller),
    };
  }

  async getSellerOrderDetail(principal: AuthenticatedPrincipal, sellerOrderId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_READ',
      allowSuspendedForRead: true,
    });

    const so = await this.orderRepo.findSellerOrderByIdForSeller(access.sellerId, sellerOrderId);
    if (!so) {
      throw new NotFoundException({
        code: 'SELLER_ORDER_NOT_FOUND',
        message: 'Seller order was not found for your seller account.',
      });
    }

    if (
      !access.allBranchesAccess &&
      so.sellerBranchId &&
      (!access.allowedBranchIds || !access.allowedBranchIds.includes(so.sellerBranchId))
    ) {
      throw new ForbiddenException({
        code: 'BRANCH_ACCESS_DENIED',
        message: 'You are not authorised to view orders for this branch.',
      });
    }

    return { order: serializeForSeller(so) };
  }

  private async resolveOwnedSellerOrderForWrite(
    principal: AuthenticatedPrincipal,
    sellerOrderId: string,
    tx: PersistenceTx,
  ) {
    const baseAccess = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_WRITE',
      requireApprovedSeller: true,
    });

    const so = await this.orderRepo.findSellerOrderByIdForSeller(
      baseAccess.sellerId,
      sellerOrderId,
      tx,
    );
    if (!so) {
      throw new NotFoundException({
        code: 'SELLER_ORDER_NOT_FOUND',
        message: 'Seller order not found for your seller account.',
      });
    }

    if (so.sellerBranchId) {
      await this.sellerAccess.resolveAccess(principal, {
        capability: 'ORDERS_WRITE',
        requireApprovedSeller: true,
        branchId: so.sellerBranchId,
      });
    }

    return { access: baseAccess, sellerOrder: so };
  }

  async acceptSellerOrder(
    principal: AuthenticatedPrincipal,
    sellerOrderId: string,
    input: { prepEstimateMinutes?: number },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { sellerOrder } = await this.resolveOwnedSellerOrderForWrite(
          principal,
          sellerOrderId,
          tx,
        );

        if (sellerOrder.status === SellerOrderStatus.ACCEPTED) {
          return { order: serializeForSeller(sellerOrder), idempotentReplay: true };
        }

        this.assertValidSellerTransition(sellerOrder.status, SellerOrderStatus.ACCEPTED);

        await this.reservationService.confirmForSellerOrderInTx(sellerOrder.id, tx);

        const updated = await this.orderRepo.updateSellerOrder(
          sellerOrder.id,
          {
            status: SellerOrderStatus.ACCEPTED,
            acceptedAt: new Date(),
            ...(input.prepEstimateMinutes !== undefined
              ? { prepEstimateMinutes: input.prepEstimateMinutes }
              : {}),
          },
          tx,
        );

        for (const fg of sellerOrder.fulfilmentGroups) {
          await this.orderRepo.updateFulfilmentGroupStatus(fg.id, 'AWAITING_PREPARATION', tx);
        }

        await this.orderRepo.appendStatusHistory(
          {
            orderGroupId: sellerOrder.orderGroupId,
            entityType: 'SELLER_ORDER',
            entityId: sellerOrder.id,
            fromStatus: sellerOrder.status,
            toStatus: SellerOrderStatus.ACCEPTED,
            reason:
              input.prepEstimateMinutes !== undefined
                ? `Accepted by seller (prep estimate ${input.prepEstimateMinutes} mins)`
                : 'Accepted by seller',
            actorUserId: principal.sub,
            actorRole: principal.roles[0] ?? 'SELLER_OWNER',
          },
          tx,
        );

        await this.orderRepo.appendTrackingEvent(
          {
            orderGroupId: sellerOrder.orderGroupId,
            sellerOrderId: sellerOrder.id,
            fulfilmentGroupId: sellerOrder.fulfilmentGroups[0]?.id ?? null,
            deliveryJobId: sellerOrder.deliveryJobs[0]?.id ?? null,
            carrierShipmentId: sellerOrder.carrierShipments[0]?.id ?? null,
            eventCode: 'SELLER_ACCEPTED',
            eventTitle: 'Seller accepted your order',
            eventDescription:
              input.prepEstimateMinutes !== undefined
                ? `Estimated preparation time: ${input.prepEstimateMinutes} minutes.`
                : 'Seller confirmed stock and accepted the order.',
          },
          tx,
        );

        await this.syncParentOrderStatusInTx(
          sellerOrder.orderGroupId,
          principal.sub,
          principal.roles[0] ?? 'SELLER_OWNER',
          `SellerOrder ${sellerOrder.sellerOrderCode} accepted`,
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'SELLER_OWNER',
            action: 'SELLER_ORDER_ACCEPTED',
            resourceType: 'SellerOrder',
            resourceId: sellerOrder.id,
            beforeJson: { status: sellerOrder.status },
            afterJson: {
              status: SellerOrderStatus.ACCEPTED,
              prepEstimateMinutes: updated.prepEstimateMinutes,
            },
          },
          tx,
        );

        return { order: serializeForSeller(updated), idempotentReplay: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async rejectSellerOrder(
    principal: AuthenticatedPrincipal,
    sellerOrderId: string,
    input: { reason: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { sellerOrder } = await this.resolveOwnedSellerOrderForWrite(
          principal,
          sellerOrderId,
          tx,
        );

        if (sellerOrder.status === SellerOrderStatus.REJECTED) {
          return { order: serializeForSeller(sellerOrder), idempotentReplay: true };
        }

        this.assertValidSellerTransition(sellerOrder.status, SellerOrderStatus.REJECTED);

        const result = await this.cancelOrRejectSellerOrderInternalInTx(
          {
            sellerOrder,
            targetStatus: SellerOrderStatus.REJECTED,
            reason: input.reason,
            actorUserId: principal.sub,
            actorRole: principal.roles[0] ?? 'SELLER_OWNER',
          },
          tx,
        );
        return { order: serializeForSeller(result.updatedSellerOrder), refund: result.refund, idempotentReplay: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async markSellerOrderPreparing(
    principal: AuthenticatedPrincipal,
    sellerOrderId: string,
    input: { prepEstimateMinutes?: number },
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const { sellerOrder } = await this.resolveOwnedSellerOrderForWrite(
        principal,
        sellerOrderId,
        tx,
      );

      if (sellerOrder.status === SellerOrderStatus.PREPARING) {
        return { order: serializeForSeller(sellerOrder), idempotentReplay: true };
      }
      this.assertValidSellerTransition(sellerOrder.status, SellerOrderStatus.PREPARING);

      const updated = await this.orderRepo.updateSellerOrder(
        sellerOrder.id,
        {
          status: SellerOrderStatus.PREPARING,
          preparingAt: new Date(),
          ...(input.prepEstimateMinutes !== undefined
            ? { prepEstimateMinutes: input.prepEstimateMinutes }
            : {}),
        },
        tx,
      );

      for (const fg of sellerOrder.fulfilmentGroups) {
        await this.orderRepo.updateFulfilmentGroupStatus(fg.id, 'AWAITING_PREPARATION', tx);
      }

      await this.orderRepo.appendStatusHistory(
        {
          orderGroupId: sellerOrder.orderGroupId,
          entityType: 'SELLER_ORDER',
          entityId: sellerOrder.id,
          fromStatus: sellerOrder.status,
          toStatus: SellerOrderStatus.PREPARING,
          reason: 'Order preparation started',
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'SELLER_OWNER',
        },
        tx,
      );

      await this.orderRepo.appendTrackingEvent(
        {
          orderGroupId: sellerOrder.orderGroupId,
          sellerOrderId: sellerOrder.id,
          fulfilmentGroupId: sellerOrder.fulfilmentGroups[0]?.id ?? null,
          deliveryJobId: sellerOrder.deliveryJobs[0]?.id ?? null,
          carrierShipmentId: sellerOrder.carrierShipments[0]?.id ?? null,
          eventCode: 'ORDER_PREPARING',
          eventTitle: 'Seller is preparing your order',
          eventDescription:
            updated.prepEstimateMinutes !== null
              ? `Estimated preparation time: ${updated.prepEstimateMinutes} minutes.`
              : null,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles[0] ?? 'SELLER_OWNER',
          action: 'SELLER_ORDER_PREPARING',
          resourceType: 'SellerOrder',
          resourceId: sellerOrder.id,
          beforeJson: { status: sellerOrder.status },
          afterJson: { status: SellerOrderStatus.PREPARING },
        },
        tx,
      );

      return { order: serializeForSeller(updated), idempotentReplay: false };
    });
  }

  async markSellerOrderPacked(principal: AuthenticatedPrincipal, sellerOrderId: string) {
    return this.txManager.runInTransaction(async (tx) => {
      const { sellerOrder } = await this.resolveOwnedSellerOrderForWrite(
        principal,
        sellerOrderId,
        tx,
      );

      if (sellerOrder.status === SellerOrderStatus.PACKED) {
        return { order: serializeForSeller(sellerOrder), idempotentReplay: true };
      }
      this.assertValidSellerTransition(sellerOrder.status, SellerOrderStatus.PACKED);

      const updated = await this.orderRepo.updateSellerOrder(
        sellerOrder.id,
        {
          status: SellerOrderStatus.PACKED,
          packedAt: new Date(),
        },
        tx,
      );

      await this.orderRepo.appendStatusHistory(
        {
          orderGroupId: sellerOrder.orderGroupId,
          entityType: 'SELLER_ORDER',
          entityId: sellerOrder.id,
          fromStatus: sellerOrder.status,
          toStatus: SellerOrderStatus.PACKED,
          reason: 'Order packed by seller',
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'SELLER_OWNER',
        },
        tx,
      );

      await this.orderRepo.appendTrackingEvent(
        {
          orderGroupId: sellerOrder.orderGroupId,
          sellerOrderId: sellerOrder.id,
          fulfilmentGroupId: sellerOrder.fulfilmentGroups[0]?.id ?? null,
          deliveryJobId: sellerOrder.deliveryJobs[0]?.id ?? null,
          carrierShipmentId: sellerOrder.carrierShipments[0]?.id ?? null,
          eventCode: 'ORDER_PACKED',
          eventTitle: 'Order packed by seller',
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles[0] ?? 'SELLER_OWNER',
          action: 'SELLER_ORDER_PACKED',
          resourceType: 'SellerOrder',
          resourceId: sellerOrder.id,
          beforeJson: { status: sellerOrder.status },
          afterJson: { status: SellerOrderStatus.PACKED },
        },
        tx,
      );

      return { order: serializeForSeller(updated), idempotentReplay: false };
    });
  }

  async markSellerOrderReadyForPickup(principal: AuthenticatedPrincipal, sellerOrderId: string) {
    return this.txManager.runInTransaction(async (tx) => {
      const { sellerOrder } = await this.resolveOwnedSellerOrderForWrite(
        principal,
        sellerOrderId,
        tx,
      );

      if (sellerOrder.status === SellerOrderStatus.READY_FOR_PICKUP) {
        return { order: serializeForSeller(sellerOrder), idempotentReplay: true };
      }
      this.assertValidSellerTransition(sellerOrder.status, SellerOrderStatus.READY_FOR_PICKUP);

      const updated = await this.orderRepo.updateSellerOrder(
        sellerOrder.id,
        {
          status: SellerOrderStatus.READY_FOR_PICKUP,
          readyAt: new Date(),
        },
        tx,
      );

      for (const fg of sellerOrder.fulfilmentGroups) {
        await this.orderRepo.updateFulfilmentGroupStatus(fg.id, 'READY_FOR_DISPATCH', tx);
      }

      for (const cs of sellerOrder.carrierShipments) {
        if (cs.status === 'CREATED') {
          await this.orderRepo.updateCarrierShipment(cs.id, { status: 'LABEL_GENERATED' }, tx);
        }
      }

      await this.orderRepo.appendStatusHistory(
        {
          orderGroupId: sellerOrder.orderGroupId,
          entityType: 'SELLER_ORDER',
          entityId: sellerOrder.id,
          fromStatus: sellerOrder.status,
          toStatus: SellerOrderStatus.READY_FOR_PICKUP,
          reason: 'Order ready for rider or courier pickup',
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'SELLER_OWNER',
        },
        tx,
      );

      await this.orderRepo.appendTrackingEvent(
        {
          orderGroupId: sellerOrder.orderGroupId,
          sellerOrderId: sellerOrder.id,
          fulfilmentGroupId: sellerOrder.fulfilmentGroups[0]?.id ?? null,
          deliveryJobId: sellerOrder.deliveryJobs[0]?.id ?? null,
          carrierShipmentId: sellerOrder.carrierShipments[0]?.id ?? null,
          eventCode: 'READY_FOR_PICKUP',
          eventTitle: 'Order is ready for pickup',
          eventDescription:
            sellerOrder.fulfilmentMode === FulfilmentMode.THIRD_PARTY_SHIPPING
              ? 'Shipment packed and ready for courier handover.'
              : 'Order packed and awaiting local delivery partner pickup (Phase 5 dispatch).',
        },
        tx,
      );

      await this.outboxRepo.enqueue(
        {
          aggregateType: 'SellerOrder',
          aggregateId: sellerOrder.id,
          eventType: 'SELLER_ORDER_READY_FOR_PICKUP',
          payloadJson: {
            orderGroupId: sellerOrder.orderGroupId,
            sellerOrderId: sellerOrder.id,
            fulfilmentMode: sellerOrder.fulfilmentMode,
          },
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles[0] ?? 'SELLER_OWNER',
          action: 'SELLER_ORDER_READY_FOR_PICKUP',
          resourceType: 'SellerOrder',
          resourceId: sellerOrder.id,
          beforeJson: { status: sellerOrder.status },
          afterJson: { status: SellerOrderStatus.READY_FOR_PICKUP },
        },
        tx,
      );

      return { order: serializeForSeller(updated), idempotentReplay: false };
    });
  }

  async updateSellerPrepEstimate(
    principal: AuthenticatedPrincipal,
    sellerOrderId: string,
    input: { prepEstimateMinutes: number },
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const { sellerOrder } = await this.resolveOwnedSellerOrderForWrite(
        principal,
        sellerOrderId,
        tx,
      );

      if (
        sellerOrder.status !== SellerOrderStatus.ACCEPTED &&
        sellerOrder.status !== SellerOrderStatus.PREPARING
      ) {
        throw new ConflictException({
          code: 'PREP_ESTIMATE_NOT_EDITABLE',
          message: `Prep estimate can only be updated while ACCEPTED or PREPARING (current: ${sellerOrder.status}).`,
        });
      }

      const updated = await this.orderRepo.updateSellerOrder(
        sellerOrder.id,
        { prepEstimateMinutes: input.prepEstimateMinutes },
        tx,
      );

      await this.orderRepo.appendTrackingEvent(
        {
          orderGroupId: sellerOrder.orderGroupId,
          sellerOrderId: sellerOrder.id,
          eventCode: 'PREP_ESTIMATE_UPDATED',
          eventTitle: `Preparation estimate updated to ${input.prepEstimateMinutes} mins`,
        },
        tx,
      );

      return { order: serializeForSeller(updated) };
    });
  }

  async cancelSellerOrderBySeller(
    principal: AuthenticatedPrincipal,
    sellerOrderId: string,
    input: { reason: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const { sellerOrder } = await this.resolveOwnedSellerOrderForWrite(
          principal,
          sellerOrderId,
          tx,
        );
        if (sellerOrder.status === SellerOrderStatus.CANCELLED) {
          return { order: serializeForSeller(sellerOrder), idempotentReplay: true };
        }
        this.assertValidSellerTransition(sellerOrder.status, SellerOrderStatus.CANCELLED);

        const result = await this.cancelOrRejectSellerOrderInternalInTx(
          {
            sellerOrder,
            targetStatus: SellerOrderStatus.CANCELLED,
            reason: input.reason,
            actorUserId: principal.sub,
            actorRole: principal.roles[0] ?? 'SELLER_OWNER',
          },
          tx,
        );
        return {
          order: serializeForSeller(result.updatedSellerOrder),
          refund: result.refund,
          idempotentReplay: false,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 2. CUSTOMER ORDER VIEWS, UNIFIED TRACKING & PARTIAL CANCELLATION
   * ============================================================================ */

  async listCustomerOrders(principal: AuthenticatedPrincipal, query: Record<string, unknown>) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'grandTotalMinor', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' &&
      Object.values(OrderGroupStatus).includes(query.status as OrderGroupStatus)
        ? (query.status as OrderGroupStatus)
        : undefined;

    const page = await this.orderRepo.listCustomerOrderGroupsPaginated(
      principal.sub,
      { status },
      pagination,
    );

    return {
      ...page,
      items: page.items.map(serializeForCustomer),
    };
  }

  async getCustomerOrderDetail(principal: AuthenticatedPrincipal, orderGroupId: string) {
    const group = await this.orderRepo.findOrderGroupById(orderGroupId);
    if (!group) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order was not found.' });
    }
    if (group.customerRefId !== principal.sub) {
      throw new ForbiddenException({
        code: 'ORDER_OWNERSHIP_DENIED',
        message: 'You are not authorised to view this order.',
      });
    }
    return { order: serializeForCustomer(group) };
  }

  async getCustomerOrderTracking(principal: AuthenticatedPrincipal, orderGroupId: string) {
    const group = await this.orderRepo.findOrderGroupById(orderGroupId);
    if (!group) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order was not found.' });
    }
    if (group.customerRefId !== principal.sub) {
      throw new ForbiddenException({
        code: 'ORDER_OWNERSHIP_DENIED',
        message: 'You are not authorised to view tracking for this order.',
      });
    }

    return {
      orderGroupId: group.id,
      orderGroupCode: group.orderGroupCode,
      overallStatus: group.status,
      separateDeliveriesCount: group.sellerOrders.length,
      deliveries: group.sellerOrders.map((so) => ({
        sellerOrderId: so.id,
        sellerOrderCode: so.sellerOrderCode,
        fulfilmentMode: so.fulfilmentMode,
        status: so.status,
        promisedEtaAt: so.fulfilmentGroups[0]?.promisedEtaAt ?? null,
        prepEstimateMinutes: so.prepEstimateMinutes,
        codPayableOnDeliveryMinor: (so.fulfilmentGroups[0]?.codExpectedMinor ?? 0n).toString(),
        carrierShipment: so.carrierShipments[0]
          ? {
              awbNumber: so.carrierShipments[0].awbNumber,
              carrierCode: so.carrierShipments[0].carrierCode,
              status: so.carrierShipments[0].status,
              isMockShipment: so.carrierShipments[0].isMockShipment,
              trackingUrl: so.carrierShipments[0].trackingUrl,
            }
          : null,
        events: group.trackingEvents
          .filter((ev) => ev.sellerOrderId === so.id)
          .map((ev) => ({
            id: ev.id,
            eventCode: ev.eventCode,
            eventTitle: ev.eventTitle,
            eventDescription: ev.eventDescription,
            locationText: ev.locationText,
            isMockEvent: ev.isMockEvent,
            occurredAt: ev.occurredAt,
          })),
      })),
    };
  }

  /**
   * Customer partial or full cancellation.
   * - Enforces strict customer ownership.
   * - Supports cancelling a single `sellerOrderId` while leaving sibling seller orders active.
   * - Blocks customer self-cancellation of Mode A (INSTANT_DELIVERY) food once PREPARING starts.
   * - Releases inventory reservations, cancels local job / mock carrier shipment, cancels COD obligation
   *   for ONLY the cancelled seller order, and records REFUND_PENDING (`REQUESTED`) if paid online.
   */
  async cancelCustomerOrder(
    principal: AuthenticatedPrincipal,
    orderGroupId: string,
    input: { reason: string; sellerOrderId?: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const group = await this.orderRepo.findOrderGroupById(orderGroupId, tx);
        if (!group) {
          throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order was not found.' });
        }
        if (group.customerRefId !== principal.sub) {
          throw new ForbiddenException({
            code: 'ORDER_OWNERSHIP_DENIED',
            message: 'You are not authorised to cancel this order.',
          });
        }

        const targets = input.sellerOrderId
          ? group.sellerOrders.filter((so) => so.id === input.sellerOrderId)
          : group.sellerOrders.filter(
              (so) =>
                so.status !== SellerOrderStatus.CANCELLED &&
                so.status !== SellerOrderStatus.REJECTED &&
                so.status !== SellerOrderStatus.DELIVERED &&
                so.status !== SellerOrderStatus.RETURNED,
            );

        if (targets.length === 0) {
          throw new BadRequestException({
            code: 'NO_CANCELLABLE_SELLER_ORDERS',
            message: input.sellerOrderId
              ? `SellerOrder '${input.sellerOrderId}' was not found in this order group.`
              : 'No cancellable seller orders remain in this order group.',
          });
        }

        const cancelledIds: string[] = [];
        const createdRefunds = [];

        for (const so of targets) {
          // Mode A food cancellation restriction once preparation begins
          if (
            so.fulfilmentMode === FulfilmentMode.INSTANT_DELIVERY &&
            (so.status === SellerOrderStatus.PREPARING ||
              so.status === SellerOrderStatus.PACKED ||
              so.status === SellerOrderStatus.READY_FOR_PICKUP)
          ) {
            throw new ConflictException({
              code: 'FOOD_PREPARATION_ALREADY_STARTED',
              message: `Instant food order ${so.sellerOrderCode} cannot be self-cancelled after preparation has started (current status: ${so.status}).`,
            });
          }

          if (
            so.status === SellerOrderStatus.DISPATCHED ||
            so.status === SellerOrderStatus.DELIVERED ||
            so.status === SellerOrderStatus.CANCELLED ||
            so.status === SellerOrderStatus.REJECTED
          ) {
            throw new ConflictException({
              code: 'ORDER_CANNOT_BE_CANCELLED',
              message: `SellerOrder ${so.sellerOrderCode} cannot be cancelled in status ${so.status}.`,
            });
          }

          const res = await this.cancelOrRejectSellerOrderInternalInTx(
            {
              sellerOrder: so,
              targetStatus: SellerOrderStatus.CANCELLED,
              reason: input.reason,
              actorUserId: principal.sub,
              actorRole: RoleCode.CUSTOMER,
            },
            tx,
          );
          cancelledIds.push(so.id);
          if (res.refund) createdRefunds.push(res.refund);
        }

        const refreshed = (await this.orderRepo.findOrderGroupById(orderGroupId, tx))!;
        return {
          order: serializeForCustomer(refreshed),
          cancelledSellerOrderIds: cancelledIds,
          refundsCreated: createdRefunds.map((r) => ({
            id: r.id,
            sellerOrderId: r.sellerOrderId,
            amountMinor: r.amountMinor.toString(),
            status: r.status,
          })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 3. OPERATIONS ADMIN GLOBAL VISIBILITY & MOCK CARRIER SIMULATION
   * ============================================================================ */

  async listAdminOrders(query: Record<string, unknown>) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'grandTotalMinor', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' &&
      Object.values(OrderGroupStatus).includes(query.status as OrderGroupStatus)
        ? (query.status as OrderGroupStatus)
        : undefined;
    const paymentMethod =
      typeof query.paymentMethod === 'string' &&
      Object.values(PaymentMethodType).includes(query.paymentMethod as PaymentMethodType)
        ? (query.paymentMethod as PaymentMethodType)
        : undefined;
    const sellerId =
      typeof query.sellerId === 'string' && query.sellerId.trim() ? query.sellerId.trim() : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;

    const page = await this.orderRepo.listAdminOrderGroupsPaginated(
      { status, paymentMethod, sellerId, search },
      pagination,
    );

    const enriched = await Promise.all(
      page.items.map(async (g) => {
        const codObligations = await this.checkoutService.loadCodObligationsSummary(g);
        return {
          id: g.id,
          orderGroupCode: g.orderGroupCode,
          customerRefId: g.customerRefId,
          status: g.status,
          paymentMethod: g.paymentMethod,
          itemsSubtotalMinor: g.itemsSubtotalMinor.toString(),
          deliveryFeeTotalMinor: g.deliveryFeeTotalMinor.toString(),
          grandTotalMinor: g.grandTotalMinor.toString(),
          deliveryCity: g.deliveryCity,
          deliveryPincode: g.deliveryPincode,
          sellerOrderCount: g.sellerOrders.length,
          createdAt: g.createdAt,
          sellerOrders: g.sellerOrders.map(serializeForSeller),
          codObligations,
          refundCount: g.refunds.length,
        };
      }),
    );

    return {
      ...page,
      items: enriched,
    };
  }

  async getAdminOrderDetail(orderGroupId: string) {
    const group = await this.orderRepo.findOrderGroupById(orderGroupId);
    if (!group) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order group not found.' });
    }
    const codObligations = await this.checkoutService.loadCodObligationsSummary(group);

    return {
      orderGroup: {
        id: group.id,
        orderGroupCode: group.orderGroupCode,
        externalSource: group.externalSource,
        customerRefId: group.customerRefId,
        status: group.status,
        paymentMethod: group.paymentMethod,
        itemsSubtotalMinor: group.itemsSubtotalMinor.toString(),
        deliveryFeeTotalMinor: group.deliveryFeeTotalMinor.toString(),
        taxTotalMinor: group.taxTotalMinor.toString(),
        grandTotalMinor: group.grandTotalMinor.toString(),
        deliveryCity: group.deliveryCity,
        deliveryPincode: group.deliveryPincode,
        deliveryAddress: group.deliveryAddressJson,
        deliveryInstructions: group.deliveryInstructions,
        createdAt: group.createdAt,
        updatedAt: group.updatedAt,
        sellerOrders: group.sellerOrders.map(serializeForSeller),
        payments: group.payments.map((p) => ({
          ...p,
          amountMinor: p.amountMinor.toString(),
        })),
        refunds: group.refunds.map((r) => ({
          ...r,
          amountMinor: r.amountMinor.toString(),
        })),
        statusHistory: group.statusHistory,
        trackingEvents: group.trackingEvents,
        codObligations,
      },
    };
  }

  /**
   * Simulates a Mode D mock carrier tracking event (LOCAL DEV MOCK ONLY).
   * CRITICAL FINANCIAL INVARIANT:
   * Even when `status === DELIVERED`, Courier COD is NEVER marked remitted or reconciled,
   * and SellerPayable is NEVER marked eligible/settled — it stays strictly at
   * `COURIER_COD_REPORTED_COLLECTED` until Operations reconciles actual bank remittance!
   */
  async simulateMockCarrierEvent(
    principal: AuthenticatedPrincipal,
    orderGroupId: string,
    shipmentId: string,
    input: {
      status:
        | 'PICKED_UP'
        | 'IN_TRANSIT'
        | 'OUT_FOR_DELIVERY'
        | 'DELIVERED'
        | 'FAILED_DELIVERY'
        | 'RTO_INITIATED';
      locationText?: string;
      note?: string;
    },
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const group = await this.orderRepo.findOrderGroupById(orderGroupId, tx);
      if (!group) {
        throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order group not found.' });
      }
      const sellerOrder = group.sellerOrders.find((so) =>
        so.carrierShipments.some((cs) => cs.id === shipmentId),
      );
      if (!sellerOrder) {
        throw new NotFoundException({
          code: 'CARRIER_SHIPMENT_NOT_FOUND',
          message: 'Carrier shipment not found in this order group.',
        });
      }
      const shipment = sellerOrder.carrierShipments.find((cs) => cs.id === shipmentId)!;
      if (!shipment.isMockShipment) {
        throw new BadRequestException({
          code: 'REAL_CARRIER_SIMULATION_FORBIDDEN',
          message: 'Only mock carrier shipments may receive simulated tracking events.',
        });
      }

      const now = new Date();
      const updatedShipment = await this.orderRepo.updateCarrierShipment(
        shipment.id,
        {
          status: input.status,
          ...(input.status === 'PICKED_UP' ? { dispatchedAt: now } : {}),
          ...(input.status === 'DELIVERED' ? { deliveredAt: now } : {}),
        },
        tx,
      );

      if (input.status === 'PICKED_UP' && sellerOrder.status !== SellerOrderStatus.DISPATCHED) {
        await this.orderRepo.updateSellerOrder(
          sellerOrder.id,
          { status: SellerOrderStatus.DISPATCHED },
          tx,
        );
        for (const fg of sellerOrder.fulfilmentGroups) {
          await this.orderRepo.updateFulfilmentGroupStatus(fg.id, 'IN_TRANSIT', tx);
        }
      } else if (input.status === 'DELIVERED') {
        await this.orderRepo.updateSellerOrder(
          sellerOrder.id,
          { status: SellerOrderStatus.DELIVERED },
          tx,
        );
        for (const fg of sellerOrder.fulfilmentGroups) {
          await this.orderRepo.updateFulfilmentGroupStatus(fg.id, 'DELIVERED', tx);
        }
        // CRITICAL: Delivery webhook does NOT mean cash was remitted to DeliveryCaptain!
        if (shipment.isCod) {
          const courierCod = await this.codRepo.findCourierCodByShipmentId(shipment.id, tx);
          if (courierCod && courierCod.status === CourierCodStatus.COURIER_COD_EXPECTED) {
            await this.codRepo.updateCourierCod(
              courierCod.id,
              {
                status: CourierCodStatus.COURIER_COD_REPORTED_COLLECTED,
                reportedCollectedMinor: courierCod.expectedCodMinor,
              },
              tx,
            );
          }
        }
      } else if (input.status === 'RTO_INITIATED') {
        await this.orderRepo.updateSellerOrder(
          sellerOrder.id,
          { status: SellerOrderStatus.RETURNED },
          tx,
        );
      }

      await this.orderRepo.appendTrackingEvent(
        {
          orderGroupId,
          sellerOrderId: sellerOrder.id,
          fulfilmentGroupId: sellerOrder.fulfilmentGroups[0]?.id ?? null,
          carrierShipmentId: shipment.id,
          eventCode: `MOCK_CARRIER_${input.status}`,
          eventTitle: `Mock Courier update: ${input.status.replace(/_/g, ' ')}`,
          eventDescription:
            input.note ??
            'LOCAL_DEV_MOCK_ONLY — Simulated courier event; courier COD remittance remains unverified until bank reconciliation.',
          locationText: input.locationText ?? `${group.deliveryCity} Hub (Mock)`,
          isMockEvent: true,
        },
        tx,
      );

      await this.syncParentOrderStatusInTx(
        orderGroupId,
        principal.sub,
        principal.roles[0] ?? 'OPERATIONS_ADMIN',
        `Mock carrier event ${input.status} on ${shipment.awbNumber}`,
        tx,
      );

      return {
        shipment: {
          ...updatedShipment,
          codAmountMinor: updatedShipment.codAmountMinor.toString(),
          shippingChargeMinor: updatedShipment.shippingChargeMinor.toString(),
        },
        financialNotice:
          'Carrier delivery updates NEVER auto-reconcile courier COD or auto-approve seller payouts.',
      };
    });
  }

  /* ============================================================================
   * INTERNAL TRANSACTION-SAFE CANCELLATION / REJECTION ORCHESTRATOR
   * ============================================================================ */

  private async cancelOrRejectSellerOrderInternalInTx(
    params: {
      sellerOrder: PersistedPhase4SellerOrder;
      targetStatus: SellerOrderStatus.CANCELLED | SellerOrderStatus.REJECTED;
      reason: string;
      actorUserId: string;
      actorRole: string;
    },
    tx: PersistenceTx,
  ) {
    const { sellerOrder, targetStatus, reason, actorUserId, actorRole } = params;

    // 1. Release / restore branch inventory reservations (idempotent; zero double-restore)
    await this.reservationService.releaseForSellerOrderInTx(
      {
        sellerOrderId: sellerOrder.id,
        targetStatus:
          targetStatus === SellerOrderStatus.REJECTED
            ? InventoryReservationStatus.RELEASED
            : InventoryReservationStatus.CANCELLED,
        reason,
        actorUserId,
      },
      tx,
    );

    // 2. Update SellerOrder status & timestamps
    const updatedSellerOrder = await this.orderRepo.updateSellerOrder(
      sellerOrder.id,
      {
        status: targetStatus,
        ...(targetStatus === SellerOrderStatus.REJECTED
          ? { rejectionReason: reason }
          : { cancellationReason: reason, cancelledAt: new Date() }),
      },
      tx,
    );

    // 3. Cancel linked FulfilmentGroups, local DeliveryJobs & mock CarrierShipments
    for (const fg of sellerOrder.fulfilmentGroups) {
      await this.orderRepo.updateFulfilmentGroupStatus(fg.id, 'CANCELLED', tx);
    }

    for (const dj of sellerOrder.deliveryJobs) {
      await this.orderRepo.updateDeliveryJobStatus(dj.id, 'CANCELLED', tx);
      const localCod = await this.codRepo.findLocalCodByJobId(dj.id, tx);
      if (localCod && localCod.status === LocalCodStatus.COD_AMOUNT_DUE) {
        await this.codRepo.updateLocalCod(
          localCod.id,
          {
            expectedAmountMinor: 0n,
            deliveryFeeMinor: 0n,
            cancelled: true,
          },
          tx,
        );
      }
    }

    for (const cs of sellerOrder.carrierShipments) {
      if (cs.isMockShipment) {
        await this.carrierAdapter.cancelShipment({ awbNumber: cs.awbNumber, reason });
      }
      await this.orderRepo.updateCarrierShipment(cs.id, { status: 'CANCELLED' }, tx);
      const courierCod = await this.codRepo.findCourierCodByShipmentId(cs.id, tx);
      if (courierCod && courierCod.status === CourierCodStatus.COURIER_COD_EXPECTED) {
        await this.codRepo.updateCourierCod(
          courierCod.id,
          {
            expectedCodMinor: 0n,
            outstandingMinor: 0n,
          },
          tx,
        );
      }
    }

    // 4. Reverse SellerPayable for ONLY this seller order
    const payable = await this.codRepo.findPayableBySellerOrderId(sellerOrder.id, tx);
    if (payable && payable.status !== 'SETTLED') {
      await this.codRepo.updatePayable(payable.id, { status: 'REVERSED' }, tx);
    }

    // 5. If parent order was paid online (ONLINE mock captured), create REFUND_PENDING (`REQUESTED`) record
    const group = (await this.orderRepo.findOrderGroupById(sellerOrder.orderGroupId, tx))!;
    const capturedPayment = group.payments.find(
      (p) => p.paymentMethod === PaymentMethodType.ONLINE && p.status === 'CAPTURED',
    );
    let refund = null;
    if (capturedPayment) {
      const deliveryFeeForSo = sellerOrder.fulfilmentGroups.reduce(
        (sum, fg) => sum + fg.deliveryFeeMinor,
        0n,
      );
      const refundAmountMinor = sellerOrder.itemSubtotalMinor + deliveryFeeForSo;
      refund = await this.orderRepo.createRefundRecord(
        {
          orderGroupId: sellerOrder.orderGroupId,
          sellerOrderId: sellerOrder.id,
          paymentRecordId: capturedPayment.id,
          idempotencyKey: `ref-${sellerOrder.id}-${targetStatus}`,
          amountMinor: refundAmountMinor,
          reason: `${targetStatus}: ${reason}`,
          status: 'REQUESTED',
          requestedByActorId: actorUserId,
        },
        tx,
      );
    }

    // 6. Status history, tracking event, parent rollup, outbox & audit log
    await this.orderRepo.appendStatusHistory(
      {
        orderGroupId: sellerOrder.orderGroupId,
        entityType: 'SELLER_ORDER',
        entityId: sellerOrder.id,
        fromStatus: sellerOrder.status,
        toStatus: targetStatus,
        reason,
        actorUserId,
        actorRole,
      },
      tx,
    );

    await this.orderRepo.appendTrackingEvent(
      {
        orderGroupId: sellerOrder.orderGroupId,
        sellerOrderId: sellerOrder.id,
        fulfilmentGroupId: sellerOrder.fulfilmentGroups[0]?.id ?? null,
        deliveryJobId: sellerOrder.deliveryJobs[0]?.id ?? null,
        carrierShipmentId: sellerOrder.carrierShipments[0]?.id ?? null,
        eventCode:
          targetStatus === SellerOrderStatus.REJECTED
            ? 'SELLER_REJECTED'
            : 'SELLER_ORDER_CANCELLED',
        eventTitle:
          targetStatus === SellerOrderStatus.REJECTED
            ? 'Order rejected by seller'
            : 'Order cancelled',
        eventDescription: refund
          ? `Reason: ${reason}. Refund of ${refund.amountMinor.toString()} paise marked REQUESTED (REFUND_PENDING).`
          : `Reason: ${reason}. Inventory reservation released.`,
      },
      tx,
    );

    await this.syncParentOrderStatusInTx(
      sellerOrder.orderGroupId,
      actorUserId,
      actorRole,
      `SellerOrder ${sellerOrder.sellerOrderCode} ${targetStatus}`,
      tx,
    );

    await this.outboxRepo.enqueue(
      {
        aggregateType: 'SellerOrder',
        aggregateId: sellerOrder.id,
        eventType: `SELLER_ORDER_${targetStatus}`,
        payloadJson: {
          orderGroupId: sellerOrder.orderGroupId,
          sellerOrderId: sellerOrder.id,
          reason,
          refundPending: Boolean(refund),
        },
      },
      tx,
    );

    await this.audit.record(
      {
        actorId: actorUserId,
        actorRole,
        action: `SELLER_ORDER_${targetStatus}`,
        resourceType: 'SellerOrder',
        resourceId: sellerOrder.id,
        beforeJson: { status: sellerOrder.status },
        afterJson: {
          status: targetStatus,
          reason,
          refundId: refund?.id ?? null,
        },
      },
      tx,
    );

    return { updatedSellerOrder, refund };
  }
}
