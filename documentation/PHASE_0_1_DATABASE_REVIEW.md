# Phase 0.1 — Database & Migration Review

> **Review Type:** Read-Only Principal Database Architect Review  
> **Inspected Sources:** `DATABASE_DESIGN.md`, `RISKS_AND_DEPENDENCIES.md`, and `d:\qelvora.in\bellaryonline\backend\prisma\schema.prisma`  
> **Non-Negotiable Rule:** **The existing production database must NEVER be reset, recreated, dropped, or overwritten. No migrations were generated or executed in Phase 0.1.**

---

## 1. Verified Facts vs Assumptions

### Verified Facts
- Existing Bellary Online PostgreSQL schema (`schema.prisma`, 424 lines) has **20 models** (`User`, `Address`, `Category`, `Product`, `ProductImage`, `ProductVariant`, `PriceHistory`, `Offer`, `Order`, `OrderItem`, `ReturnRequest`, `Booking`, `DeliveryZone`, `StoreSetting`, `HomeAd`, `BookableService`, `AuditLog`, `Review`, `WishlistItem`, `LoyaltyAccount`) and **4 enums** (`UserRole`, `OrderStatus`, `ReturnStatus`, `BookingStatus`).
- All existing IDs use `String @id @default(cuid())`; all existing currency fields use `Decimal(10, 2)`.
- `backend/prisma/` contains **only** `schema.prisma`, `seed.ts`, and `seed-demo.ts` — there is **NO `migrations/` directory**.
- Existing `User.email` is non-null `@unique`; existing `Order` stores `shippingAddress` as unstructured `Json` without `lat`/`lng`; `Order` has only 3 flat payment columns (`paymentMethod`, `paymentStatus`, `paymentRef`).

### Assumptions Requiring Verification on Live VPS (Read-Only)
- **A-DB-01:** The live PostgreSQL schema matches `backend/prisma/schema.prisma` (must verify via `prisma db pull` on a cloned staging snapshot to catch any manual hotfix columns).
- **A-DB-02:** PostgreSQL server version is 15 or 16+ (needed for `UNIQUE NULLS NOT DISTINCT` and modern declarative partitioning) and supports `CREATE EXTENSION postgis`.

---

## 2. Critical Database Review: Flaws, Missing Models & Relationship Issues Found in Phase 0

Our deep review of Phase 0's `DATABASE_DESIGN.md` identified **8 concrete design defects** that must be corrected before writing a single line of Prisma schema in Phase 1:

### Defect DB-01: Rigid 1:1 `Order ↔ Delivery` Relationship (`order_id FK UNIQUE`)
- **Problem:** Phase 0 defined `deliveries.order_id` as `UNIQUE`.
- **Why It Breaks Real Operations:**
  1. A customer **Return Request** (`ReturnRequest`) requires a **reverse-pickup delivery** (`RETURN_PICKUP`) for the SAME `order_id`.
  2. A failed/damaged delivery that requires a **re-attempt or replacement shipment** creates a second delivery for the same `order_id`.
  3. A multi-seller retail checkout split into 2 packages requires multiple deliveries linked to one commercial order/checkout group.
- **Fix:** Change `Order ↔ Delivery` to **1:N** (remove `UNIQUE` on `order_id`, add `delivery_type ENUM('FORWARD', 'RETURN_PICKUP', 'EXCHANGE')` and `attempt_seq INT`, with a partial unique index preventing two concurrent active `FORWARD` deliveries for the same seller fulfilment job).

### Defect DB-02: Duplicate Stock Source of Truth (`Product.stockQty` vs `branch_inventory.stock_qty`)
- **Problem:** Existing Bellary Online Express checkout (`orders.routes.ts`) decrements `Product.stockQty` / `ProductVariant.stockQty`, while Phase 0 added a separate `branch_inventory` table for Seller Web.
- **Why It Breaks:** Updating stock in Seller Web will not prevent overselling in Express checkout (and vice versa), causing phantom stockouts or double-sold items.
- **Fix:** Enforce a single authoritative stock rule:
  - Legacy BellaryNow flagship catalog continues using `Product.stockQty` / `ProductVariant.stockQty` until migrated.
  - Multi-branch Seller items use `branch_inventory` as the sole truth; checkout for multi-branch stores MUST lock and decrement `branch_inventory` (never duplicate quantities in both places).

### Defect DB-03: Missing Critical Financial, Payment, COD & Operational Models
Phase 0 omitted 6 models required for production reliability:

