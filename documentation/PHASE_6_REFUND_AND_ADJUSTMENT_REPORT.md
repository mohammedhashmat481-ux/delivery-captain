# Phase 6 — Refund & Financial Adjustment Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** IMPLEMENTED & VERIFIED (Hermetic / Mock-Prisma; Real Payment Gateway NOT Connected)

## 1. Two-Stage Refund Workflow
Implemented in `SettlementAndRefundService` (`/api/dc/v1/admin/finance/refunds`):
1. **Refund Request (`POST /admin/finance/refunds` — `FINANCE_REFUND_APPROVE`):**
   - Idempotent on `idempotencyKey`.
   - Validates cumulative non-rejected refunds against the seller order's gross amount (or parent order total), blocking over-refunds with `400 OVER_REFUND_BLOCKED`.
   - Supports `isCodRefundException: true` for COD refund exceptions without assuming an online payment gateway exists (`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`).
   - Status: `REQUESTED`.
2. **Refund Decision (`POST /admin/finance/refunds/:id/decide` — `FINANCE_REFUND_APPROVE` + MFA):**
   - Transitions `REQUESTED -> APPROVED` or `REQUESTED -> REJECTED` (mandatory reason >= 5 chars).
   - Approval does **NOT** post completion ledger entries or claim funds were returned to the customer.
3. **Refund Completion (`POST /admin/finance/refunds/:id/complete` — `FINANCE_REFUND_APPROVE` + MFA):**
   - Requires `status === 'APPROVED'` (`409 REFUND_NOT_APPROVED` otherwise).
   - Posts balanced double-entry ledger (`DEBIT SELLER_PAYABLE` or `PLATFORM_COLLECTION_CLEARING`, `CREDIT REFUND_CLEARING`).
   - Deducts refund from the linked unsettled `SellerPayable` (blocks if already `SETTLED` with `409 PAYABLE_ALREADY_SETTLED` or if amount exceeds net payable with `400 REFUND_EXCEEDS_NET_PAYABLE`).

## 2. Seller Financial Adjustments
Implemented via `POST /api/dc/v1/admin/finance/payables/:sellerOrderId/adjust` (`FINANCE_SETTLEMENT_CREATE` + MFA):
- Persists immutable `SellerFinancialAdjustment` rows (`seller_financial_adjustments` table, Model 58).
- Supports `CREDIT` and `DEBIT` adjustments with mandatory reason (>= 5 chars), unique `idempotencyKey`, and balanced double-entry ledger posting (`SELLER_PAYABLE_CREDIT_ADJUSTMENT` / `SELLER_PAYABLE_DEBIT_ADJUSTMENT`).
- Prevents `DEBIT` adjustments from driving `netPayableMinor < 0` or mutating `SETTLED`/`REVERSED` payables.
