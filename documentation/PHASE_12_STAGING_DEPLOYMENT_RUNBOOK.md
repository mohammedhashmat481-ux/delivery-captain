# PHASE 12 — STAGING DEPLOYMENT RUNBOOK

**Project:** DeliveryCaptain  
**Target:** Isolated Staging Server ONLY (NEVER Bellary Online production VPS/DB)  
**Status:** **PREPARED — NOT EXECUTED** (requires explicit owner authorization)

---

## 1. Pre-Deployment Safety Checklist

- [ ] Confirm dedicated isolated staging host/VM or fully isolated Docker namespace (do NOT share DB, Redis, MinIO, Nginx server blocks, or volumes with Bellary Online).
- [ ] Confirm DNS points staging subdomains only to staging host (`staging-api`, `staging-customer`, `staging-seller`, `staging-admin`).
- [ ] Generate unique random staging secrets (never reuse dev or production values):
  - `openssl rand -hex 32` for `DC_JWT_ACCESS_SECRET`, `DC_MFA_ENCRYPTION_KEY`, `DC_WEBHOOK_HMAC_SECRET`.
  - Strong unique passwords for `DC_PG_SUPERPASS`, `DC_PG_APP_PASS`, `DC_REDIS_LIVE_PASSWORD`, `DC_REDIS_QUEUE_PASSWORD`, `DC_MINIO_ROOT_PASSWORD`, `DC_MINIO_APP_SECRET_KEY`.
- [ ] Copy `.env.staging.example` → `.env.staging` (`chmod 600 .env.staging`), verify `DC_APP_ENV=staging`, `DC_RISK_LIMITS_ENV=STAGING_APPROVED`, `DC_ENABLE_SWAGGER=false`, and all 5 adapter vars remain `mock`.
- [ ] Confirm firewall blocks direct public access to ports `5432`, `55432`, `6379`, `56379`, `56380`, `9000`, `9001`, `5100` (only `80`/`443` via TLS reverse proxy).

---

## 2. Isolated Staging Bring-Up Procedure

```sh
# 1. Start ONLY isolated DeliveryCaptain staging stack
docker compose -p deliverycaptain-staging --env-file .env.staging -f docker-compose.staging.yml up -d --build

# 2. Verify all healthchecks turn healthy
docker compose -p deliverycaptain-staging -f docker-compose.staging.yml ps

# 3. Verify PostgreSQL, PostGIS, and `public` schema isolation (non-destructive)
docker compose -p deliverycaptain-staging -f docker-compose.staging.yml exec -T api \
  sh -c 'cd /app && node -e "console.log(\"API container ready\")"'
sh infrastructure/postgres/verify-staging-db.sh
```

---

## 3. Repeatable Non-Destructive Staging Migration & Seed Procedure

```sh
# 1. Take backup BEFORE running any migration (for existing staging DBs)
sh infrastructure/postgres/backup-staging.sh

# 2. Apply forward-only Prisma migrations strictly to schema=deliverycaptain
docker compose -p deliverycaptain-staging --env-file .env.staging -f docker-compose.staging.yml \
  exec -T api pnpm exec prisma migrate deploy

# 3. Verify migration status (must show 0 pending, 0 failed)
docker compose -p deliverycaptain-staging --env-file .env.staging -f docker-compose.staging.yml \
  exec -T api pnpm exec prisma migrate status

# 4. Run idempotent staging reference seed (17 roles, 7 categories, STAGING_APPROVED limits)
docker compose -p deliverycaptain-staging --env-file .env.staging -f docker-compose.staging.yml \
  exec -T api npx tsx prisma/seed-staging.ts
```

> [!CAUTION]
> NEVER run `prisma migrate reset`, `prisma db push --force-reset`, or any destructive SQL against staging or production databases.

---

## 4. Post-Deployment Verification Checks

1. **API Health:**
   - `GET http://127.0.0.1:5100/api/dc/v1/health/live` → `200 ALIVE` (`appEnv: staging`, `adapters.*: mock`)
   - `GET http://127.0.0.1:5100/api/dc/v1/health/startup` → `200 STARTED`
   - `GET http://127.0.0.1:5100/api/dc/v1/health/ready` → `200 READY` (`postgres`, `redisLive`, `redisQueue`, `minio` all `UP`)
2. **Real PostgreSQL Integration Test:** Run `pnpm --filter @dc/api test:pg` against isolated staging test DB.
3. **MinIO Bucket ACL Check:** Confirm anonymous `GET` on `dc-private-kyc` returns `403 Access Denied`; confirm signed URL works until expiry.
4. **TLS Reverse Proxy:** Configure HTTPS with HSTS, CSP headers for web SPAs, `X-Forwarded-For` / `X-Forwarded-Proto`, and forward `/api/dc/v1` to `http://127.0.0.1:5100`.
5. **Frontend Staging Builds:** Set `VITE_DC_API_URL` from each app's `.env.staging.example`, run `pnpm build:web`, publish static `dist/` behind staging HTTPS origins listed in `DC_CORS_ORIGINS`.
6. **Android Staging Builds:** Set `EXPO_PUBLIC_DC_API_URL` to HTTPS staging API URL (never `10.0.2.2` on physical devices) and build via authorized EAS / Gradle environment.

---

## 5. Backup, Recovery & Rollback

- **Backup:** Schedule `infrastructure/postgres/backup-staging.sh` daily (`pg_dump --schema=deliverycaptain --format=custom` + SHA-256 checksum). Store encrypted off-host.
- **Restore Test (isolated DB only):**
  ```sh
  sha256sum -c deliverycaptain_staging_<STAMP>.dump.sha256
  pg_restore --username="$DC_PG_SUPERUSER" --dbname="deliverycaptain_staging_restore" --schema=deliverycaptain --no-owner --no-privileges deliverycaptain_staging_<STAMP>.dump
  ```
- **Application Rollback:** Redeploy previous immutable container image tag; forward-only migrations require backward-compatible code or restore from pre-migration backup on isolated staging DB.

---

## 6. Explicit Stop & Do-Not-Touch Rules

- Do NOT run these commands against production or Bellary Online infrastructure.
- Do NOT enable real payment, payout, SMS, WhatsApp, or voice-call providers during Phase 12 staging verification.
