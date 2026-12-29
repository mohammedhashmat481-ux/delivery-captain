# DeliveryCaptain — Phase 1B Isolated Local Foundation

**DeliveryCaptain** is an independent multi-vendor marketplace delivery, seller operations, COD reconciliation, and logistics management platform designed to integrate with **Bellary Online** (`https://bellaryonline.qelvora.in`) and future external e-commerce platforms (such as WooCommerce).

> **Safety & Isolation Boundary (Phase 1B):**
> - This repository runs **100% locally** inside `D:\qelvora.in\delivery captain\`.
> - **Bellary Online** (`D:\qelvora.in\bellaryonline\`), its existing customer website, Express `/api/v1` backend, Super Admin Panel, and PostgreSQL `public` schema are **completely untouched and isolated**.
> - No production VPS, staging server, live payment gateway (`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`), or real 3PL courier provider is connected during Phase 1B.

---

## 1. Monorepo Structure

```text
delivery-captain/
├── apps/
│   ├── api/                 # NestJS + Fastify modular monolith (/api/dc/v1/*, /ws/*)
│   ├── seller-web/          # React 19 + Vite + Tailwind v4 Seller Panel shell (:5174)
│   ├── operations-admin/    # React 19 + Vite + Tailwind v4 Operations Console shell (:5175)
│   └── rider-android/       # React Native + Expo CNG (Prebuild) Android-first Rider shell
├── packages/
│   ├── config/              # Shared TypeScript configs
│   ├── shared-types/        # Canonical enums, RBAC codes, COD lifecycles, paise BigInt helpers
│   ├── validation/          # Shared Zod validation schemas
│   └── ui-tokens/           # Shared DeliveryCaptain Design System (#173B57 / #FF7043 / #249B65)
├── infrastructure/
│   ├── docker/              # Multi-stage API Dockerfile
│   ├── postgres/            # PostGIS + least-privilege `deliverycaptain` schema init script
│   ├── redis/               # Split Redis configs (redis-live.conf + redis-queue.conf AOF/noeviction)
│   └── minio/               # Local MinIO bucket & policy bootstrap (dc-private-kyc + dc-public-media)
├── documentation/           # Phase 0, 0.1, 0.2, 0.3, 0.4, and Phase 1B reports
├── tests/                   # Cross-workspace test documentation & future E2E/k6 suites
├── docker-compose.yml       # Isolated local containers (127.0.0.1 only)
├── pnpm-workspace.yaml
├── package.json
├── pnpm-lock.yaml
├── .env.example
└── README.md
```

---

## 2. Prerequisites

- **Node.js LTS:** `20.11+` or `22.x` (verified locally on `v22.15.1`)
- **pnpm:** `9.15.4` (run via `npx --yes pnpm@9.15.4` or local `pnpm`)
- **Docker Desktop / Docker Engine:** Required ONLY to run local infrastructure containers (`dc-local-postgres`, `dc-local-redis-live`, `dc-local-redis-queue`, `dc-local-minio`)
- **Android Studio / Android SDK:** Required ONLY when compiling native Android Expo CNG Development Builds (`npx expo run:android`)

---

## 3. Environment Setup

1. Copy `.env.example` to `.env` (never commit `.env` to Git):
   ```powershell
   Copy-Item .env.example .env
   ```
2. Replace all `replace_local_*` placeholder passwords and secrets in `.env` with local development values.
3. Verify `DATABASE_URL` points **strictly** to `127.0.0.1:55432/deliverycaptain_dev?schema=deliverycaptain` and `DC_RISK_LIMITS_ENV=LOCAL_DEV_TEST_ONLY`.

---

## 4. Isolated Local Docker Commands

All Docker commands are scoped strictly to the `deliverycaptain` Compose project (`-p deliverycaptain`) and **never touch unrelated containers or volumes**:

```powershell
# Start ONLY DeliveryCaptain local containers
pnpm infra:up

# Check health of dc-local-postgres, dc-local-redis-live, dc-local-redis-queue, dc-local-minio
pnpm infra:ps

# View recent logs
pnpm infra:logs

# Stop ONLY DeliveryCaptain local containers
pnpm infra:down
```

Isolated localhost-only ports:
- `dc-local-postgres` (PostgreSQL 16 + PostGIS): `127.0.0.1:55432`
- `dc-local-redis-live` (`allkeys-lru` GEO/cache/WS): `127.0.0.1:56379`
- `dc-local-redis-queue` (`noeviction` + AOF for BullMQ/locks): `127.0.0.1:56380`
- `dc-local-minio` (S3 API / Console): `127.0.0.1:59000` / `127.0.0.1:59001`

---

## 5. Database Setup (Local `deliverycaptain_dev` Only)

```powershell
# Validate Prisma schema (deliverycaptain schema only)
pnpm prisma:validate

# Generate Prisma Client
pnpm prisma:generate

# Apply local foundation migration to dc-local-postgres (requires Docker running)
pnpm prisma:migrate:local

# Seed local synthetic roles & LOCAL_DEV_TEST_ONLY risk limits
pnpm --filter @dc/api prisma:seed
```

---

## 6. Running Applications Locally

```powershell
# Install workspace dependencies
pnpm install

# Build shared packages first
pnpm build:packages

# Start DeliveryCaptain API (http://127.0.0.1:5100/api/dc/v1 & Swagger /api/dc/v1/docs)
pnpm dev:api

# Start Seller Web Panel shell (http://127.0.0.1:5174)
pnpm dev:seller

# Start Operations Admin Console shell (http://127.0.0.1:5175)
pnpm dev:ops

# Start Rider Android Expo CNG Dev Client bundler
pnpm dev:rider
```

---

## 7. Verification & Test Commands

```powershell
# Full workspace build (packages + API + Seller Web + Ops Admin + Rider TS check)
pnpm build

# TypeScript type-checking across all workspaces
pnpm typecheck

# ESLint check across all apps and packages
pnpm lint

# Run all unit tests (shared-types, validation, ui-tokens, api financial/COD/security, rider)
pnpm test:unit

# Run NestJS + Fastify HTTP integration tests (Auth, MFA, RBAC, Seller Tenant Isolation, Rate Limits)
pnpm test:integration

# Run complete test suite
pnpm test
```

---

## 8. Troubleshooting

- **`pnpm` not found globally:** Prefix commands with `npx --yes pnpm@9.15.4 ...` (e.g., `npx --yes pnpm@9.15.4 test`).
- **`/api/dc/v1/health/ready` returns `503 DEGRADED`:** Expected when local Docker containers (`dc-local-postgres`, `dc-local-redis-live`, `dc-local-redis-queue`, `dc-local-minio`) are not running; `/api/dc/v1/health/live` still returns `200 ALIVE`.
- **Expo CNG Android native build:** Do **not** use Expo Go; run `pnpm --filter @dc/rider-android prebuild:android` and build via Android SDK / `expo run:android` or EAS Development Build.
