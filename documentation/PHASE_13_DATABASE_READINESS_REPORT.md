# PHASE 13 — DATABASE READINESS REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Schema & Migration Readiness:** **PASS (Static / Config)**  
**Live PostgreSQL Execution:** **BLOCKED / NOT VERIFIED** (no PostgreSQL or Docker available locally; no production DB provisioned)

---

## 1. Compatibility & Schema Parity Verification

| Check | Result | Evidence |
|---|---|---|
| PostgreSQL + PostGIS target image | `postgis/postgis:16-3.4-alpine` | Pinned in `docker-compose.production.yml` |
| Prisma CLI & Client version | `6.4.1` | `apps/api/package.json` |
| `prisma validate` | **PASS** | Validated against `schema=deliverycaptain` URL |
| Migration count | `10` | `apps/api/prisma/migrations/` |
| Model / Table parity | **`83 / 83`** | `CREATE TABLE "deliverycaptain".` matches Prisma models |
| Enum / Type parity | **`60 / 60`** | `CREATE TYPE "deliverycaptain".` matches Prisma enums |
| `public` schema references | **`0`** | `SqlPublicRefs=0`, `SchemaPublicRefs=0` |

---

## 2. Isolation & Access Control Guarantees

- **Dedicated database:** `deliverycaptain_prod` (never `bellaryonline`, `deliverycaptain_dev`, or `deliverycaptain_staging`).
- **Least-privilege role:** `infrastructure/postgres/01-init-deliverycaptain.sh` creates `dc_app_prod`, authorizes schema `deliverycaptain`, and executes `REVOKE CREATE ON SCHEMA public FROM PUBLIC` and `FROM dc_app_prod`.
- **Credential isolation:** `apps/api/src/config/env.ts` refuses `deliverycaptain_dev`, `deliverycaptain_staging`, `bellaryonline`, and `schema=public` when `DC_APP_ENV=production`.
- **Production reference seed:** `apps/api/prisma/seed-production.ts` requires `DC_APP_ENV=production` + `DC_RISK_LIMITS_ENV=PRODUCTION_OWNER_APPROVED`, verified via runtime refusal check (`EXIT=1` when invoked with `staging`).

---

## 3. Connection Pooling, Transactions & Indexes

- **Connection pooling:** `DC_DB_POOL_MAX=20` aligned with `connection_limit=20&pool_timeout=10` in `.env.production.example`. Alert triggers at `> 16` active connections (`prometheus-rules.yml.example`).
- **Transaction handling:** Prisma interactive transactions enforced for checkout order splitting, inventory reservation, COD handover verification, courier remittance reconciliation, and double-entry ledger writes (verified across `phase2`–`phase12` tests).
- **Indexes:** Declared in Prisma schema & migrations; `verify-production-db.sh` queries `pg_indexes` count and `_prisma_migrations` status after deployment. Live `EXPLAIN ANALYZE` verification for PostGIS spatial & storefront queries (`OPEN-005`) remains pending live DB access.

---

## 4. Backup & Recovery Readiness

- **Backup script:** `infrastructure/postgres/backup-production.sh`
  - Refuses `bellaryonline`, `*dev*`, and `*staging*`.
  - Runs custom-format compressed `pg_dump --schema=deliverycaptain --compress=9 --no-owner --no-privileges`.
  - Sets `chmod 700` dir / `chmod 600` files, verifies archive integrity with `pg_restore --list`, emits SHA-256 checksum, and prunes local archives older than `RETENTION_DAYS` (default `30`).
  - Operator MUST copy backups encrypted off-host (object storage with SSE & versioning).
- **Recovery rule:** Never run `prisma migrate reset` or destructive SQL on production. Restore only from verified pre-migration dumps into an isolated recovery DB first for validation.
- **Recommended RPO / RTO for Pilot:** RPO ≤ 24 hours (daily dump, upgrade to WAL archiving/hourly dumps before scaling); RTO ≤ 2 hours.
