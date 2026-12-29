# Phase 2 — Test Execution & Verification Results

> **Executed On:** 2026-12-28 (Local Windows Development Machine, `D:\qelvora.in\delivery captain\`)  
> **Honesty Rule:** Unit tests, Mock-Prisma repository tests, Hermetic HTTP integration tests, and Real PostgreSQL integration tests are strictly separated below. Mocked/in-memory tests are **NEVER** reported as live PostgreSQL verification.

---

## 1. Execution Summary Matrix

| Category | Exact Command Executed | Result | Verified Counts / Evidence |
| :--- | :--- | :---: | :--- |
| **Prisma Schema Validate** | `npx --yes pnpm@9.15.4 prisma:validate` | **PASS** | `The schema at prisma\schema.prisma is valid` (30 models, 26 enums, `deliverycaptain` schema only). |
| **Prisma Client Generate** | `npx --yes pnpm@9.15.4 prisma:generate` | **PASS** | Generated Prisma Client `v6.4.1` cleanly in `666ms`. |
| **Schema-to-SQL Consistency Check** | PowerShell model/table/enum/type & `public`-ref scan | **PASS** | `Schema Models=30, SQL Tables=30 \| Schema Enums=26, SQL Types=26`; `publicSchemaRef=False`; `destructiveDrop=False`. |
| **Monorepo Build** | `npx --yes pnpm@9.15.4 build` | **PASS** | All 8 buildable workspaces succeeded (`@dc/shared-types`, `@dc/ui-tokens`, `@dc/validation`, `@dc/api`, `@dc/seller-web` 1.66s, `@dc/operations-admin` 1.63s, `@dc/rider-android` `tsc --noEmit`). |
| **Workspace Typecheck** | `npx --yes pnpm@9.15.4 typecheck` | **PASS** | All 8 workspaces passed with 0 TypeScript errors. |
| **Monorepo ESLint** | `npx --yes pnpm@9.15.4 lint` | **PASS** | 0 errors, 0 warnings across all apps and packages. |
| **Unit & Mock-Prisma Repository Tests** | `npx --yes pnpm@9.15.4 test:unit` | **PASS** | **32 / 32 passed** (0 failed, 0 skipped) across 5 workspaces (details below). |
| **API HTTP Integration & Regression Tests** | `npx --yes pnpm@9.15.4 test:integration` | **PASS** | **7 / 7 passed** (2 real unmodified `AppModule` zero-silent-fallback tests + 5 hermetic HTTP regression tests). |
| **Real PostgreSQL Integration Tests** | `npx --yes pnpm@9.15.4 test:pg` | **`BLOCKED`** | **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** (`127.0.0.1:55432` unreachable; 5 tests skipped in `beforeAll` hook; exit code 1). |
| **Live PostgreSQL Migration Deploy** | `pnpm prisma:migrate:local` | **`BLOCKED`** | **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** (no Docker Desktop / no local PostgreSQL 16 + PostGIS running on Windows host). |
| **Native Android APK Build** | `expo run:android` | **`NOT VERIFIED`** | Out of Phase 2 scope; Android TypeScript check passed cleanly. |

---

## 2. Detailed Breakdown of Automated Test Suites (39 / 39 Non-PG Tests Passing)

### A. Unit Tests (`pnpm test:unit` — 32 / 32 PASS)
1. **`@dc/shared-types`** (`src/money.spec.ts`): **3 / 3 PASS** — `BigInt` paise precision, float rejection, INR formatting.
2. **`@dc/validation`** (`src/index.spec.ts`): **2 / 2 PASS** — Strong password, balanced ledger, multi-remittance Zod schemas.
3. **`@dc/ui-tokens`** (`src/index.spec.ts`): **2 / 2 PASS** — DeliveryCaptain palette (`#173B57`, `#FF7043`, `#249B65`) & CSS/RN tokens.
4. **`@dc/rider-android`** (`src/rider-foundation.spec.ts`): **2 / 2 PASS** — Offline idempotent queue & Android notification channels.
5. **`@dc/api` Security & Mock Adapters** (`src/common/security-and-adapters.spec.ts`): **6 / 6 PASS** — `scrypt`, TOTP/AES-256-GCM, OTP hashing, HMAC-SHA256, Bellary Online & prod config guards, controlled MinIO object keys, repository-backed Idempotency & Outbox, all 5 deterministic local mock adapters.
6. **`@dc/api` Phase 2 Mock-Prisma Repositories & Order Persistence** (`src/persistence/prisma-repositories.spec.ts`): **9 / 9 PASS** —
   - `PrismaService` isolation guards (`bellaryonline` + `schema=public` rejected; password sanitized)
   - `mapPrismaErrorToHttp` (`P1001`/`InitError` → 503, `P2002` → 409, `P2003` → 400, `P2025` → 404, `P2034` → 409)
   - `parsePaginationQuery` allowlist & SQL-injection `sortBy` rejection
   - Mock-Prisma verification of `PrismaUserRepository`, `PrismaAuthSessionRepository` (atomic rotation), `PrismaAdminMfaRepository`
   - Mock-Prisma verification of `PrismaAuditRepository`, `PrismaIdempotencyRepository`, `PrismaOutboxRepository`, `PrismaRiskLimitRepository`
   - Mock-Prisma verification of `PrismaLedgerRepository` deterministic sorted `accountId` lock order + optimistic `version` increment
   - Mock-Prisma verification of `PrismaCodAndSettlementRepository` multi-remittance courier inserts + `PrismaOrderPersistenceRepository` strict `where: { sellerId }` scoping
   - `OrderPersistenceService` server-side BIGINT paise total recomputation, single-transaction parent+child+outbox+audit commit, idempotency replay, and tenant isolation
7. **`@dc/api` Financial Ledger & All 15 Multi-Seller COD Scenarios** (`src/modules/financial-foundation/cod-and-ledger.spec.ts`): **8 / 8 PASS** — All Phase 1B regression invariants preserved asynchronously through repository interfaces & `TransactionManager` (double-entry zero-drift `0n`, Maker-Checker enforcement, multiple courier partial remittances ₹1,200 + ₹800 = ₹2,000, rider cash isolation, shortages, rejections, shipment splits, partial cancellations, post-collection refunds, failed payout rollback).

### B. Fastify HTTP Integration & Regression Tests (`pnpm test:integration` — 7 / 7 PASS)
- **Production `AppModule` Zero-Silent-Fallback Suite (2 / 2 PASS):**
  - Confirmed `USER_REPOSITORY`, `LEDGER_REPOSITORY`, `COD_SETTLEMENT_REPOSITORY`, `ORDER_PERSISTENCE_REPOSITORY` resolve to real `Prisma*Repository` classes.
  - Confirmed `GET /api/dc/v1/health/live` returns `200 ALIVE` (`persistenceMode: "PRISMA_POSTGRESQL"`), `GET /api/dc/v1/health/ready` returns honest `503 DEGRADED`, and `POST /api/dc/v1/auth/login` returns honest `503 DATABASE_UNAVAILABLE` (real Prisma error caught & scrubbed; zero credentials leaked; zero silent fallback).
- **Hermetic HTTP Regression Suite (5 / 5 PASS — explicitly mounted test-only repositories):**
  - Validation `400` + suspended account `403`.
  - Refresh token rotation + non-plaintext hash check + family revocation on replay (`REFRESH_TOKEN_REUSE_DETECTED`).
  - API RBAC + Seller tenant isolation (`seller-a` reads own orders; `seller-a` blocked with `403 TENANT_ISOLATION_VIOLATION` on `seller-b` orders; invalid `sortBy` returns `400 INVALID_SORT_FIELD`).
  - Admin TOTP MFA enforcement on `PATCH /risk-limits` + paginated `GET /admin/audit-logs`.
  - Login brute-force rate limit (`429 RATE_LIMITED`).

### C. Real PostgreSQL Integration Suite (`pnpm test:pg` — `BLOCKED`)
- **File:** `apps/api/src/persistence/postgres.pg.integration.spec.ts` (5 real PostgreSQL test cases covering PostGIS, 30-table `deliverycaptain` schema isolation, PostgreSQL `CHECK`/FK/unique constraints, real ACID rollback, multiple courier remittances on one `carrier_shipment_id`, and concurrent ledger postings).
- **Actual Command Output on Windows Host:**
  ```text
  FAIL  src/persistence/postgres.pg.integration.spec.ts
  Error: BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE (127.0.0.1:55432: Database health probe timed out)
  Tests  5 skipped (5)
  PG_EXIT_CODE=1
  ```
- **Classification:** **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** (ready to run as soon as an isolated local PostgreSQL 16 + PostGIS instance is authorised).
