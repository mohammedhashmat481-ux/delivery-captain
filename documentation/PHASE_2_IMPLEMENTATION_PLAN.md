# Phase 2 — DeliveryCaptain Database Persistence & Prisma Integration Plan

> **Phase:** Phase 2 — Database Persistence and Prisma Integration (Local Development Only)  
> **Workspace:** `D:\qelvora.in\delivery captain\`  
> **Date:** 2026-12-28  
> **Safety Boundary:** Strictly inside `D:\qelvora.in\delivery captain\`. Zero Docker Desktop installation, zero VPS access, zero Bellary Online changes, zero real external provider calls.

---

## 1. Phase 1B Source Code Audit Findings (Verified Directly from Code)

Before writing any Phase 2 code, all Phase 1B reports and actual files under `apps/api/` were inspected directly:

1. **Actual Prisma Schema Count Discrepancy Caught:**
   - `PHASE_1B_DATABASE_AND_PRISMA_REPORT.md` stated 18 models; actual source inspection of `apps/api/prisma/schema.prisma` verified **20 models** and **12 enums**, all strictly inside the `deliverycaptain` schema (`@@schema("deliverycaptain")`).
   - Initial migration `apps/api/prisma/migrations/20261228000000_init_deliverycaptain_foundation/migration.sql` matches those 20 tables and 12 enums.
2. **Schema-to-Service Gaps Identified During Audit (To Be Fixed in Phase 2 Migration):**
   - `AuthSession` in `schema.prisma` lacked `mfa_verified BOOLEAN NOT NULL DEFAULT false` needed by `AuthService`.
   - `CodCollection` in `schema.prisma` had `idempotency_key NOT NULL`, whereas `registerLocalCodDue` registers COD due *before* rider collection (`collect_idempotency_key` must be nullable until collected, while remaining `UNIQUE` when present) and also needs `delivery_fee_minor`, `cancelled`, and `allocations_json` / FK alignment.
   - `CourierCodAccount` in `schema.prisma` lacked `seller_id`, `shipping_fee_minor`, `commission_minor`, and `processed_webhook_event_ids` needed for full DB persistence of webhook idempotency and seller allocation.
   - `SellerPayable` in `schema.prisma` lacked `refunds_deducted_minor` and `reserve_cleared` used by `CodAndSettlementService`.
3. **Missing Core Persistence Domain Models (Phase 2 Section 7):**
   - Seller domain: `SellerTenant`, `SellerBranch` (with PostGIS point column + decimal coordinates)
   - Rider domain: `RiderProfile` (with PostGIS last-known point column + vehicle/verification metadata)
   - Order & Fulfilment domain: `CustomerOrderGroup`, `SellerOrder`, `FulfilmentGroup`, `DeliveryJob`, `CarrierShipment`
   - Payments & Refunds domain: `PaymentRecord` (vendor-agnostic; `PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`), `RefundRecord`
   - Total target Prisma schema after Phase 2: **30 models** and **21 enums**, 100% inside `deliverycaptain`.
4. **Inventory of All Existing Phase 1B In-Memory Stores Replaced in Phase 2:**
   - `AuditService.records` → `IAuditRepository` / `PrismaAuditRepository` (`AuditLog`)
   - `IdempotencyService.store` → `IIdempotencyRepository` / `PrismaIdempotencyRepository` (`IdempotencyRecord`)
   - `OutboxService.events` → `IOutboxRepository` / `PrismaOutboxRepository` (`OutboxEvent`)
   - `UsersService.users` → `IUserRepository` / `PrismaUserRepository` (`User`, `UserRole`, `Role`)
   - `AuthService.sessions` → `IAuthSessionRepository` / `PrismaAuthSessionRepository` (`AuthSession`)
   - `AuthService.mfaRecords` → `IAdminMfaRepository` / `PrismaAdminMfaRepository` (`AdminMfa`)
   - `RiskLimitsService.limits` → `IRiskLimitRepository` / `PrismaRiskLimitRepository` (`RiskLimitConfig`)
   - `FinancialLedgerService` maps → `ILedgerRepository` / `PrismaLedgerRepository` (`LedgerAccount`, `LedgerTransaction`, `LedgerEntry`)
   - `CodAndSettlementService` maps → `ICodAndSettlementRepository` / `PrismaCodAndSettlementRepository` (`CodCollection`, `CashHandoverBatch`, `CourierCodAccount`, `CourierRemittanceTransaction`, `SellerPayable`, `SellerSettlement`)
   - New Order & Financial Persistence Orchestration → `IOrderPersistenceRepository` / `PrismaOrderPersistenceRepository` (`CustomerOrderGroup`, `SellerOrder`, `FulfilmentGroup`, `DeliveryJob`, `CarrierShipment`, `PaymentRecord`, `RefundRecord`, `SellerTenant`, `SellerBranch`, `RiderProfile`)

---

## 2. Layered Persistence Architecture (Zero Hidden Fallback)

```text
Controller (Fastify / NestJS, Zod Validation, Guards)
    ↓
Service (Business Rules, Financial Invariants, Transaction Orchestration)
    ↓
Repository Interface (Typed DI Token + Transaction Context `TransactionClient`)
    ↓
Prisma Repository (Strict `deliverycaptain` schema queries + Tenant Scoping)
    ↓
PrismaService (Lifecycle, `$transaction`, `SELECT 1` readiness, Graceful Shutdown)
    ↓
