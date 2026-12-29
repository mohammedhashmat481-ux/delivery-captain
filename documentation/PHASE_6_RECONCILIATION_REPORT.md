# Phase 6 — COD & Financial Reconciliation Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** IMPLEMENTED & VERIFIED (Hermetic / Mock-Prisma)

## 1. Reconciliation Endpoints
- `GET /api/dc/v1/admin/finance/cod/overview`
- `GET /api/dc/v1/admin/finance/reconciliation`
- Accessible strictly to `OPERATIONS_ADMIN` (`OPS_COD_VERIFY`), `FINANCE_ADMIN` (`FINANCE_LEDGER_READ`), and `SUPER_ADMIN`. Blocked (`403`) for riders, sellers, customers, and support admins.

## 2. Reconciled Integer Paise Metrics
Computed by `IPhase6FinanceRepository.getReconciliationAggregates` and `CodOperationsService.getCodOverview`:
- `totalCodOrdersCount` (active non-cancelled COD obligations)
- `totalExpectedCodMinor` vs `totalRiderCollectedMinor` -> `expectedVsCollectedDiffMinor`
- `totalHandoverSubmittedMinor` & `pendingHandoversCount` / `verifiedHandoversCount` / `rejectedHandoversCount`
- `totalOpsVerifiedMinor` -> `collectedVsVerifiedDiffMinor`
- `totalRiderHeldUnverifiedMinor` (cash still in rider custody awaiting Ops verification)
- `totalShortageDisputedMinor` & `unresolvedDisputesCount`
- Seller payable lifecycle totals: `pendingPayablesMinor`, `eligiblePayablesMinor`, `settledPayablesMinor`
- `totalRefundsCompletedMinor`
- Global ledger health invariant: `ledgerBalanced` (`true` iff `ledgerNetDriftMinor === '0'`) and `ledgerTransactionCount`.

## 3. Explicit Accounting Disclaimer
DeliveryCaptain's reconciliation totals represent internal operational accounting records. DeliveryCaptain does **NOT** claim escrow status. GST, TCS, TDS, SAC, and regulatory settlement classifications require qualified CA and legal sign-off before production launch.
