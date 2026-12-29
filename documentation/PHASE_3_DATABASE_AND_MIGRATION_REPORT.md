# Phase 3 — Database & Migration Report

> **Schema File:** `apps/api/prisma/schema.prisma`  
> **Phase 3 Migration:** `apps/api/prisma/migrations/20261228020000_phase3_seller_catalogue_inventory/migration.sql`  
> **Prisma Validate & Generate (`v6.4.1`):** **PASS**  
> **Schema-to-SQL Parity:** **45 Models = 45 SQL Tables** | **34 Enums = 34 SQL Types** | **`public` Schema Refs = 0** | **Destructive Drops = 0**  
> **Live Migration Execution (`prisma migrate deploy`):** **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`**

## 1. Schema Extensions & New Models (`deliverycaptain` Schema Only)

- **Extended Existing Phase 2 Tables (Zero Duplication):**
  - `seller_tenants` (`SellerTenant`): added onboarding state machine (`onboarding_status`), business details, optional `gstin_number`, feedback/rejection notes, `internal_admin_notes`, `reverification_required`, and audit timestamps.
  - `seller_branches` (`SellerBranch`): added contact details, `country_code`, `service_radius_meters` (`CHECK 100..100000`), `service_pincodes`, `pickup_instructions`, and `supported_fulfilment_modes` (retaining PostGIS `geometry(Point, 4326)` + `GIST` index).
- **15 New Tables Added in Phase 3 Migration:**
  `seller_documents`, `seller_onboarding_reviews`, `seller_branch_operating_hours`, `seller_staff_memberships`, `seller_branch_memberships`, `product_categories`, `product_category_attributes`, `products`, `product_variants`, `product_attribute_values`, `product_images`, `product_price_history`, `product_reviews`, `branch_inventories`, `inventory_movements`.

## 2. Database Integrity & Precision Constraints

- **Money Precision:** All price columns (`products`, `product_variants`, `product_price_history`) use `BIGINT` paise with `CHECK (selling > 0 AND (comparison IS NULL OR comparison >= selling))`.
- **Inventory Precision:** All quantity columns (`branch_inventories`, `inventory_movements`) use `DECIMAL(14, 3)` with `CHECK ((available_quantity >= 0 OR allow_negative_stock = true) AND reserved_quantity >= 0)` and optimistic `version` column.
- **Private KYC Document Guard:** `seller_documents_private_only_chk` enforces `is_public = false AND storage_bucket = 'dc-private-kyc'` directly inside PostgreSQL.
- **Seed Update (`apps/api/prisma/seed.ts`):** Added idempotent upsert of the 7 core DeliveryCaptain marketplace categories alongside synthetic roles, sample seller tenants, and `LOCAL_DEV_TEST_ONLY` risk limits.
