# Phase 4 — Database Schema, Prisma Models & Migration Report

> **ORM:** Prisma 6.4.1  
> **Target Schema:** `deliverycaptain` ONLY (Bellary Online `public` schema references = **0**)  
> **Live PostgreSQL Verification Status:** **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** (Docker Desktop is intentionally not installed on this Windows host; no VPS/remote DB access permitted).

---

## 1. Schema Parity & Isolation Verification

| Metric | Phase 3 Baseline | Phase 4 Total | Parity Verified |
|---|---|---|---|
| Prisma Models (`schema.prisma`) | 45 | **49** (+4) | `49 Models = 49 SQL CREATE TABLE` statements |
| Prisma Enums (`schema.prisma`) | 34 | **35** (+1 new, +2 extended) | `35 Enums = 35 SQL CREATE TYPE` statements |
| Bellary Online `public` Schema References | 0 | **0** | Verified via regex scan across all 4 migrations |
| Prisma Repositories in `PrismaModule` | 16 | **18** (+2) | Zero silent in-memory fallback |

---

## 2. Forward-Only Migration 4 Summary

**File:** `apps/api/prisma/migrations/20261228030000_phase4_checkout_fulfilment_reservations/migration.sql`

- **Enum Extensions:**
  - `ALTER TYPE "deliverycaptain"."RoleCode" ADD VALUE IF NOT EXISTS 'CUSTOMER';`
  - `ALTER TYPE "deliverycaptain"."SellerOrderStatus" ADD VALUE IF NOT EXISTS 'PACKED';`
  - `CREATE TYPE "deliverycaptain"."InventoryReservationStatus" AS ENUM ('PENDING', 'RESERVED', 'CONFIRMED', 'RELEASED', 'EXPIRED', 'CANCELLED');`
- **Additive Column Extensions on Existing Tables:**
  - `customer_order_groups`: `delivery_address_json`, `delivery_instructions`.
  - `seller_orders`: `fulfilment_mode`, `prep_estimate_minutes`, `rejection_reason`, `cancellation_reason`, `accepted_at`, `preparing_at`, `packed_at`, `ready_at`.
  - `delivery_jobs`: `seller_order_id` (FK -> `seller_orders`), `seller_id`, `branch_id`, `delivery_fee_minor`, `pickup_address_json`, `drop_address_json`, `delivery_instructions`, `package_summary_json`.
  - `carrier_shipments`: `branch_id`, `carrier_adapter_name`, `is_mock_shipment`, `pickup_address_json`, `drop_address_json`, `package_summary_json`.
  - `cod_collections`: `ALTER COLUMN "rider_id" DROP NOT NULL` (enables Phase 4 unassigned `COD_AMOUNT_DUE` obligations before Phase 5 rider assignment).
- **4 New Phase 4 Tables (All in `deliverycaptain` schema):**
  1. `order_items` (`DECIMAL(14,3)` quantity > 0 CHECK, `BIGINT` money >= 0 CHECK).
  2. `inventory_reservations` (`UNIQUE (idempotency_key)`, `quantity > 0` CHECK, `(status, expires_at)` index).
  3. `order_status_history` (immutable transition audit trail indexed on `(order_group_id, created_at DESC)` and `(entity_type, entity_id, created_at DESC)`).
  4. `delivery_tracking_events` (per-delivery tracking timeline indexed on `order_group_id`, `seller_order_id`, and `carrier_shipment_id`).

---

## 3. Offline Prisma Verification Performed

- `pnpm prisma:validate`: **PASSED** (`The schema at prisma\schema.prisma is valid`).
- `pnpm prisma:generate`: **PASSED** (Prisma Client v6.4.1 regenerated cleanly).
- Live PostgreSQL `prisma migrate deploy` & `pnpm test:pg`: **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`**.
