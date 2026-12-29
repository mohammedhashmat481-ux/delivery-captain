# STAGING INFRASTRUCTURE PREPARATION REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Validation Mode:** Static file inspection only (Docker Compose **NOT** executed; no containers created/deleted)

---

## 1. Component Validation Matrix (`docker-compose.staging.yml`)

| Service | Image / Build | Network(s) | Host Port | Health Check | Restart | Log Rotation | Resource Limits / Hardening |
|---|---|---|---|---|---|---|---|
| `postgres` | `postgis/postgis:16-3.4-alpine` | `dc_staging_internal` (`internal: true`) | **NONE** | `pg_isready` (10s×6) | `unless-stopped` | `json-file` (`10m×5`) | Missing `cpus`/`mem_limit`/`no-new-privileges` (add for parity with prod) |
| `redis-live` | `redis:7.4-alpine` | `dc_staging_internal` | **NONE** | `redis-cli ping` | `unless-stopped` | `json-file` (`10m×5`) | Uses `redis-live.conf` (`allkeys-lru`, `256mb`); missing compose limits |
| `redis-queue` | `redis:7.4-alpine` | `dc_staging_internal` | **NONE** | `redis-cli ping` | `unless-stopped` | `json-file` (`10m×5`) | Uses `redis-queue.conf` (`noeviction`, AOF `everysec`, `256mb`); missing compose limits |
| `minio` | `minio/minio:RELEASE.2025-02-28T09-55-16Z` | `dc_staging_internal` | **NONE** | `mc ready local` | `unless-stopped` | `json-file` (`10m×5`) | Missing compose limits |
| `minio-init` | `minio/mc:RELEASE.2025-02-21T16-00-46Z` | `dc_staging_internal` | **NONE** | one-shot | `"no"` | `json-file` (`10m×5`) | Runs `init-buckets.sh` after `minio` healthy |
| `api` | `Dockerfile.api` (`DC_RUNTIME_ROLE=api`) | `dc_staging_internal`, `dc_staging_edge` | `127.0.0.1:5100` | Dockerfile `HEALTHCHECK` (`/health/live`) | `unless-stopped` | `json-file` (`10m×5`) | Non-root `dcuser`; missing `read_only`/compose limits |
| `worker` | `Dockerfile.api` (`DC_RUNTIME_ROLE=worker`) | `dc_staging_internal` | **NONE** | *none (worker loop)* | `unless-stopped` | `json-file` (`10m×5`) | Signal handling active; **`bullmq` package NOT installed yet** |
| `ws` | `Dockerfile.api` (`DC_RUNTIME_ROLE=ws`) | `dc_staging_internal`, `dc_staging_edge` | **NONE** | *none (stub exits immediately!)* | `unless-stopped` | `json-file` (`10m×5`) | **Warning:** `main.ts` WS stub logs & returns (`exit 0`), which causes `unless-stopped` restart loop if started! |

---

## 2. Real Issues Caught in Staging Infrastructure Inspection

1. **`ws` restart loop risk:** In `apps/api/src/main.ts` lines 11–17, `DC_RUNTIME_ROLE=ws` logs ready and `return`s immediately (exiting process). Under `restart: unless-stopped`, `dc-staging-ws` will restart-loop continuously until either kept scaled to `0` (`--scale ws=0`) or kept alive pending full Socket.IO gateway implementation.
2. **Missing packages for real Redis queues & MinIO S3:**
   - `bullmq` is NOT in `apps/api/package.json` (only `ioredis: 5.6.0`).
   - `@aws-sdk/client-s3` / `@aws-sdk/s3-request-presigner` (or `minio`) is NOT in `apps/api/package.json`; `storage.module.ts` binds `MockMinioStorageAdapter`.
3. **Staging compose hardening parity:** `docker-compose.staging.yml` omits `cpus`, `mem_limit`, `security_opt: no-new-privileges:true`, and `read_only: true` + `tmpfs: [/tmp]` that exist in `docker-compose.production.yml`.
4. **Placeholder guard consistency:** `.env.staging.example` uses uppercase `REPLACE_WITH_...` and `0000...` MFA key — `apps/api/src/config/env.ts` (fixed in Phase 13) now rejects both case-insensitively!
5. **Named Volumes Verified Isolated:** `dc_staging_pg_data`, `dc_staging_redis_live_data`, `dc_staging_redis_queue_data`, `dc_staging_minio_data` — distinct from local (`deliverycaptain`) and production (`dc_prod_*`).

---

## 3. Staging Readiness Verdict

**NOT YET READY FOR FULL LIVE `PHASE 12 PASS`.** Before running live staging verification:
1. Obtain isolated staging server & explicit approval.
2. Install/wire `bullmq` (for `OPEN-006`) and `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` or `minio` client (for live MinIO upload/download).
3. Start staging stack with `--scale ws=0` (or keep `ws` alive) until full Socket.IO gateway is wired.
4. Optional recommended tweak: mirror resource limits & `no-new-privileges:true` from `docker-compose.production.yml` into `docker-compose.staging.yml`.
