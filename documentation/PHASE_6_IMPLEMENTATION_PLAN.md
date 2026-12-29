# Phase 6 — DeliveryCaptain Implementation Plan
## COD Management, Cash Collection, Reconciliation & Seller Settlements

> **Workspace:** `D:\qelvora.in\delivery captain\`  
> **Pre-Flight Audit Result:** **SATISFACTORY — ZERO PREREQUISITE BLOCKERS.**  
> Verified in actual source code across Phases 1B–5:
> - Phase 4 `CheckoutService` reliably links `CustomerOrderGroup` -> `SellerOrder` -> `FulfilmentGroup` -> `DeliveryJob` -> per-delivery `CodCollection` (`expectedAmountMinor`, `allocationsJson`, `COD_AMOUNT_DUE`) -> `SellerPayable` (`PENDING_VERIFICATION`).
> - Phase 5 `DispatchEngineService` & `DeliveryExecutionService` reliably track `DeliveryJob.riderProfileId`, `DeliveryJob.status`, `DeliveryJob.deliveryOtpVerifiedAt`, and `DeliveryProof`.
> - Phase 1B–2 `FinancialLedgerService` & `CodAndSettlementService` already provide an immutable double-entry `BigInt` paise ledger, 6-stage `LocalCodStatus` + 5 exception states, `CashHandoverBatch`, `SellerPayable`, and `SellerSettlement` — Phase 6 extends these directly without creating any duplicate financial system.
>
> **Strict Phase 6 Boundary:** Local COD collection, cash handover, Operations verification, reconciliation, ledger visibility/reversals, seller payable calculations, multi-step maker-checker settlements, and refund accounting foundations. Zero Phase 7 live 3PL courier remittances, zero real bank/payment gateway transfers, zero Docker/VPS/Bellary Online changes, zero fabricated GST/tax/escrow claims.

---

## 1. Database & Prisma Plan (Forward-Only Migration 6)

- **Reuse & Extend (Zero Duplicate Financial Systems):**
  - Extend `CodCollection` (`collection_reference`, `collection_exception_type`, `collection_exception_note`, `dispute_escalated`, `dispute_escalation_note`, `version` optimistic lock).
  - Extend `CashHandoverBatch` (`idempotency_key` unique, `evidence_object_key`, `escalation_status`, `escalation_note`, `version` optimistic lock).
  - Extend `SellerSettlement` (`payment_method`, `settlement_reference`, `supporting_doc_key`, `initiated_at`, `confirmed_at`, `confirmed_by_admin_id`, `reversed_at`, `reversal_reason`, `reversal_ledger_transaction_id`, `version` optimistic lock).
  - Extend `RefundRecord` (`refund_method`, `provider_refund_ref`, `rejection_reason`, `completed_at`, `completed_by_admin_id`, `is_cod_refund_exception`, `version`).
- **Add 2 Focused New Enums (Total: 43 Enums) & 1 Focused New Model (Total: 58 Models strictly in `deliverycaptain`):**
  - Enum `CodCollectionExceptionType`: `NONE`, `PARTIAL_COLLECTION`, `CASH_NOT_COLLECTED`, `CUSTOMER_PAYMENT_DISPUTE`.
  - Enum `SettlementPaymentMethod`: `MOCK_BANK_TRANSFER`, `MOCK_UPI`, `MANUAL_NEFT_RTGS`.
  - Model `SellerFinancialAdjustment` (`seller_financial_adjustments`): auditable seller deductions/credits linked to `sellerOrderId`, `sellerId`, `amountMinor` (`BIGINT`), `adjustmentType`, `reason`, `ledgerTransactionId`, `idempotencyKey`, `approvedByAdminId`.
- **Migration File:** `apps/api/prisma/migrations/20261228050000_phase6_cod_reconciliation_settlements/migration.sql`.

---

## 2. Backend Architecture & API Plan (`/api/dc/v1/`)

- **New Repository #21 in `PrismaModule` (Zero Silent Fallback):** `PHASE6_FINANCE_REPOSITORY` (`PrismaPhase6FinanceRepository`) for financial queries, reconciliation aggregates, optimistic settlement/refund updates, and `SellerFinancialAdjustment` persistence (strictly reusing `FinancialLedgerService` & `CodAndSettlementService`).
- **Module (`apps/api/src/modules/finance-operations/`):**
  - `CodOperationsService`: Rider cash collection (full + configurable partial/not-collected/dispute exceptions, automatic sync of `CodCollection.riderId` from verified `DeliveryJob.riderProfileId`, OTP verification check), idempotent cash handover submission, Operations MFA-gated verification/rejection/shortage-dispute escalation, and full reconciliation engine.
  - `SettlementAndRefundService`: Seller-wise payable calculations, reserve release, auditable financial adjustments, single & multi-seller settlement batch creation (Maker), MFA-gated Maker-Checker approval (`PENDING_APPROVAL -> APPROVED`), explicit Payment Initiation (`APPROVED -> DISBURSING` via `MockPayoutAdapter`), explicit Payment Confirmation (`DISBURSING -> COMPLETED` with bank/UTR ref + balanced ledger), Failed settlement retry, Settlement reversal via reversal ledger entry, and two-stage Refund Approval -> Refund Completion with seller payable adjustment.
  - Controllers:
    - `RiderCodController` (`/api/dc/v1/rider/cod/*`)
    - `AdminFinanceController` (`/api/dc/v1/admin/finance/*`)
    - `SellerFinanceController` (`/api/dc/v1/seller/finance/*` — strictly read-only & tenant-isolated)

---

## 3. UI & Testing Plan

- **Operations Admin (`apps/operations-admin`):** 12-screen `Finance & COD` workspace (COD Overview, Rider Cash Collection, Pending Handovers, Cash Verification, Cash Disputes & Shortages, Reconciliation, Financial Ledger, Seller Payables, Settlement Batches, Settlement History, Refund Management, Financial Audit Logs).
- **Seller Web (`apps/seller-web`):** Read-only `Finance & Settlements` portal with sales summary, payable breakdown, deductions/refunds, settlement history, and CSV statement export.
- **Rider Android (`apps/rider-android`):** Extended with 4 COD screens (COD Collection & Exceptions, Rider Cash Summary, Cash Handover Submission, Handover History — clearly distinguishing customer cash from rider income).
- **Testing:** Unit/Mock-Prisma repository tests + comprehensive integration & adversarial security tests covering all 26+ required scenarios (COD math, partial collection, handovers, shortages, rejections, reconciliation, ledger balance/immutability/reversal, seller payables, refunds, maker-checker approval, payment initiation vs confirmation, failed/retried/reversed settlements, cross-rider/cross-seller/RBAC/MFA/concurrent/offline-replay security, and all Phase 1B–5 regressions).
