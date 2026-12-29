# PHASE 7 — PICKUP MANAGEMENT REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Mock Adapters)

---

## 1. Courier Pickup Lifecycle (`CourierPickup`)

Mode D shipments require structured pickup scheduling from the seller's dispatching branch without conflating pickup booking with actual carrier handover.

Persisted in `deliverycaptain.courier_pickups` with optimistic lock `version` and `CourierPickupStatus`:

| State | Meaning |
|---|---|
| `SCHEDULED` | Pickup request accepted by courier adapter with `providerPickupRef` and time window (`scheduledWindowStart`, `scheduledWindowEnd`) |
| `PICKUP_FAILED` | Courier pickup attempt failed or provider rejected slot (`failureReason` recorded; eligible for rescheduling) |
| `PICKED_UP` | Carrier webhook / tracking confirmed physical handover (`pickedUpAt` recorded) |
| `CANCELLED` | Pickup cancelled prior to handover (`cancelledAt`, `cancellationReason` recorded) |

---

## 2. Pickup Endpoints & Rules

| Endpoint | Actor | Rules |
|---|---|---|
| `POST /api/dc/v1/seller/shipping/shipments/:shipmentId/pickups` | Seller (`SELLER_ORDERS_MANAGE`) | Owner-scoped pickup scheduling with `idempotencyKey`, valid time window (`end > start`), blocks scheduling on `CANCELLED` / `DELIVERED` / `RTO_*` shipments |
| `POST /api/dc/v1/seller/shipping/pickups/:pickupId/cancel` | Seller (`SELLER_ORDERS_MANAGE`) | Owner-scoped cancellation; blocked once `PICKED_UP` |
| `GET /api/dc/v1/seller/shipping/pickups` | Seller (`SELLER_ORDERS_READ`) | Tenant-isolated paginated list of seller's pickups |
| `POST /api/dc/v1/admin/couriers/shipments/:shipmentId/pickups` | Operations Admin (`OPS_CARRIERS_MANAGE`) | Admin pickup scheduling for any Mode D shipment |
| `POST /api/dc/v1/admin/couriers/pickups/:pickupId/cancel` | Operations Admin (`OPS_CARRIERS_MANAGE`) | Admin pickup cancellation with reason & audit log |
| `GET /api/dc/v1/admin/couriers/pickups` | Operations Admin (`OPS_ORDERS_READ`) | Filterable list across all sellers and providers |

### Key Invariants
1. **Idempotency:** Retrying `schedulePickup` with the same `idempotencyKey` returns the existing pickup record (`duplicatePrevented: true`).
2. **Failure Handling:** When `adapter.schedulePickup` returns failure (`simulateFailure: true` in tests), DeliveryCaptain persists `status = PICKUP_FAILED`, logs the failure in `CourierIntegrationLog`, and keeps the shipment in `PICKUP_PENDING` so the seller or Ops Admin can immediately schedule a replacement window.
3. **Shipment Sync:** Scheduling a pickup advances `CarrierShipment.normalizedStatus` to `PICKUP_SCHEDULED`; cancelling reverts to `PICKUP_PENDING`; a carrier `PICKED_UP` webhook marks open pickups as `PICKED_UP` automatically.
4. **Tenant Isolation:** Seller B cannot schedule or cancel a pickup on Seller A's shipment (`HTTP 403`).

---

## 3. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Test 2):
  - Failed pickup attempt (`simulateFailure: true`) cleanly persisted as `PICKUP_FAILED`.
  - Rescheduled pickup succeeds (`SCHEDULED`, shipment moves to `PICKUP_SCHEDULED`).
  - Pickup cancellation succeeds (`CANCELLED`), then fresh pickup scheduled cleanly.
  - Cross-seller pickup cancellation attempt blocked (`403`).
