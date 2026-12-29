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
import { PaginatedResult, PaginationParams } from '../../common/pagination';
import { PersistenceTx } from './interfaces';

/* ============================================================================
 * 1. Inventory Reservation Repository (Phase 4)
 * ============================================================================ */

export interface PersistedInventoryReservation {
  id: string;
  inventoryId: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  branchId: string;
  variantId: string;
  quantity: string;
  status: InventoryReservationStatus;
  idempotencyKey: string;
  expiresAt: string;
  confirmedAt: string | null;
  releasedAt: string | null;
  releaseReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IInventoryReservationRepository {
  findByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation | null>;
  createReservation(
    input: {
      inventoryId: string;
      orderGroupId: string;
      sellerOrderId: string;
      sellerId: string;
      branchId: string;
      variantId: string;
      quantity: string;
      status: InventoryReservationStatus;
      idempotencyKey: string;
      expiresAt: Date;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation>;
  listByOrderGroup(
    orderGroupId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation[]>;
  listBySellerOrder(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation[]>;
  listExpiredActive(
    now: Date,
    limit?: number,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation[]>;
  updateReservationStatus(
    id: string,
    patch: {
      status: InventoryReservationStatus;
      confirmedAt?: Date | null;
      releasedAt?: Date | null;
      releaseReason?: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryReservation>;
}

export const INVENTORY_RESERVATION_REPOSITORY = Symbol('DC_INVENTORY_RESERVATION_REPOSITORY');

/* ============================================================================
 * 2. Unified Checkout, Fulfilment & Order Tracking Repository (Phase 4)
 * ============================================================================ */

export interface PersistedOrderItem {
  id: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  branchId: string;
  productId: string;
  variantId: string;
  productNameSnapshot: string;
  variantNameSnapshot: string;
  skuSnapshot: string;
  unitType: InventoryUnitType;
  quantity: string;
  unitPriceMinor: bigint;
  lineSubtotalMinor: bigint;
  taxMinor: bigint;
  createdAt: string;
}

export interface PersistedFulfilmentGroupDetail {
  id: string;
  orderGroupId: string;
  sellerOrderId: string | null;
  sellerId: string;
  fulfilmentMode: FulfilmentMode;
  deliveryFeeMinor: bigint;
  codExpectedMinor: bigint;
  status: string;
  promisedEtaAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedDeliveryJobDetail {
  id: string;
  orderGroupId: string;
  fulfilmentGroupId: string;
  sellerOrderId: string | null;
  sellerId: string | null;
  branchId: string | null;
  jobType: DeliveryJobType;
  riderProfileId: string | null;
  status: string;
  deliveryFeeMinor: bigint;
  codAmountDueMinor: bigint;
  pickupAddressJson: Record<string, unknown> | null;
  dropAddressJson: Record<string, unknown> | null;
  deliveryInstructions: string | null;
  packageSummaryJson: Record<string, unknown> | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedCarrierShipmentDetail {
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
  status: string;
  trackingUrl: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedPaymentRecord {
  id: string;
  orderGroupId: string;
  idempotencyKey: string;
  paymentMethod: PaymentMethodType;
  providerCode: string;
  providerOrderRef: string | null;
  providerPaymentRef: string | null;
  amountMinor: bigint;
  currencyCode: string;
  status: string;
  capturedAt: string | null;
  createdAt: string;
}

export interface PersistedRefundRecord {
  id: string;
  orderGroupId: string;
  sellerOrderId: string | null;
  paymentRecordId: string | null;
  idempotencyKey: string;
  amountMinor: bigint;
  reason: string;
  status: string;
  requestedByActorId: string;
  createdAt: string;
}

export interface PersistedOrderStatusHistory {
  id: string;
  orderGroupId: string;
  entityType: string;
  entityId: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  actorUserId: string | null;
  actorRole: string | null;
  createdAt: string;
}

export interface PersistedDeliveryTrackingEvent {
  id: string;
  orderGroupId: string;
  sellerOrderId: string | null;
  fulfilmentGroupId: string | null;
  deliveryJobId: string | null;
  carrierShipmentId: string | null;
  eventCode: string;
  eventTitle: string;
  eventDescription: string | null;
  locationText: string | null;
  isMockEvent: boolean;
  occurredAt: string;
  createdAt: string;
}

export interface PersistedPhase4SellerOrder {
  id: string;
  orderGroupId: string;
  sellerId: string;
  sellerBranchId: string | null;
  sellerOrderCode: string;
  businessCategory: BusinessCategory;
  fulfilmentMode: FulfilmentMode | null;
  itemSubtotalMinor: bigint;
  commissionMinor: bigint;
  taxMinor: bigint;
  sellerNetExpectedMinor: bigint;
  status: SellerOrderStatus;
  prepEstimateMinutes: number | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  acceptedAt: string | null;
  preparingAt: string | null;
  packedAt: string | null;
  readyAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: PersistedOrderItem[];
  fulfilmentGroups: PersistedFulfilmentGroupDetail[];
  deliveryJobs: PersistedDeliveryJobDetail[];
  carrierShipments: PersistedCarrierShipmentDetail[];
}

export interface PersistedPhase4OrderGroup {
  id: string;
  orderGroupCode: string;
  externalSource: 'DIRECT_API' | 'BELLARY_ONLINE' | 'WOOCOMMERCE' | 'EXTERNAL_OMS';
  externalOrderRef: string | null;
  customerRefId: string;
  idempotencyKey: string;
  currencyCode: string;
  itemsSubtotalMinor: bigint;
  deliveryFeeTotalMinor: bigint;
  taxTotalMinor: bigint;
  grandTotalMinor: bigint;
  paymentMethod: PaymentMethodType;
  status: OrderGroupStatus;
  deliveryCity: string;
  deliveryPincode: string;
  deliveryAddressJson: Record<string, unknown> | null;
  deliveryInstructions: string | null;
  createdAt: string;
  updatedAt: string;
  sellerOrders: PersistedPhase4SellerOrder[];
  payments: PersistedPaymentRecord[];
  refunds: PersistedRefundRecord[];
  statusHistory: PersistedOrderStatusHistory[];
  trackingEvents: PersistedDeliveryTrackingEvent[];
}

export interface CreateCheckoutOrderGraphInput {
  id?: string;
  orderGroupCode: string;
  externalSource: 'DIRECT_API' | 'BELLARY_ONLINE' | 'WOOCOMMERCE' | 'EXTERNAL_OMS';
  externalOrderRef?: string | null;
  customerRefId: string;
  idempotencyKey: string;
  itemsSubtotalMinor: bigint;
  deliveryFeeTotalMinor: bigint;
  taxTotalMinor: bigint;
  grandTotalMinor: bigint;
  paymentMethod: PaymentMethodType;
  status: OrderGroupStatus;
  deliveryCity: string;
  deliveryPincode: string;
  deliveryAddressJson: Record<string, unknown>;
  deliveryInstructions: string | null;
  paymentRecord: {
    idempotencyKey: string;
    paymentMethod: PaymentMethodType;
    providerCode: string;
    providerOrderRef: string | null;
    amountMinor: bigint;
    status: 'INITIATED' | 'CAPTURED';
    capturedAt: Date | null;
  };
  sellerOrders: Array<{
    id: string;
    sellerId: string;
    sellerBranchId: string;
    sellerOrderCode: string;
    businessCategory: BusinessCategory;
    fulfilmentMode: FulfilmentMode;
    itemSubtotalMinor: bigint;
    commissionMinor: bigint;
    taxMinor: bigint;
    sellerNetExpectedMinor: bigint;
    items: Array<{
      productId: string;
      variantId: string;
      productNameSnapshot: string;
      variantNameSnapshot: string;
      skuSnapshot: string;
      unitType: InventoryUnitType;
      quantity: string;
      unitPriceMinor: bigint;
      lineSubtotalMinor: bigint;
      taxMinor: bigint;
    }>;
    fulfilmentGroup: {
      id: string;
      fulfilmentMode: FulfilmentMode;
      deliveryFeeMinor: bigint;
      codExpectedMinor: bigint;
      promisedEtaAt: Date | null;
    };
    deliveryJob?: {
      id: string;
      jobType: DeliveryJobType;
      deliveryFeeMinor: bigint;
      codAmountDueMinor: bigint;
      pickupAddressJson: Record<string, unknown>;
      dropAddressJson: Record<string, unknown>;
      deliveryInstructions: string | null;
      packageSummaryJson: Record<string, unknown>;
    };
    carrierShipment?: {
      id: string;
      carrierCode: string;
      carrierAdapterName: string;
      isMockShipment: boolean;
      awbNumber: string;
      idempotencyKey: string;
      isCod: boolean;
      codAmountMinor: bigint;
      shippingChargeMinor: bigint;
      pickupAddressJson: Record<string, unknown>;
      dropAddressJson: Record<string, unknown>;
      packageSummaryJson: Record<string, unknown>;
      trackingUrl: string | null;
    };
  }>;
}

export interface ICheckoutOrderRepository {
  findOrderGroupByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4OrderGroup | null>;
  findOrderGroupById(
    orderGroupId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4OrderGroup | null>;
  listCustomerOrderGroupsPaginated(
    customerRefId: string,
    filter: { status?: OrderGroupStatus },
    pagination: PaginationParams<'createdAt' | 'grandTotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase4OrderGroup>>;
  listAdminOrderGroupsPaginated(
    filter: {
      status?: OrderGroupStatus;
      paymentMethod?: PaymentMethodType;
      sellerId?: string;
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'grandTotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase4OrderGroup>>;
  createCheckoutOrderGraph(
    input: CreateCheckoutOrderGraphInput,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4OrderGroup>;
  findSellerOrderByIdForSeller(
    sellerId: string,
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4SellerOrder | null>;
  findSellerOrderById(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4SellerOrder | null>;
  listSellerOrdersForSellerPaginated(
    sellerId: string,
    filter: {
      status?: SellerOrderStatus;
      branchId?: string;
      allowedBranchIds?: string[];
      fulfilmentMode?: FulfilmentMode;
    },
    pagination: PaginationParams<'createdAt' | 'itemSubtotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase4SellerOrder>>;
  updateSellerOrder(
    sellerOrderId: string,
    patch: Partial<{
      status: SellerOrderStatus;
      prepEstimateMinutes: number | null;
      rejectionReason: string | null;
      cancellationReason: string | null;
      acceptedAt: Date | null;
      preparingAt: Date | null;
      packedAt: Date | null;
      readyAt: Date | null;
      cancelledAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase4SellerOrder>;
  updateOrderGroupStatus(
    orderGroupId: string,
    status: OrderGroupStatus,
    tx?: PersistenceTx,
  ): Promise<void>;
  updateFulfilmentGroupStatus(
    fulfilmentGroupId: string,
    status: string,
    tx?: PersistenceTx,
  ): Promise<void>;
  updateDeliveryJobStatus(
    deliveryJobId: string,
    status: string,
    tx?: PersistenceTx,
  ): Promise<void>;
  updateCarrierShipment(
    carrierShipmentId: string,
    patch: Partial<{
      status: string;
      dispatchedAt: Date | null;
      deliveredAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedCarrierShipmentDetail>;
  createRefundRecord(
    input: {
      orderGroupId: string;
      sellerOrderId: string | null;
      paymentRecordId: string | null;
      idempotencyKey: string;
      amountMinor: bigint;
      reason: string;
      status: 'REQUESTED' | 'PENDING_APPROVAL' | 'APPROVED' | 'PROCESSING' | 'COMPLETED' | 'REJECTED';
      requestedByActorId: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedRefundRecord>;
  appendStatusHistory(
    input: {
      orderGroupId: string;
      entityType: string;
      entityId: string;
      fromStatus: string | null;
      toStatus: string;
      reason: string | null;
      actorUserId: string | null;
      actorRole: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedOrderStatusHistory>;
  appendTrackingEvent(
    input: {
      orderGroupId: string;
      sellerOrderId?: string | null;
      fulfilmentGroupId?: string | null;
      deliveryJobId?: string | null;
      carrierShipmentId?: string | null;
      eventCode: string;
      eventTitle: string;
      eventDescription?: string | null;
      locationText?: string | null;
      isMockEvent?: boolean;
      occurredAt?: Date;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedDeliveryTrackingEvent>;
}

export const CHECKOUT_ORDER_REPOSITORY = Symbol('DC_CHECKOUT_ORDER_REPOSITORY');