| Missing Model | Why It Is Essential |
| :--- | :--- |
| **`payment_transactions`** | Existing `Order` has only 3 flat fields (`paymentMethod`, `paymentStatus`, `paymentRef`). Real gateways (Razorpay/Cashfree) require storing `gateway_name`, `gateway_order_id`, `gateway_payment_id (UNIQUE)`, `amount_minor`, `status`, `webhook_event_id (UNIQUE)`, raw gateway metadata, and multi-attempt retry history. |
| **`refund_transactions`** | Supports partial/full refunds (cancelled order, rejected item, approved `ReturnRequest`) with gateway refund reference ID, idempotency key, initiator admin, and linked ledger transaction. |
| **`cod_settlements` (Rider Cash Deposits)** | `RIDER_COD_LIABILITY` ledger account tracks how much COD cash a rider holds, but we also need an operational record of *how* they cleared it (UPI deposit ref, hub cash handover receipt, or payout deduction) with audit approval. |
| **`rider_duty_sessions`** | Tracks `went_online_at`, `went_offline_at`, `offline_reason` (`MANUAL`, `HEARTBEAT_TIMEOUT`, `SUSPENDED`), `city_id`, and active hours — essential for minimum-guarantee incentives and shift analytics. |
| **`product_addon_groups` & `product_addon_options`** | Phase 0 put restaurant add-ons into untyped `Product.foodMetaJson`. Storing add-on prices in unstructured JSON makes server-side checkout price validation fragile and vulnerable to client price tampering. Use relational tables for option IDs, prices, min/max selection rules, and availability toggles! |
| **`order_cancellations` & `delivery_tracking_tokens`** | Structured cancellation attribution (`cancelled_by`, `reason_code`, `penalty_minor`, `stock_restored`) and cryptographically random public tracking tokens (`tracking_token UNIQUE`, `expires_at`) for customer & WooCommerce live tracking links. |

### Defect DB-04: PostgreSQL `NULL` Uniqueness Trap on `branch_inventory`
- **Problem:** Phase 0 specified `UNIQUE(branch_id, product_id, variant_id)` where `variant_id` is nullable.
- **PostgreSQL Trap:** Standard SQL/PostgreSQL `UNIQUE` treats `NULL != NULL`, allowing unlimited duplicate inventory rows for simple products without variants!
- **Fix:** Use `UNIQUE NULLS NOT DISTINCT (branch_id, product_id, variant_id)` (PostgreSQL 15+) OR two partial unique indexes (`WHERE variant_id IS NULL` and `WHERE variant_id IS NOT NULL`).

### Defect DB-05: Breaking Existing `User.email` Non-Null Constraint
- **Problem:** Phase 0 proposed making `public."User".email` nullable in Bellary Online's existing table.
- **Risk:** Existing Express TypeScript code and Prisma client in `bellaryonline/backend` expect `User.email: string` (non-null). Altering `User.email` to nullable can break existing Bellary Online builds or runtime code (`user.email.toLowerCase()`).
- **Fix:** **Leave `public."User"` untouched for Bellary Online.** House DeliveryCaptain's own accounts (`dc_users` / `riders` / `sellers` with nullable email and required phone/email check constraint) inside the **`deliverycaptain` schema**! That eliminates any breaking change to Bellary Online's Prisma schema!

### Defect DB-06: Referential Integrity Gaps (Array FKs & Polymorphic FKs)
- **Problem 1:** `store_staff.branch_ids (String[])` cannot enforce foreign-key integrity if a branch is deleted or deactivated.
  - **Fix:** Replace with a normalized join table `store_staff_branches (staff_id FK, branch_id FK, PRIMARY KEY (staff_id, branch_id))`.
- **Problem 2:** `kyc_reviews` (`subject_type`, `subject_id`) and `payout_accounts` (`owner_type`, `owner_id`) use untyped polymorphic FKs that PostgreSQL cannot validate.
  - **Fix:** Use explicit nullable foreign keys (`rider_id FK NULL`, `seller_id FK NULL`) with a PostgreSQL `CHECK ((rider_id IS NOT NULL)::int + (seller_id IS NOT NULL)::int = 1)` constraint.

### Defect DB-07: Duplicate Money Storage & Currency Type Mismatch
- **Problem:** Existing Bellary Online tables use `Decimal(10, 2)` (rupees), while DeliveryCaptain ledger uses `BIGINT` minor units (paise). Additionally, Phase 0 put `commissionAmount` and `netSellerPayable` on `Order` *and* in `ledger_entries`.
- **Fix:**
  - Keep Bellary Online `public.*` tables in `Decimal(10, 2)` untouched.
  - Keep ALL DeliveryCaptain `deliverycaptain.*` financial tables strictly in **`BIGINT` minor units (paise)** with an explicit deterministic converter at the Bellary Online adapter boundary (`Math.round(Number(decimalStr) * 100)` using exact integer string parsing, never binary float multiplication).
  - Treat `ledger_entries` as the sole financial truth; store only a `settlement_snapshot` read-model when needed, never editable balance columns on `Order`.

### Defect DB-08: Missing `order_source` & External Idempotency Hardening
- **Evaluation:** Phase 0's `integration_channels`, `webhook_inbox (UNIQUE(channel_id, external_delivery_id))`, and `external_order_links (UNIQUE(channel_id, external_order_id))` are well-structured, **but** `external_order_links` should link directly to `deliverycaptain.fulfilment_orders` (not strictly `public."Order"`), so WooCommerce & independent website orders do NOT pollute Bellary Online's retail `Order` table or distort Bellary Online's P&L reports!
  - **Huge insight:** Separating `deliverycaptain.fulfilment_orders` (canonical orders from *any* source: Bellary Online, WooCommerce, Partner API, Manual Ops) from Bellary Online's `public."Order"` prevents WooCommerce external deliveries from corrupting Bellary Online's own store P&L and GST reports!

