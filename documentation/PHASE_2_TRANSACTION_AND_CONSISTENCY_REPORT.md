# Phase 2 — Transaction & Data Consistency Report

> **Transaction Abstraction:** `TransactionManager` (`TRANSACTION_MANAGER`) implemented by `PrismaService.runInTransaction`  
> **Default Financial Isolation Level:** `Prisma.TransactionIsolationLevel.Serializable`  
> **Timeouts:** `maxWait: 5000ms`, `timeout: 15000ms`

---

## 1. All Six Phase 2 Transactional Operations Implemented

| # | Operation (Phase 2 Section 8) | Service & Method | Atomic Boundary Contents | Isolation & Safeguards |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **Parent Order + Seller Orders** | `OrderPersistenceService.createParentOrderWithSellerOrders` | Idempotency check → `CustomerOrderGroup` + `SellerOrder[]` + `FulfilmentGroup[]` + `OutboxEvent` + `AuditLog` | Server-side BIGINT paise total recomputation (never trusts client totals); `idempotency_key UNIQUE`; single Prisma `$transaction`. |
| 2 | **Recording Ledger Entries** | `FinancialLedgerService.postTransaction` & `reverseTransaction` | Idempotency check → `DEBIT === CREDIT` check → `LedgerTransaction` + `LedgerEntry[]` + sorted `LedgerAccount` balance & `version` increments | `Serializable` isolation; deterministic `accountId` lock ordering; DB `CHECK (amount_minor > 0)`; immutable posted entries. |
| 3 | **Recording COD State Changes** | `CodAndSettlementService.registerLocalCodDue`, `recordRiderCodCollection`, `submitRiderCashHandover`, `rejectCashHandoverBatch`, `verifyCashHandoverBatch`, `splitLocalCodJob`, `cancelLocalCodBeforeCollection` | `CodCollection` / `CashHandoverBatch` update + `SellerPayable` update + `FinancialLedgerService` posting + `AuditLog` | `Serializable` isolation; enforces `delivery_job_id UNIQUE`, `idempotency_key UNIQUE`, rider ownership check, and configurable `max_outstanding_cod_per_rider_minor`. |
| 4 | **Recording Courier COD Remittances** | `CodAndSettlementService.recordCourierRemittance` & `recordCourierDeliveryWebhook` | `CourierRemittanceTransaction` insert + `CourierCodAccount` cumulative totals/outstanding update + `FinancialLedgerService` posting + optional full-reconcile `SellerPayable` update + `AuditLog` | `Serializable` isolation; allows **multiple partial remittances** per `carrierShipmentId`; enforces `provider_remittance_ref UNIQUE` & `idempotency_key UNIQUE`. |
| 5 | **Approving Seller Settlements** | `CodAndSettlementService.createSellerSettlementBatch` & `approveAndDisburseSettlement` | **Maker Tx:** Lock `ELIGIBLE` payables + create `SellerSettlement` + `AuditLog`. **Checker Tx1:** Enforce `approvedByAdminId !== createdByAdminId` + transition `PENDING_APPROVAL → DISBURSING`. **External Call (outside DB lock):** `MockPayoutAdapter.disburse()`. **Checker Tx2:** Finalize `COMPLETED` + ledger + payables `SETTLED` + `AuditLog` OR `FAILED` + release payables + `AuditLog`. | Two-phase DB transaction pattern prevents holding PostgreSQL locks across external payout network I/O while guaranteeing zero partial writes and DB-level Maker-Checker `CHECK`. |
| 6 | **Associated Audit Events & Auth Security** | `AuthService` (`login`, `refresh`, `revokeSession`, `setupAdminMfa`, `enableAdminMfa`, `consumeRecoveryCode`) & `RiskLimitsService.updateLimit` | Domain state mutation + `AuditLog` committed inside the same `runInTransaction(tx)` block | Guarantees no sensitive financial/security mutation commits without its corresponding audit record. |

---

## 2. Concurrency, Duplicate & Rollback Protection

- **Duplicate Request Prevention:** Unique constraints (`idempotency_key`, `delivery_job_id`, `provider_remittance_ref`, `reverses_transaction_id`, `payout_provider_ref`) backed by pre-checks inside transactions and `P2002 → 409 UNIQUE_CONSTRAINT_VIOLATION` mapping.
- **Serialization Conflicts:** Concurrent `Serializable` write collisions (`P2034`) map cleanly to `409 TRANSACTION_CONFLICT` for safe idempotent client retry.
- **Rollback Verification:** Real PostgreSQL rollback and concurrent write tests are authored in `apps/api/src/persistence/postgres.pg.integration.spec.ts` (currently **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** on this host).
