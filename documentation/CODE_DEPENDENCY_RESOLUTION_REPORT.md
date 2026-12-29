# CODE & DEPENDENCY RESOLUTION REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Scope:** Git initialization, missing package resolution (`DEP-001`, `DEP-002`), Redis security, WebSocket runtime, `OPEN-003`, `OPEN-005` — code-level only (no staging/production deployment, no local Docker, no Phase 14/15).

---

## 1. Git Initialization Summary (`REPO-001`)

| Item | Result |
|---|---|
| Repository Root | `D:\qelvora.in\delivery captain` |
| Branch | `main` |
| Hardened `.gitignore` | Blocks `.env`, `.env.*` (except `*.example`), `*.keystore`, `*.jks`, `*.p12`, `*.pem`, `*.key`, `*.crt`, `*.dump`, `*.dump.sha256`, `google-services.json`, `GoogleService-Info.plist`, `dist/`, `build/`, `.vite/`, and generated Android/iOS folders |
| Secret Files Found Pre-Init | `0` real `.env` or key/keystore files (only `*.example` templates) |
| Baseline Commit | `378631f chore: baseline DeliveryCaptain repository before Phase 12/13 code blocker resolution` |
| Bellary Online (`D:\qelvora.in\bellaryonline`) | Untouched (`36b0e95`, clean) |

---

## 2. Packages Added (`apps/api/package.json`)

| Dependency | Version Range | Purpose | Blockers Addressed |
|---|---|---|---|
| `bullmq` | `^6.9.4` | Durable Redis-Queue job queues, workers, retries, backoff, job scheduler | `DEP-001`, `OPEN-006` |
| `@aws-sdk/client-s3` | `^3.1198.0` | Real S3-compatible MinIO object upload, download, delete | `DEP-002` |
| `@aws-sdk/s3-request-presigner` | `^3.1198.0` | Real S3v4 presigned PUT/GET URLs | `DEP-002` |

Existing `ioredis: 5.6.0` retained and reused for Redis-Live & Redis-Queue connections. Lockfile (`pnpm-lock.yaml`) updated cleanly with `corepack pnpm --filter @dc/api add ...`.

---

## 3. Environment Variables Added (`apps/api/src/config/env.ts`)

| Variable | Default | Purpose |
|---|---|---|
| `DC_WS_PORT` | `5101` | Listening port for `DC_RUNTIME_ROLE=ws` lifecycle server |
| `DC_REDIS_ENABLE_LIVE` | `false` | Enables live BullMQ `Queue`/`Worker` against Redis-Queue |
| `DC_REDIS_SECURITY_MODE` | `in-memory` | Selects `in-memory` (local/test) or `redis` (staging/prod Redis-Live) |
| `DC_RATE_LIMIT_FAIL_MODE` | `closed` | `closed` (default, `503` on Redis outage) or `open` (low-risk opt-in only) |
| `DC_INVENTORY_EXPIRY_INTERVAL_MS` | `60000` | Repeatable BullMQ interval for stale reservation expiry |
| `DC_ENABLE_MODE_C_CHECKOUT` | `false` | Opt-in flag for Mode C checkout (`false` preserves Phase 4 deferred contract) |
| `DC_STORAGE_DRIVER` | `mock` | Selects `mock` (`MockMinioStorageAdapter`) or `minio` (`RealMinioS3StorageAdapter`) |