PostgreSQL 16 + PostGIS (`deliverycaptain_dev`, schema `deliverycaptain`)
```

- **No Silent Fallback:** Production `AppModule` ALWAYS binds every repository token to its `Prisma*Repository`. If PostgreSQL is unavailable, Prisma errors are caught by `PrismaErrorMapper` and `GlobalHttpExceptionFilter` and returned honestly as HTTP `503 DATABASE_UNAVAILABLE` (zero leaked credentials or SQL internals).
- **Controlled Unit-Test Adapters:** Dedicated in-memory test adapters live strictly under `src/persistence/testing/` and are only mounted explicitly by unit/HTTP test harnesses.

---

## 3. Dependency-Ordered Implementation Sequence

1. **Step 1 — Prisma Schema Expansion & Reproducible SQL Migration:**
   - Update `apps/api/prisma/schema.prisma` with the 10 core domain persistence models (`SellerTenant`, `SellerBranch`, `RiderProfile`, `CustomerOrderGroup`, `SellerOrder`, `FulfilmentGroup`, `DeliveryJob`, `CarrierShipment`, `PaymentRecord`, `RefundRecord`) and the Phase 1B column alignments (`AuthSession.mfaVerified`, `CodCollection`, `CourierCodAccount`, `SellerPayable`).
   - Author reproducible forward-only migration `apps/api/prisma/migrations/20261228010000_phase2_core_domain_persistence/migration.sql` with PostGIS spatial columns & `GIST` indexes, `BIGINT` paise `CHECK` constraints, tenant/foreign-key indexes, and `deliverycaptain`-only isolation.
   - Run `prisma validate` and `prisma generate`.
2. **Step 2 — `PrismaModule`, `PrismaService`, Transaction Manager & Prisma Error Mapping:**
   - Implement `apps/api/src/persistence/prisma/prisma.service.ts` (safe URL target validation refusing `bellaryonline`, lazy/explicit connection lifecycle, `onModuleDestroy` graceful disconnect, `checkDatabaseHealth()` via `SELECT 1` + schema check, `runInTransaction()` with configurable isolation level and `TxContext`).
   - Implement `apps/api/src/persistence/prisma/prisma-error.mapper.ts` (`P2002` → 409, `P2003` → 400, `P2025` → 404, `P2034` serialization retry/conflict → 409, `P1001`/`P1002`/InitError → 503 `DATABASE_UNAVAILABLE`) and integrate into `GlobalHttpExceptionFilter`.
3. **Step 3 — Repository Interfaces, Prisma Repositories & Controlled Test Adapters:**
   - Define clean repository interfaces and NestJS DI tokens under `apps/api/src/persistence/repositories/interfaces.ts` supporting optional `tx?: PersistenceTx` so multi-table writes share a single PostgreSQL ACID transaction.
   - Implement all 10 Prisma repositories under `apps/api/src/persistence/repositories/prisma/`.
   - Implement controlled in-memory test repositories strictly under `apps/api/src/persistence/testing/`.
4. **Step 4 — API Service Refactoring, Transaction Orchestration & Safe Pagination:**
   - Refactor `AuditService`, `IdempotencyService`, `OutboxService`, `UsersService`, `AuthService`, `RiskLimitsService`, `FinancialLedgerService`, and `CodAndSettlementService` to async repository-backed methods with atomic `runInTransaction` boundaries for all financial writes + audit records.
   - Add `OrderPersistenceService` implementing transaction-safe parent order + seller orders + fulfilment groups + audit creation (without Phase 3 checkout UI/workflows).
   - Add safe pagination, allowlisted sorting, and tenant-scoped filtering (`src/common/pagination.ts`), plus `GET /api/dc/v1/admin/audit-logs` and tenant-scoped `GET /api/dc/v1/sellers/:sellerId/orders`.
   - Upgrade `HealthService.getReadiness()` to perform genuine Prisma `SELECT 1` database check alongside Redis/MinIO probes.
5. **Step 5 — Comprehensive Testing (Strictly Segregated):**
   - **Unit & Mock-Prisma Repository Tests:** Test every Prisma repository against controlled Prisma client mocks, error mapping, pagination sanitization, tenant scoping, transaction orchestration, and rollback handling.
   - **Phase 1B Regression Tests:** Re-run and expand all 30 Phase 1B tests (auth, refresh rotation/reuse, RBAC, Seller IDOR, Admin TOTP MFA, all 15 multi-seller COD scenarios, multi-remittance courier COD, Maker-Checker, double-entry zero-drift invariant) + new API test proving zero silent fallback when DB is unavailable (`503 DATABASE_UNAVAILABLE`).
   - **Real PostgreSQL Integration Suite (`apps/api/src/persistence/postgres.integration.spec.ts`):** Author complete real-PG test suite (connectivity, schema isolation, migrations, FK/unique/CHECK constraints, rollback, concurrency, ledger invariants, multiple courier remittances, Prisma repositories). Report live execution honestly as **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** on this host.
6. **Step 6 — Verification & All 10 Phase 2 Documentation Reports:**
   - Execute `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm prisma:validate`, `pnpm prisma:generate`, `pnpm test`, and SQL migration consistency checks.
   - Author all 10 required `PHASE_2_*.md` reports and run final Bellary Online safety verification.

---

## 4. Strict Out-of-Scope Boundaries (Deferred to Phase 3+)

- No seller onboarding UI or approval workflow.
- No catalogue/menu/product CRUD.
- No customer cart or complete unified checkout workflow.
- No real payment gateway (`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`) or real 3PL courier integration.
- No Docker Desktop installation, VPS access, or remote database execution.
