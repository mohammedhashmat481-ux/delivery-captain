# Phase 4 — Local Delivery Job & Mock Carrier Shipment Report

> **Scope:** Unassigned local delivery job creation (Modes A & B) and deterministic mock third-party carrier integration (Mode D). Rider dispatch/assignment is strictly deferred to Phase 5; real courier integrations are NOT connected.

---

## 1. Local Delivery Jobs (Modes A & B)

For each `INSTANT_DELIVERY` (Mode A) or `LOCAL_STORE_DELIVERY` (Mode B) fulfilment group created during checkout:

- Creates one `DeliveryJob` row in `deliverycaptain.delivery_jobs`:
  - `status = PENDING_ASSIGNMENT`
  - `riderProfileId = null` (explicitly unassigned — never falsely implies a rider has been dispatched!)
  - Stores `sellerOrderId`, `sellerId`, `branchId`, `deliveryFeeMinor`, `codAmountDueMinor`, `pickupAddressJson`, `dropAddressJson`, `deliveryInstructions`, `packageSummaryJson`, and optimistic concurrency `version = 1`.
- When seller marks `READY_FOR_PICKUP`, `FulfilmentGroup.status` advances to `READY_FOR_DISPATCH` and `SELLER_ORDER_READY_FOR_PICKUP` is enqueued in `outbox_events` so Phase 5 Rider Assignment can cleanly consume ready jobs.
- If the seller order is rejected or cancelled before pickup, `DeliveryJob.status` transitions atomically to `CANCELLED`.

---

## 2. Mock Third-Party Carrier Shipments (Mode D)

For each `THIRD_PARTY_SHIPPING` (Mode D) fulfilment group:

- Calls `MockCarrierAdapter.createShipment` (`apps/api/src/modules/adapters/adapters.module.ts`) — **100% deterministic local mock (`isMock: true`), zero external HTTP calls**.
- Creates one `CarrierShipment` row in `deliverycaptain.carrier_shipments`:
  - `carrierCode = MOCK_3PL_EXPRESS`
  - `carrierAdapterName = MOCK_CARRIER_ADAPTER_LOCAL_ONLY`
  - `isMockShipment = true`
  - Synthetic deterministic `awbNumber` (`MOCKAWB...`) and synthetic tracking URL (`https://mock-carrier.deliverycaptain.local/track/...`).
- Cancellation calls `MockCarrierAdapter.cancelShipment` and updates `CarrierShipment.status = CANCELLED`.

---

## 3. Admin Mock Event Simulation & COD Separation Safeguard

- Endpoint: `POST /api/dc/v1/admin/orders/:orderGroupId/carrier-shipments/:shipmentId/simulate-event` (`OPS_ORDERS_OVERRIDE`).
- Restricted strictly to `isMockShipment === true`.
- **Critical Financial Separation:** Simulating `DELIVERED` updates `CarrierShipment.status = DELIVERED`, `SellerOrder.status = DELIVERED`, appends a `DeliveryTrackingEvent` with `isMockEvent = true`, and moves `CourierCodAccount.status` ONLY to `COURIER_COD_REPORTED_COLLECTED`. It **NEVER** marks courier COD as `COURIER_REMITTED` or `COURIER_REMITTANCE_RECONCILED`, and **NEVER** marks `SellerPayable` as `ELIGIBLE` or `SETTLED`.
