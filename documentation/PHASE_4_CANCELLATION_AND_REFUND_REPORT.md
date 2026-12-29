# Phase 4 — Partial Cancellation & Refund Foundation Report

> **Service:** `OrderFulfilmentService` (`cancelCustomerOrder`, `cancelSellerOrderBySeller`, `rejectSellerOrder`)

---

## 1. Supported Cancellation & Rejection Flows

1. **Customer Partial Cancellation (`POST /api/dc/v1/orders/:orderGroupId/cancel` with `sellerOrderId`):**
   - Cancels ONLY the targeted `SellerOrder`.
   - Leaves all sibling `SellerOrder`s in the same `CustomerOrderGroup` completely active and untouched.
2. **Customer Full Cancellation (`POST /api/dc/v1/orders/:orderGroupId/cancel` without `sellerOrderId`):**
   - Cancels all cancellable child `SellerOrder`s atomically inside one `Serializable` transaction.
3. **Seller Pre-Dispatch Rejection / Cancellation (`POST /api/dc/v1/seller/orders/:sellerOrderId/reject` & `/cancel`):**
   - Requires a non-empty reason (min 3 characters).
   - Affects ONLY the calling seller's order.

---

## 2. Mode A Food Preparation Cutoff Protection

- For `FulfilmentMode.INSTANT_DELIVERY` (Mode A restaurant food), once the seller transitions the order to `PREPARING` (or `PACKED`/`READY_FOR_PICKUP`), customer self-cancellation is **blocked with HTTP `409 FOOD_PREPARATION_ALREADY_STARTED`** to prevent restaurant food waste abuse.
- For Modes B & D, customer self-cancellation remains permitted prior to `DISPATCHED`/`DELIVERED`.

---

## 3. Atomic Side-Effects on Cancellation / Rejection

Inside a single `Serializable` transaction, `cancelOrRejectSellerOrderInternalInTx` executes:

1. **Inventory Restoration:** Releases `RESERVED` holds (`RESERVATION_RELEASE`) or restocks `CONFIRMED` pre-dispatch stock (`RETURN_RESTOCK`) idempotently — zero double restoration.
2. **Logistics Cancellation:** Marks linked `FulfilmentGroup` `CANCELLED`, local unassigned `DeliveryJob` `CANCELLED`, or calls `MockCarrierAdapter.cancelShipment` and marks `CarrierShipment` `CANCELLED`.
3. **Per-Delivery COD Cancellation:** Zeroes `expectedAmountMinor` and marks `cancelled = true` ONLY on the cancelled delivery's `CodCollection` or `CourierCodAccount`; reverses ONLY that seller's `SellerPayable`.
4. **Online Refund Foundation:** When the parent order has a `CAPTURED` `ONLINE` mock payment, creates an immutable `RefundRecord` with `status = REQUESTED` (`REFUND_PENDING`) for `sellerOrder.itemSubtotalMinor + deliveryFeeMinor` using a deterministic idempotency key (`ref-${sellerOrderId}-${targetStatus}`).
5. **Parent Roll-Up, Outbox & Audit:** Recomputes `CustomerOrderGroup.status` (`PARTIALLY_CANCELLED`, `PARTIALLY_DELIVERED`, or `CANCELLED`), appends `OrderStatusHistory` + `DeliveryTrackingEvent`, enqueues an outbox event, and records an `AuditLog` entry.
