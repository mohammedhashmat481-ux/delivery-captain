# PHASE 7 — TRACKING AND STATUS REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Mock Webhooks & Manual Ops Tracking Events)

---

## 1. Canonical 18-State Normalized Tracking Lifecycle (`CourierNormalizedStatus`)

Every courier provider uses its own proprietary status strings. DeliveryCaptain normalizes all carrier updates into 18 canonical states defined in `packages/shared-types/src/enums.ts` and `deliverycaptain."CourierNormalizedStatus"`:

1. `SHIPMENT_DRAFT`
2. `SHIPMENT_BOOKED`
3. `PICKUP_PENDING`
4. `PICKUP_SCHEDULED`
5. `PICKED_UP`
6. `REACHED_ORIGIN_HUB`
7. `IN_TRANSIT`
8. `REACHED_DESTINATION_HUB`
9. `OUT_FOR_DELIVERY`
10. `DELIVERED` *(Terminal)*
11. `DELIVERY_ATTEMPT_FAILED`
12. `DELIVERY_EXCEPTION`
13. `RTO_INITIATED`
14. `RTO_IN_TRANSIT`
15. `RETURNED_TO_SELLER` *(Terminal)*
16. `CANCELLED` *(Terminal)*
17. `LOST` *(Terminal)*
18. `DAMAGED`

Each normalized status also maps cleanly to legacy `CarrierShipmentStatus` (`CREATED`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `FAILED_ATTEMPT`, `RTO_IN_TRANSIT`, `RTO_DELIVERED`, `CANCELLED`) for backward compatibility with Phase 4 order queries.

---

## 2. Out-of-Order, Stale & Terminal Rollback Protection

Implemented in `CourierTrackingWebhookCodService.applyNormalizedTrackingUpdate` (`apps/api/src/modules/courier-logistics/courier-tracking-webhook-cod.service.ts`):

1. **Append-Only History:** Every incoming courier scan is durably appended to `deliverycaptain.courier_tracking_events` (including `providerStatus`, `normalizedStatus`, `locationText`, `description`, `eventTimestamp`, `source`, `appliedToShipment`, `ignoredReason`, `rawEventId`).
2. **Terminal State Lock:** Once a shipment reaches a terminal state (`DELIVERED`, `RETURNED_TO_SELLER`, `CANCELLED`, `LOST`), subsequent webhooks attempting to regress it (e.g., a delayed `IN_TRANSIT` or `OUT_FOR_DELIVERY` scan arriving after `DELIVERED`) are **logged for audit with `appliedToShipment = false` and `ignoredReason = 'TERMINAL_STATE_LOCKED'`** and **never roll back** `CarrierShipment.normalizedStatus`.
3. **Out-of-Order / Lower-Rank Protection:** Stale events with an earlier `eventTimestamp` than `shipment.lastWebhookEventAt` or a lower forward progression rank than the current state are stored in the audit timeline with `appliedToShipment = false` (`STALE_TIMESTAMP` / `OUT_OF_ORDER_REGRESSION`) without corrupting the live shipment state.

---

## 3. Customer Tracking Data Foundation (Phase 8 Handoff)

Endpoint: `GET /api/dc/v1/customer/orders/:orderGroupId/shipments` (`CustomerShipmentTrackingController`).

- **Strict Customer Ownership:** Verifies `orderGroup.customerRefId === principal.sub`; another customer receives **`HTTP 403 Forbidden`**.
- **Separate Multi-Seller Tracking:** Returns each Mode D shipment independently (`shipmentId`, `sellerOrderId`, `carrierCode`, `awbNumber`, `normalizedStatus`, `trackingUrl`, `estimatedDeliveryAt`, `timeline[]` with customer-safe fields only).
- **Zero Internal Leaks:** Excludes internal seller commission, settlement figures, courier credentials, raw webhook secrets, and admin dispute notes.
- **No Phase 8 Scope Creep:** Full customer push/SMS/WhatsApp notification engine and full customer mobile tracking app remain deferred to Phase 8.

---

## 4. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Test 3):
  - Forward webhooks advance Shipment A through `PICKED_UP -> IN_TRANSIT -> OUT_FOR_DELIVERY -> DELIVERED`.
  - Delayed `IN_TRANSIT` webhook sent AFTER `DELIVERED` is logged with `appliedToShipment: false` and leaves shipment strictly `DELIVERED`.
  - Customer 1 retrieves independent Mode D shipment timelines for both Seller A and Seller B (`200`); Customer 2 receives `403`.
