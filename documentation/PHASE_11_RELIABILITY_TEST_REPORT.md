# PHASE 11 — RELIABILITY & FAILURE-MODE TEST REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-29  

---

## 1. Failure Modes Tested & Verified Locally

| Failure Scenario | Behavior Verified | Test Evidence | Status |
|---|---|---|---|
| **PostgreSQL unreachable (`127.0.0.1:55432`)** | `/health/live` stays `200 ALIVE` with `persistenceMode: PRISMA_POSTGRESQL`; DB-backed routes honestly return **`503 DATABASE_UNAVAILABLE`** with zero silent fallback to in-memory storage | `app.integration.spec.ts` | **PASS** |
| **Push notification provider outage** | `emitNotification` catches push adapter error, logs warning, persists in-app notification with `pushDispatched: false` (no silent loss of customer order notification) | `phase11.integration.spec.ts` Test 6 (**DEF-010 fixed**) | **PASS** |
| **Duplicate checkout submission** | Identical `idempotencyKey` returns `duplicatePrevented: true` and the original `orderGroup.id`; zero duplicate orders, zero duplicate inventory holds | `phase4`, `phase11` Test 2 | **PASS** |
| **Duplicate webhook event** | Replayed `(providerCode, providerEventId)` returns `DUPLICATE` without mutating state | `phase7.integration.spec.ts` | **PASS** |
| **Out-of-order / post-DELIVERED webhook** | Older tracking timestamps and post-terminal transitions are recorded as `IGNORED` without rolling back `DELIVERED` | `phase7.integration.spec.ts` | **PASS** |
| **Malformed / non-canonical webhook JSON** | Fastify `preParsing` raw-body capture preserves exact bytes up to 1 MB cap; valid HMAC passes (`200`), tampered payload fails (`401`) | `phase11.integration.spec.ts` Test 5 (**DEF-008 fixed**) | **PASS** |
| **Webhook processing failure & retry** | Failed events persist as `FAILED` / `DEAD_LETTERED`; MFA-gated admin retry reprocesses cleanly | `phase7.integration.spec.ts` | **PASS** |
| **Concurrent inventory reservation** | Optimistic locking on `BranchInventory.version` rejects conflicting reservation without negative stock | `phase3`, `phase4` | **PASS** |
| **Concurrent rider acceptance / payout** | Optimistic locking on `DeliveryJob.version`, `CodCollection.version`, `CashHandoverBatch.version`, `SellerSettlement.version`, `RefundRecord.version` | `phase5`, `phase6`, `phase7` | **PASS** |
| **Mock payout failure & retry** | Failed settlement enters `FAILED` (never marked `COMPLETED`) and supports idempotent retry | `phase6.integration.spec.ts` | **PASS** |
| **Duplicate COD verification / settlement / refund** | Rejected with `409 Conflict` / idempotent replay; zero duplicate ledger postings | `phase6`, `phase7`, `phase11` | **PASS** |
| **Rate-limit identifier spraying** | Bounded pruning added to `AuthService.loginAttempts` and `CustomerAccountCartTrackingService.authRateCounters` (**DEF-004, DEF-009**) | Code fix + unit/integration suites | **PASS** |
| **High local concurrency burst (500 concurrent)** | `0.00%` error rate across 7,210 local HTTP requests; heap stayed bounded (`131.75 MB`) | `perf-bench.ts` | **PASS** |

---

## 2. Failure Modes Blocked / Unverified Locally

- **Live Redis outage / reconnect / BullMQ job retry** (`BLOCKED / NOT VERIFIED` — Redis not running locally).
- **Live MinIO storage outage / partial upload cleanup** (`BLOCKED / NOT VERIFIED` — MinIO not running locally).
- **Live courier API timeout / circuit breaker half-open recovery over real HTTP** (mock adapter timeout tested in `phase7`, real network unverified).
- **Live WebSocket disconnect & reconnection** (no live WS broker running locally).
- **Reservation TTL sweeper scheduling** (`InventoryReservationService.expireStaleReservations` exists and is unit-tested, but no live cron/BullMQ worker is wired to invoke it periodically).
- **Live Android offline queue & network drop recovery** (source-level tests only; device runtime unverified).
