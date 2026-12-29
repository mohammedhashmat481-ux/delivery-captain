# Phase 2 — PostgreSQL Migration Report

> **Migration Directory:** `apps/api/prisma/migrations/`  
> **Migration Lock:** `apps/api/prisma/migrations/migration_lock.toml` (`provider = "postgresql"`)  
> **Schema Validation (`prisma validate`):** **PASS**  
> **Client Generation (`prisma generate` v6.4.1):** **PASS**  
> **Live Migration Execution (`prisma migrate deploy`):** **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`**

---

## 1. Reproducible Migration History

| # | Migration Folder | Size | Contents | `public` Schema Refs | Destructive Drops |
| :-: | :--- | :---: | :--- | :---: | :---: |
| 1 | `20261228000000_init_deliverycaptain_foundation/migration.sql` | 21,270 bytes | Creates `deliverycaptain` schema, 12 enums, 20 foundational tables (Users/RBAC/Auth/MFA/Audit/Idempotency/Outbox/RiskLimits/Ledger/Local COD/Courier COD/Settlements), unique indexes, and DB `CHECK` constraints. | **0 (`False`)** | **0 (`False`)** |
| 2 | `20261228010000_phase2_core_domain_persistence/migration.sql` | 22,894 bytes | Forward-only additive migration: adds 14 enums, aligns 4 Phase 1B tables (`auth_sessions`, `cod_collections`, `courier_cod_accounts`, `seller_payables`), adds 10 core domain tables (`seller_tenants`, `seller_branches`, `rider_profiles`, `customer_order_groups`, `seller_orders`, `fulfilment_groups`, `delivery_jobs`, `carrier_shipments`, `payment_records`, `refund_records`), PostGIS `geometry(Point, 4326)` + `GIST` spatial indexes, `users.seller_id` FK, BIGINT money `CHECK` constraints, and `refund_records` Maker-Checker `CHECK`. | **0 (`False`)** | **0 (`False`)** |

---

## 2. Schema-to-Migration Consistency Verification

Direct PowerShell inspection verified exact 1:1 structural parity:
- **Prisma `schema.prisma` Models:** `30` == **Combined SQL `CREATE TABLE` Statements:** `30`
- **Prisma `schema.prisma` Enums:** `26` == **Combined SQL `CREATE TYPE` Statements:** `26`
- **Bellary Online `public` Schema Touch:** `0` references across both migration files.
- **PostGIS Preservation:** `seller_branches.location` and `rider_profiles.last_location` use `geometry(Point, 4326)` with `USING GIST` spatial indexes, relying on PostGIS enabled by `infrastructure/postgres/01-init-deliverycaptain.sh` so least-privilege app roles never require PostgreSQL superuser rights during `prisma migrate deploy`.

---

## 3. Execution Policy & Current Blocker

- **Current Host Status:** **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** (Docker Desktop is intentionally NOT installed on Windows per Phase 2 safety restrictions, and no remote/VPS database was touched).
- **Authorized Execution Command (Once Isolated Local PostgreSQL 16 + PostGIS Is Available):**
  ```powershell
  npx --yes pnpm@9.15.4 prisma:migrate:local
  npx --yes pnpm@9.15.4 --filter @dc/api prisma:seed
  npx --yes pnpm@9.15.4 test:pg
  ```
- **Forbidden Commands:** Never run `prisma migrate reset`, `prisma db push`, or any command targeting `bellaryonline` or production databases.
