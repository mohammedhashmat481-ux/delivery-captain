-- DeliveryCaptain Phase 1B Initial Local Foundation Migration
-- Strictly scoped to `deliverycaptain` schema inside `deliverycaptain_dev`.
-- NEVER run against Bellary Online or any production database.

CREATE SCHEMA IF NOT EXISTS "deliverycaptain";

CREATE TYPE "deliverycaptain"."AccountStatus" AS ENUM ('ACTIVE', 'PENDING_VERIFICATION', 'SUSPENDED', 'DEACTIVATED');
CREATE TYPE "deliverycaptain"."RoleCode" AS ENUM ('SUPER_ADMIN', 'OPERATIONS_ADMIN', 'FINANCE_ADMIN', 'SUPPORT_ADMIN', 'SELLER_OWNER', 'SELLER_STAFF', 'RIDER');
CREATE TYPE "deliverycaptain"."OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');
CREATE TYPE "deliverycaptain"."RiskLimitEnvironment" AS ENUM ('LOCAL_DEV_TEST_ONLY', 'STAGING_APPROVED', 'PRODUCTION_OWNER_APPROVED');
CREATE TYPE "deliverycaptain"."LedgerEntryDirection" AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE "deliverycaptain"."LedgerAccountType" AS ENUM (
  'RIDER_CASH_IN_HAND', 'RIDER_CASH_SHORTAGE_RECEIVABLE', 'RIDER_WALLET',
  'COURIER_COD_RECEIVABLE', 'COD_UNVERIFIED_CLEARING', 'COMPANY_CASH_OR_BANK',
  'PLATFORM_COLLECTION_CLEARING', 'SELLER_PAYABLE', 'PLATFORM_COMMISSION_REV',
  'PLATFORM_DELIVERY_FEE_REV', 'PLATFORM_CARRIER_EXPENSE', 'PLATFORM_DELIVERY_EXPENSE',
  'REFUND_CLEARING', 'PAYOUT_DISBURSEMENT_CLEARING'
);
CREATE TYPE "deliverycaptain"."LocalCodStatus" AS ENUM (
  'COD_AMOUNT_DUE', 'CASH_COLLECTED_BY_RIDER', 'CASH_HANDED_OVER_PENDING_VERIFY',
  'CASH_VERIFIED_BY_OPS', 'SELLER_PAYABLE_ELIGIBLE', 'SELLER_SETTLED',
  'CASH_SHORTAGE_DISPUTE', 'CASH_NOT_HANDED_OVER', 'CASH_HANDOVER_REJECTED',
  'REFUND_PENDING', 'REFUND_COMPLETED'
);
CREATE TYPE "deliverycaptain"."HandoverBatchStatus" AS ENUM ('SUBMITTED', 'VERIFIED', 'REJECTED', 'SHORTAGE_DISPUTED');
CREATE TYPE "deliverycaptain"."CourierCodStatus" AS ENUM (
  'COURIER_COD_EXPECTED', 'COURIER_COD_REPORTED_COLLECTED', 'COURIER_REMITTANCE_PENDING',
  'COURIER_PARTIALLY_REMITTED', 'COURIER_REMITTED', 'COURIER_REMITTANCE_DISPUTED',
  'COURIER_REMITTANCE_RECONCILED'
);
CREATE TYPE "deliverycaptain"."SellerPayableStatus" AS ENUM ('PENDING_VERIFICATION', 'ON_HOLD_RESERVE', 'ELIGIBLE', 'SETTLED', 'REVERSED');
CREATE TYPE "deliverycaptain"."SellerSettlementStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'DISBURSING', 'COMPLETED', 'FAILED', 'REVERSED');

CREATE TABLE "deliverycaptain"."users" (
  "id" VARCHAR(36) NOT NULL,
  "email" VARCHAR(160),
  "phone_e164" VARCHAR(20),
  "full_name" VARCHAR(120) NOT NULL,
  "password_hash" TEXT NOT NULL,
  "status" "deliverycaptain"."AccountStatus" NOT NULL DEFAULT 'ACTIVE',
  "seller_id" VARCHAR(64),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "users_contact_required_chk" CHECK ("email" IS NOT NULL OR "phone_e164" IS NOT NULL)
);
CREATE UNIQUE INDEX "users_email_key" ON "deliverycaptain"."users"("email");
CREATE UNIQUE INDEX "users_phone_e164_key" ON "deliverycaptain"."users"("phone_e164");
CREATE INDEX "users_status_idx" ON "deliverycaptain"."users"("status");
CREATE INDEX "users_seller_id_idx" ON "deliverycaptain"."users"("seller_id");

