-- ============================================================================
-- DeliveryCaptain Phase 9 Migration: Granular Admin Roles & Support/Dispute Cases
--
-- Strictly isolated inside PostgreSQL schema "deliverycaptain".
-- ZERO references or modifications to Bellary Online's "public" schema.
-- ============================================================================

ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'SELLER_APPROVAL_ADMIN';
ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'DISPATCH_ADMIN';
ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'COMPLIANCE_AUDIT_VIEWER';

CREATE TYPE "deliverycaptain"."SupportCaseCategory" AS ENUM (
  'CUSTOMER_COMPLAINT',
  'ORDER_ISSUE',
  'DELIVERY_COMPLAINT',
  'SELLER_COMPLAINT',
  'RIDER_COMPLAINT',
  'COURIER_SHIPMENT_ISSUE',
  'COD_DISPUTE',
  'REFUND_DISPUTE'
);

CREATE TYPE "deliverycaptain"."SupportCaseStatus" AS ENUM (
  'OPEN',
  'IN_PROGRESS',
  'ESCALATED',
  'RESOLVED',
  'CLOSED'
);

CREATE TYPE "deliverycaptain"."SupportCasePriority" AS ENUM (
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT'
);

CREATE TABLE "deliverycaptain"."support_cases" (
  "id" VARCHAR(36) NOT NULL,
  "case_code" VARCHAR(32) NOT NULL,
  "category" "deliverycaptain"."SupportCaseCategory" NOT NULL,
  "priority" "deliverycaptain"."SupportCasePriority" NOT NULL DEFAULT 'MEDIUM',
  "status" "deliverycaptain"."SupportCaseStatus" NOT NULL DEFAULT 'OPEN',
  "subject" VARCHAR(180) NOT NULL,
  "description" VARCHAR(2000) NOT NULL,
  "customer_user_id" VARCHAR(36),
  "seller_id" VARCHAR(64),
  "rider_profile_id" VARCHAR(64),
  "order_group_id" VARCHAR(64),
  "seller_order_id" VARCHAR(64),
  "carrier_shipment_id" VARCHAR(64),
  "assigned_admin_id" VARCHAR(36),
  "created_by_admin_id" VARCHAR(36) NOT NULL,
  "resolution_summary" VARCHAR(1000),
  "resolved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "support_cases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "support_cases_case_code_key"
  ON "deliverycaptain"."support_cases"("case_code");

CREATE INDEX "support_cases_status_priority_created_at_idx"
  ON "deliverycaptain"."support_cases"("status", "priority", "created_at" DESC);

CREATE INDEX "support_cases_customer_user_id_idx"
  ON "deliverycaptain"."support_cases"("customer_user_id");

CREATE INDEX "support_cases_order_group_id_idx"
  ON "deliverycaptain"."support_cases"("order_group_id");

CREATE TABLE "deliverycaptain"."support_case_notes" (
  "id" VARCHAR(36) NOT NULL,
  "support_case_id" VARCHAR(36) NOT NULL,
  "author_admin_id" VARCHAR(36) NOT NULL,
  "author_role" VARCHAR(64) NOT NULL,
  "note" VARCHAR(1500) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "support_case_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_case_notes_support_case_id_fkey"
    FOREIGN KEY ("support_case_id")
    REFERENCES "deliverycaptain"."support_cases"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "support_case_notes_support_case_id_created_at_idx"
  ON "deliverycaptain"."support_case_notes"("support_case_id", "created_at");
