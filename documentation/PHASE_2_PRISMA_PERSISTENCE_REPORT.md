# Phase 2 — DeliveryCaptain Prisma Persistence Report

> **Stack:** NestJS 11 + Fastify 5 + TypeScript 5.7 + Prisma 6.4.1 + PostgreSQL 16 + PostGIS  
> **Schema:** `deliverycaptain` (strictly isolated from Bellary Online `public`)  
> **Status:** **CONDITIONAL PASS** (Prisma architecture, 10 Prisma repositories, zero-silent-fallback enforcement, error mapping, and 39/39 unit/mock-Prisma/HTTP tests **PASS**; live PostgreSQL execution **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`**)

---

## 1. Persistence Architecture Implemented

DeliveryCaptain now enforces the strict layered persistence pattern across the entire API:

```text
Controller (Fastify / NestJS, Zod Validation, Auth/RBAC/Tenant Guards)
    ↓
Service (Business Rules, Financial Invariants, Transaction Orchestration)
    ↓
Repository Interface (Typed DI Token + Optional `tx?: PersistenceTx`)
    ↓
Prisma Repository (`apps/api/src/persistence/repositories/prisma/`)
    ↓
PrismaService (Lifecycle, ACID `$transaction`, `SELECT 1` Readiness, Shutdown)
    ↓
PostgreSQL 16 + PostGIS (`deliverycaptain` schema)
```

---

## 2. Core Persistence Components Built

| Component | Source Path | Verified Responsibilities |
| :--- | :--- | :--- |
| **`PrismaModule`** | `apps/api/src/persistence/prisma/prisma.module.ts` | `@Global()` module imported by `AppModule`. Binds `PrismaService`, `TRANSACTION_MANAGER`, and ALL **10 repository DI tokens** strictly to `Prisma*Repository` classes. |
| **`PrismaService`** | `apps/api/src/persistence/prisma/prisma.service.ts` | Validates `DATABASE_URL` on boot (refuses `bellaryonline` and `schema=public`), owns `PrismaClient` lifecycle, exposes `resolveClient(tx)`, executes `runInTransaction(fn, { isolationLevel, maxWaitMs, timeoutMs })`, performs real `SELECT 1` health checks via `checkDatabaseHealth()`, and disconnects cleanly in `onModuleDestroy()`. |
| **`PrismaErrorMapper`** | `apps/api/src/persistence/prisma/prisma-error.mapper.ts` | Maps Prisma errors cleanly inside `GlobalHttpExceptionFilter` without leaking credentials, SQL, or stack traces: `P1000–P1017`/`P2024`/`PrismaClientInitializationError` → `503 DATABASE_UNAVAILABLE`, `P2002` → `409 UNIQUE_CONSTRAINT_VIOLATION`, `P2003` → `400 FOREIGN_KEY_VIOLATION`, `P2025` → `404 RECORD_NOT_FOUND`, `P2034` → `409 TRANSACTION_CONFLICT`. |
| **Safe Pagination Helper** | `apps/api/src/common/pagination.ts` | Zod-validated `page` (`1..10000`), `limit` (`1..100`), `sortOrder` (`asc | desc`), and strict per-resource allowlisted `sortBy` validation rejecting arbitrary column names with `400 INVALID_SORT_FIELD`. |
| **Controlled Test Adapters** | `apps/api/src/persistence/testing/in-memory-repositories.ts` | Segregated strictly for unit tests and explicit NestJS `.overrideProvider(...)` HTTP regression suites. **NEVER** imported by `AppModule` or `PrismaModule`. |

---

## 3. Zero Hidden Fallback Verification (Proven by Live Test Execution)

A dedicated integration test boots the **unmodified production `AppModule`** (`createDeliveryCaptainApiApp()`) without any mocks or provider overrides and proves:
1. `USER_REPOSITORY`, `LEDGER_REPOSITORY`, `COD_SETTLEMENT_REPOSITORY`, and `ORDER_PERSISTENCE_REPOSITORY` resolve to real `Prisma*Repository` instances (`PrismaUserRepository`, `PrismaLedgerRepository`, `PrismaCodAndSettlementRepository`, `PrismaOrderPersistenceRepository`).
2. `GET /api/dc/v1/health/live` returns `200 ALIVE` with `persistenceMode: "PRISMA_POSTGRESQL"` and `databaseSchema: "deliverycaptain"`.
3. `GET /api/dc/v1/health/ready` runs real `prisma.$queryRaw(SELECT 1)` and honestly returns `503 DEGRADED` when PostgreSQL at `127.0.0.1:55432` is unreachable.
4. `POST /api/dc/v1/auth/login` invokes `PrismaUserRepository.findByIdentifier` → Prisma throws `Can't reach database server at 127.0.0.1:55432` → `GlobalHttpExceptionFilter` returns **HTTP `503`** with `{ error: { code: "DATABASE_UNAVAILABLE", message: "Database service is currently unavailable. Please try again later." } }` and **zero** leaked passwords or connection URLs.

---

## 4. Database Readiness & Graceful Shutdown

- **Readiness (`HealthService.getReadiness`):** Replaced Phase 1B raw TCP check for PostgreSQL with genuine `PrismaService.checkDatabaseHealth(1200)` executing `SELECT 1 AS ok` and sanitizing any connection string from error summaries.
- **Graceful Shutdown:** `app.enableShutdownHooks()` triggers `PrismaService.onModuleDestroy()`, calling `await this.prisma.$disconnect()` on `SIGINT`/`SIGTERM` or `app.close()`.

---

## 5. Limitations & Live Database Status

- **Live PostgreSQL Execution:** **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** on this Windows development machine (no Docker Desktop / no local PostgreSQL 16 + PostGIS instance authorized or running).
- **Rate-Limit Counter Scope:** `AuthService.loginAttempts` remains an ephemeral in-memory sliding window (non-authoritative security throttle) until Redis-Live wiring in Phase 3; all authoritative identity, session, MFA, audit, idempotency, outbox, risk-limit, ledger, COD, settlement, and order records are repository-backed for PostgreSQL.
