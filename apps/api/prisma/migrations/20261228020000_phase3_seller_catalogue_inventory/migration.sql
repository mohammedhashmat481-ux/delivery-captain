-- DeliveryCaptain Phase 3 Forward-Only Seller Onboarding, Store, Catalogue & Inventory Migration
-- Strictly scoped to `deliverycaptain` schema inside `deliverycaptain_dev`.
-- Preserves Bellary Online `public` isolation, PostGIS spatial support,
-- BIGINT paise pricing precision, Decimal(14,3) fractional inventory precision,
-- and private seller document constraints.
-- NEVER run against Bellary Online or any production database.

CREATE SCHEMA IF NOT EXISTS "deliverycaptain";

-- ==============================================================================
-- 1. New Phase 3 Enums (8 enums, all inside `deliverycaptain`)
-- ==============================================================================

CREATE TYPE "deliverycaptain"."SellerOnboardingStatus" AS ENUM (
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED',
  'APPROVED', 'REJECTED', 'SUSPENDED'
);

CREATE TYPE "deliverycaptain"."SellerBusinessType" AS ENUM (
  'INDIVIDUAL_PROPRIETOR', 'PARTNERSHIP', 'PRIVATE_LIMITED', 'LLP',
  'RESTAURANT_CLOUD_KITCHEN', 'KIRANA_LOCAL_STORE', 'OTHER'
);

CREATE TYPE "deliverycaptain"."SellerDocumentType" AS ENUM (
  'PAN_CARD', 'GST_CERTIFICATE', 'BUSINESS_REGISTRATION',
  'ADDRESS_PROOF', 'IDENTITY_PROOF', 'FSSAI_LICENSE'
);

CREATE TYPE "deliverycaptain"."SellerDocumentStatus" AS ENUM (
  'SUBMITTED', 'VERIFIED', 'REJECTED', 'REQUIRES_REUPLOAD'
);

CREATE TYPE "deliverycaptain"."SellerStaffRole" AS ENUM (
  'SELLER_OWNER', 'SELLER_MANAGER', 'BRANCH_MANAGER',
  'CATALOGUE_MANAGER', 'INVENTORY_MANAGER', 'READ_ONLY_STAFF'
);

CREATE TYPE "deliverycaptain"."ProductStatus" AS ENUM (
  'DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED',
  'ACTIVE', 'INACTIVE', 'ARCHIVED'
);

CREATE TYPE "deliverycaptain"."InventoryUnitType" AS ENUM (
  'PIECE', 'PACKET', 'GRAM', 'KILOGRAM', 'MILLILITRE', 'LITRE', 'SET'
);

CREATE TYPE "deliverycaptain"."InventoryMovementType" AS ENUM (
  'INITIAL_STOCK', 'RESTOCK', 'MANUAL_ADJUSTMENT', 'DAMAGE_WRITE_OFF',
  'RESERVATION_HOLD', 'RESERVATION_RELEASE', 'RETURN_RESTOCK'
);

-- ==============================================================================
-- 2. Extend Existing SellerTenant & SellerBranch Tables (Forward-Only)
-- ==============================================================================

ALTER TABLE "deliverycaptain"."seller_tenants"
  ADD COLUMN "owner_name" VARCHAR(120),
  ADD COLUMN "primary_phone_e164" VARCHAR(20),
  ADD COLUMN "contact_email" VARCHAR(160),
  ADD COLUMN "business_type" "deliverycaptain"."SellerBusinessType" NOT NULL DEFAULT 'OTHER',
  ADD COLUMN "preferred_categories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "business_address_line_1" VARCHAR(255),
  ADD COLUMN "city" VARCHAR(80),
  ADD COLUMN "state_code" VARCHAR(40),
  ADD COLUMN "pincode" VARCHAR(12),
  ADD COLUMN "country_code" VARCHAR(3) NOT NULL DEFAULT 'IN',
  ADD COLUMN "business_description" TEXT,
  ADD COLUMN "onboarding_status" "deliverycaptain"."SellerOnboardingStatus" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "rejection_reason" VARCHAR(500),
  ADD COLUMN "additional_info_required_note" VARCHAR(500),
  ADD COLUMN "internal_admin_notes" TEXT,
  ADD COLUMN "reverification_required" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "submitted_at" TIMESTAMPTZ(6),
  ADD COLUMN "approved_at" TIMESTAMPTZ(6),
  ADD COLUMN "suspended_at" TIMESTAMPTZ(6),
  ADD COLUMN "created_by_user_id" VARCHAR(36);

