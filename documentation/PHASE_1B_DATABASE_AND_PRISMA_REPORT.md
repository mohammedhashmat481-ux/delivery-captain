# Phase 1B — Database & Prisma Foundation Report

> **Schema File:** `apps/api/prisma/schema.prisma`  
> **Initial Migration:** `apps/api/prisma/migrations/20261228000000_init_deliverycaptain_foundation/migration.sql`  
> **Prisma Validation:** **PASS** (`prisma validate` + `prisma generate` Prisma Client `v6.4.1`)  
> **Live Local Migration Execution (`prisma migrate deploy`):** **`BLOCKED`** (Docker Engine not installed on host; `dc-local-postgres` could not be started on this machine). **Zero** migrations were executed against Bellary Online or any remote database.

---

## 1. Schema Ownership & Isolation Strategy

- **Dedicated Schema:** `datasource db { schemas = ["deliverycaptain"] }` with `@@schema("deliverycaptain")` on every single model and enum.
- **Bellary Online `public` Schema Untouched:** `public` is neither declared in `schema.prisma` nor writable by the local PostgreSQL app user (`infrastructure/postgres/01-init-deliverycaptain.sh` explicitly revokes `CREATE ON SCHEMA public`).
- **Migration Ownership:** DeliveryCaptain owns exclusively migrations inside `apps/api/prisma/migrations/` targeting the `deliverycaptain` schema. Future staging/production runs MUST use `prisma migrate deploy` only (never `prisma migrate dev` or `prisma db push`) after completing Phase 0.4 Gate B backup & baseline checks.

---

## 2. Implemented Models (`deliverycaptain` Schema — 18 Models)

| Category | Models | Key DB Constraints & Financial Integrity Rules |
| :--- | :--- | :--- |
| **Auth, RBAC & MFA** | `User`, `Role`, `Permission`, `UserRole`, `RolePermission`, `AuthSession`, `AdminMfa` | `CHECK (email IS NOT NULL OR phone_e164 IS NOT NULL)`; `refresh_token_hash UNIQUE` (never plaintext); `token_family_id` indexed for reuse revocation. |
| **Governance & Reliability** | `AuditLog`, `IdempotencyRecord`, `OutboxEvent`, `RiskLimitConfig` | `RiskLimitConfig` defaults to `LOCAL_DEV_TEST_ONLY` + `approved_for_production = false`; `CHECK (value_minor_or_int >= 0)`. |
| **Double-Entry Ledger** | `LedgerAccount`, `LedgerTransaction`, `LedgerEntry` | All money columns `BIGINT` paise; `CHECK (amount_minor > 0)`; `idempotency_key UNIQUE`; `reverses_transaction_id UNIQUE`; `ON DELETE RESTRICT` on entries. |
| **Local Rider COD** | `CodCollection`, `CashHandoverBatch` | `CodCollection.delivery_job_id UNIQUE` + `idempotency_key UNIQUE` prevent duplicate local cash collection; non-negative `CHECK` constraints. |
| **Courier Partial Remittance COD** | `CourierCodAccount`, `CourierRemittanceTransaction` | **`CourierCodAccount` (1 per `carrier_shipment_id UNIQUE`) → 1:N `CourierRemittanceTransaction` (NO unique constraint on `carrier_shipment_id`!)** supporting multiple partial remittances (e.g., ₹1,200 + ₹800 = ₹2,000); enforces `provider_remittance_ref UNIQUE` and `idempotency_key UNIQUE`. |
| **Seller Settlements** | `SellerPayable`, `SellerSettlement` | `SellerPayable.seller_order_id UNIQUE`; **`CHECK (approved_by_admin_id IS NULL OR approved_by_admin_id <> created_by_admin_id)`** enforces Maker-Checker directly inside PostgreSQL! |
