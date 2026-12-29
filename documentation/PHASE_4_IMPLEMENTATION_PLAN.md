# Phase 4 — DeliveryCaptain Implementation Plan
## Unified Multi-Seller Checkout, Fulfilment Routing, Inventory Reservation & Seller Order Workflows

> **Workspace:** `D:\qelvora.in\delivery captain\`  
> **Safety Boundary:** Strictly local development inside DeliveryCaptain workspace. Zero Docker Desktop installation, zero VPS/remote DB access, zero Bellary Online modifications, zero real payment/courier/SMS/push calls, zero rider assignment/dispatch (deferred to Phase 5), zero Mode C warehouse workflows (deferred to Phase 7).

---

## 1. Database & Prisma Plan (Forward-Only Migration 4)

- **Reuse & Extend (0 Duplicates):**
  - Extend `CustomerOrderGroup` (`delivery_address_json`, `delivery_instructions`), `SellerOrder` (`fulfilment_mode`, `prep_estimate_minutes`, `rejection_reason`, `cancellation_reason`, lifecycle timestamps), `DeliveryJob` (`seller_order_id`, `seller_id`, `branch_id`, `pickup_address_json`, `drop_address_json`, `delivery_instructions`, `package_summary_json`, `delivery_fee_minor`), `CarrierShipment` (`branch_id`, `pickup_address_json`, `drop_address_json`, `package_summary_json`, `carrier_adapter_name`, `is_mock_shipment`), and `CodCollection` (nullable `rider_id` for unassigned Phase 4 jobs).
  - Extend enums: `RoleCode += CUSTOMER`, `SellerOrderStatus += PACKED`, and add `InventoryReservationStatus` (`PENDING`, `RESERVED`, `CONFIRMED`, `RELEASED`, `EXPIRED`, `CANCELLED`).
- **Add 4 Focused New Models (Total: 49 Models strictly in `deliverycaptain`):**
  1. `OrderItem` (`order_items`)
  2. `InventoryReservation` (`inventory_reservations`)
  3. `OrderStatusHistory` (`order_status_history`)
  4. `DeliveryTrackingEvent` (`delivery_tracking_events`)
- **Migration File:** `apps/api/prisma/migrations/20261228030000_phase4_checkout_fulfilment_reservations/migration.sql`.

---

## 2. Backend Architecture & Repository Plan

- **New Repository Interfaces + Prisma Implementations (Bound Strictly in `PrismaModule` — Zero Silent Fallback):**
  - `INVENTORY_RESERVATION_REPOSITORY` (`PrismaInventoryReservationRepository`)
  - `CHECKOUT_ORDER_REPOSITORY` (`PrismaCheckoutOrderRepository`) — handles full parent `CustomerOrderGroup` + `SellerOrder[]` + `OrderItem[]` + `FulfilmentGroup[]` + `DeliveryJob[]` + `CarrierShipment[]` + `PaymentRecord` + `RefundRecord` + `OrderStatusHistory[]` + `DeliveryTrackingEvent[]` inside atomic Prisma transactions.
- **Controlled In-Memory Test Adapters:** `apps/api/src/persistence/testing/phase4-in-memory-repositories.ts` (strictly segregated for unit/hermetic HTTP tests).
- **Central Services & Controllers (`/api/dc/v1/`):**
  1. `FulfilmentRoutingService`: Configurable category/branch routing (`FOOD → Mode A`, `GROCERY/VEGETABLES_FRUITS/MILK_ESSENTIALS → Mode B`, `FASHION/ELECTRONICS/GENERAL_RETAIL → Mode D`, `Mode C` explicitly rejected as deferred to Phase 7, unsupported/inactive branches rejected).
  2. `InventoryReservationService`: Transaction-safe `reserveForCheckout`, `confirmReservationsForSellerOrder`, `releaseReservationsForSellerOrder`, `expireStaleReservations` using exact `BigInt` milli-units + optimistic `BranchInventory.version` locking + immutable `InventoryMovement` logs.
  3. `CheckoutService` (`POST /checkout/preview`, `POST /checkout`): Full server-side validation & BIGINT paise recalculation (ignores client prices/totals/fees), atomic reservation + order/job/shipment/payment/COD-obligation/outbox/audit creation inside `Serializable` transaction, idempotency on `idempotencyKey`, per-delivery COD allocation (NEVER bundles multi-seller COD onto one rider!).
  4. `OrderFulfilmentService` & Controllers:
     - Customer API: `GET /orders`, `GET /orders/:orderGroupId`, `GET /orders/:orderGroupId/tracking`, `POST /orders/:orderGroupId/cancel`
     - Seller API: `GET /seller/orders`, `GET /seller/orders/:sellerOrderId`, `POST /seller/orders/:sellerOrderId/{accept,reject,preparing,packed,ready,cancel}`, `PATCH /seller/orders/:sellerOrderId/prep-estimate`
     - Admin API: `GET /admin/orders`, `GET /admin/orders/:orderGroupId`, `POST /admin/orders/:orderGroupId/carrier-shipments/:shipmentId/simulate-event` (mock dev simulation only)

---

## 3. Frontend & Testing Plan

- **Seller Web (`apps/seller-web`):** Add functional **Orders** workspace (`OrdersPanel`) supporting New Orders, Accepted/Preparing, Ready/Packed, History/Cancelled filters, Order Details, Accept, Reject (mandatory reason), Start Preparing + Prep Estimate, Mark Packed, Mark Ready for Pickup, Cancel, and Fulfilment/Tracking visibility.
- **Operations Admin (`apps/operations-admin`):** Add **Global Orders & Fulfilment** panel showing Parent Orders, Seller Order breakdown, Fulfilment Groups, Local Delivery Jobs (unassigned), Carrier Shipments (mock), Per-Delivery COD obligations, and Cancellations/Exceptions.
- **Testing:** Full Checkout, Fulfilment Routing, Inventory Reservation (including concurrent last-unit contention), Seller Workflow, Multi-Seller COD Allocation, Partial Cancellation, all 15 Adversarial Security Scenarios, Mock-Prisma Repository tests, Frontend tests, and full Phase 1B–3 Regression suites.