---

## 3. Recommended Schema Isolation Strategy (Single DB Server, Two Logical Schemas)

| Schema (Same PostgreSQL Instance) | Owner | Tables | Migration Tooling |
| :--- | :--- | :--- | :--- |
| **`public`** | Bellary Online (Existing) | Existing 20 tables (`User`, `Product`, `Order`, `AuditLog`, etc.) — **zero destructive changes**; only strictly additive, baselined enhancements when needed (e.g., `payment_transactions` or `outbox_events`). | Bellary Online Prisma (baselined safely in staging first) |
| **`deliverycaptain`** | DeliveryCaptain (New) | All DeliveryCaptain tables (`cities`, `service_zones`, `dc_users`, `auth_sessions`, `sellers`, `stores`, `store_branches`, `store_staff_branches`, `branch_inventory`, `product_addon_groups`, `riders`, `rider_duty_sessions`, `rider_documents`, `fulfilment_orders`, `deliveries`, `delivery_stops`, `delivery_offers`, `delivery_verifications`, `rider_location_history` partitioned, `ledger_*`, `cod_settlements`, `payouts`, `support_tickets`, `integration_channels`, `webhook_inbox`, `dc_audit_logs`). | DeliveryCaptain Prisma (`multiSchema` / dedicated schema migrations) |

**Why this solves almost every Phase 0 migration risk:** DeliveryCaptain's Prisma migrations operate cleanly inside the `deliverycaptain` schema without touching or locking Bellary Online's live `public` tables, while still residing on the same PostgreSQL cluster (zero second DB server overhead, atomic outbox bridge possible, and trivially extractable to a standalone PostgreSQL server in Stage 3–4 if DeliveryCaptain scales independently!).

---

## 4. Safe Zero-Reset Prisma Migration Baseline Procedure (For Future Phase 1)

Because `d:\qelvora.in\bellaryonline\backend\prisma\` currently has **no `migrations/` directory**, running `prisma migrate dev` directly against production would prompt a **database reset** and destroy live data! The following mandatory procedure MUST be followed in Phase 1 (documented here only — **NOT executed in Phase 0.1**):

1. **Step 1 — Read-Only Production Backup:** Take a full logical backup (`pg_dump -Fc`) AND a schema-only dump (`pg_dump --schema-only`) of the production PostgreSQL database. Verify the dump file is readable and non-empty.
2. **Step 2 — Restore to Isolated Staging Database:** Restore the backup into a completely separate staging PostgreSQL database (never run schema experiments against production).
3. **Step 3 — Drift Inspection on Staging:** Run `npx prisma db pull` against the staging database in a scratch copy and diff against `backend/prisma/schema.prisma` to detect any undocumented columns, constraints, or indexes currently in production.
4. **Step 4 — Generate Baseline Migration SQL (No Reset):**
   - Create `prisma/migrations/00000000000000_baseline/migration.sql` using `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`.
   - Inspect every line of `migration.sql` manually to confirm zero `DROP` / `TRUNCATE` statements.
5. **Step 5 — Mark Baseline Applied Without Executing DDL:**
   - On staging, run `npx prisma migrate resolve --applied "00000000000000_baseline"`.
   - Run `npx prisma migrate status` and confirm Prisma reports *"Database schema is up to date!"* with **zero data modified**.
6. **Step 6 — Test Additive Migrations & Rollback on Staging:**
   - Apply the `CREATE SCHEMA IF NOT EXISTS deliverycaptain;` and new DeliveryCaptain migrations on staging.
   - Run full regression tests on Bellary Online `/api/v1` storefront and all 12 Super Admin pages against staging.
7. **Step 7 — Controlled Production Rollout:**
   - Take a fresh pre-deploy production snapshot.
   - Run `prisma migrate resolve --applied "00000000000000_baseline"` (one-time) followed by `prisma migrate deploy` (non-interactive, never resets) during a low-traffic window, using `CREATE INDEX CONCURRENTLY` for any new index on existing large `public` tables.

---

## 5. Unresolved Database Questions Requiring User Approval

1. **PostgreSQL Version & PostGIS Confirmation:** Confirm PostgreSQL version on the VPS and whether installing `PostGIS` is permitted.
2. **Schema Separation Approval:** Approve placing all new DeliveryCaptain tables in a dedicated `deliverycaptain` PostgreSQL schema inside the existing PostgreSQL database instance (leaving `public` untouched except for baselining and minimal additive hooks).
3. **P&L Isolation for External Orders:** Confirm that external WooCommerce / independent store deliveries should live in `deliverycaptain.fulfilment_orders` so they do NOT mix into Bellary Online's own store `public."Order"` P&L report.
