-- DeliveryCaptain Phase 2 Forward-Only Core Domain Persistence Migration
-- Strictly scoped to `deliverycaptain` schema inside `deliverycaptain_dev`.
-- Preserves PostGIS spatial capabilities, BIGINT paise money precision,
-- Maker-Checker database CHECK constraints, and Bellary Online `public` isolation.
-- NEVER run against Bellary Online or any production database.

CREATE SCHEMA IF NOT EXISTS "deliverycaptain";

-- Ensure PostGIS extension is enabled (idempotent; requires superuser or pre-installed extension)
-- Note: On managed PostgreSQL or least-privilege roles, PostGIS is enabled during DB bootstrap
-- (`infrastructure/postgres/01-init-deliverycaptain.sh`).

-- ==============================================================================
-- 1. New Core Domain Enums (all inside `deliverycaptain`)
-- ==============================================================================

CREATE TYPE "deliverycaptain"."BusinessCategory" AS ENUM (
  'FOOD', 'GROCERY', 'VEGETABLES_FRUITS', 'MILK_ESSENTIALS',
  'FASHION', 'ELECTRONICS', 'GENERAL_RETAIL', 'EXTERNAL_ECOMMERCE'
);

CREATE TYPE "deliverycaptain"."VerificationStatus" AS ENUM (
  'PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'
);

CREATE TYPE "deliverycaptain"."RiderVehicleType" AS ENUM (
  'BICYCLE', 'ELECTRIC_SCOOTER', 'MOTORCYCLE', 'THREE_WHEELER', 'MINI_VAN'
);

CREATE TYPE "deliverycaptain"."RiderDutyStatus" AS ENUM (
  'OFFLINE', 'ONLINE_AVAILABLE', 'ON_DELIVERY', 'SUSPENDED'
);

CREATE TYPE "deliverycaptain"."FulfilmentMode" AS ENUM (
  'INSTANT_DELIVERY', 'LOCAL_STORE_DELIVERY', 'HUB_CONSOLIDATED_SHIPMENT', 'THIRD_PARTY_SHIPPING'
);

CREATE TYPE "deliverycaptain"."OrderSourceChannel" AS ENUM (
  'BELLARY_ONLINE', 'WOOCOMMERCE', 'DIRECT_API', 'EXTERNAL_OMS'
);

CREATE TYPE "deliverycaptain"."PaymentMethodType" AS ENUM (
  'COD', 'ONLINE', 'MIXED'
);

CREATE TYPE "deliverycaptain"."OrderGroupStatus" AS ENUM (
  'CREATED', 'PAYMENT_PENDING', 'CONFIRMED', 'IN_PROGRESS',
  'PARTIALLY_DELIVERED', 'DELIVERED', 'PARTIALLY_CANCELLED', 'CANCELLED', 'FAILED'
);

CREATE TYPE "deliverycaptain"."SellerOrderStatus" AS ENUM (
  'PENDING_ACCEPTANCE', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP',
  'DISPATCHED', 'DELIVERED', 'CANCELLED', 'REJECTED', 'RETURNED'
);

CREATE TYPE "deliverycaptain"."FulfilmentGroupStatus" AS ENUM (
  'PLANNED', 'AWAITING_PREPARATION', 'READY_FOR_DISPATCH', 'IN_TRANSIT',
  'DELIVERED', 'FAILED', 'CANCELLED', 'RTO_INITIATED'
);

CREATE TYPE "deliverycaptain"."DeliveryJobType" AS ENUM (
  'INSTANT_FOOD', 'LOCAL_STORE', 'FIRST_MILE_HUB_COLLECTION',
  'HUB_LAST_MILE', 'REVERSE_RETURN_PICKUP', 'RTO_RETURN_HANDOVER'
);

CREATE TYPE "deliverycaptain"."DeliveryJobStatus" AS ENUM (
  'PENDING_ASSIGNMENT', 'OFFERED', 'ASSIGNED', 'ARRIVED_AT_PICKUP',
  'PICKED_UP', 'ARRIVED_AT_DROP', 'DELIVERED', 'FAILED', 'CANCELLED', 'RTO_COMPLETED'
);

CREATE TYPE "deliverycaptain"."CarrierShipmentStatus" AS ENUM (
  'CREATED', 'LABEL_GENERATED', 'MANIFESTED', 'PICKED_UP', 'IN_TRANSIT',
  'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED_ATTEMPT', 'RTO_IN_TRANSIT',
  'RTO_DELIVERED', 'CANCELLED'
);

