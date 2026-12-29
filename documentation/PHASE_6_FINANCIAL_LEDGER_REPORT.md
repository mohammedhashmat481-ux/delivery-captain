# Phase 6 — Financial Ledger Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** IMPLEMENTED & VERIFIED (Hermetic / Mock-Prisma)

## 1. Architecture & Reuse
Phase 6 extends and exposes the existing Phase 1B–2 `FinancialLedgerService` (`apps/api/src/modules/financial-foundation/ledger.service.ts`) through `AdminFinanceController` without duplicating ledger tables or accounting logic:
- `GET /api/dc/v1/admin/finance/ledger/accounts` (`FINANCE_LEDGER_READ`) — Returns all `LedgerAccount` balances in exact integer paise strings plus global balance verification (`balanced`, `netDriftMinor`, `transactionCount`).
- `GET /api/dc/v1/admin/finance/ledger/transactions` (`FINANCE_LEDGER_READ`) — Paginated transaction explorer with per-transaction `totalDebitMinor`, `totalCreditMinor`, `balanced` flag, and full entry breakdown.
- `POST /api/dc/v1/admin/finance/ledger/transactions/:transactionId/reverse` (`FINANCE_SETTLEMENT_APPROVE` + `@RequireAdminMfa()`) — Creates a controlled immutable reversal transaction (`reversesTransactionId`).

## 2. Double-Entry & Immutability Guarantees
- **Integer Paise ONLY (`BigInt`):** Zero floating-point math in any ledger calculation.
- **Strict Balance Invariant:** Every `LedgerTransaction` enforces `SUM(DEBIT) === SUM(CREDIT)` and `entries.length >= 2` with strictly positive entry amounts (`> 0n`).
- **Immutability:** Posted `LedgerTransaction` and `LedgerEntry` rows are never edited or deleted; corrections and settlement reversals are posted exclusively as new reversal transactions (`reverses_transaction_id @unique` prevents double-reversal).
- **Global Zero-Drift Verified:** Verified `netDriftMinor === '0'` across COD collection, handover verification, shortage receivable posting, seller allocation, adjustments, refunds, settlement disbursement, and settlement reversal in `phase6.integration.spec.ts`.
