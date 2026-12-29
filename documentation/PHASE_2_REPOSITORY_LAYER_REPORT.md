# Phase 2 — DeliveryCaptain Repository Layer Report

> **Interfaces & DI Tokens:** `apps/api/src/persistence/repositories/interfaces.ts`  
> **Prisma Implementations:** `apps/api/src/persistence/repositories/prisma/` (5 files, 10 repositories)  
> **Test-Only Adapters:** `apps/api/src/persistence/testing/in-memory-repositories.ts`

---

## 1. Phase 1B In-Memory Stores Replaced by Repository Architecture

Every temporary Phase 1B in-memory business store has been audited and replaced with a typed repository interface + Prisma implementation:

| # | Phase 1B Store | Target Prisma Model(s) | Repository Interface & Token | Prisma Implementation | Transaction Support (`tx?`) | Test Coverage |
| :-: | :--- | :--- | :--- | :--- | :---: | :--- |
| 1 | `UsersService.users` | `User`, `UserRole`, `Role` | `IUserRepository` (`USER_REPOSITORY`) | `PrismaUserRepository` | Yes | Mock-Prisma + HTTP Regression |
| 2 | `AuthService.sessions` | `AuthSession` | `IAuthSessionRepository` (`AUTH_SESSION_REPOSITORY`) | `PrismaAuthSessionRepository` | Yes (atomic rotation & family revoke) | Mock-Prisma + HTTP Regression |
| 3 | `AuthService.mfaRecords` | `AdminMfa` | `IAdminMfaRepository` (`ADMIN_MFA_REPOSITORY`) | `PrismaAdminMfaRepository` | Yes | Mock-Prisma + HTTP Regression |
| 4 | `AuditService.records` | `AuditLog` | `IAuditRepository` (`AUDIT_REPOSITORY`) | `PrismaAuditRepository` | Yes (atomic with financial writes) | Mock-Prisma + HTTP Regression |
| 5 | `IdempotencyService.store` | `IdempotencyRecord` | `IIdempotencyRepository` (`IDEMPOTENCY_REPOSITORY`) | `PrismaIdempotencyRepository` | Yes | Mock-Prisma + Unit |
| 6 | `OutboxService.events` | `OutboxEvent` | `IOutboxRepository` (`OUTBOX_REPOSITORY`) | `PrismaOutboxRepository` | Yes (atomic with domain writes) | Mock-Prisma + Unit |
| 7 | `RiskLimitsService.limits` | `RiskLimitConfig` | `IRiskLimitRepository` (`RISK_LIMIT_REPOSITORY`) | `PrismaRiskLimitRepository` | Yes (atomic with audit log) | Mock-Prisma + HTTP Regression |
| 8 | `FinancialLedgerService` maps | `LedgerAccount`, `LedgerTransaction`, `LedgerEntry` | `ILedgerRepository` (`LEDGER_REPOSITORY`) | `PrismaLedgerRepository` | Yes (Serializable + sorted lock order) | Mock-Prisma + Ledger Unit + PG Suite |
| 9 | `CodAndSettlementService` maps | `CodCollection`, `CashHandoverBatch`, `CourierCodAccount`, `CourierRemittanceTransaction`, `SellerPayable`, `SellerSettlement` | `ICodAndSettlementRepository` (`COD_SETTLEMENT_REPOSITORY`) | `PrismaCodAndSettlementRepository` | Yes (Serializable multi-table ACID) | Mock-Prisma + 15 COD Scenarios + PG Suite |
| 10 | *(New Phase 2)* Order Persistence | `CustomerOrderGroup`, `SellerOrder`, `FulfilmentGroup` | `IOrderPersistenceRepository` (`ORDER_PERSISTENCE_REPOSITORY`) | `PrismaOrderPersistenceRepository` | Yes (Parent + Children + Outbox + Audit) | Mock-Prisma + Unit + HTTP Tenant + PG Suite |

*Note:* `AuthService.loginAttempts` is an ephemeral non-authoritative brute-force rate-limit window (planned for Redis-Live in Phase 3) and is NOT a business data store.

---

## 2. Key Architectural Safeguards in the Repository Layer

1. **Zero Prisma Leakage Into Controllers/Services:** Controllers and business services never import `PrismaClient` directly; they depend exclusively on repository interfaces and `TRANSACTION_MANAGER`.
2. **Deterministic Deadlock-Free Ledger Updates (`PrismaLedgerRepository`):** Account balance increments sort affected `accountId` values deterministically before issuing `ledgerAccount.update` (`cachedBalanceMinor: { increment: delta }, version: { increment: 1 }`), eliminating lock-order deadlocks under concurrent postings.
3. **Repository-Level Tenant Isolation (`PrismaOrderPersistenceRepository`):** `listSellerOrdersPaginated(sellerId, ...)` mandates `sellerId` as a required first argument and always scopes `where: { sellerId }`, providing defense-in-depth behind `SellerTenantGuard`.
4. **Multi-Remittance Courier Persistence (`PrismaCodAndSettlementRepository`):** `createCourierRemittance` inserts child `CourierRemittanceTransaction` rows without any uniqueness restriction on `carrierShipmentId`, allowing unlimited legitimate partial remittances while relying on PostgreSQL unique indexes on `providerRemittanceRef` and `idempotencyKey`.
