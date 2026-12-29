# Phase 6 — Operations Cash Verification Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** IMPLEMENTED & VERIFIED (Hermetic / Mock-Prisma)

## 1. Endpoints & Access Controls
Implemented in `AdminFinanceController` (`apps/api/src/modules/finance-operations/finance-operations.controllers.ts`):
- `POST /api/dc/v1/admin/finance/handovers/:batchId/verify` — Requires `PermissionCode.OPS_COD_VERIFY` + `@RequireAdminMfa()`.
- `POST /api/dc/v1/admin/finance/handovers/:batchId/reject` — Requires `PermissionCode.OPS_COD_VERIFY` + `@RequireAdminMfa()`.
- `POST /api/dc/v1/admin/finance/handovers/:batchId/escalate` — Requires `PermissionCode.OPS_COD_VERIFY` + `@RequireAdminMfa()`.

## 2. Verification Outcomes
1. **Exact Physical Cash Verification (`verifiedTotalMinor === declaredTotalMinor`):**
   - Posts balanced double-entry ledger transaction (`COD_HANDOVER_VERIFIED`): `DEBIT COMPANY_CASH_OR_BANK`, `CREDIT RIDER_CASH_IN_HAND`, `DEBIT COD_UNVERIFIED_CLEARING`, `CREDIT PLATFORM_COLLECTION_CLEARING`.
   - Posts seller allocation transaction (`LOCAL_COD_SELLER_ALLOCATION`): `DEBIT PLATFORM_COLLECTION_CLEARING`, `CREDIT SELLER_PAYABLE:<sellerId>`, `CREDIT PLATFORM_COMMISSION_REV`, `CREDIT PLATFORM_DELIVERY_FEE_REV`.
   - Transitions `CashHandoverBatch` to `VERIFIED`, `CodCollection` to `CASH_VERIFIED_BY_OPS` (or `SELLER_PAYABLE_ELIGIBLE` when `releaseReserveImmediately: true`), and `SellerPayable` to `ON_HOLD_RESERVE` (or `ELIGIBLE`).
2. **Shortage Verification (`verifiedTotalMinor < declaredTotalMinor`):**
   - Computes `shortage = declaredTotalMinor - verifiedTotalMinor`.
   - Posts balanced double-entry ledger transaction (`COD_HANDOVER_SHORTAGE`): `DEBIT COMPANY_CASH_OR_BANK (verified)`, `DEBIT RIDER_CASH_SHORTAGE_RECEIVABLE:<riderId> (shortage)`, `CREDIT RIDER_CASH_IN_HAND (declared)`.
   - Transitions `CashHandoverBatch` to `SHORTAGE_DISPUTED` and `CodCollection` to `CASH_SHORTAGE_DISPUTE`.
   - Does **NOT** allocate unverified shortage cash to seller payables or mark them eligible.
3. **Rejection (`rejectHandoverAdmin`):**
   - Requires mandatory reason (>= 5 chars). Transitions batch to `REJECTED` and resets linked `CodCollection` rows to `CASH_HANDOVER_REJECTED` (`handoverBatchId = null`) so the rider can correct and resubmit.
4. **Dispute Escalation (`escalateHandoverDisputeAdmin`):**
   - Tracks `escalationStatus` (`OPEN` | `UNDER_INVESTIGATION` | `RESOLVED`) and `escalationNote` on disputed/rejected batches and flags linked collections (`disputeEscalated`).
5. **Over-count protection & Self-verification block:**
   - Verified cash > declared total returns `400 OVERAGE_NOT_SUPPORTED`.
   - Riders attempting verification receive `403 FORBIDDEN`; Operations Admins without MFA receive `403 MFA_REQUIRED`.