CREATE UNIQUE INDEX "seller_tenants_contact_email_key" ON "deliverycaptain"."seller_tenants"("contact_email");
CREATE INDEX "seller_tenants_onboarding_status_created_at_idx" ON "deliverycaptain"."seller_tenants"("onboarding_status", "created_at" DESC);

ALTER TABLE "deliverycaptain"."seller_branches"
  ALTER COLUMN "state_code" TYPE VARCHAR(40),
  ADD COLUMN "contact_name" VARCHAR(120),
  ADD COLUMN "contact_phone_e164" VARCHAR(20),
  ADD COLUMN "country_code" VARCHAR(3) NOT NULL DEFAULT 'IN',
  ADD COLUMN "service_radius_meters" INTEGER,
  ADD COLUMN "service_pincodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "pickup_instructions" VARCHAR(400),
  ADD COLUMN "supported_fulfilment_modes" "deliverycaptain"."FulfilmentMode"[] NOT NULL DEFAULT ARRAY[]::"deliverycaptain"."FulfilmentMode"[],
  ADD CONSTRAINT "seller_branches_radius_chk" CHECK ("service_radius_meters" IS NULL OR ("service_radius_meters" >= 100 AND "service_radius_meters" <= 100000));

-- ==============================================================================
-- 3. Seller Documents, Onboarding Reviews, Operating Hours & Staff Memberships
-- ==============================================================================

