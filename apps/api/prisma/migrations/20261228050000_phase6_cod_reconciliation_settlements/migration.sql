-- DeliveryCaptain Phase 6 Forward-Only Migration:
-- COD Collection Exceptions, Cash Handover Reconciliation, Multi-Step Settlements, Refunds & Seller Financial Adjustments
-- Strictly isolated to the `deliverycaptain` schema (zero Bellary Online `public` schema references).

-- 1. New Phase 6 Enums (Enums 42–43)
CREATE TYPE "deliverycaptain"."CodCollectionExceptionType" AS ENUM (
  'NONE',
  'PARTIAL_COLLECTION',
  'CASH_NOT_COLLECTED',
  'CUSTOMER_PAYMENT_DISPUTE'
);

CREATE TYPE "deliverycaptain"."SettlementPaymentMethod" AS ENUM (
  'MOCK_BANK_TRANSFER',
  'MOCK_UPI',
  'MANUAL_NEFT_RTGS'
);

-- 2. Additive Extensions on Existing Financial Tables (Zero Destructive Drops)
ALTER TABLE "deliverycaptain"."cod_collections"
  ADD COLUMN IF NOT EXISTS "collection_reference" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "exception_type" "deliverycaptain"."CodCollectionExceptionType" NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS "exception_note" VARCHAR(400),
  ADD COLUMN IF NOT EXISTS "dispute_escalated" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "dispute_escalation_note" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS "cod_collections_collection_reference_key"
  ON "deliverycaptain"."cod_collections"("collection_reference")
  WHERE "collection_reference" IS NOT NULL;

ALTER TABLE "deliverycaptain"."cash_handover_batches"
  ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "evidence_object_key" VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "escalation_status" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "escalation_note" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS "cash_handover_batches_idempotency_key_key"
  ON "deliverycaptain"."cash_handover_batches"("idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

ALTER TABLE "deliverycaptain"."seller_settlements"
  ADD COLUMN IF NOT EXISTS "payment_method" "deliverycaptain"."SettlementPaymentMethod" NOT NULL DEFAULT 'MOCK_BANK_TRANSFER',
  ADD COLUMN IF NOT EXISTS "initiated_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "confirmed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "confirmed_by_admin_id" VARCHAR(36),
  ADD COLUMN IF NOT EXISTS "supporting_doc_ref" VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "reversal_reason" VARCHAR(400),
  ADD COLUMN IF NOT EXISTS "reversal_ledger_transaction_id" VARCHAR(36),
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS "seller_settlements_reversal_ledger_transaction_id_key"
  ON "deliverycaptain"."seller_settlements"("reversal_ledger_transaction_id")
  WHERE "reversal_ledger_transaction_id" IS NOT NULL;

ALTER TABLE "deliverycaptain"."refund_records"
  ADD COLUMN IF NOT EXISTS "is_cod_refund_exception" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "provider_refund_ref" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "rejection_reason" VARCHAR(400),
  ADD COLUMN IF NOT EXISTS "completed_by_admin_id" VARCHAR(36),
  ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

-- 3. Model 58: seller_financial_adjustments (append-only auditable adjustments)
CREATE TABLE "deliverycaptain"."seller_financial_adjustments" (
  "id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "adjustment_type" VARCHAR(24) NOT NULL,
  "amount_minor" BIGINT NOT NULL,
  "reason" VARCHAR(400) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "ledger_transaction_id" VARCHAR(36),
  "approved_by_admin_id" VARCHAR(36) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "seller_financial_adjustments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_financial_adjustments_idempotency_key_key" UNIQUE ("idempotency_key"),
  CONSTRAINT "seller_financial_adjustments_ledger_transaction_id_key" UNIQUE ("ledger_transaction_id"),
  CONSTRAINT "seller_financial_adjustments_amount_positive_chk" CHECK ("amount_minor" > 0)
);

CREATE INDEX "seller_financial_adjustments_seller_id_created_at_idx"
  ON "deliverycaptain"."seller_financial_adjustments"("seller_id", "created_at" DESC);
CREATE INDEX "seller_financial_adjustments_seller_order_id_idx"
  ON "deliverycaptain"."seller_financial_adjustments"("seller_order_id");
