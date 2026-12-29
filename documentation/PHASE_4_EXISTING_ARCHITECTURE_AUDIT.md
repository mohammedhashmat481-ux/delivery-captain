# Phase 4 — Existing Architecture Audit (Phase 1B–Phase 3)

> **Audited Workspace:** `D:\qelvora.in\delivery captain\`  
> **Date:** 2026-12-28  
> **Scope:** Complete read-only code & schema inspection prior to Phase 4 implementation.

---

## 1. Verified Existing Reusable Components

| Component | Source Location | Reusable Capability |
| :--- | :--- | :--- |
| **Prisma Persistence Core** | `apps/api/src/persistence/prisma/{prisma.module.ts,prisma.service.ts,prisma-error.mapper.ts}` | Strict `deliverycaptain` schema enforcement (`bellaryonline` & `schema=public` refused), `Serializable` ACID `runInTransaction`, `SELECT 1` readiness probe, safe HTTP error mapping, zero silent fallback. |
| **Existing 45-Model Schema** | `apps/api/prisma/schema.prisma` + 3 forward-only migrations | Already defines `CustomerOrderGroup`, `SellerOrder`, `FulfilmentGroup`, `DeliveryJob`, `CarrierShipment`, `PaymentRecord`, `RefundRecord`, `CodCollection`, `CourierCodAccount`, `CourierRemittanceTransaction`, `SellerPayable`, `SellerTenant`, `SellerBranch`, `Product`, `ProductVariant`, `BranchInventory`, `InventoryMovement`, `OutboxEvent`, `AuditLog`, `IdempotencyRecord`. |
| **Phase 2 Order Persistence** | `apps/api/src/modules/order-persistence/order-persistence.module.ts` | Preserved intact for Phase 2 regression compatibility (`OrderPersistenceService`, `GET /sellers/:sellerId/orders`). |
| **Phase 3 Seller/Catalogue/Inventory** | `apps/api/src/modules/{seller-onboarding,branches,seller-staff,categories,catalogue,inventory}/` | `SellerAccessService`, `parseDecimalToMilliUnits` / `formatMilliUnitsToDecimal` exact fractional `BigInt` math, optimistic `BranchInventory.version` locking, `Product`/`ProductVariant` BIGINT paise pricing. |
| **COD & Double-Entry Ledger** | `apps/api/src/modules/financial-foundation/{ledger.service.ts,cod-and-settlement.service.ts}` | Verified 6-stage Local COD + 5 exceptions, 7-state Multi-Remittance Courier COD, Maker-Checker settlements, zero-drift double-entry ledger. |
| **Mock External Adapters** | `apps/api/src/modules/adapters/adapters.module.ts` | Deterministic `MockPaymentAdapter`, `MockCarrierAdapter`, `MockSmsAdapter`, `MockNotificationAdapter`, `MockPayoutAdapter` (`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`). |
| **Frontend Design System & Shells** | `packages/ui-tokens`, `apps/seller-web`, `apps/operations-admin` | Approved DeliveryCaptain palette (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`), `SellerApiClient`, `OpsApiClient`, permission-aware admin navigation. |

---

## 2. Architectural Conflicts / Gaps Discovered & Safest Compatible Resolutions

1. **`SellerOrderStatus` Enum Naming Alignment:**
   - Existing Phase 2 `SellerOrderStatus` uses `PENDING_ACCEPTANCE`, `ACCEPTED`, `PREPARING`, `READY_FOR_PICKUP`, `DISPATCHED`, `DELIVERED`, `CANCELLED`, `REJECTED`, `RETURNED`.
   - Phase 4 prompt Section 7 mentions `PACKED` and explicitly directs *"Use the existing naming conventions if equivalent enums already exist."*
   - **Resolution:** Preserve all 9 existing enum values and add `PACKED` via forward-only `ALTER TYPE ... ADD VALUE IF NOT EXISTS 'PACKED'`.
2. **`CodCollection.rider_id` Nullability for Unassigned Phase 4 Delivery Jobs:**
   - Phase 1B `cod_collections.rider_id` was `NOT NULL`, whereas Phase 4 Section 8 mandates creating local delivery jobs in an **unassigned** state (`PENDING_ASSIGNMENT`, `riderProfileId = null`) without assigning a rider yet.
   - **Resolution:** Forward-only `ALTER TABLE "deliverycaptain"."cod_collections" ALTER COLUMN "rider_id" DROP NOT NULL;` so checkout can atomically register `COD_AMOUNT_DUE` obligations per local delivery job before Phase 5 rider assignment. Existing Phase 1B/2 tests pass unchanged.
3. **Customer Role & Checkout Authorization:**
   - Existing `RoleCode` lacked a dedicated `CUSTOMER` role for authenticated customer checkout and customer order tracking endpoints.
   - **Resolution:** Add `CUSTOMER` to `RoleCode` (forward-only enum extension) + `CUSTOMER_CHECKOUT` and `CUSTOMER_ORDERS_READ` permissions so customer APIs enforce strict customer ownership (`orderGroup.customerRefId === principal.sub`).
4. **Missing Phase 4 Persistence Entities:**
   - Line-item snapshots (`OrderItem`), explicit reservation records (`InventoryReservation`), immutable status history (`OrderStatusHistory`), and tracking event logs (`DeliveryTrackingEvent`) do not exist yet and will be added cleanly in Migration 4 without duplicating any existing model.
5. **Mock Carrier Cancellation & Tracking Simulation:**
   - Existing `MockCarrierAdapter` supports `checkServiceability`, `createShipment`, and `verifyWebhook`, but needs deterministic `cancelShipment` and `simulateTrackingEvent` methods (explicitly labelled `isMock: true`).
