# PHASE 10 — HUB RECEIVING & QUALITY CHECK REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-28  
**Endpoint:** `POST /api/dc/v1/hubs/consignments/:consignmentId/receive` (`PermissionCode.HUB_RECEIVE`)

---

## 1. Receiving Preconditions & Safeguards

Before recording a receiving QC result, `HubOperationsService.submitReceivingQc(...)` enforces:

1. **Idempotency:** If `idempotencyKey` already exists in `hub_receiving_records`, returns `{ duplicatePrevented: true, receivingRecord, consignment }` without duplicating mutations.
2. **Hub Access:** Caller must be Super Admin / `HUB_ADMIN_MANAGE` or actively assigned to `consignment.hubId`.
3. **Hub Operational State:** Hub must be `ACTIVE` and `receivingEnabled === true` (`409 HUB_RECEIVING_DISABLED`).
4. **Duplicate Receiving Block:** If `consignment.receivingCompleted === true` (even with a different `idempotencyKey`), returns `409 CONSIGNMENT_ALREADY_RECEIVED`.
5. **Arrival Gate:** Consignment must be in `ARRIVED_AT_HUB` or `RECEIVING_IN_PROGRESS` (`409 CONSIGNMENT_NOT_ARRIVED`).
6. **Item & Quantity Validation:**
   - Every `inboundItemId` must belong to the consignment (`400 INVALID_INBOUND_ITEM`).
   - `receivedQty <= expectedQty` (`400 QUANTITY_EXCEEDS_EXPECTED`).
   - `acceptedQty + damagedQty + rejectedQty <= receivedQty` (`400 INVALID_QC_BREAKDOWN`).

---

## 2. Outcomes, Custody State & Ownership

| QC Condition | Consignment Status | Custody State |
|---|---|---|
| No item accepted (`acceptedQty === 0` across all items) | `REJECTED` | `REJECTED_AT_RECEIVING` |
| At least one item accepted, with any damaged / missing / rejected / incorrect / short quantity | `PARTIALLY_RECEIVED` | `ACCEPTED_IN_HUB_CUSTODY` (item-level rejected if `acceptedQty === 0`) |
| All expected quantities accepted with zero discrepancies | `RECEIVED` | `ACCEPTED_IN_HUB_CUSTODY` |

- Receiving QC records **never transfer legal ownership** from the seller and **never post financial settlements or ledger payouts**.
- `HubCustodyAuditLog` captures `INBOUND_RECEIVING_COMPLETED` with `evidenceRef` and `packagingNote`.

---

## 3. Automatic Exception Creation

For any item line with `damagedQty > 0`, `missingQty > 0`, `incorrectItem === true`, or `rejectedQty > 0`, the transaction automatically creates a `HubException` record (`HUB-EX-<6 hex chars>`) with prioritized type:

1. `ITEM_DAMAGED` (if `damagedQty > 0`)
2. `ITEM_MISSING` (if `missingQty > 0`)
3. `INCORRECT_ITEM` (if `incorrectItem`)
4. `RECEIVING_REJECTED` (otherwise)

Exceptions can be reviewed via `GET /api/dc/v1/hubs/exceptions` and resolved by `HUB_ADMIN_MANAGE` via `POST /api/dc/v1/hubs/exceptions/:exceptionId/resolve`.

---

## 4. Verification Status

- Verified in `phase10.integration.spec.ts`:
  - Partial receiving (`expectedQty: 2`, `receivedQty: 2`, `acceptedQty: 1`, `damagedQty: 1`) → `PARTIALLY_RECEIVED` + auto-created `HubException`.
  - Duplicate receiving attempt with a different `idempotencyKey` → `409 CONSIGNMENT_ALREADY_RECEIVED`.
  - Full receiving on Seller B (`orderGroup1`) and Seller A (`orderGroup2`) → `200`.
- Physical inspection photos in MinIO (`evidenceRef` currently stored as reference string) and live PostgreSQL transactions remain **BLOCKED / NOT VERIFIED**.
