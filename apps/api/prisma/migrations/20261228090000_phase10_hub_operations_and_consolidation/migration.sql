-- ============================================================================
-- DeliveryCaptain Phase 10 Migration: Hub Management, Warehouse Operations &
-- Consolidated Multi-Seller Fulfilment (Mode C)
--
-- Strictly isolated inside PostgreSQL schema "deliverycaptain".
-- ZERO references or modifications to Bellary Online's "public" schema.
-- ============================================================================

ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'HUB_MANAGER';
ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'HUB_RECEIVING_STAFF';
ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'HUB_SORTING_STAFF';
ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'HUB_PACKING_STAFF';
ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'HUB_DISPATCH_STAFF';
ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'HUB_AUDITOR';

CREATE TYPE "deliverycaptain"."HubStatus" AS ENUM ('DRAFT', 'ACTIVE', 'INACTIVE', 'SUSPENDED');

CREATE TYPE "deliverycaptain"."HubInboundStatus" AS ENUM (
  'CREATED',
  'AWAITING_SELLER_PREPARATION',
  'READY_FOR_PICKUP',
  'PICKUP_ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT_TO_HUB',
  'ARRIVED_AT_HUB',
  'RECEIVING_IN_PROGRESS',
  'RECEIVED',
  'PARTIALLY_RECEIVED',
  'REJECTED',
  'EXCEPTION'
);

CREATE TYPE "deliverycaptain"."HubCustodyState" AS ENUM (
  'SELLER_OWNED_AT_SELLER',
  'IN_TRANSIT_TO_HUB',
  'RECEIVED_AT_HUB',
  'ACCEPTED_IN_HUB_CUSTODY',
  'REJECTED_AT_RECEIVING',
  'ALLOCATED_TO_CONSOLIDATION',
  'DISPATCHED_FROM_HUB',
  'RETURNED_TO_HUB',
  'RETURNED_TO_SELLER'
);

CREATE TYPE "deliverycaptain"."HubPackageStatus" AS ENUM (
  'CONSOLIDATION_PENDING',
  'CONSOLIDATED',
  'PACKED',
  'AWAITING_DISPATCH',
  'DISPATCH_READY',
  'DISPATCHED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'DELIVERY_EXCEPTION',
  'RETURN_INITIATED',
  'RETURNED_TO_HUB'
);

CREATE TYPE "deliverycaptain"."HubOutboundHandoverMethod" AS ENUM (
  'LOCAL_RIDER',
  'THIRD_PARTY_COURIER'
);

CREATE TYPE "deliverycaptain"."HubExceptionType" AS ENUM (
  'SELLER_NOT_DISPATCHED',
  'PICKUP_FAILED',
  'CONSIGNMENT_LOST',
  'CONSIGNMENT_DELAYED',
  'ITEM_MISSING',
  'ITEM_DAMAGED',
  'INCORRECT_ITEM',
  'QUANTITY_MISMATCH',
  'RECEIVING_REJECTED',
  'CONSOLIDATION_FAILED',
  'PACKAGE_DAMAGED',
  'DISPATCH_DELAYED',
  'OUTBOUND_FAILED',
  'DELIVERY_FAILED',
  'RETURN_TO_HUB',
  'RETURN_TO_SELLER'
);

