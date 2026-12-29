-- ============================================================================
-- DeliveryCaptain Phase 8 Migration: Customer Profile, Saved Addresses,
-- Persistent Multi-Seller Cart, In-App Notifications & Push Device Tokens
--
-- Strictly isolated inside PostgreSQL schema "deliverycaptain".
-- ZERO references or modifications to Bellary Online's "public" schema.
-- ============================================================================

CREATE TYPE "deliverycaptain"."CustomerNotificationCategory" AS ENUM (
  'ORDER_CONFIRMATION',
  'PAYMENT_UPDATE',
  'SELLER_UPDATE',
  'PREPARATION_UPDATE',
  'RIDER_ASSIGNMENT',
  'PICKUP_UPDATE',
  'OUT_FOR_DELIVERY',
  'DELIVERY_COMPLETED',
  'COURIER_SHIPMENT_UPDATE',
  'DELIVERY_EXCEPTION',
  'CANCELLATION',
  'REFUND_UPDATE',
  'ACCOUNT_NOTICE'
);

CREATE TYPE "deliverycaptain"."CustomerDevicePlatform" AS ENUM (
  'ANDROID',
  'WEB'
);

CREATE TABLE "deliverycaptain"."customer_profiles" (
  "id" VARCHAR(36) NOT NULL,
  "user_id" VARCHAR(36) NOT NULL,
  "default_city" VARCHAR(80),
  "default_pincode" VARCHAR(12),
  "push_notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
  "sms_notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
  "email_notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_profiles_user_id_key" ON "deliverycaptain"."customer_profiles"("user_id");

CREATE TABLE "deliverycaptain"."customer_addresses" (
  "id" VARCHAR(36) NOT NULL,
  "customer_user_id" VARCHAR(36) NOT NULL,
  "label" VARCHAR(40) NOT NULL DEFAULT 'Home',
  "recipient_name" VARCHAR(120) NOT NULL,
  "phone_e164" VARCHAR(20) NOT NULL,
  "address_line_1" VARCHAR(200) NOT NULL,
  "address_line_2" VARCHAR(200),
  "landmark" VARCHAR(160),
  "city" VARCHAR(80) NOT NULL,
  "state_code" VARCHAR(10) NOT NULL DEFAULT 'KA',
  "pincode" VARCHAR(12) NOT NULL,
  "country_code" VARCHAR(2) NOT NULL DEFAULT 'IN',
  "delivery_instructions" VARCHAR(300),
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "customer_addresses_customer_user_id_is_default_idx"
  ON "deliverycaptain"."customer_addresses"("customer_user_id", "is_default");

CREATE TABLE "deliverycaptain"."customer_cart_items" (
  "id" VARCHAR(36) NOT NULL,
  "customer_user_id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "branch_id" VARCHAR(36) NOT NULL,
  "product_id" VARCHAR(36) NOT NULL,
  "variant_id" VARCHAR(36) NOT NULL,
  "quantity" DECIMAL(12, 3) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "customer_cart_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_cart_items_customer_user_id_branch_id_variant_id_key"
  ON "deliverycaptain"."customer_cart_items"("customer_user_id", "branch_id", "variant_id");

CREATE INDEX "customer_cart_items_customer_user_id_idx"
  ON "deliverycaptain"."customer_cart_items"("customer_user_id");

CREATE TABLE "deliverycaptain"."customer_notifications" (
  "id" VARCHAR(36) NOT NULL,
  "customer_user_id" VARCHAR(36) NOT NULL,
  "category" "deliverycaptain"."CustomerNotificationCategory" NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "body" VARCHAR(500) NOT NULL,
  "order_group_id" VARCHAR(64),
  "seller_order_id" VARCHAR(64),
  "shipment_id" VARCHAR(64),
  "action_route" VARCHAR(160),
  "metadata_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "read_at" TIMESTAMPTZ(6),
  "push_dispatched" BOOLEAN NOT NULL DEFAULT false,
  "is_mock_push" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "customer_notifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "customer_notifications_customer_user_id_is_read_created_at_idx"
  ON "deliverycaptain"."customer_notifications"("customer_user_id", "is_read", "created_at" DESC);

CREATE INDEX "customer_notifications_customer_user_id_order_group_id_idx"
  ON "deliverycaptain"."customer_notifications"("customer_user_id", "order_group_id");

CREATE TABLE "deliverycaptain"."customer_device_tokens" (
  "id" VARCHAR(36) NOT NULL,
  "customer_user_id" VARCHAR(36) NOT NULL,
  "device_id" VARCHAR(128) NOT NULL,
  "platform" "deliverycaptain"."CustomerDevicePlatform" NOT NULL,
  "push_token" VARCHAR(512) NOT NULL,
  "app_version" VARCHAR(32),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "customer_device_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_device_tokens_customer_user_id_device_id_key"
  ON "deliverycaptain"."customer_device_tokens"("customer_user_id", "device_id");

CREATE INDEX "customer_device_tokens_customer_user_id_is_active_idx"
  ON "deliverycaptain"."customer_device_tokens"("customer_user_id", "is_active");
