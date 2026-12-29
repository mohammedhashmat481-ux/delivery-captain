# PHASE 12 — ENVIRONMENT CONFIGURATION REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-29

---

## 1. Environment Files Prepared (Zero Secrets Committed)

| File | Target Component | Purpose |
|---|---|---|
| `.env.staging.example` | Root / Docker Compose Staging | Complete isolated staging variable template (mock adapters enforced, `STAGING_APPROVED` limits, strong secret placeholders) |
| `apps/api/.env.staging.example` | Backend API / Worker / WS | Staging API runtime template |
| `apps/customer-web/.env.staging.example` | Customer Web (React + Vite) | `VITE_DC_API_URL` staging override template |
| `apps/seller-web/.env.staging.example` | Seller Web (React + Vite) | `VITE_DC_API_URL` staging override template |
| `apps/operations-admin/.env.staging.example` | Super Admin / Ops Web (React + Vite) | `VITE_DC_API_URL` staging override template |
| `apps/customer-android/.env.staging.example` | Customer Android (Expo) | `EXPO_PUBLIC_DC_API_URL` staging HTTPS override template |
| `apps/rider-android/.env.staging.example` | Rider Android (Expo) | `EXPO_PUBLIC_DC_API_URL` staging HTTPS override template |

---

## 2. Backend Startup Validation (`apps/api/src/config/env.ts`)

Added and verified strict Zod schema + fail-fast guards:

| Variable | Validation / Default | Staging / Production Enforcement |
|---|---|---|
| `NODE_ENV` | `development \| test \| production` (`development`) | `production` enables strict guards |
| `DC_APP_ENV` | `local \| staging \| production` (`local`) | `staging` and `production` enforce full secret/CORS/Redis/MinIO checks |
| `DC_RISK_LIMITS_ENV` | `RiskLimitEnvironment` (`LOCAL_DEV_TEST_ONLY`) | `LOCAL_DEV_TEST_ONLY` refused in staging/prod; `PRODUCTION_OWNER_APPROVED` required in prod |
| `DC_CORS_ORIGINS` | Comma-separated origins (incl. `5174`, `5175`, `5176` locally) | Empty or wildcard `*` refused in staging/prod |
| `DC_TRUST_PROXY` | `true \| false` (`false`) | Passed to Fastify adapter (`true` behind HTTPS reverse proxy) |
| `DC_COOKIE_SECURE` | `true \| false` (`false`) | `true` recommended in staging/prod HTTPS |
| `DC_ENABLE_SWAGGER` | `true \| false` (`true`) | Forced off whenever `NODE_ENV=production` or `DC_APP_ENV=production` |
| `DC_LOG_LEVEL` | `trace..fatal` (`info`) | Structured Pino logging level |
| `DC_SHUTDOWN_TIMEOUT_MS` | `1000..60000` (`15000`) | Graceful worker/app shutdown budget |
| `DC_DB_POOL_MAX` | `2..100` (`15`) | Connection pooling guidance (match `connection_limit=` in `DATABASE_URL`) |
| `DATABASE_URL` | PostgreSQL URL (`schema=deliverycaptain`) | Refuses `bellaryonline` and `schema=public` in **all** environments |
| `DC_REDIS_LIVE_PASSWORD` / `DC_REDIS_QUEUE_PASSWORD` | String | **Required** (non-empty) in staging and production |
| `DC_BULLMQ_PREFIX` / `DC_BULLMQ_CONCURRENCY` | `dc` / `5` | Queue namespace isolation & worker concurrency cap |
| `DC_MINIO_ENDPOINT` | Valid URL (`http://127.0.0.1:59000`) | Internal staging service URL only |
| `DC_MINIO_APP_SECRET_KEY` | Non-root app secret | Default/placeholder values refused in staging/prod |
| `DC_JWT_ACCESS_SECRET` | Min 32 chars | Default/placeholder values refused in staging/prod |
| `DC_JWT_ACCESS_TTL_SECONDS` | `60..3600` (`900`) | Short-lived HS256 JWT (15 min) |
| `DC_REFRESH_TOKEN_TTL_DAYS` | `1..90` (`30` local / `14` staging template) | Rotating hashed refresh tokens |
| `DC_MFA_ENCRYPTION_KEY` | 64-char hex (32 bytes) | Default `0123...` and all-zero `0000...` refused in staging/prod |
| `DC_WEBHOOK_HMAC_SECRET` | Min 16 chars | Default/placeholder values refused in staging/prod |
| `DC_PAYMENT/CARRIER/SMS/NOTIFICATION/PAYOUT_ADAPTER` | Enum `'mock'` | Locked to mock adapters during Phase 12 |

---

## 3. Application-to-Backend Base URL Wiring

- **Web apps** (`customer-web`, `seller-web`, `operations-admin`): Added `src/vite-env.d.ts` and env resolvers reading `import.meta.env.VITE_DC_API_URL` (defaulting to `/api/dc/v1` for same-origin HTTPS reverse-proxy or Vite dev proxy).
- **Mobile apps** (`customer-android`, `rider-android`): Updated API client constructors to read `EXPO_PUBLIC_DC_API_URL` (defaulting to `http://10.0.2.2:5100/api/dc/v1` for Android emulator only).
- **Seller Web logout:** Updated sign-out handler to invoke `POST /api/dc/v1/auth/logout` with the refresh token before clearing client state (`OPEN-008` partial fix).

---

## 4. Network & Port Exposure Controls (`docker-compose.staging.yml`)

- `dc_staging_internal` network has `internal: true`: **PostgreSQL/PostGIS, Redis-Live, Redis-Queue, and MinIO expose ZERO host ports.**
- `api` binds strictly to `127.0.0.1:5100:5100` for termination behind an isolated staging HTTPS reverse proxy.
- `worker` runs on `dc_staging_internal` only (no inbound port).
- `ws` connects to `dc_staging_internal` + `dc_staging_edge`.
- JSON log rotation (`max-size: 10m`, `max-file: 5`) enabled on all services.