CREATE TABLE "deliverycaptain"."hubs" (
  "id" VARCHAR(36) NOT NULL,
  "hub_code" VARCHAR(32) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "address_line_1" VARCHAR(200) NOT NULL,
  "city" VARCHAR(80) NOT NULL,
  "state_code" VARCHAR(10) NOT NULL DEFAULT 'KA',
  "pincode" VARCHAR(12) NOT NULL,
  "contact_name" VARCHAR(100) NOT NULL,
  "contact_phone_e164" VARCHAR(20) NOT NULL,
  "service_pincodes" TEXT[] NOT NULL,
  "eligible_categories" TEXT[] NOT NULL,
  "allow_perishables" BOOLEAN NOT NULL DEFAULT false,
  "max_daily_consignments" INTEGER NOT NULL DEFAULT 500,
  "max_daily_packages" INTEGER NOT NULL DEFAULT 500,
  "operating_hours_text" VARCHAR(120) NOT NULL DEFAULT '08:00-21:00 IST',
  "receiving_enabled" BOOLEAN NOT NULL DEFAULT true,
  "dispatch_enabled" BOOLEAN NOT NULL DEFAULT true,
  "status" "deliverycaptain"."HubStatus" NOT NULL DEFAULT 'DRAFT',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "hubs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hubs_hub_code_key" ON "deliverycaptain"."hubs"("hub_code");
CREATE INDEX "hubs_status_city_idx" ON "deliverycaptain"."hubs"("status", "city");

CREATE TABLE "deliverycaptain"."hub_staff_assignments" (
  "id" VARCHAR(36) NOT NULL,
  "hub_id" VARCHAR(36) NOT NULL,
  "user_id" VARCHAR(36) NOT NULL,
  "hub_role" "deliverycaptain"."RoleCode" NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hub_staff_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hub_staff_assignments_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "deliverycaptain"."hubs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "hub_staff_assignments_hub_id_user_id_key" ON "deliverycaptain"."hub_staff_assignments"("hub_id", "user_id");
CREATE INDEX "hub_staff_assignments_user_id_is_active_idx" ON "deliverycaptain"."hub_staff_assignments"("user_id", "is_active");

CREATE TABLE "deliverycaptain"."hub_inbound_consignments" (
  "id" VARCHAR(36) NOT NULL,
  "consignment_code" VARCHAR(40) NOT NULL,
  "hub_id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "seller_branch_id" VARCHAR(64),
  "category" VARCHAR(48) NOT NULL,
  "is_perishable" BOOLEAN NOT NULL DEFAULT false,
  "status" "deliverycaptain"."HubInboundStatus" NOT NULL DEFAULT 'CREATED',
  "custody_state" "deliverycaptain"."HubCustodyState" NOT NULL DEFAULT 'SELLER_OWNED_AT_SELLER',
  "pickup_instructions" VARCHAR(300),
  "pickup_ref" VARCHAR(120),
  "receiving_completed" BOOLEAN NOT NULL DEFAULT false,
  "arrived_at" TIMESTAMPTZ(6),
  "received_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "hub_inbound_consignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hub_inbound_consignments_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "deliverycaptain"."hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "hub_inbound_consignments_consignment_code_key" ON "deliverycaptain"."hub_inbound_consignments"("consignment_code");
CREATE UNIQUE INDEX "hub_inbound_consignments_seller_order_id_key" ON "deliverycaptain"."hub_inbound_consignments"("seller_order_id");
CREATE INDEX "hub_inbound_consignments_hub_id_status_idx" ON "deliverycaptain"."hub_inbound_consignments"("hub_id", "status");
CREATE INDEX "hub_inbound_consignments_seller_id_status_idx" ON "deliverycaptain"."hub_inbound_consignments"("seller_id", "status");
CREATE INDEX "hub_inbound_consignments_order_group_id_idx" ON "deliverycaptain"."hub_inbound_consignments"("order_group_id");

CREATE TABLE "deliverycaptain"."hub_inbound_items" (
  "id" VARCHAR(36) NOT NULL,
  "consignment_id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "product_id" VARCHAR(64) NOT NULL,
  "variant_id" VARCHAR(64) NOT NULL,
  "product_name" VARCHAR(160) NOT NULL,
  "expected_qty" INTEGER NOT NULL,
  "received_qty" INTEGER NOT NULL DEFAULT 0,
  "accepted_qty" INTEGER NOT NULL DEFAULT 0,
  "damaged_qty" INTEGER NOT NULL DEFAULT 0,
  "missing_qty" INTEGER NOT NULL DEFAULT 0,
  "rejected_qty" INTEGER NOT NULL DEFAULT 0,
  "allocated_qty" INTEGER NOT NULL DEFAULT 0,
  "custody_state" "deliverycaptain"."HubCustodyState" NOT NULL DEFAULT 'SELLER_OWNED_AT_SELLER',
  "issue_note" VARCHAR(300),
  CONSTRAINT "hub_inbound_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hub_inbound_items_consignment_id_fkey" FOREIGN KEY ("consignment_id") REFERENCES "deliverycaptain"."hub_inbound_consignments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "hub_inbound_items_consignment_id_idx" ON "deliverycaptain"."hub_inbound_items"("consignment_id");
CREATE INDEX "hub_inbound_items_order_group_id_custody_state_idx" ON "deliverycaptain"."hub_inbound_items"("order_group_id", "custody_state");

CREATE TABLE "deliverycaptain"."hub_receiving_records" (
  "id" VARCHAR(36) NOT NULL,
  "consignment_id" VARCHAR(36) NOT NULL,
  "hub_id" VARCHAR(36) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "received_by_id" VARCHAR(36) NOT NULL,
  "outcome" VARCHAR(32) NOT NULL,
  "evidence_ref" VARCHAR(255),
  "packaging_note" VARCHAR(300),
  "summary_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hub_receiving_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hub_receiving_records_consignment_id_fkey" FOREIGN KEY ("consignment_id") REFERENCES "deliverycaptain"."hub_inbound_consignments"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "hub_receiving_records_idempotency_key_key" ON "deliverycaptain"."hub_receiving_records"("idempotency_key");
CREATE INDEX "hub_receiving_records_consignment_id_idx" ON "deliverycaptain"."hub_receiving_records"("consignment_id");

CREATE TABLE "deliverycaptain"."hub_consolidation_packages" (
  "id" VARCHAR(36) NOT NULL,
  "package_code" VARCHAR(40) NOT NULL,
  "hub_id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "status" "deliverycaptain"."HubPackageStatus" NOT NULL DEFAULT 'CONSOLIDATED',
  "weight_grams" INTEGER,
  "length_cm" DECIMAL(8, 2),
  "width_cm" DECIMAL(8, 2),
  "height_cm" DECIMAL(8, 2),
  "packed_by_user_id" VARCHAR(36) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "hub_consolidation_packages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hub_consolidation_packages_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "deliverycaptain"."hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "hub_consolidation_packages_package_code_key" ON "deliverycaptain"."hub_consolidation_packages"("package_code");
CREATE UNIQUE INDEX "hub_consolidation_packages_idempotency_key_key" ON "deliverycaptain"."hub_consolidation_packages"("idempotency_key");
CREATE INDEX "hub_consolidation_packages_hub_id_status_idx" ON "deliverycaptain"."hub_consolidation_packages"("hub_id", "status");
CREATE INDEX "hub_consolidation_packages_order_group_id_idx" ON "deliverycaptain"."hub_consolidation_packages"("order_group_id");

CREATE TABLE "deliverycaptain"."hub_consolidation_package_items" (
  "id" VARCHAR(36) NOT NULL,
  "package_id" VARCHAR(36) NOT NULL,
  "inbound_item_id" VARCHAR(36) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "product_name" VARCHAR(160) NOT NULL,
  "quantity" INTEGER NOT NULL,
  CONSTRAINT "hub_consolidation_package_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hub_consolidation_package_items_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "deliverycaptain"."hub_consolidation_packages"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "hub_consolidation_package_items_package_id_idx" ON "deliverycaptain"."hub_consolidation_package_items"("package_id");
CREATE INDEX "hub_consolidation_package_items_inbound_item_id_idx" ON "deliverycaptain"."hub_consolidation_package_items"("inbound_item_id");

CREATE TABLE "deliverycaptain"."hub_outbound_shipments" (
  "id" VARCHAR(36) NOT NULL,
  "package_id" VARCHAR(36) NOT NULL,
  "hub_id" VARCHAR(36) NOT NULL,
  "order_group_id" VARCHAR(64) NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "handover_method" "deliverycaptain"."HubOutboundHandoverMethod" NOT NULL,
  "handover_ref" VARCHAR(128) NOT NULL,
  "carrier_code" VARCHAR(64),
  "rider_profile_id" VARCHAR(64),
  "status" "deliverycaptain"."HubPackageStatus" NOT NULL DEFAULT 'DISPATCHED',
  "dispatched_by_id" VARCHAR(36) NOT NULL,
  "is_mock_handover" BOOLEAN NOT NULL DEFAULT true,
  "dispatched_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "delivered_at" TIMESTAMPTZ(6),
  "returned_to_hub_at" TIMESTAMPTZ(6),
  "note" VARCHAR(300),
  CONSTRAINT "hub_outbound_shipments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "hub_outbound_shipments_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "deliverycaptain"."hub_consolidation_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "hub_outbound_shipments_package_id_key" ON "deliverycaptain"."hub_outbound_shipments"("package_id");
CREATE UNIQUE INDEX "hub_outbound_shipments_idempotency_key_key" ON "deliverycaptain"."hub_outbound_shipments"("idempotency_key");
CREATE INDEX "hub_outbound_shipments_hub_id_status_idx" ON "deliverycaptain"."hub_outbound_shipments"("hub_id", "status");
CREATE INDEX "hub_outbound_shipments_order_group_id_idx" ON "deliverycaptain"."hub_outbound_shipments"("order_group_id");

CREATE TABLE "deliverycaptain"."hub_exceptions" (
  "id" VARCHAR(36) NOT NULL,
  "exception_code" VARCHAR(40) NOT NULL,
  "hub_id" VARCHAR(36) NOT NULL,
  "exception_type" "deliverycaptain"."HubExceptionType" NOT NULL,
  "status" VARCHAR(24) NOT NULL DEFAULT 'OPEN',
  "consignment_id" VARCHAR(36),
  "package_id" VARCHAR(36),
  "reason" VARCHAR(400) NOT NULL,
  "evidence_ref" VARCHAR(255),
  "resolution_note" VARCHAR(500),
  "reported_by_id" VARCHAR(36) NOT NULL,
  "resolved_by_id" VARCHAR(36),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMPTZ(6),
  CONSTRAINT "hub_exceptions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hub_exceptions_exception_code_key" ON "deliverycaptain"."hub_exceptions"("exception_code");
CREATE INDEX "hub_exceptions_hub_id_status_idx" ON "deliverycaptain"."hub_exceptions"("hub_id", "status");

CREATE TABLE "deliverycaptain"."hub_custody_audit_logs" (
  "id" VARCHAR(36) NOT NULL,
  "hub_id" VARCHAR(36) NOT NULL,
  "actor_user_id" VARCHAR(36) NOT NULL,
  "actor_role" VARCHAR(64) NOT NULL,
  "action" VARCHAR(64) NOT NULL,
  "entity_type" VARCHAR(48) NOT NULL,
  "entity_id" VARCHAR(64) NOT NULL,
  "previous_state" VARCHAR(64),
  "new_state" VARCHAR(64),
  "reason" VARCHAR(400),
  "evidence_ref" VARCHAR(255),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hub_custody_audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "hub_custody_audit_logs_hub_id_created_at_idx" ON "deliverycaptain"."hub_custody_audit_logs"("hub_id", "created_at" DESC);
CREATE INDEX "hub_custody_audit_logs_entity_type_entity_id_idx" ON "deliverycaptain"."hub_custody_audit_logs"("entity_type", "entity_id");
