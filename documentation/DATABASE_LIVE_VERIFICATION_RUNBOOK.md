# DATABASE LIVE VERIFICATION RUNBOOK

**Project:** DeliveryCaptain (Bellary Online)  
**Target:** Isolated `deliverycaptain_staging` database ONLY (NEVER Bellary Online or production)  
**Status:** **PREPARED — NOT EXECUTED** (requires authorized staging server + PostgreSQL 16 + PostGIS)

---

## 1. Static Migration & Safety Audit (Verified Locally)

| Migration | Tables | Enums | Indexes | Notes |
|---|---:|---:|---:|---|
| `20261228000000_init_deliverycaptain_foundation` | 20 | 11 | 49 | Users, roles, auth, MFA, ledger, COD, outbox |
| `20261228010000_phase2_core_domain_persistence` | 10 | 15 | 37 | Core domain persistence |
| `20261228020000_phase3_seller_catalogue_inventory` | 15 | 8 | 33 | Sellers, branches, catalogue, inventory |
| `20261228030000_phase4_checkout_fulfilment_reservations` | 4 | 1 | 13 | Checkout, orders, reservations |
| `20261228040000_phase5_rider_dispatch_pod_returns` | 8 | 6 | 16 | Riders, dispatch, POD, returns |
| `20261228050000_phase6_cod_reconciliation_settlements` | 1 | 2 | 5 | COD reconciliation & settlements |
| `20261228060000_phase7_third_party_courier_logistics` | 8 | 6 | 25 | Couriers, AWB, remittances |
| `20261228070000_phase8_customer_experience_and_notifications` | 5 | 2 | 8 | Customer carts, addresses, notifications |
| `20261228080000_phase9_super_admin_platform_support_and_roles` | 2 | 3 | 5 | Support cases & notes |
| `20261228090000_phase10_hub_operations_and_consolidation` | 10 | 6 | 27 | Hubs & Mode C consolidation |
| **TOTAL** | **83** | **60** | **218** | **82 `FOREIGN KEY` constraints**, **`0` destructive SQL**, **`0` `public` refs** |

*Extensions (`postgis`, `pgcrypto`) and least-privilege `dc_app_staging` role (revoking `CREATE` on `public`) are provisioned by `infrastructure/postgres/01-init-deliverycaptain.sh`.*

---

## 2. Exact Staging Commands (Post-Approval Only — Non-Destructive)

### A. Connectivity, Version, PostGIS & Isolation Check
```sh
export DATABASE_URL="postgresql://dc_app_staging:<PASS>@127.0.0.1:5432/deliverycaptain_staging?schema=deliverycaptain"
sh infrastructure/postgres/verify-staging-db.sh
```
Expected: `PostGIS_Version()` returned, `deliverycaptain_tables = 83` (after migration), `public_dc_tables = 0`.

### B. Migration Deployment (Forward-Only)
```sh
docker compose -p deliverycaptain-staging --env-file .env.staging -f docker-compose.staging.yml \
  exec -T api pnpm exec prisma migrate deploy

docker compose -p deliverycaptain-staging --env-file .env.staging -f docker-compose.staging.yml \
  exec -T api pnpm exec prisma migrate status

docker compose -p deliverycaptain-staging --env-file .env.staging -f docker-compose.staging.yml \
  exec -T api npx tsx prisma/seed-staging.ts
```

### C. Real PostgreSQL Integration Suite
```sh
# Point DC_TEST_DATABASE_URL strictly to an isolated test DB (NEVER production or Bellary Online)
export DATABASE_URL="postgresql://dc_app_staging:<PASS>@<STAGING_PG_HOST>:5432/deliverycaptain_staging_test?schema=deliverycaptain"
pnpm --filter @dc/api test:pg
```

### D. `EXPLAIN ANALYZE` Query Checks (Read-Only)
```sql
EXPLAIN ANALYZE SELECT id, name, status FROM deliverycaptain.products WHERE status = 'APPROVED' LIMIT 20;
EXPLAIN ANALYZE SELECT id, branch_id, available_quantity FROM deliverycaptain.branch_inventory WHERE branch_id = '<BRANCH_ID>';
EXPLAIN ANALYZE SELECT id, status FROM deliverycaptain.seller_orders WHERE seller_id = '<SELLER_ID>' ORDER BY created_at DESC LIMIT 20;
EXPLAIN ANALYZE SELECT id, status FROM deliverycaptain.delivery_jobs WHERE rider_profile_id = '<RIDER_ID>' ORDER BY created_at DESC LIMIT 20;
```

### E. Non-Destructive Backup & Isolated Restore Verification
```sh
# Backup (creates compressed dump + SHA-256 checksum)
DC_PG_SUPERUSER=dc_admin_staging DC_PG_DB=deliverycaptain_staging sh infrastructure/postgres/backup-staging.sh

# Restore into a SEPARATE temporary verification database (NEVER overwrite staging)
sha256sum -c /var/backups/deliverycaptain-staging/deliverycaptain_staging_<STAMP>.dump.sha256
createdb -U dc_admin_staging deliverycaptain_staging_restore_check
pg_restore -U dc_admin_staging -d deliverycaptain_staging_restore_check \
  --schema=deliverycaptain --no-owner --no-privileges \
  /var/backups/deliverycaptain-staging/deliverycaptain_staging_<STAMP>.dump
psql -U dc_admin_staging -d deliverycaptain_staging_restore_check \
  -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='deliverycaptain' AND table_type='BASE TABLE';"
# Expected: 83
```

---

## 3. Prohibited Commands

- NEVER run `prisma migrate reset`, `prisma db push --force-reset`, `DROP SCHEMA`, `TRUNCATE`, or `DELETE` against staging or production databases.
