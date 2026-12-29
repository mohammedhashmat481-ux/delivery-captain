# STAGING DEPLOYMENT APPROVAL CHECKLIST

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Approval Status:** **PENDING OWNER APPROVAL (NOT DEPLOYED)**

---

## 1. Server & Isolation Sign-Off
- [ ] Target isolated staging server hostname/IP provided by owner (NOT Bellary Online production VPS).
- [ ] Read-only audit commands from `STAGING_SERVER_READINESS_AUDIT.md` executed and reviewed.
- [ ] Confirmed ≥ 4 vCPU, ≥ 8 GB RAM, ≥ 50 GB SSD free, Docker Engine + Compose v2 available.
- [ ] Confirmed port `127.0.0.1:5100` free and zero overlap with existing containers, networks, volumes, DBs, or Nginx vhosts.
- [ ] Staging DNS subdomains configured (`staging-api`, `staging-customer`, `staging-seller`, `staging-admin`) pointing strictly to staging host.
- [ ] Firewall allows `80`/`443` + restricted SSH only (`5432`, `6379`, `9000`, `9001`, `5100` blocked externally).

## 2. Repository & Package Sign-Off
- [ ] Git repository initialized (`REPO-001`) and staging commit tagged.
- [ ] `bullmq` installed & wired for durable Redis-Queue jobs (`OPEN-006`).
- [ ] `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (or `minio`) installed & wired for live MinIO (`DEP-002`).
- [ ] `docker-compose.staging.yml` starts with `--scale ws=0` (or `ws` stub updated to stay alive).
- [ ] Optional hardening: add `cpus`, `mem_limit`, `no-new-privileges:true` to `docker-compose.staging.yml`.

## 3. Secrets & Safety Sign-Off
- [ ] Unique staging `.env.staging` created on staging server (`chmod 600`), never committed to Git.
- [ ] All secret placeholders replaced via `openssl rand -hex 32` (never reusing dev/prod values).
- [ ] `DC_APP_ENV=staging`, `DC_RISK_LIMITS_ENV=STAGING_APPROVED`, `DC_ENABLE_SWAGGER=false`.
- [ ] All 5 external provider adapters strictly remain **`mock`** (`payment`, `carrier`, `sms`, `notification`, `payout`).
- [ ] Explicit owner confirmation: zero real payments, payouts, SMS, WhatsApp, or customer emails during staging QA.

## 4. Verification Sign-Off Required Before Leaving Staging
- [ ] `verify-staging-db.sh` passes (`83` tables, `0` `public` refs, PostGIS version present).
- [ ] `prisma migrate status` shows `0` pending / `0` failed; `pnpm --filter @dc/api test:pg` passes.
- [ ] Backup & restore verification drill succeeds on isolated temp DB.
- [ ] Redis-Live (`allkeys-lru`) & Redis-Queue (`noeviction` + AOF) verified; `OPEN-004` & `SEC-OPEN-2` tested.
- [ ] MinIO `dc-private-kyc` anonymous access returns `403`.
- [ ] Browser E2E (3 web apps) & physical Android device tests (2 apps) pass with test accounts.

---

**Owner Approval Block (Complete Before Any Deployment):**
- Approved Staging Host: `______________________`
- Approved Date / Approver: `______________________`
- Approved Window: `______________________`