CREATE TYPE "deliverycaptain"."PaymentRecordStatus" AS ENUM (
  'INITIATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED',
  'PARTIALLY_REFUNDED', 'REFUNDED', 'CANCELLED'
);

CREATE TYPE "deliverycaptain"."RefundRecordStatus" AS ENUM (
  'REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING',
  'COMPLETED', 'FAILED', 'REJECTED'
);

-- ==============================================================================
-- 2. Align Phase 1B Tables with Audited Domain Service Requirements
-- ==============================================================================

ALTER TABLE "deliverycaptain"."auth_sessions"
  ADD COLUMN "mfa_verified" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "deliverycaptain"."cod_collections"
  ALTER COLUMN "idempotency_key" DROP NOT NULL,
  ADD COLUMN "delivery_fee_minor" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "allocations_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN "cancelled" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "cod_collections_delivery_fee_non_negative_chk" CHECK ("delivery_fee_minor" >= 0);

ALTER TABLE "deliverycaptain"."courier_cod_accounts"
  ADD COLUMN "seller_id" VARCHAR(64) NOT NULL DEFAULT 'unassigned',
  ADD COLUMN "shipping_fee_minor" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "commission_minor" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "processed_webhook_event_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD CONSTRAINT "courier_cod_accounts_fees_non_negative_chk" CHECK ("shipping_fee_minor" >= 0 AND "commission_minor" >= 0);

ALTER TABLE "deliverycaptain"."courier_cod_accounts"
  ALTER COLUMN "seller_id" DROP DEFAULT;

CREATE INDEX "courier_cod_accounts_seller_id_idx"
  ON "deliverycaptain"."courier_cod_accounts"("seller_id");

ALTER TABLE "deliverycaptain"."seller_payables"
  ADD COLUMN "refunds_deducted_minor" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "reserve_cleared" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "seller_payables_non_negative_chk"
    CHECK ("gross_amount_minor" >= 0 AND "commission_minor" >= 0 AND "deductions_minor" >= 0 AND "refunds_deducted_minor" >= 0 AND "net_payable_minor" >= 0);

-- ==============================================================================
-- 3. Seller Tenants, Multi-Branch Locations (PostGIS) & Rider Profiles (PostGIS)
-- ==============================================================================

CREATE TABLE "deliverycaptain"."seller_tenants" (
  "id" VARCHAR(64) NOT NULL,
  "code" VARCHAR(64) NOT NULL,
  "legal_name" VARCHAR(160) NOT NULL,
  "display_name" VARCHAR(160) NOT NULL,
  "business_category" "deliverycaptain"."BusinessCategory" NOT NULL,
  "verification_status" "deliverycaptain"."VerificationStatus" NOT NULL DEFAULT 'PENDING',
  "commission_bps" INTEGER NOT NULL DEFAULT 1000,
  "support_phone_e164" VARCHAR(20),
  "gstin_number" VARCHAR(20),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "seller_tenants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_tenants_commission_bps_chk" CHECK ("commission_bps" >= 0 AND "commission_bps" <= 10000)
);
CREATE UNIQUE INDEX "seller_tenants_code_key" ON "deliverycaptain"."seller_tenants"("code");
CREATE INDEX "seller_tenants_business_category_verification_status_idx" ON "deliverycaptain"."seller_tenants"("business_category", "verification_status");
CREATE INDEX "seller_tenants_is_active_idx" ON "deliverycaptain"."seller_tenants"("is_active");

