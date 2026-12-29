# Phase 2 — API Integration Report

> **App:** `apps/api/` (`@dc/api`)  
> **Canonical Prefix:** `/api/dc/v1/` (Swagger UI: `/api/dc/v1/docs`)  
> **Build & Integration Status:** **PASS** (API build, typecheck, ESLint, and 7/7 Fastify HTTP integration tests passed)

---

## 1. Modules Integrated with Prisma Persistence

`AppModule` (`apps/api/src/app.module.ts`) imports `PrismaModule` globally so every business module resolves its repository interface strictly to PostgreSQL/Prisma:

| API Module | Key Endpoints Preserved / Added | Persistence Integration |
| :--- | :--- | :--- |
| **`HealthModule`** | `GET /api/dc/v1/health/live`, `GET /api/dc/v1/health/ready` | `/live` reports `persistenceMode: "PRISMA_POSTGRESQL"` & `databaseSchema: "deliverycaptain"`. `/ready` runs real `PrismaService.checkDatabaseHealth()` (`SELECT 1`) alongside Redis/MinIO probes and honestly returns `503 DEGRADED` when DB is down. |
| **`AuthModule`** | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/admin/mfa/setup`, `POST /auth/admin/mfa/enable` | Uses `AUTH_SESSION_REPOSITORY`, `ADMIN_MFA_REPOSITORY`, `USER_REPOSITORY`, `AUDIT_REPOSITORY`, and `TRANSACTION_MANAGER`. Atomic session rotation and family revocation on reuse. |
| **`UsersModule`** | `GET /admin/users`, `GET /sellers/:sellerId/tenant-check` | Uses `USER_REPOSITORY` with safe pagination, filtering (`status`, `sellerId`, `search`), and allowlisted sorting (`createdAt`, `fullName`, `status`). |
| **`AuditModule`** | `GET /admin/audit-logs` *(New in Phase 2)* | Uses `AUDIT_REPOSITORY` with `ADMIN_AUDIT_READ` RBAC guard, PII scrubbing, and safe pagination/filtering (`action`, `resourceType`, `actorId`). |
| **`RiskLimitsModule`** | `GET /risk-limits`, `PATCH /risk-limits` | Uses `RISK_LIMIT_REPOSITORY` + `TRANSACTION_MANAGER` (atomic update + `AuditLog` + `@RequireAdminMfa()`). |
| **`IdempotencyModule`** | Internal service (`IdempotencyService`) | Uses `IDEMPOTENCY_REPOSITORY` with SHA-256 request payload conflict checks (`409 IDEMPOTENCY_CONFLICT`). |
| **`OutboxModule`** | Internal service (`OutboxService`) | Uses `OUTBOX_REPOSITORY` supporting caller `tx` for true transactional outbox commits. |
| **`FinancialFoundationModule`** | Internal services (`FinancialLedgerService`, `CodAndSettlementService`) | Uses `LEDGER_REPOSITORY`, `COD_SETTLEMENT_REPOSITORY`, and `TRANSACTION_MANAGER` (`Serializable` transactions). |
| **`OrderPersistenceModule`** *(New in Phase 2)* | `GET /sellers/:sellerId/orders` (read-only tenant-scoped shell) + `OrderPersistenceService` | Implements atomic parent `CustomerOrderGroup` + `SellerOrder[]` + `FulfilmentGroup[]` + `OutboxEvent` + `AuditLog` persistence and safe paginated seller order listing (without implementing Phase 3 checkout workflows). |

---

## 2. Error Handling, Pagination & Graceful Shutdown

- **Non-Leaky Persistence Errors (`GlobalHttpExceptionFilter` + `mapPrismaErrorToHttp`):**
  - Unreachable PostgreSQL → HTTP `503` `{ error: { code: "DATABASE_UNAVAILABLE", message: "Database service is currently unavailable. Please try again later.", requestId } }` (verified live by `app.integration.spec.ts` — zero connection strings, passwords, or SQL exposed).
  - `P2002` → `409 UNIQUE_CONSTRAINT_VIOLATION` | `P2003` → `400 FOREIGN_KEY_VIOLATION` | `P2025` → `404 RECORD_NOT_FOUND` | `P2034` → `409 TRANSACTION_CONFLICT`.
- **Safe Pagination, Filtering & Sorting (`src/common/pagination.ts`):**
  - `limit` capped at `100`, `page` capped at `1..10000`, `sortOrder` constrained to `asc | desc`, and `sortBy` validated against explicit per-endpoint allowlists (`400 INVALID_SORT_FIELD` verified by HTTP test).
- **Graceful Shutdown:** `app.enableShutdownHooks()` calls `PrismaService.onModuleDestroy()` → `prisma.$disconnect()`.
