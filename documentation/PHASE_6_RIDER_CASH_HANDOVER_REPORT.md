# Phase 6 — Rider Cash Handover Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** IMPLEMENTED & VERIFIED (Hermetic / Mock-Prisma; Live MinIO/PostgreSQL BLOCKED)

## 1. Rider Cash Handover Workflow
Implemented in `CodOperationsService.submitRiderHandover` (`POST /api/dc/v1/rider/cod/handovers`) and `listRiderHandovers` (`GET /api/dc/v1/rider/cod/handovers`):
1. Riders select one or more of their own collected COD records in status `CASH_COLLECTED_BY_RIDER` or `CASH_HANDOVER_REJECTED` (with `collectedAmountMinor > 0`).
2. **Server-calculated totals:** The server sums `declaredTotalMinor` from persisted `CodCollection.collectedAmountMinor` (`BigInt` paise) — frontend totals are never trusted.
3. **Cross-rider isolation:** Including any `collectionId` belonging to another rider returns `403 RIDER_HANDOVER_ISOLATION_VIOLATION`.
4. **Private evidence storage:** Optional deposit slip receipts are routed via `OBJECT_STORAGE_ADAPTER.prepareUpload({ purpose: 'COD_RECEIPT', ... })` into private bucket `dc-private-kyc` (`MockMinioStorageAdapter`; live MinIO upload NOT VERIFIED without container).
5. **State transition:** Creates `CashHandoverBatch` in `SUBMITTED` status and atomically updates linked `CodCollection` rows to `CASH_HANDED_OVER_PENDING_VERIFY` inside a `Serializable` transaction.
6. **Idempotency:** Duplicate submission with the same `idempotencyKey` by the same rider returns `{ batch, duplicatePrevented: true }`; reuse by a different rider returns `409 IDEMPOTENCY_CONFLICT`.

## 2. Strict Non-Income Separation
- `GET /api/dc/v1/rider/cod/summary` explicitly returns `isRiderIncome: false` and distinguishes:
  - `customerCashExpectedPendingMinor`
  - `customerCashCollectedTotalMinor`
  - `cashHeldByRiderMinor`
  - `cashSubmittedForHandoverMinor`
  - `cashVerifiedByOpsMinor`
  - `shortageDisputedMinor`
- Handover submission NEVER verifies cash or marks seller payables eligible; only MFA-authenticated Operations verification can verify physical cash.
