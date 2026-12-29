# PHASE 10 — MULTI-SELLER CONSOLIDATION REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-28  
**Endpoints:** `POST /api/dc/v1/hubs/packages/consolidate` (`HUB_PACK`), `GET /api/dc/v1/hubs/packages` (`HUB_OPERATIONS_READ`), `POST /api/dc/v1/hubs/packages/:packageId/status` (`HUB_DISPATCH`)

---

## 1. Consolidation Safety Invariants

`HubOperationsService.createConsolidationPackage(...)` enforces all core invariants atomically inside `txManager.runInTransaction(...)`:

1. **Idempotency:** Duplicate `idempotencyKey` returns `{ duplicatePrevented: true, package }`.
2. **Hub Access:** Caller must be authorized for `body.hubId`.
3. **Cross-Hub Item Block:** Every source item's consignment must belong to `body.hubId` (`403 CROSS_HUB_ITEM_BLOCKED`).
4. **Same Customer Order Only:** Every item's `orderGroupId` must equal `body.orderGroupId` (`400 CROSS_ORDER_CONSOLIDATION_BLOCKED`). Items from different customers/orders can **never** be mixed.
5. **Category Eligibility:** `FOOD` and unsupported perishable items (`isPerishable && !hub.allowPerishables`) are rejected (`400 INELIGIBLE_ITEM_FOR_CONSOLIDATION`).
6. **Custody Gate:** Items must be in `ACCEPTED_IN_HUB_CUSTODY` or `ALLOCATED_TO_CONSOLIDATION` (`409 ITEM_NOT_ACCEPTED_IN_CUSTODY`).
7. **No Over-Allocation:** Requested `quantity` cannot exceed `item.acceptedQty - item.allocatedQty` (`400 CONSOLIDATION_QTY_EXCEEDS_AVAILABLE`).

---

## 2. Package State Machine

Allowed package transitions enforced by `ALLOWED_PACKAGE_TRANSITIONS`:

| Current Status | Allowed Next Statuses |
|---|---|
| `CONSOLIDATION_PENDING` | `CONSOLIDATED` |
| `CONSOLIDATED` | `PACKED`, `DISPATCH_READY` |
| `PACKED` | `AWAITING_DISPATCH`, `DISPATCH_READY` |
| `AWAITING_DISPATCH` | `DISPATCH_READY` |
| `DISPATCH_READY` | `DISPATCHED` |
| `DISPATCHED` | `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `DELIVERY_EXCEPTION`, `RETURN_INITIATED` |
| `IN_TRANSIT` | `OUT_FOR_DELIVERY`, `DELIVERED`, `DELIVERY_EXCEPTION`, `RETURN_INITIATED` |
| `OUT_FOR_DELIVERY` | `DELIVERED`, `DELIVERY_EXCEPTION`, `RETURN_INITIATED` |
| `DELIVERY_EXCEPTION` | `OUT_FOR_DELIVERY`, `RETURN_INITIATED`, `RETURNED_TO_HUB` |
| `RETURN_INITIATED` | `RETURNED_TO_HUB` |
| `DELIVERED` | Terminal (none) |
| `RETURNED_TO_HUB` | Terminal (none) |

- Direct transitions to `DISPATCHED` via `/status` are **strictly blocked** (`400 USE_DISPATCH_HANDOVER_ENDPOINT`).
- Updating a package to `DELIVERED` or `RETURNED_TO_HUB` also updates the linked `HubOutboundShipment` record and stamps `deliveredAt` / `returnedToHubAt`.

---

## 3. Verification Status

- Verified in `phase10.integration.spec.ts`:
  - Cross-order consolidation attempt (Order 1 + Order 2 items) → `400 CROSS_ORDER_CONSOLIDATION_BLOCKED`.
  - Multi-seller same-order consolidation (Seller A Fashion + Seller B Electronics in `orderGroup1`) → `201` with 2 package item lines.
- Physical packing labels, weight scale integration, and live PostgreSQL transaction locking remain **BLOCKED / NOT VERIFIED**.