ALTER TABLE "deliverycaptain"."users"
  ADD CONSTRAINT "users_seller_id_fkey"
  FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "deliverycaptain"."seller_branches" (
  "id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "branch_code" VARCHAR(64) NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "address_line_1" VARCHAR(255) NOT NULL,
  "city" VARCHAR(80) NOT NULL,
  "state_code" VARCHAR(16) NOT NULL DEFAULT 'KA',
  "pincode" VARCHAR(12) NOT NULL,
  "latitude" DECIMAL(9,6) NOT NULL,
  "longitude" DECIMAL(9,6) NOT NULL,
  "location" geometry(Point, 4326),
  "is_open" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "seller_branches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_branches_coords_chk" CHECK ("latitude" >= -90 AND "latitude" <= 90 AND "longitude" >= -180 AND "longitude" <= 180),
  CONSTRAINT "seller_branches_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "seller_branches_seller_id_branch_code_key" ON "deliverycaptain"."seller_branches"("seller_id", "branch_code");
CREATE INDEX "seller_branches_seller_id_is_active_idx" ON "deliverycaptain"."seller_branches"("seller_id", "is_active");
CREATE INDEX "seller_branches_city_pincode_idx" ON "deliverycaptain"."seller_branches"("city", "pincode");
CREATE INDEX "seller_branches_location_gist_idx" ON "deliverycaptain"."seller_branches" USING GIST ("location");

CREATE TABLE "deliverycaptain"."rider_profiles" (
  "id" VARCHAR(36) NOT NULL,
  "user_id" VARCHAR(36) NOT NULL,
  "rider_code" VARCHAR(64) NOT NULL,
  "vehicle_type" "deliverycaptain"."RiderVehicleType" NOT NULL,
  "vehicle_registration" VARCHAR(32),
  "verification_status" "deliverycaptain"."VerificationStatus" NOT NULL DEFAULT 'PENDING',
  "duty_status" "deliverycaptain"."RiderDutyStatus" NOT NULL DEFAULT 'OFFLINE',
  "service_city" VARCHAR(80) NOT NULL,
  "last_latitude" DECIMAL(9,6),
  "last_longitude" DECIMAL(9,6),
  "last_location" geometry(Point, 4326),
  "last_location_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "rider_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rider_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "deliverycaptain"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "rider_profiles_user_id_key" ON "deliverycaptain"."rider_profiles"("user_id");
CREATE UNIQUE INDEX "rider_profiles_rider_code_key" ON "deliverycaptain"."rider_profiles"("rider_code");
CREATE INDEX "rider_profiles_service_city_duty_status_verification_status_idx" ON "deliverycaptain"."rider_profiles"("service_city", "duty_status", "verification_status");
CREATE INDEX "rider_profiles_last_location_gist_idx" ON "deliverycaptain"."rider_profiles" USING GIST ("last_location");

-- ==============================================================================
-- 4. Multi-Seller Orders, Fulfilment Groups, Delivery Jobs & Carrier Shipments
-- ==============================================================================

CREATE TABLE "deliverycaptain"."customer_order_groups" (
  "id" VARCHAR(64) NOT NULL,
  "order_group_code" VARCHAR(64) NOT NULL,
  "external_source" "deliverycaptain"."OrderSourceChannel" NOT NULL DEFAULT 'DIRECT_API',
  "external_order_ref" VARCHAR(128),
  "customer_ref_id" VARCHAR(64) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
  "items_subtotal_minor" BIGINT NOT NULL,
  "delivery_fee_total_minor" BIGINT NOT NULL DEFAULT 0,
  "tax_total_minor" BIGINT NOT NULL DEFAULT 0,
  "grand_total_minor" BIGINT NOT NULL,
  "payment_method" "deliverycaptain"."PaymentMethodType" NOT NULL,
  "status" "deliverycaptain"."OrderGroupStatus" NOT NULL DEFAULT 'CREATED',
  "delivery_city" VARCHAR(80) NOT NULL,
  "delivery_pincode" VARCHAR(12) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "customer_order_groups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_order_groups_money_chk" CHECK (
    "items_subtotal_minor" > 0
    AND "delivery_fee_total_minor" >= 0
    AND "tax_total_minor" >= 0
    AND "grand_total_minor" = ("items_subtotal_minor" + "delivery_fee_total_minor" + "tax_total_minor")
  )
);
CREATE UNIQUE INDEX "customer_order_groups_order_group_code_key" ON "deliverycaptain"."customer_order_groups"("order_group_code");
CREATE UNIQUE INDEX "customer_order_groups_idempotency_key_key" ON "deliverycaptain"."customer_order_groups"("idempotency_key");
CREATE UNIQUE INDEX "customer_order_groups_external_source_external_order_ref_key" ON "deliverycaptain"."customer_order_groups"("external_source", "external_order_ref");
CREATE INDEX "customer_order_groups_customer_ref_id_created_at_idx" ON "deliverycaptain"."customer_order_groups"("customer_ref_id", "created_at" DESC);
CREATE INDEX "customer_order_groups_status_created_at_idx" ON "deliverycaptain"."customer_order_groups"("status", "created_at" DESC);

CREATE TABLE "deliverycaptain"."seller_orders" (
  "id" VARCHAR(64) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "seller_branch_id" VARCHAR(36),
  "seller_order_code" VARCHAR(64) NOT NULL,
  "business_category" "deliverycaptain"."BusinessCategory" NOT NULL,
  "item_subtotal_minor" BIGINT NOT NULL,
  "commission_minor" BIGINT NOT NULL DEFAULT 0,
  "tax_minor" BIGINT NOT NULL DEFAULT 0,
  "seller_net_expected_minor" BIGINT NOT NULL,
  "status" "deliverycaptain"."SellerOrderStatus" NOT NULL DEFAULT 'PENDING_ACCEPTANCE',
  "cancelled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "seller_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_orders_money_chk" CHECK (
    "item_subtotal_minor" > 0
    AND "commission_minor" >= 0
    AND "tax_minor" >= 0
    AND "seller_net_expected_minor" >= 0
    AND "commission_minor" <= "item_subtotal_minor"
  ),
  CONSTRAINT "seller_orders_order_group_id_fkey" FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "seller_orders_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "seller_orders_seller_branch_id_fkey" FOREIGN KEY ("seller_branch_id") REFERENCES "deliverycaptain"."seller_branches"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "seller_orders_seller_order_code_key" ON "deliverycaptain"."seller_orders"("seller_order_code");
CREATE INDEX "seller_orders_seller_id_status_created_at_idx" ON "deliverycaptain"."seller_orders"("seller_id", "status", "created_at" DESC);
CREATE INDEX "seller_orders_order_group_id_idx" ON "deliverycaptain"."seller_orders"("order_group_id");

CREATE TABLE "deliverycaptain"."fulfilment_groups" (
  "id" VARCHAR(64) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64),
  "seller_id" VARCHAR(64) NOT NULL,
  "fulfilment_mode" "deliverycaptain"."FulfilmentMode" NOT NULL,
  "delivery_fee_minor" BIGINT NOT NULL DEFAULT 0,
  "cod_expected_minor" BIGINT NOT NULL DEFAULT 0,
  "status" "deliverycaptain"."FulfilmentGroupStatus" NOT NULL DEFAULT 'PLANNED',
  "promised_eta_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "fulfilment_groups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fulfilment_groups_money_chk" CHECK ("delivery_fee_minor" >= 0 AND "cod_expected_minor" >= 0),
  CONSTRAINT "fulfilment_groups_order_group_id_fkey" FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "fulfilment_groups_seller_order_id_fkey" FOREIGN KEY ("seller_order_id") REFERENCES "deliverycaptain"."seller_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "fulfilment_groups_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "fulfilment_groups_order_group_id_fulfilment_mode_idx" ON "deliverycaptain"."fulfilment_groups"("order_group_id", "fulfilment_mode");
CREATE INDEX "fulfilment_groups_seller_id_status_idx" ON "deliverycaptain"."fulfilment_groups"("seller_id", "status");

CREATE TABLE "deliverycaptain"."delivery_jobs" (
  "id" VARCHAR(64) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "fulfilment_group_id" VARCHAR(64) NOT NULL,
  "job_type" "deliverycaptain"."DeliveryJobType" NOT NULL,
  "rider_profile_id" VARCHAR(36),
  "status" "deliverycaptain"."DeliveryJobStatus" NOT NULL DEFAULT 'PENDING_ASSIGNMENT',
  "cod_amount_due_minor" BIGINT NOT NULL DEFAULT 0,
  "delivery_otp_hash" VARCHAR(128),
  "pickup_latitude" DECIMAL(9,6),
  "pickup_longitude" DECIMAL(9,6),
  "drop_latitude" DECIMAL(9,6),
  "drop_longitude" DECIMAL(9,6),
  "assigned_at" TIMESTAMPTZ(6),
  "picked_up_at" TIMESTAMPTZ(6),
  "delivered_at" TIMESTAMPTZ(6),
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "delivery_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_jobs_cod_non_negative_chk" CHECK ("cod_amount_due_minor" >= 0),
  CONSTRAINT "delivery_jobs_order_group_id_fkey" FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "delivery_jobs_fulfilment_group_id_fkey" FOREIGN KEY ("fulfilment_group_id") REFERENCES "deliverycaptain"."fulfilment_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "delivery_jobs_rider_profile_id_fkey" FOREIGN KEY ("rider_profile_id") REFERENCES "deliverycaptain"."rider_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "delivery_jobs_rider_profile_id_status_idx" ON "deliverycaptain"."delivery_jobs"("rider_profile_id", "status");
CREATE INDEX "delivery_jobs_order_group_id_idx" ON "deliverycaptain"."delivery_jobs"("order_group_id");
CREATE INDEX "delivery_jobs_fulfilment_group_id_idx" ON "deliverycaptain"."delivery_jobs"("fulfilment_group_id");

CREATE TABLE "deliverycaptain"."carrier_shipments" (
  "id" VARCHAR(64) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "fulfilment_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "carrier_code" VARCHAR(64) NOT NULL,
  "awb_number" VARCHAR(100) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "is_cod" BOOLEAN NOT NULL DEFAULT false,
  "cod_amount_minor" BIGINT NOT NULL DEFAULT 0,
  "shipping_charge_minor" BIGINT NOT NULL DEFAULT 0,
  "status" "deliverycaptain"."CarrierShipmentStatus" NOT NULL DEFAULT 'CREATED',
  "tracking_url" VARCHAR(300),
  "dispatched_at" TIMESTAMPTZ(6),
  "delivered_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "carrier_shipments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "carrier_shipments_money_chk" CHECK ("cod_amount_minor" >= 0 AND "shipping_charge_minor" >= 0),
  CONSTRAINT "carrier_shipments_order_group_id_fkey" FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "carrier_shipments_fulfilment_group_id_fkey" FOREIGN KEY ("fulfilment_group_id") REFERENCES "deliverycaptain"."fulfilment_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "carrier_shipments_seller_order_id_fkey" FOREIGN KEY ("seller_order_id") REFERENCES "deliverycaptain"."seller_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "carrier_shipments_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "carrier_shipments_awb_number_key" ON "deliverycaptain"."carrier_shipments"("awb_number");
CREATE UNIQUE INDEX "carrier_shipments_idempotency_key_key" ON "deliverycaptain"."carrier_shipments"("idempotency_key");
CREATE INDEX "carrier_shipments_seller_id_status_idx" ON "deliverycaptain"."carrier_shipments"("seller_id", "status");
CREATE INDEX "carrier_shipments_carrier_code_status_idx" ON "deliverycaptain"."carrier_shipments"("carrier_code", "status");
CREATE INDEX "carrier_shipments_order_group_id_idx" ON "deliverycaptain"."carrier_shipments"("order_group_id");

-- ==============================================================================
-- 5. Payments & Refunds (Vendor-Agnostic; Maker-Checker on Refunds)
-- ==============================================================================

CREATE TABLE "deliverycaptain"."payment_records" (
  "id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "payment_method" "deliverycaptain"."PaymentMethodType" NOT NULL,
  "provider_code" VARCHAR(64) NOT NULL DEFAULT 'MOCK_UNVERIFIED',
  "provider_order_ref" VARCHAR(128),
  "provider_payment_ref" VARCHAR(128),
  "amount_minor" BIGINT NOT NULL,
  "currency_code" CHAR(3) NOT NULL DEFAULT 'INR',
  "status" "deliverycaptain"."PaymentRecordStatus" NOT NULL DEFAULT 'INITIATED',
  "captured_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "payment_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_records_positive_amount_chk" CHECK ("amount_minor" > 0),
  CONSTRAINT "payment_records_order_group_id_fkey" FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "payment_records_idempotency_key_key" ON "deliverycaptain"."payment_records"("idempotency_key");
CREATE UNIQUE INDEX "payment_records_provider_payment_ref_key" ON "deliverycaptain"."payment_records"("provider_payment_ref");
CREATE INDEX "payment_records_order_group_id_status_idx" ON "deliverycaptain"."payment_records"("order_group_id", "status");

CREATE TABLE "deliverycaptain"."refund_records" (
  "id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64),
  "payment_record_id" VARCHAR(36),
  "idempotency_key" VARCHAR(128) NOT NULL,
  "amount_minor" BIGINT NOT NULL,
  "reason" VARCHAR(255) NOT NULL,
  "status" "deliverycaptain"."RefundRecordStatus" NOT NULL DEFAULT 'REQUESTED',
  "requested_by_actor_id" VARCHAR(36) NOT NULL,
  "approved_by_admin_id" VARCHAR(36),
  "ledger_transaction_id" VARCHAR(36),
  "processed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "refund_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "refund_records_positive_amount_chk" CHECK ("amount_minor" > 0),
  CONSTRAINT "refund_records_maker_checker_chk" CHECK ("approved_by_admin_id" IS NULL OR "approved_by_admin_id" <> "requested_by_actor_id"),
  CONSTRAINT "refund_records_order_group_id_fkey" FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "refund_records_seller_order_id_fkey" FOREIGN KEY ("seller_order_id") REFERENCES "deliverycaptain"."seller_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "refund_records_payment_record_id_fkey" FOREIGN KEY ("payment_record_id") REFERENCES "deliverycaptain"."payment_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "refund_records_idempotency_key_key" ON "deliverycaptain"."refund_records"("idempotency_key");
CREATE UNIQUE INDEX "refund_records_ledger_transaction_id_key" ON "deliverycaptain"."refund_records"("ledger_transaction_id");
CREATE INDEX "refund_records_order_group_id_status_idx" ON "deliverycaptain"."refund_records"("order_group_id", "status");
CREATE INDEX "refund_records_seller_order_id_idx" ON "deliverycaptain"."refund_records"("seller_order_id");
