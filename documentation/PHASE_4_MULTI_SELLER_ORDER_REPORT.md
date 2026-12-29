# Phase 4 — Multi-Seller Parent & Child Order Architecture Report

> **Project:** DeliveryCaptain  
> **Repository:** `PrismaCheckoutOrderRepository` (`apps/api/src/persistence/repositories/prisma/prisma-checkout-fulfilment.repositories.ts`)

---

## 1. Order Hierarchy & Decomposition

A single customer checkout never assumes a single physical delivery. DeliveryCaptain persists a strict parent-child hierarchy in the `deliverycaptain` PostgreSQL schema:

1. **`CustomerOrderGroup` (`customer_order_groups`)** — Unified parent checkout group owned by `customerRefId`, storing server-calculated `itemsSubtotalMinor`, `deliveryFeeTotalMinor`, `taxTotalMinor`, `grandTotalMinor`, `paymentMethod`, `deliveryAddressJson`, `deliveryInstructions`, and rolled-up aggregate `status`.
2. **`SellerOrder` (`seller_orders`)** — One child order per `(sellerId, branchId)` pair, storing independent `status`, `fulfilmentMode`, `itemSubtotalMinor`, `commissionMinor`, `sellerNetExpectedMinor`, `prepEstimateMinutes`, `rejectionReason`, `cancellationReason`, and milestone timestamps.
3. **`OrderItem` (`order_items`)** — Immutable line snapshots (`productNameSnapshot`, `variantNameSnapshot`, `skuSnapshot`, `unitType`, `quantity DECIMAL(14,3)`, `unitPriceMinor`, `lineSubtotalMinor`).
4. **`FulfilmentGroup` (`fulfilment_groups`)** — Mode-specific logistics unit linked 1:1 to its branch `SellerOrder` with independent `deliveryFeeMinor`, `codExpectedMinor`, and `promisedEtaAt`.
5. **`OrderStatusHistory` (`order_status_history`)** & **`DeliveryTrackingEvent` (`delivery_tracking_events`)** — Immutable transition log and customer-facing per-delivery tracking timelines.

---

## 2. Same-Seller Multi-Branch Splitting

If a customer buys products from two branches of the same seller (e.g., `Grocery B North` and `Grocery B South`), `CheckoutService` groups strictly by `(sellerId, branchId)`, generating **two independent `SellerOrder`s, two `FulfilmentGroup`s, two unassigned `DeliveryJob`s, and two independent `CodCollection` obligations**.

---

## 3. Aggregate Parent Order Roll-Up Rules

`deriveParentOrderGroupStatus` (`order-fulfilment.service.ts`) computes parent status honestly:

| Child SellerOrder States | Derived `CustomerOrderGroup.status` |
|---|---|
| All `CANCELLED` or `REJECTED` | `CANCELLED` |
| All `DELIVERED` | `DELIVERED` |
| At least one `DELIVERED`, others active/cancelled/rejected | `PARTIALLY_DELIVERED` (NEVER falsely `DELIVERED`) |
| At least one `CANCELLED`/`REJECTED`, others active | `PARTIALLY_CANCELLED` |
| At least one `ACCEPTED`/`PREPARING`/`PACKED`/`READY_FOR_PICKUP`/`DISPATCHED` | `IN_PROGRESS` |
| All `PENDING_ACCEPTANCE` | `CONFIRMED` |

---

## 4. Customer Unified Order & Tracking APIs

- `GET /api/dc/v1/orders` — Customer's paginated parent order history (strictly filtered by `principal.sub`).
- `GET /api/dc/v1/orders/:orderGroupId` — Unified detail view showing separate deliveries, honest multi-delivery disclaimer, payments, and refunds — **strictly strips `commissionMinor`, `sellerNetExpectedMinor`, and internal notes**.
- `GET /api/dc/v1/orders/:orderGroupId/tracking` — Separate per-delivery tracking timelines (local job readiness + mock carrier AWB events).
