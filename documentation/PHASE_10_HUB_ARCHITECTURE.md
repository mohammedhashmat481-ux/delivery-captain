# PHASE 10 — HUB ARCHITECTURE REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 10 — Hub Management, Warehouse Operations & Consolidated Multi-Seller Fulfilment (Mode C)  
**Date:** 2026-12-28  
**Schema Isolation:** Strictly inside PostgreSQL schema `deliverycaptain` (`PublicRefs=0`)

---

## 1. Architectural Strategy & Backward Compatibility

Mode C (`HUB_CONSOLIDATED_SHIPMENT`) is implemented as an **additive, opt-in modular monolith domain** (`HubOperationsModule`) wired into `apps/api/src/app.module.ts`. Existing fulfilment modes remain completely unchanged:

| Mode | Purpose | Status in Phase 10 |
|---|---|---|
| **Mode A — `INSTANT_DELIVERY`** | Restaurant food & prepared meals | Unchanged, default for `FOOD` |
| **Mode B — `LOCAL_STORE_DELIVERY`** | Grocery, vegetables, fruits, milk, local retail | Unchanged |
| **Mode D — `THIRD_PARTY_SHIPPING`** | Clothing, electronics, general retail couriers | Unchanged |
| **Mode C — `HUB_CONSOLIDATED_SHIPMENT`** | Optional multi-seller hub consolidation | Implemented via `/api/dc/v1/hubs/*`, `/api/dc/v1/seller/hub-consignments/*`, and `/api/dc/v1/customer/orders/:orderGroupId/hub-tracking` |

> **Compatibility Constraint Preserved:** `fulfilment-routing.service.ts` was intentionally left unmodified so the Phase 4 contract test (`apps/api/src/modules/phase4.integration.spec.ts`) asserting `MODE_C_DEFERRED_TO_PHASE_7` on `POST /api/dc/v1/checkout/preview` continues passing with zero regressions.

---

## 2. Multi-Hub Data Model (Migration 10)

Migration `apps/api/prisma/migrations/20261228090000_phase10_hub_operations_and_consolidation/migration.sql` adds **10 tables** and **6 enums** strictly in `deliverycaptain`:

- **Cumulative Parity:** `Migrations=10`, `Models=83`, `Tables=83`, `Enums=60`, `Types=60`, `PublicRefs=0`.
- **New Tables (10):**
  1. `hubs` — hub identity (`hubCode`, `name`), address, contact, `servicePincodes`, `eligibleCategories`, `allowPerishables`, capacity limits (`maxDailyConsignments`, `maxDailyPackages`), `operatingHoursText`, `receivingEnabled`, `dispatchEnabled`, `status`.
  2. `hub_staff_assignments` — maps `userId` to `hubId` with a hub-specific `hubRole`.
  3. `hub_inbound_consignments` — seller-to-hub consignment record linked to `orderGroupId`, `sellerOrderId`, `sellerId`, `sellerBranchId`, `hubId`.
  4. `hub_inbound_items` — per-SKU expected, received, accepted, damaged, missing, rejected, and allocated quantities plus custody state.
  5. `hub_receiving_records` — idempotent receiving QC confirmation record with `evidenceRef`, `packagingNote`, and outcome.
  6. `hub_consolidation_packages` — consolidated package strictly bound to a single `hubId` and `orderGroupId`.
  7. `hub_consolidation_package_items` — line items referencing source `inboundItemId`, `sellerOrderId`, `sellerId`, and consolidated quantity.
  8. `hub_outbound_shipments` — outbound handover record (`LOCAL_RIDER` or `THIRD_PARTY_COURIER`) with idempotency key, `handoverRef`, and mock flag.
  9. `hub_exceptions` — discrepancy/damage/missing/incorrect-item exception records with open/resolved lifecycle.
  10. `hub_custody_audit_logs` — append-only custody and operational audit trail per hub.
- **New Enums (6):** `HubStatus`, `HubInboundStatus`, `HubCustodyState`, `HubPackageStatus`, `HubOutboundHandoverMethod`, `HubExceptionType`.

---

## 3. Repository & Module Wiring (25 Prisma Repositories Total)

- **Repository #25:** `PHASE10_HUB_REPOSITORY` (`IPhase10HubRepository`) bound to `PrismaPhase10HubRepository` in `PrismaModule` — **no silent in-memory fallback**.
- **Test-Only Adapter:** `InMemoryPhase10HubRepository` in `apps/api/src/persistence/testing/phase10-in-memory-repositories.ts`.
- **Module:** `HubOperationsModule` exposing:
  - `HubOperationsController` (`/api/dc/v1/hubs/*`)
  - `SellerHubConsignmentsController` (`/api/dc/v1/seller/hub-consignments/*`)
  - `CustomerHubTrackingController` (`/api/dc/v1/customer/orders/:orderGroupId/hub-tracking`)

---

## 4. Hub Lifecycle, Roles & Permissions

- **Hub Statuses:** `DRAFT`, `ACTIVE`, `INACTIVE`, `SUSPENDED` (creation and status updates require `HUB_ADMIN_MANAGE` + MFA).
- **Hub Roles (6):** `HUB_MANAGER`, `HUB_RECEIVING_STAFF`, `HUB_SORTING_STAFF`, `HUB_PACKING_STAFF`, `HUB_DISPATCH_STAFF`, `HUB_AUDITOR`.
- **Permissions (7):** `HUB_ADMIN_MANAGE`, `HUB_OPERATIONS_READ`, `HUB_RECEIVE`, `HUB_SORT`, `HUB_PACK`, `HUB_DISPATCH`, `HUB_AUDIT_READ` (with `HUB_AUDIT_READ` also granted to `COMPLIANCE_AUDIT_VIEWER`).

---

## 5. Hub Fulfilment Eligibility Policy (`POST /api/dc/v1/hubs/eligibility/check`)

The backend rejects eligibility whenever any of the following hold:

1. Hub not found (`HUB_NOT_FOUND`) or not `ACTIVE` (`HUB_NOT_ACTIVE:<status>`).
2. Seller not opted into hub fulfilment (`SELLER_NOT_OPTED_IN_FOR_HUB`).
3. Category is `FOOD` (`FOOD_MUST_USE_INSTANT_DELIVERY`).
4. Perishable item when `hub.allowPerishables` is `false` (`PERISHABLES_NOT_SUPPORTED_BY_HUB`).
5. Category not enabled in `hub.eligibleCategories` (`CATEGORY_NOT_ENABLED_AT_HUB:<category>`).
6. Customer `dropPincode` outside `hub.servicePincodes` (`DROP_PINCODE_OUTSIDE_HUB_SERVICE_AREA:<pincode>`).
7. Daily hub consignment capacity reached (`HUB_DAILY_CAPACITY_REACHED`).

---

## 6. Environment Limitations (Deferred / Not Verified)

- Physical warehouse facilities, barcode/QR scanner hardware, live PostgreSQL/PostGIS migration deployment (`prisma migrate deploy`), Redis/BullMQ queues, and MinIO object storage are **BLOCKED / NOT VERIFIED** on this local machine.
