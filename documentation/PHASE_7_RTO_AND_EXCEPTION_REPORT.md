# PHASE 7 — RTO AND EXCEPTION REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Strict Zero Auto-Refund Rule Enforced)

---

## 1. Exception & Return-to-Origin (RTO) Architecture

Persisted in `deliverycaptain.courier_shipment_exceptions` with `CourierExceptionType` and `CourierExceptionResolutionStatus`:

### Supported Exception Types
- `ADDRESS_ISSUE`
- `CUSTOMER_UNAVAILABLE`
- `CUSTOMER_REFUSED`
- `DELIVERY_ATTEMPT_FAILED`
- `PARCEL_DAMAGED`
- `PARCEL_LOST`
- `PICKUP_FAILED`
- `RTO_TRIGGERED`
- `OTHER`

### Resolution Lifecycle
- `OPEN` -> `UNDER_INVESTIGATION` -> `RESOLVED` / `ESCALATED` / `CLOSED`

---

## 2. Critical Business Rule — RTO NEVER Auto-Triggers Refunds

When a courier triggers RTO (`RTO_INITIATED` -> `RTO_IN_TRANSIT` -> `RETURNED_TO_SELLER`) or logs a `LOST` / `DAMAGED` exception:

1. DeliveryCaptain automatically creates/updates an auditable `CourierShipmentException` record and updates shipment timestamps (`rtoInitiatedAt`, `returnedToSellerAt`).
2. DeliveryCaptain **NEVER automatically creates or approves a customer refund** and **NEVER automatically executes a financial payout or reversal**.
3. If the shipment was COD and returned to the seller (`RETURNED_TO_SELLER`), the courier COD obligation is reconciled cleanly without pretending cash was collected, while any prepaid customer refund or lost-parcel seller compensation must pass through the explicit Phase 6 Finance Admin refund/adjustment workflow with MFA and audit trail.

---

## 3. Exception Management Endpoints

| Endpoint | Actor | Capability |
|---|---|---|
| `GET /api/dc/v1/admin/couriers/exceptions` | Ops Admin (`OPS_ORDERS_READ`) | List all exceptions with status/provider/seller filters |
| `POST /api/dc/v1/admin/couriers/shipments/:shipmentId/exceptions` | Ops Admin (`OPS_CARRIERS_MANAGE`) | Log manual exception / damage / loss claim |
| `POST /api/dc/v1/admin/couriers/exceptions/:exceptionId/resolve` | Ops Admin (`OPS_CARRIERS_MANAGE` + MFA) | Update resolution status (`UNDER_INVESTIGATION`, `RESOLVED`, `ESCALATED`, `CLOSED`) with audit note |
| `GET /api/dc/v1/seller/shipping/exceptions` | Seller (`SELLER_ORDERS_READ`) | Read-only tenant-isolated view of seller's own shipment exceptions & RTO status |

---

## 4. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Test 3):
  - Shipment B receives `RTO_UPDATE` webhooks (`RTO_INITIATED` -> `RTO_IN_TRANSIT` -> `RETURNED_TO_SELLER`).
  - `CourierShipmentException` created automatically (`RTO_TRIGGERED`).
  - Verified **`0` refunds auto-created** in Phase 6 refund repository upon `RETURNED_TO_SELLER`.
  - Ops Admin with MFA resolves exception cleanly; Seller B can view its own exception while Seller A cannot see Seller B's exception (`tenant isolated`).
