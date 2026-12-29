# PHASE 11 — HUB & CONSOLIDATED FULFILMENT TEST REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-29  
**Test Suites:** `phase10-prisma-repositories.spec.ts` (2/2), `phase10.integration.spec.ts` (4/4), `phase11.integration.spec.ts` (6/6)

---

## 1. Workflows Verified

- **Hub Lifecycle:** Hub creation (MFA + `HUB_ADMIN_MANAGE`), duplicate hub code block, activation/suspension status transitions, custody audit logging.
- **Hub Staff Permissions & Cross-Hub Isolation:** Non-admin hub staff must provide an explicit assigned `hubId` (`403 HUB_SCOPE_REQUIRED` when omitted); operating on an unassigned hub returns `403 CROSS_HUB_ACCESS_DENIED`.
- **Eligibility Rules:** `FOOD` vertical blocked from hub fulfilment (`FOOD_MUST_USE_INSTANT_DELIVERY`), unsupported categories blocked, unserviceable drop pincodes blocked, suspended/inactive hubs blocked, perishable rules enforced.
- **Inbound Consignment & Receiving QC:** Seller-scoped preparation (`READY_FOR_PICKUP` only), cross-seller update blocked (`403`), receiving QC required (cannot skip to `RECEIVED`), duplicate receiving blocked (`409`), partial receiving auto-creates `HubException` (`ITEM_DAMAGED` / `ITEM_MISSING` / `INCORRECT_ITEM` / `RECEIVING_REJECTED`).
- **Consolidation & Traceability:** Items from **different `CustomerOrderGroup`s are strictly blocked** (`400 CROSS_ORDER_CONSOLIDATION_BLOCKED`), cross-hub mixing blocked (`403`), multi-seller same-order consolidation succeeds with item-to-order custody audit logs.
- **Outbound Dispatch & Handover:** Unconfirmed handover rejected (`400`), duplicate dispatch rejected (`409`), idempotent retry supported, mock rider/courier handover recorded.
- **Customer Hub Tracking:** `/customer/orders/:orderGroupId/hub-tracking` returns sanitized progress without internal staff IDs; cross-customer IDOR blocked (`403`).

---

## 2. Defect Found & Fixed in Phase 11

- **DEF-011 (MEDIUM):** `HubOperationsService.createInboundConsignment` previously validated `dropPincode: hub.servicePincodes[0] ?? '000000'` instead of checking the real order's delivery pincode, and did not verify `orderGroupId`/`sellerOrderId`/`sellerId` consistency.
- **Fix:** Looks up `orderGroup` in `orderRepo`, verifies `matchingSellerOrder` (`id === sellerOrderId && sellerId === sellerId`), and passes `orderGroup.deliveryPincode` to `checkEligibility`.
- **Regression Test:** `phase11.integration.spec.ts` Test 6 verifies unserviceable pincode returns `400 INELIGIBLE_FOR_HUB_FULFILMENT` and mismatched sellerOrder/seller returns `400 ORDER_SELLER_MISMATCH`. **PASS.**

---

## 3. Remaining Follow-Ups & Limitations

1. **Mode C checkout routing:** Still deferred in `FulfilmentRoutingService` (`MODE_C_DEFERRED_TO_PHASE_7`).
2. **Seller Web UI mounting:** `SellerHubPanel` is unit-tested but not yet wired into `apps/seller-web/src/App.tsx` tabs.
3. **Hub directory filtering:** `GET /api/dc/v1/hubs` returns hub directory metadata to callers with `HUB_OPERATIONS_READ` without filtering to assigned hubs.
4. **Live hardware / storage (`BLOCKED / NOT VERIFIED`):** Physical hubs, barcode scanners, live MinIO QC photos, and real rider/courier pickups were not tested locally.
