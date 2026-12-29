# PHASE 10 — HUB OUTBOUND DISPATCH HANDOVER REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-28  
**Endpoint:** `POST /api/dc/v1/hubs/packages/:packageId/dispatch` (`PermissionCode.HUB_DISPATCH`)

---

## 1. Outbound Handover Architecture

Rather than creating a duplicate delivery or courier booking engine, `HubOutboundShipment` records explicit custody handover from a DeliveryCaptain hub to an existing fulfilment channel (`HubOutboundHandoverMethod`):

- `LOCAL_RIDER` (records optional `riderProfileId`)
- `THIRD_PARTY_COURIER` (records optional `carrierCode`)

All local development dispatches set `isMockHandover: true` — zero real courier API bookings or real rider dispatch notifications occur.

---

## 2. Handover Safeguards

`HubOperationsService.dispatchPackage(...)` enforces:

1. **Explicit Handover Confirmation:** `confirmHandover` must be `true` (`400 HANDOVER_CONFIRMATION_REQUIRED`).
2. **Hub Access Check:** Caller must be authorized for `pkg.hubId`.
3. **Idempotent Retry / Duplicate Dispatch Block:**
   - Same `idempotencyKey` on an already-dispatched package returns `{ duplicatePrevented: true, outbound, package }`.
   - Different `idempotencyKey` on an already-dispatched package returns `409 PACKAGE_ALREADY_DISPATCHED`.
4. **Status Eligibility:** Package must be in `CONSOLIDATED`, `PACKED`, or `DISPATCH_READY` (`409 PACKAGE_NOT_DISPATCH_READY`).
5. **Atomic Custody Audit:** Creates `HubOutboundShipment`, transitions package to `DISPATCHED`, and writes `OUTBOUND_DISPATCH_HANDOVER_CONFIRMED` to `hub_custody_audit_logs` within one transaction.

---

## 3. Return-to-Hub & Post-Dispatch Updates

Via `POST /api/dc/v1/hubs/packages/:packageId/status`, authorized dispatch staff can record post-dispatch updates (`IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED`, `DELIVERY_EXCEPTION`, `RETURN_INITIATED`, `RETURNED_TO_HUB`). When transitioning to `DELIVERED` or `RETURNED_TO_HUB`, the linked `HubOutboundShipment` timestamp (`deliveredAt` / `returnedToHubAt`) is automatically updated.

---

## 4. Verification Status

- Verified in `phase10.integration.spec.ts`:
  - `confirmHandover: false` → `400 HANDOVER_CONFIRMATION_REQUIRED`.
  - Confirmed `THIRD_PARTY_COURIER` dispatch (`MOCK_EXPRESS_AIR`) → `200 DISPATCHED`.
  - Duplicate dispatch with a different `idempotencyKey` → `409 PACKAGE_ALREADY_DISPATCHED`.
  - Progression to `DELIVERED` → `200`.
- Real courier API pickup/manifest integrations, thermal shipping label printing, and live PostgreSQL persistence remain **BLOCKED / NOT VERIFIED**.
