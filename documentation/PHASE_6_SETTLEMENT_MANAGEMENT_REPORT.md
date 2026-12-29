# Phase 6 — Settlement Management Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** IMPLEMENTED & VERIFIED (Hermetic / Mock-Prisma; Real Bank APIs NOT Connected)

## 1. Multi-Stage Settlement Workflow
Implemented in `SettlementAndRefundService` (`apps/api/src/modules/finance-operations/settlement-and-refund.service.ts`):
1. **Batch Creation — Maker (`POST /api/dc/v1/admin/finance/settlements`):**
   - Requires `FINANCE_SETTLEMENT_CREATE` + `@RequireAdminMfa()`.
   - Supports single-seller (`sellerId` + `sellerOrderIds`) and multi-seller batch generation (creates one isolated `SellerSettlement` batch per seller with eligible payables).
   - Locks eligible payables (`settlementId = settlement.id`) inside a `Serializable` transaction so no payable can enter two concurrent settlement batches (`409 PAYABLE_ALREADY_IN_SETTLEMENT`).
   - Status: `PENDING_APPROVAL`.
2. **Checker Approval (`POST /api/dc/v1/admin/finance/settlements/:id/approve`):**
   - Requires `FINANCE_SETTLEMENT_APPROVE` + `@RequireAdminMfa()`.
   - Strictly enforces `principal.sub !== settlement.createdByAdminId` (`403 MAKER_CHECKER_VIOLATION`).
   - Transitions `PENDING_APPROVAL -> APPROVED` ONLY (payment is NOT yet initiated or confirmed).
3. **Payment Initiation (`POST /api/dc/v1/admin/finance/settlements/:id/initiate-payment` & `/retry`):**
   - Requires `FINANCE_SETTLEMENT_APPROVE` + `@RequireAdminMfa()`.
   - Calls `MockPayoutAdapter.disburse(...)` OUTSIDE database locks (two-phase transaction pattern).
   - Transitions `APPROVED -> DISBURSING` on mock acceptance, or `FAILED` on mock failure (preserving payable locks for safe retry via `POST /retry`).
4. **Payment Confirmation (`POST /api/dc/v1/admin/finance/settlements/:id/confirm-payment`):**
   - Requires `FINANCE_SETTLEMENT_APPROVE` + `@RequireAdminMfa()` + mandatory `bankOrUtrReference`.
   - Transitions `DISBURSING -> COMPLETED`, posts immutable balanced ledger (`DEBIT SELLER_PAYABLE`, `CREDIT PAYOUT_DISBURSEMENT_CLEARING`), and transitions linked payables to `SETTLED`.
   - Completed settlements are immutable (`409 SETTLEMENT_IMMUTABLE` on re-confirm/edit attempts).
5. **Controlled Settlement Reversal (`POST /api/dc/v1/admin/finance/settlements/:id/reverse`):**
   - Never deletes or edits the original settlement or ledger entry.
   - Calls `FinancialLedgerService.reverseTransaction(...)`, sets `status = REVERSED`, stores `reversalReason` and `reversalLedgerTransactionId`, and unlocks linked payables back to `ELIGIBLE` (`settlementId = null`).
