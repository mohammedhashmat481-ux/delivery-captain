# PHASE 7 — SHIPMENT BOOKING REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Mock Adapters; Real Carrier Booking Not Connected)

---

## 1. Mode D Multi-Seller Shipment Association

Every Mode D (`THIRD_PARTY_SHIPPING`) seller order created by Phase 4 unified checkout cleanly links:
- `CustomerOrderGroup` (parent customer order)
- `SellerOrder` (seller-specific order & branch)
- `FulfilmentGroup` (`fulfilmentMode = THIRD_PARTY_SHIPPING`)
- `CarrierShipment` (provider code, AWB number, normalized 18-state lifecycle, booking state, optimistic lock `version`)
- `CourierCodAccount` (when `isCod = true`, exact seller-order COD amount due in `BIGINT` paise)

A multi-seller checkout containing Seller A (Fashion) and Seller B (Electronics) creates two completely independent `CarrierShipment` records that can be booked with different providers (`MOCK_EXPRESS_AIR` vs `MOCK_SURFACE_LOGISTICS`), tracked separately, and reconciled independently.

---

## 2. Shipment Booking, Idempotency & Cancellation

Implemented in `CourierShipmentAndPickupService` (`apps/api/src/modules/courier-logistics/courier-shipment-pickup.service.ts`):

### Booking (`POST /admin/couriers/shipments/book` & `POST /seller/shipping/shipments/book`)
- Enforces seller tenant isolation (`SellerAccessService` with `ORDERS_WRITE`) or Ops Admin `OPS_CARRIERS_MANAGE`.
- Validates idempotency via `idempotencyKey` — duplicate booking retries return the existing booked shipment (`duplicatePrevented: true`) without creating duplicate AWBs or provider calls.
- Validates no active non-cancelled shipment already exists for the same `fulfilmentGroupId` unless the prior shipment was cancelled.
- Validates parcel readiness (`CourierParcel`), quote expiry & serviceability, and COD policy.
- Persists `CarrierShipment` with initial `normalizedStatus = SHIPMENT_BOOKED`, `bookingState = 'BOOKED'`, and appends an initial `CourierTrackingEvent`.
- Emits an `OutboxEvent` (`COURIER_SHIPMENT_BOOKED`) and `AuditLog`.

### Booking Timeout Recovery (`POST /admin/couriers/shipments/:shipmentId/recover-timeout`)
- When `adapter.createShipment` times out (`CourierProviderTimeoutError`), the shipment is persisted with `bookingState = 'BOOKING_TIMEOUT_RECOVERY'` and `normalizedStatus = SHIPMENT_DRAFT` so operators have full visibility and no silent duplicate booking occurs.
- Operations Admin (with MFA) calls `recover-timeout`, which queries `adapter.getShipmentStatus` to reconcile provider state and transitions the shipment safely to `BOOKED` / `SHIPMENT_BOOKED` with a verified AWB and audit record.

### Shipment Cancellation (`POST /admin/couriers/shipments/:shipmentId/cancel`)
- Allowed only before physical pickup (`SHIPMENT_DRAFT`, `SHIPMENT_BOOKED`, `PICKUP_PENDING`, `PICKUP_SCHEDULED`).
- Blocked (`HTTP 409`) once `PICKED_UP` or later (requires RTO workflow instead).
- Invokes `adapter.cancelShipment`, cancels any open pickup records, updates `normalizedStatus = CANCELLED`, `status = CANCELLED`, `cancelledAt`, `cancellationReason` with optimistic `version` locking, and records an audit event.

---

## 3. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Test 2):
  - Multi-seller Mode D checkout spawns 2 independent shipments across 2 different providers.
  - Pre-pickup cancellation succeeds (`200`) and unlocks clean rebooking.
  - Expired quote blocked (`400 QUOTE_EXPIRED`).
  - Simulated provider timeout creates `BOOKING_TIMEOUT_RECOVERY` state; MFA-protected `recover-timeout` reconciles shipment cleanly to `BOOKED` without creating a duplicate shipment.
- Verified in `apps/api/src/persistence/phase7-prisma-repositories.spec.ts`:
  - Optimistic lock `version` conflict on concurrent shipment update returns `409 ConflictException`.