CREATE TABLE "deliverycaptain"."seller_documents" (
  "id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "document_type" "deliverycaptain"."SellerDocumentType" NOT NULL,
  "document_number_masked" VARCHAR(64),
  "storage_bucket" VARCHAR(64) NOT NULL DEFAULT 'dc-private-kyc',
  "object_key" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(80) NOT NULL,
  "file_size_bytes" INTEGER NOT NULL,
  "is_public" BOOLEAN NOT NULL DEFAULT false,
  "status" "deliverycaptain"."SellerDocumentStatus" NOT NULL DEFAULT 'SUBMITTED',
  "review_note" VARCHAR(400),
  "uploaded_by_user_id" VARCHAR(36),
  "reviewed_by_admin_id" VARCHAR(36),
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "seller_documents_pkey" PRIMARY KEY ("id"),
  -- Private seller documents may NEVER be marked public or placed in public bucket
  CONSTRAINT "seller_documents_private_only_chk" CHECK ("is_public" = false AND "storage_bucket" = 'dc-private-kyc'),
  CONSTRAINT "seller_documents_size_chk" CHECK ("file_size_bytes" > 0 AND "file_size_bytes" <= 5242880),
  CONSTRAINT "seller_documents_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "seller_documents_object_key_key" ON "deliverycaptain"."seller_documents"("object_key");
CREATE INDEX "seller_documents_seller_id_document_type_idx" ON "deliverycaptain"."seller_documents"("seller_id", "document_type");
CREATE INDEX "seller_documents_seller_id_status_idx" ON "deliverycaptain"."seller_documents"("seller_id", "status");

CREATE TABLE "deliverycaptain"."seller_onboarding_reviews" (
  "id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "from_status" "deliverycaptain"."SellerOnboardingStatus" NOT NULL,
  "to_status" "deliverycaptain"."SellerOnboardingStatus" NOT NULL,
  "decision" VARCHAR(64) NOT NULL,
  "seller_visible_feedback" VARCHAR(500),
  "internal_note" TEXT,
  "reviewed_by_admin_id" VARCHAR(36) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seller_onboarding_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_onboarding_reviews_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "seller_onboarding_reviews_seller_id_created_at_idx" ON "deliverycaptain"."seller_onboarding_reviews"("seller_id", "created_at" DESC);

CREATE TABLE "deliverycaptain"."seller_branch_operating_hours" (
  "id" VARCHAR(36) NOT NULL,
  "branch_id" VARCHAR(36) NOT NULL,
  "day_of_week" INTEGER NOT NULL,
  "is_closed" BOOLEAN NOT NULL DEFAULT false,
  "open_time_minutes" INTEGER NOT NULL DEFAULT 540,
  "close_time_minutes" INTEGER NOT NULL DEFAULT 1320,
  CONSTRAINT "seller_branch_operating_hours_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_branch_hours_day_chk" CHECK ("day_of_week" >= 0 AND "day_of_week" <= 6),
  CONSTRAINT "seller_branch_hours_window_chk" CHECK ("is_closed" = true OR ("open_time_minutes" >= 0 AND "close_time_minutes" <= 1440 AND "close_time_minutes" > "open_time_minutes")),
  CONSTRAINT "seller_branch_operating_hours_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "deliverycaptain"."seller_branches"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "seller_branch_operating_hours_branch_id_day_of_week_key" ON "deliverycaptain"."seller_branch_operating_hours"("branch_id", "day_of_week");

CREATE TABLE "deliverycaptain"."seller_staff_memberships" (
  "id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "user_id" VARCHAR(36) NOT NULL,
  "staff_role" "deliverycaptain"."SellerStaffRole" NOT NULL,
  "all_branches_access" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "invited_by_user_id" VARCHAR(36),
  "deactivated_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "seller_staff_memberships_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_staff_memberships_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "seller_staff_memberships_seller_id_user_id_key" ON "deliverycaptain"."seller_staff_memberships"("seller_id", "user_id");
CREATE INDEX "seller_staff_memberships_user_id_is_active_idx" ON "deliverycaptain"."seller_staff_memberships"("user_id", "is_active");
CREATE INDEX "seller_staff_memberships_seller_id_staff_role_idx" ON "deliverycaptain"."seller_staff_memberships"("seller_id", "staff_role");

CREATE TABLE "deliverycaptain"."seller_branch_memberships" (
  "id" VARCHAR(36) NOT NULL,
  "staff_membership_id" VARCHAR(36) NOT NULL,
  "branch_id" VARCHAR(36) NOT NULL,
  "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "seller_branch_memberships_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seller_branch_memberships_staff_id_fkey" FOREIGN KEY ("staff_membership_id") REFERENCES "deliverycaptain"."seller_staff_memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "seller_branch_memberships_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "deliverycaptain"."seller_branches"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "seller_branch_memberships_staff_id_branch_id_key" ON "deliverycaptain"."seller_branch_memberships"("staff_membership_id", "branch_id");
CREATE INDEX "seller_branch_memberships_branch_id_idx" ON "deliverycaptain"."seller_branch_memberships"("branch_id");

-- ==============================================================================
-- 4. Global Marketplace Categories, Products, Variants, Images, Pricing & Reviews
-- ==============================================================================

CREATE TABLE "deliverycaptain"."product_categories" (
  "id" VARCHAR(36) NOT NULL,
  "parent_id" VARCHAR(36),
  "slug" VARCHAR(80) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "marketplace_vertical" "deliverycaptain"."BusinessCategory" NOT NULL,
  "description" VARCHAR(400),
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "requires_product_approval" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "deliverycaptain"."product_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "product_categories_slug_key" ON "deliverycaptain"."product_categories"("slug");
CREATE INDEX "product_categories_parent_id_display_order_idx" ON "deliverycaptain"."product_categories"("parent_id", "display_order");
CREATE INDEX "product_categories_vertical_active_idx" ON "deliverycaptain"."product_categories"("marketplace_vertical", "is_active");

CREATE TABLE "deliverycaptain"."product_category_attributes" (
  "id" VARCHAR(36) NOT NULL,
  "category_id" VARCHAR(36) NOT NULL,
  "attribute_key" VARCHAR(64) NOT NULL,
  "label" VARCHAR(80) NOT NULL,
  "value_type" VARCHAR(24) NOT NULL DEFAULT 'TEXT',
  "is_variant_axis" BOOLEAN NOT NULL DEFAULT false,
  "is_required" BOOLEAN NOT NULL DEFAULT false,
  "allowed_values" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  CONSTRAINT "product_category_attributes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_category_attributes_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "deliverycaptain"."product_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "product_category_attributes_cat_key_key" ON "deliverycaptain"."product_category_attributes"("category_id", "attribute_key");

CREATE TABLE "deliverycaptain"."products" (
  "id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "category_id" VARCHAR(36) NOT NULL,
  "subcategory_id" VARCHAR(36),
  "name" VARCHAR(180) NOT NULL,
  "slug" VARCHAR(200) NOT NULL,
  "description" TEXT,
  "brand" VARCHAR(120),
  "sku" VARCHAR(64) NOT NULL,
  "barcode" VARCHAR(64),
  "tax_classification_code" VARCHAR(32),
  "status" "deliverycaptain"."ProductStatus" NOT NULL DEFAULT 'DRAFT',
  "has_variants" BOOLEAN NOT NULL DEFAULT false,
  "base_selling_price_minor" BIGINT NOT NULL,
  "comparison_price_minor" BIGINT,
  "is_available" BOOLEAN NOT NULL DEFAULT true,
  "rejection_reason" VARCHAR(500),
  "submitted_at" TIMESTAMPTZ(6),
  "approved_at" TIMESTAMPTZ(6),
  "archived_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "products_price_chk" CHECK ("base_selling_price_minor" > 0 AND ("comparison_price_minor" IS NULL OR "comparison_price_minor" >= "base_selling_price_minor")),
  CONSTRAINT "products_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "deliverycaptain"."product_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "products_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "deliverycaptain"."product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "products_seller_id_sku_key" ON "deliverycaptain"."products"("seller_id", "sku");
CREATE INDEX "products_seller_id_status_created_at_idx" ON "deliverycaptain"."products"("seller_id", "status", "created_at" DESC);
CREATE INDEX "products_category_id_status_idx" ON "deliverycaptain"."products"("category_id", "status");

CREATE TABLE "deliverycaptain"."product_variants" (
  "id" VARCHAR(36) NOT NULL,
  "product_id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "sku" VARCHAR(64) NOT NULL,
  "barcode" VARCHAR(64),
  "attributes_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "selling_price_minor" BIGINT NOT NULL,
  "comparison_price_minor" BIGINT,
  "unit_type" "deliverycaptain"."InventoryUnitType" NOT NULL DEFAULT 'PIECE',
  "is_available" BOOLEAN NOT NULL DEFAULT true,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "track_inventory" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_variants_price_chk" CHECK ("selling_price_minor" > 0 AND ("comparison_price_minor" IS NULL OR "comparison_price_minor" >= "selling_price_minor")),
  CONSTRAINT "product_variants_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "deliverycaptain"."products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "product_variants_seller_id_sku_key" ON "deliverycaptain"."product_variants"("seller_id", "sku");
CREATE INDEX "product_variants_product_id_is_active_idx" ON "deliverycaptain"."product_variants"("product_id", "is_active");

CREATE TABLE "deliverycaptain"."product_attribute_values" (
  "id" VARCHAR(36) NOT NULL,
  "product_id" VARCHAR(36) NOT NULL,
  "attribute_key" VARCHAR(64) NOT NULL,
  "value_text" VARCHAR(200) NOT NULL,
  CONSTRAINT "product_attribute_values_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_attribute_values_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "deliverycaptain"."products"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "product_attribute_values_product_key_key" ON "deliverycaptain"."product_attribute_values"("product_id", "attribute_key");

CREATE TABLE "deliverycaptain"."product_images" (
  "id" VARCHAR(36) NOT NULL,
  "product_id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "storage_bucket" VARCHAR(64) NOT NULL DEFAULT 'dc-public-media',
  "object_key" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(80) NOT NULL,
  "file_size_bytes" INTEGER NOT NULL,
  "alt_text" VARCHAR(200),
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "is_approved_public" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_images_size_chk" CHECK ("file_size_bytes" > 0 AND "file_size_bytes" <= 5242880),
  CONSTRAINT "product_images_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "deliverycaptain"."products"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "product_images_object_key_key" ON "deliverycaptain"."product_images"("object_key");
CREATE INDEX "product_images_product_id_display_order_idx" ON "deliverycaptain"."product_images"("product_id", "display_order");

CREATE TABLE "deliverycaptain"."product_price_history" (
  "id" VARCHAR(36) NOT NULL,
  "product_id" VARCHAR(36) NOT NULL,
  "variant_id" VARCHAR(36),
  "seller_id" VARCHAR(64) NOT NULL,
  "previous_selling_price_minor" BIGINT,
  "new_selling_price_minor" BIGINT NOT NULL,
  "previous_comparison_price_minor" BIGINT,
  "new_comparison_price_minor" BIGINT,
  "changed_by_user_id" VARCHAR(36) NOT NULL,
  "reason" VARCHAR(200),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_price_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_price_history_positive_chk" CHECK ("new_selling_price_minor" > 0),
  CONSTRAINT "product_price_history_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "deliverycaptain"."products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "product_price_history_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "deliverycaptain"."product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "product_price_history_product_id_created_at_idx" ON "deliverycaptain"."product_price_history"("product_id", "created_at" DESC);
CREATE INDEX "product_price_history_variant_id_created_at_idx" ON "deliverycaptain"."product_price_history"("variant_id", "created_at" DESC);

CREATE TABLE "deliverycaptain"."product_reviews" (
  "id" VARCHAR(36) NOT NULL,
  "product_id" VARCHAR(36) NOT NULL,
  "from_status" "deliverycaptain"."ProductStatus" NOT NULL,
  "to_status" "deliverycaptain"."ProductStatus" NOT NULL,
  "decision" VARCHAR(64) NOT NULL,
  "reason" VARCHAR(500),
  "reviewed_by_admin_id" VARCHAR(36) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_reviews_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "deliverycaptain"."products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "product_reviews_product_id_created_at_idx" ON "deliverycaptain"."product_reviews"("product_id", "created_at" DESC);

-- ==============================================================================
-- 5. Per-Branch, Per-Variant Inventory & Immutable Movement History
-- ==============================================================================

CREATE TABLE "deliverycaptain"."branch_inventories" (
  "id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "branch_id" VARCHAR(36) NOT NULL,
  "product_id" VARCHAR(36) NOT NULL,
  "variant_id" VARCHAR(36) NOT NULL,
  "unit_type" "deliverycaptain"."InventoryUnitType" NOT NULL DEFAULT 'PIECE',
  "available_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "reserved_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0,
  "low_stock_threshold" DECIMAL(14,3) NOT NULL DEFAULT 5,
  "allow_negative_stock" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "branch_inventories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branch_inventories_non_negative_chk" CHECK (("available_quantity" >= 0 OR "allow_negative_stock" = true) AND "reserved_quantity" >= 0 AND "low_stock_threshold" >= 0),
  CONSTRAINT "branch_inventories_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "deliverycaptain"."seller_tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "branch_inventories_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "deliverycaptain"."seller_branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "branch_inventories_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "deliverycaptain"."product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "branch_inventories_branch_id_variant_id_key" ON "deliverycaptain"."branch_inventories"("branch_id", "variant_id");
CREATE INDEX "branch_inventories_seller_id_branch_id_idx" ON "deliverycaptain"."branch_inventories"("seller_id", "branch_id");
CREATE INDEX "branch_inventories_seller_id_variant_id_idx" ON "deliverycaptain"."branch_inventories"("seller_id", "variant_id");

CREATE TABLE "deliverycaptain"."inventory_movements" (
  "id" VARCHAR(36) NOT NULL,
  "inventory_id" VARCHAR(36) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "branch_id" VARCHAR(36) NOT NULL,
  "variant_id" VARCHAR(36) NOT NULL,
  "movement_type" "deliverycaptain"."InventoryMovementType" NOT NULL,
  "quantity_delta" DECIMAL(14,3) NOT NULL,
  "quantity_before" DECIMAL(14,3) NOT NULL,
  "quantity_after" DECIMAL(14,3) NOT NULL,
  "reason" VARCHAR(300) NOT NULL,
  "idempotency_key" VARCHAR(128),
  "actor_user_id" VARCHAR(36) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_movements_inventory_id_fkey" FOREIGN KEY ("inventory_id") REFERENCES "deliverycaptain"."branch_inventories"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "inventory_movements_idempotency_key_key" ON "deliverycaptain"."inventory_movements"("idempotency_key");
CREATE INDEX "inventory_movements_inventory_id_created_at_idx" ON "deliverycaptain"."inventory_movements"("inventory_id", "created_at" DESC);
CREATE INDEX "inventory_movements_seller_branch_created_idx" ON "deliverycaptain"."inventory_movements"("seller_id", "branch_id", "created_at" DESC);
