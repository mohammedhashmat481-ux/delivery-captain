# Phase 6 — Database & Migration Report

**Project:** DeliveryCaptain (`apps/api/prisma/`)  
**Phase:** Phase 6  
**Status:** SCHEMA VALIDATED, CLIENT GENERATED & SQL PARITY VERIFIED (Live PostgreSQL Execution BLOCKED without Docker)

## 1. Schema Evolution (Zero Duplicate Financial Systems)
Extended existing Phase 1B–2 financial models in `apps/api/prisma/schema.prisma` (strictly within `@@schema("deliverycaptain")`):
- **New Enums (2 -> 43 total):**
  - `CodCollectionExceptionType` (`NONE`, `PARTIAL_COLLECTION`, `CASH_NOT_COLLECTED`, `CUSTOMER_PAYMENT_DISPUTE`)
  - `SettlementPaymentMethod` (`MOCK_BANK_TRANSFER`, `MOCK_UPI`, `MANUAL_NEFT_RTGS`)
- **Extended Models (4):**
  - `CodCollection`: `collection_reference` (`@unique`), `exception_type`, `exception_note`, `dispute_escalated`, `dispute_escalation_note`, `version`.
  - `CashHandoverBatch`: `idempotency_key` (`@unique`), `deposit_reference`, `evidence_object_key`, `escalation_status`, `escalation_note`, `version`.
  - `SellerSettlement`: `payment_method`, `approved_at`, `initiated_at`, `confirmed_at`, `confirmed_by_admin_id`, `supporting_doc_ref`, `reversed_at`, `reversal_reason`, `reversal_ledger_transaction_id` (`@unique`), `version`.
  - `RefundRecord`: `is_cod_refund_exception`, `rejection_reason`, `completed_by_admin_id`, `ledger_transaction_id` (`@unique`), `completed_at`, `version`.
- **New Model (Model 58 -> 58 total):**
  - `SellerFinancialAdjustment` (`deliverycaptain.seller_financial_adjustments`) with `idempotency_key @unique`, `ledger_transaction_id @unique`, `amount_minor BIGINT`.

## 2. Forward-Only Migration 6 & Parity Audit
- Migration file: `apps/api/prisma/migrations/20261228050000_phase6_cod_reconciliation_settlements/migration.sql`
- Validation commands executed:
  - `pnpm prisma:validate` -> **PASS**
  - `pnpm prisma:generate` -> **PASS** (Prisma Client v6.4.1)
  - SQL Parity & Schema Isolation Audit -> **`Models=58 Tables=58 Enums=43 Types=43 PublicRefs=0`**
- Repository #21 (`PHASE6_FINANCE_REPOSITORY -> PrismaPhase6FinanceRepository`) registered in `PrismaModule` with zero silent fallback.
- **Live PostgreSQL `prisma migrate deploy` & `pnpm test:pg`:** **BLOCKED / NOT VERIFIED** (Docker unavailable on Windows development host; remote VPS access prohibited).
