-- DeliveryCaptain Phase 4 Forward-Only Migration:
-- Unified Multi-Seller Checkout, Fulfilment Mode Routing, Inventory Reservations & Order Tracking
-- Strictly isolated to the `deliverycaptain` schema (zero Bellary Online `public` schema references).

-- 1. Extend existing enums (forward-only, idempotent)
ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'CUSTOMER';
ALTER TYPE "deliverycaptain"."SellerOrderStatus" ADD VALUE IF NOT EXISTS 'PACKED';

-- 2. New Phase 4 enum
CREATE TYPE "deliverycaptain"."InventoryReservationStatus" AS ENUM (
  'PENDING',
  'RESERVED',
  'CONFIRMED',
  'RELEASED',
  'EXPIRED',
  'CANCELLED'
);

-- 3. Extend existing Phase 2 order & fulfilment tables
ALTER TABLE "deliverycaptain"."customer_order_groups"
  ADD COLUMN IF NOT EXISTS "delivery_address_json" JSONB,
  ADD COLUMN IF NOT EXISTS "delivery_instructions" VARCHAR(300);

ALTER TABLE "deliverycaptain"."seller_orders"
  ADD COLUMN IF NOT EXISTS "fulfilment_mode" "deliverycaptain"."FulfilmentMode",
  ADD COLUMN IF NOT EXISTS "prep_estimate_minutes" INTEGER,
  ADD COLUMN IF NOT EXISTS "rejection_reason" VARCHAR(400),
  ADD COLUMN IF NOT EXISTS "cancellation_reason" VARCHAR(400),
  ADD COLUMN IF NOT EXISTS "accepted_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "preparing_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "packed_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "ready_at" TIMESTAMPTZ(6);

ALTER TABLE "deliverycaptain"."delivery_jobs"
  ADD COLUMN IF NOT EXISTS "seller_order_id" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "seller_id" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "branch_id" VARCHAR(36),
  ADD COLUMN IF NOT EXISTS "delivery_fee_minor" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pickup_address_json" JSONB,
  ADD COLUMN IF NOT EXISTS "drop_address_json" JSONB,
  ADD COLUMN IF NOT EXISTS "delivery_instructions" VARCHAR(300),
  ADD COLUMN IF NOT EXISTS "package_summary_json" JSONB;

ALTER TABLE "deliverycaptain"."delivery_jobs"
  ADD CONSTRAINT "delivery_jobs_seller_order_id_fkey"
  FOREIGN KEY ("seller_order_id") REFERENCES "deliverycaptain"."seller_orders"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "delivery_jobs_seller_order_id_idx"
  ON "deliverycaptain"."delivery_jobs"("seller_order_id");

ALTER TABLE "deliverycaptain"."carrier_shipments"
  ADD COLUMN IF NOT EXISTS "branch_id" VARCHAR(36),
  ADD COLUMN IF NOT EXISTS "carrier_adapter_name" VARCHAR(80) NOT NULL DEFAULT 'MOCK_CARRIER_ADAPTER_LOCAL_ONLY',
  ADD COLUMN IF NOT EXISTS "is_mock_shipment" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "pickup_address_json" JSONB,
  ADD COLUMN IF NOT EXISTS "drop_address_json" JSONB,
  ADD COLUMN IF NOT EXISTS "package_summary_json" JSONB;

-- Allow unassigned Phase 4 local COD_AMOUNT_DUE records before Phase 5 rider assignment
ALTER TABLE "deliverycaptain"."cod_collections"
  ALTER COLUMN "rider_id" DROP NOT NULL;