CREATE TABLE "deliverycaptain"."roles" (
  "id" VARCHAR(36) NOT NULL,
  "code" "deliverycaptain"."RoleCode" NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "description" VARCHAR(255),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "roles_code_key" ON "deliverycaptain"."roles"("code");

CREATE TABLE "deliverycaptain"."permissions" (
  "id" VARCHAR(36) NOT NULL,
  "code" VARCHAR(80) NOT NULL,
  "description" VARCHAR(255),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "permissions_code_key" ON "deliverycaptain"."permissions"("code");

CREATE TABLE "deliverycaptain"."user_roles" (
  "user_id" VARCHAR(36) NOT NULL,
  "role_id" VARCHAR(36) NOT NULL,
  "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id", "role_id"),
  CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "deliverycaptain"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "deliverycaptain"."roles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "user_roles_role_id_idx" ON "deliverycaptain"."user_roles"("role_id");

CREATE TABLE "deliverycaptain"."role_permissions" (
  "role_id" VARCHAR(36) NOT NULL,
  "permission_id" VARCHAR(36) NOT NULL,
  CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id", "permission_id"),
  CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "deliverycaptain"."roles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "deliverycaptain"."permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "role_permissions_permission_id_idx" ON "deliverycaptain"."role_permissions"("permission_id");

CREATE TABLE "deliverycaptain"."auth_sessions" (
  "id" VARCHAR(36) NOT NULL,
  "user_id" VARCHAR(36) NOT NULL,
  "device_id" VARCHAR(128),
  "token_family_id" VARCHAR(36) NOT NULL,
  "refresh_token_hash" VARCHAR(128) NOT NULL,
  "rotated_to_id" VARCHAR(36),
  "revoked_at" TIMESTAMPTZ(6),
  "revoked_reason" VARCHAR(120),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_ip" VARCHAR(64),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "deliverycaptain"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "deliverycaptain"."auth_sessions"("refresh_token_hash");
CREATE INDEX "auth_sessions_user_id_revoked_at_idx" ON "deliverycaptain"."auth_sessions"("user_id", "revoked_at");
CREATE INDEX "auth_sessions_token_family_id_idx" ON "deliverycaptain"."auth_sessions"("token_family_id");
CREATE INDEX "auth_sessions_expires_at_idx" ON "deliverycaptain"."auth_sessions"("expires_at");

CREATE TABLE "deliverycaptain"."admin_mfa" (
  "id" VARCHAR(36) NOT NULL,
  "user_id" VARCHAR(36) NOT NULL,
  "totp_secret_enc" TEXT NOT NULL,
  "is_enabled" BOOLEAN NOT NULL DEFAULT false,
  "recovery_code_hashes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "last_verified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "admin_mfa_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admin_mfa_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "deliverycaptain"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "admin_mfa_user_id_key" ON "deliverycaptain"."admin_mfa"("user_id");

CREATE TABLE "deliverycaptain"."audit_logs" (
  "id" VARCHAR(36) NOT NULL,
  "actor_id" VARCHAR(36),
  "actor_role" VARCHAR(64),
  "action" VARCHAR(100) NOT NULL,
  "resource_type" VARCHAR(80) NOT NULL,
  "resource_id" VARCHAR(128) NOT NULL,
  "request_id" VARCHAR(64),
  "ip_address" VARCHAR(64),
  "before_json" JSONB,
  "after_json" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "deliverycaptain"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "audit_logs_resource_type_resource_id_idx" ON "deliverycaptain"."audit_logs"("resource_type", "resource_id");
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "deliverycaptain"."audit_logs"("actor_id", "created_at" DESC);
CREATE INDEX "audit_logs_created_at_idx" ON "deliverycaptain"."audit_logs"("created_at" DESC);

CREATE TABLE "deliverycaptain"."idempotency_records" (
  "key" VARCHAR(128) NOT NULL,
  "actor_id" VARCHAR(64) NOT NULL,
  "endpoint" VARCHAR(160) NOT NULL,
  "request_hash" VARCHAR(64) NOT NULL,
  "status_code" INTEGER NOT NULL,
  "response_json" JSONB NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "idempotency_records_expires_at_idx" ON "deliverycaptain"."idempotency_records"("expires_at");

CREATE TABLE "deliverycaptain"."outbox_events" (
  "id" VARCHAR(36) NOT NULL,
  "aggregate_type" VARCHAR(80) NOT NULL,
  "aggregate_id" VARCHAR(128) NOT NULL,
  "event_type" VARCHAR(100) NOT NULL,
  "payload_json" JSONB NOT NULL,
  "status" "deliverycaptain"."OutboxStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "published_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "outbox_events_status_created_at_idx" ON "deliverycaptain"."outbox_events"("status", "created_at");
CREATE INDEX "outbox_events_aggregate_type_aggregate_id_idx" ON "deliverycaptain"."outbox_events"("aggregate_type", "aggregate_id");

CREATE TABLE "deliverycaptain"."risk_limit_configs" (
  "key" VARCHAR(80) NOT NULL,
  "value_minor_or_int" BIGINT NOT NULL,
  "unit" VARCHAR(32) NOT NULL,
  "description" VARCHAR(255) NOT NULL,
  "environment" "deliverycaptain"."RiskLimitEnvironment" NOT NULL DEFAULT 'LOCAL_DEV_TEST_ONLY',
  "approved_for_production" BOOLEAN NOT NULL DEFAULT false,
  "updated_by_admin_id" VARCHAR(36),
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "risk_limit_configs_pkey" PRIMARY KEY ("key"),
  CONSTRAINT "risk_limit_non_negative_chk" CHECK ("value_minor_or_int" >= 0)
);

CREATE TABLE "deliverycaptain"."ledger_accounts" (
  "id" VARCHAR(36) NOT NULL,
  "code" VARCHAR(120) NOT NULL,
  "account_type" "deliverycaptain"."LedgerAccountType" NOT NULL,
  "owner_id" VARCHAR(64),
  "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
  "cached_balance_minor" BIGINT NOT NULL DEFAULT 0,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ledger_accounts_code_key" ON "deliverycaptain"."ledger_accounts"("code");
CREATE INDEX "ledger_accounts_account_type_owner_id_idx" ON "deliverycaptain"."ledger_accounts"("account_type", "owner_id");

CREATE TABLE "deliverycaptain"."ledger_transactions" (
  "id" VARCHAR(36) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "tx_type" VARCHAR(64) NOT NULL,
  "reference_type" VARCHAR(64) NOT NULL,
  "reference_id" VARCHAR(128) NOT NULL,
  "description" VARCHAR(300) NOT NULL,
  "reverses_transaction_id" VARCHAR(36),
  "created_by_actor_id" VARCHAR(36),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_transactions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ledger_transactions_idempotency_key_key" ON "deliverycaptain"."ledger_transactions"("idempotency_key");
CREATE UNIQUE INDEX "ledger_transactions_reverses_transaction_id_key" ON "deliverycaptain"."ledger_transactions"("reverses_transaction_id");
CREATE INDEX "ledger_transactions_reference_type_reference_id_idx" ON "deliverycaptain"."ledger_transactions"("reference_type", "reference_id");
CREATE INDEX "ledger_transactions_created_at_idx" ON "deliverycaptain"."ledger_transactions"("created_at" DESC);

CREATE TABLE "deliverycaptain"."ledger_entries" (
  "id" VARCHAR(36) NOT NULL,
  "transaction_id" VARCHAR(36) NOT NULL,
  "account_id" VARCHAR(36) NOT NULL,
  "direction" "deliverycaptain"."LedgerEntryDirection" NOT NULL,
  "amount_minor" BIGINT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ledger_entries_positive_amount_chk" CHECK ("amount_minor" > 0),
  CONSTRAINT "ledger_entries_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "deliverycaptain"."ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "deliverycaptain"."ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "ledger_entries_account_id_created_at_idx" ON "deliverycaptain"."ledger_entries"("account_id", "created_at" DESC);
CREATE INDEX "ledger_entries_transaction_id_idx" ON "deliverycaptain"."ledger_entries"("transaction_id");

CREATE TABLE "deliverycaptain"."cash_handover_batches" (
  "id" VARCHAR(36) NOT NULL,
  "batch_code" VARCHAR(64) NOT NULL,
  "rider_id" VARCHAR(64) NOT NULL,
  "declared_total_minor" BIGINT NOT NULL,
  "verified_total_minor" BIGINT,
  "shortage_total_minor" BIGINT NOT NULL DEFAULT 0,
  "status" "deliverycaptain"."HandoverBatchStatus" NOT NULL DEFAULT 'SUBMITTED',
  "deposit_reference" VARCHAR(128),
  "rejection_reason" VARCHAR(255),
  "verified_by_admin_id" VARCHAR(36),
  "verified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_handover_batches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cash_handover_non_negative_chk" CHECK ("declared_total_minor" >= 0 AND "shortage_total_minor" >= 0)
);
CREATE UNIQUE INDEX "cash_handover_batches_batch_code_key" ON "deliverycaptain"."cash_handover_batches"("batch_code");
CREATE INDEX "cash_handover_batches_rider_id_status_idx" ON "deliverycaptain"."cash_handover_batches"("rider_id", "status");

CREATE TABLE "deliverycaptain"."cod_collections" (
  "id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "fulfilment_group_id" VARCHAR(64) NOT NULL,
  "delivery_job_id" VARCHAR(64) NOT NULL,
  "rider_id" VARCHAR(64) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "expected_amount_minor" BIGINT NOT NULL,
  "collected_amount_minor" BIGINT NOT NULL DEFAULT 0,
  "verified_amount_minor" BIGINT NOT NULL DEFAULT 0,
  "shortage_amount_minor" BIGINT NOT NULL DEFAULT 0,
  "status" "deliverycaptain"."LocalCodStatus" NOT NULL DEFAULT 'COD_AMOUNT_DUE',
  "handover_batch_id" VARCHAR(36),
  "collected_at" TIMESTAMPTZ(6),
  "verified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "cod_collections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cod_collections_non_negative_chk" CHECK ("expected_amount_minor" >= 0 AND "collected_amount_minor" >= 0 AND "verified_amount_minor" >= 0 AND "shortage_amount_minor" >= 0),
  CONSTRAINT "cod_collections_handover_batch_id_fkey" FOREIGN KEY ("handover_batch_id") REFERENCES "deliverycaptain"."cash_handover_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "cod_collections_delivery_job_id_key" ON "deliverycaptain"."cod_collections"("delivery_job_id");
CREATE UNIQUE INDEX "cod_collections_idempotency_key_key" ON "deliverycaptain"."cod_collections"("idempotency_key");
CREATE INDEX "cod_collections_rider_id_status_idx" ON "deliverycaptain"."cod_collections"("rider_id", "status");
CREATE INDEX "cod_collections_order_group_id_idx" ON "deliverycaptain"."cod_collections"("order_group_id");

CREATE TABLE "deliverycaptain"."courier_cod_accounts" (
  "id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "carrier_shipment_id" VARCHAR(64) NOT NULL,
  "carrier_code" VARCHAR(64) NOT NULL,
  "awb_number" VARCHAR(100) NOT NULL,
  "expected_cod_minor" BIGINT NOT NULL,
  "reported_collected_minor" BIGINT NOT NULL DEFAULT 0,
  "total_remitted_gross_minor" BIGINT NOT NULL DEFAULT 0,
  "total_deductions_minor" BIGINT NOT NULL DEFAULT 0,
  "total_bank_credit_minor" BIGINT NOT NULL DEFAULT 0,
  "outstanding_minor" BIGINT NOT NULL,
  "status" "deliverycaptain"."CourierCodStatus" NOT NULL DEFAULT 'COURIER_COD_EXPECTED',
  "expected_remittance_due_at" TIMESTAMPTZ(6),
  "reconciled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "courier_cod_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "courier_cod_accounts_non_negative_chk" CHECK ("expected_cod_minor" >= 0 AND "outstanding_minor" >= 0)
);
CREATE UNIQUE INDEX "courier_cod_accounts_carrier_shipment_id_key" ON "deliverycaptain"."courier_cod_accounts"("carrier_shipment_id");
CREATE UNIQUE INDEX "courier_cod_accounts_awb_number_key" ON "deliverycaptain"."courier_cod_accounts"("awb_number");
CREATE INDEX "courier_cod_accounts_carrier_code_status_idx" ON "deliverycaptain"."courier_cod_accounts"("carrier_code", "status");
CREATE INDEX "courier_cod_accounts_order_group_id_idx" ON "deliverycaptain"."courier_cod_accounts"("order_group_id");

CREATE TABLE "deliverycaptain"."courier_remittance_transactions" (
  "id" VARCHAR(36) NOT NULL,
  "courier_cod_account_id" VARCHAR(36) NOT NULL,
  "carrier_shipment_id" VARCHAR(64) NOT NULL,
  "provider_remittance_ref" VARCHAR(128) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "bank_utr" VARCHAR(128),
  "remitted_gross_minor" BIGINT NOT NULL,
  "deductions_minor" BIGINT NOT NULL DEFAULT 0,
  "bank_credit_minor" BIGINT NOT NULL,
  "is_reversal" BOOLEAN NOT NULL DEFAULT false,
  "dispute_note" VARCHAR(255),
  "reconciled_by_admin_id" VARCHAR(36),
  "reconciled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "courier_remittance_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "courier_remittance_tx_positive_chk" CHECK ("remitted_gross_minor" > 0 AND "deductions_minor" >= 0),
  CONSTRAINT "courier_remittance_transactions_account_fkey" FOREIGN KEY ("courier_cod_account_id") REFERENCES "deliverycaptain"."courier_cod_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- Note: NO unique constraint on carrier_shipment_id so multiple partial remittances per shipment work cleanly.
CREATE UNIQUE INDEX "courier_remittance_transactions_provider_remittance_ref_key" ON "deliverycaptain"."courier_remittance_transactions"("provider_remittance_ref");
CREATE UNIQUE INDEX "courier_remittance_transactions_idempotency_key_key" ON "deliverycaptain"."courier_remittance_transactions"("idempotency_key");
CREATE INDEX "courier_remittance_transactions_account_created_idx" ON "deliverycaptain"."courier_remittance_transactions"("courier_cod_account_id", "created_at");
CREATE INDEX "courier_remittance_transactions_shipment_idx" ON "deliverycaptain"."courier_remittance_transactions"("carrier_shipment_id");

CREATE TABLE "deliverycaptain"."seller_settlements" (
  "id" VARCHAR(36) NOT NULL,
  "batch_code" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "total_net_minor" BIGINT NOT NULL,
  "status" "deliverycaptain"."SellerSettlementStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "created_by_admin_id" VARCHAR(36) NOT NULL,
  "approved_by_admin_id" VARCHAR(36),
  "approved_at" TIMESTAMPTZ(6),
  "payout_provider_ref" VARCHAR(128),
  "ledger_transaction_id" VARCHAR(36),
  "failure_reason" VARCHAR(255),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "seller_settlements_pkey" PRIMARY KEY ("id"),
  -- Maker-Checker enforced directly at PostgreSQL database level
  CONSTRAINT "seller_settlements_maker_checker_chk" CHECK ("approved_by_admin_id" IS NULL OR "approved_by_admin_id" <> "created_by_admin_id"),
  CONSTRAINT "seller_settlements_positive_total_chk" CHECK ("total_net_minor" > 0)
);
CREATE UNIQUE INDEX "seller_settlements_batch_code_key" ON "deliverycaptain"."seller_settlements"("batch_code");
CREATE UNIQUE INDEX "seller_settlements_idempotency_key_key" ON "deliverycaptain"."seller_settlements"("idempotency_key");
CREATE UNIQUE INDEX "seller_settlements_payout_provider_ref_key" ON "deliverycaptain"."seller_settlements"("payout_provider_ref");
CREATE UNIQUE INDEX "seller_settlements_ledger_transaction_id_key" ON "deliverycaptain"."seller_settlements"("ledger_transaction_id");
CREATE INDEX "seller_settlements_seller_id_status_idx" ON "deliverycaptain"."seller_settlements"("seller_id", "status");

CREATE TABLE "deliverycaptain"."seller_payables" (
  "id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "gross_amount_minor" BIGINT NOT NULL,
  "commission_minor" BIGINT NOT NULL DEFAULT 0,
  "deductions_minor" BIGINT NOT NULL DEFAULT 0,
  "net_payable_minor" BIGINT NOT NULL,
  "status" "deliverycaptain"."SellerPayableStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
  "settlement_id" VARCHAR(36),
  "eligible_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "seller_payables_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_payables_settlement_id_fkey" FOREIGN KEY ("settlement_id") REFERENCES "deliverycaptain"."seller_settlements"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "seller_payables_seller_order_id_key" ON "deliverycaptain"."seller_payables"("seller_order_id");
CREATE INDEX "seller_payables_seller_id_status_idx" ON "deliverycaptain"."seller_payables"("seller_id", "status");
CREATE INDEX "seller_payables_settlement_id_idx" ON "deliverycaptain"."seller_payables"("settlement_id");
