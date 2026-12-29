# BULLMQ INTEGRATION REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Issues Addressed:** `DEP-001`, `OPEN-006`, audit reliability findings  
**Code Status:** **PASS (Local Automated Verification)**  
**Live BullMQ / Redis-Queue Verification:** **NOT VERIFIED** (no Redis-Queue server running locally)

---

## 1. Fixes Completed (`apps/api/src/modules/queue/queue.module.ts` & `apps/api/src/main.ts`)

- **Structured Error Logging:** Replaced silently swallowed `() => undefined` error handlers on both BullMQ `Queue` and `Worker` with redacted Pino warning logs (`component`, `queue`, `errName`).
- **Collision-Resistant Deterministic Job IDs:** Added `buildDeterministicJobId(dedupeKey)` using SHA-256 (`dcjob_<32-hex>`) so `'a:b'` and `'a_b'` can never collide.
- **Accurate `duplicatePrevented` Reporting:** `BullMqQueueAdapter.addJob()` checks `queue.getJob(jobId)` and forwards `duplicatePrevented` accurately through `QueueLifecycleService.enqueueDurable()`.
- **Bounded Scheduler Retry:** `scheduleInventoryReservationExpiry()` retries `upsertJobScheduler()` up to 3 times with backoff (idempotent by `schedulerId`, zero duplicate schedulers); `main.ts` wraps startup call in `try/catch` with structured error logging so transient Redis startup lag does not crash-loop the worker.
- Preserved `maxRetriesPerRequest: null`, `enableReadyCheck: false`, exponential backoff, `removeOnFail: false`, and graceful `closeAll()` shutdown.

## 2. Verification Results

- `apps/api/src/modules/queue/bullmq-adapter.spec.ts`: **4 / 4 PASS** (connection options, collision-free `jobId`, duplicate detection, scheduler retry).
- `apps/api/src/modules/queue/queue.module.spec.ts`: **3 / 3 PASS** (dedupe, retry → `DEAD_LETTERED`, timeout, drain).
- Live Redis-Queue (`noeviction` + AOF `everysec`) verification remains **`NOT VERIFIED`**.