-- 4. Model 46: order_items
CREATE TABLE "deliverycaptain"."order_items" (
  "id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "branch_id" VARCHAR(36) NOT NULL,
  "product_id" VARCHAR(36) NOT NULL,
  "variant_id" VARCHAR(36) NOT NULL,
  "product_name_snapshot" VARCHAR(180) NOT NULL,
  "variant_name_snapshot" VARCHAR(120) NOT NULL,
  "sku_snapshot" VARCHAR(64) NOT NULL,
  "unit_type" "deliverycaptain"."InventoryUnitType" NOT NULL DEFAULT 'PIECE',
  "quantity" DECIMAL(14, 3) NOT NULL,
  "unit_price_minor" BIGINT NOT NULL,
  "line_subtotal_minor" BIGINT NOT NULL,
  "tax_minor" BIGINT NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_items_quantity_positive_chk" CHECK ("quantity" > 0),
  CONSTRAINT "order_items_unit_price_nonneg_chk" CHECK ("unit_price_minor" >= 0),
  CONSTRAINT "order_items_line_subtotal_nonneg_chk" CHECK ("line_subtotal_minor" >= 0),
  CONSTRAINT "order_items_seller_order_id_fkey"
    FOREIGN KEY ("seller_order_id") REFERENCES "deliverycaptain"."seller_orders"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "order_items_order_group_id_idx" ON "deliverycaptain"."order_items"("order_group_id");
CREATE INDEX "order_items_seller_order_id_idx" ON "deliverycaptain"."order_items"("seller_order_id");
CREATE INDEX "order_items_seller_id_branch_id_idx" ON "deliverycaptain"."order_items"("seller_id", "branch_id");

-- 5. Model 47: inventory_reservations
CREATE TABLE "deliverycaptain"."inventory_reservations" (
  "id" VARCHAR(36) NOT NULL,
  "inventory_id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "branch_id" VARCHAR(36) NOT NULL,
  "variant_id" VARCHAR(36) NOT NULL,
  "quantity" DECIMAL(14, 3) NOT NULL,
  "status" "deliverycaptain"."InventoryReservationStatus" NOT NULL DEFAULT 'RESERVED',
  "idempotency_key" VARCHAR(128) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "confirmed_at" TIMESTAMPTZ(6),
  "released_at" TIMESTAMPTZ(6),
  "release_reason" VARCHAR(255),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "inventory_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_reservations_idempotency_key_key" UNIQUE ("idempotency_key"),
  CONSTRAINT "inventory_reservations_quantity_positive_chk" CHECK ("quantity" > 0),
  CONSTRAINT "inventory_reservations_inventory_id_fkey"
    FOREIGN KEY ("inventory_id") REFERENCES "deliverycaptain"."branch_inventories"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventory_reservations_order_group_id_fkey"
    FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventory_reservations_seller_order_id_fkey"
    FOREIGN KEY ("seller_order_id") REFERENCES "deliverycaptain"."seller_orders"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "inventory_reservations_inventory_id_status_idx"
  ON "deliverycaptain"."inventory_reservations"("inventory_id", "status");
CREATE INDEX "inventory_reservations_order_group_id_status_idx"
  ON "deliverycaptain"."inventory_reservations"("order_group_id", "status");
CREATE INDEX "inventory_reservations_seller_order_id_status_idx"
  ON "deliverycaptain"."inventory_reservations"("seller_order_id", "status");
CREATE INDEX "inventory_reservations_status_expires_at_idx"
  ON "deliverycaptain"."inventory_reservations"("status", "expires_at");

-- 6. Model 48: order_status_history (immutable audit trail of status transitions)
CREATE TABLE "deliverycaptain"."order_status_history" (
  "id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "entity_type" VARCHAR(40) NOT NULL,
  "entity_id" VARCHAR(64) NOT NULL,
  "from_status" VARCHAR(64),
  "to_status" VARCHAR(64) NOT NULL,
  "reason" VARCHAR(400),
  "actor_user_id" VARCHAR(36),
  "actor_role" VARCHAR(40),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_status_history_order_group_id_fkey"
    FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "order_status_history_order_group_id_created_at_idx"
  ON "deliverycaptain"."order_status_history"("order_group_id", "created_at" DESC);
CREATE INDEX "order_status_history_entity_type_entity_id_created_at_idx"
  ON "deliverycaptain"."order_status_history"("entity_type", "entity_id", "created_at" DESC);

-- 7. Model 49: delivery_tracking_events
CREATE TABLE "deliverycaptain"."delivery_tracking_events" (
  "id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64),
  "fulfilment_group_id" VARCHAR(64),
  "delivery_job_id" VARCHAR(64),
  "carrier_shipment_id" VARCHAR(64),
  "event_code" VARCHAR(64) NOT NULL,
  "event_title" VARCHAR(160) NOT NULL,
  "event_description" VARCHAR(400),
  "location_text" VARCHAR(160),
  "is_mock_event" BOOLEAN NOT NULL DEFAULT false,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "delivery_tracking_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_tracking_events_order_group_id_fkey"
    FOREIGN KEY ("order_group_id") REFERENCES "deliverycaptain"."customer_order_groups"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "delivery_tracking_events_order_group_id_occurred_at_idx"
  ON "deliverycaptain"."delivery_tracking_events"("order_group_id", "occurred_at" DESC);
CREATE INDEX "delivery_tracking_events_seller_order_id_occurred_at_idx"
  ON "deliverycaptain"."delivery_tracking_events"("seller_order_id", "occurred_at" DESC);
CREATE INDEX "delivery_tracking_events_carrier_shipment_id_occurred_at_idx"
  ON "deliverycaptain"."delivery_tracking_events"("carrier_shipment_id", "occurred_at" DESC);
