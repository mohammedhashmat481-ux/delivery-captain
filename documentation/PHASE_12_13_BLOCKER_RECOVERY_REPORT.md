# PHASE 12 / 13 — BLOCKER RECOVERY REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Scope:** Controlled preparation, code-only issue resolution, dependency & infrastructure audit, and live verification runbooks (no deployment, no Docker install, no Phase 14/15).

---

## 1. Executive Summary

- **Phase 12 Status:** **`CONDITIONAL PASS`** (live staging infrastructure verification still pending authorized host).
- **Phase 13 Status:** **`CONDITIONAL`** (production prep complete; deployment & pilot NOT executed).
- **Phase 14 Status:** **STOPPED** (not started — waiting for Phase 12/13 live verification & pilot gate).
- **Code-only blockers fixed in this pass:** `OPEN-007`, `OPEN-008` (residual), `OPEN-011`, and `OPEN-005` (partial waterfall parallelization).
- **Previously unknown real dependency gaps discovered & registered:**
  - **`DEP-001`:** `bullmq` package is **not installed** in `apps/api/package.json` (only `ioredis: 5.6.0` is installed).
  - **`DEP-002`:** `@aws-sdk/client-s3` / `@aws-sdk/s3-request-presigner` (or `minio`) is **not installed** in `apps/api/package.json`; `storage.module.ts` currently binds `MockMinioStorageAdapter` (mock HMAC URLs, not real S3v4 presigned URLs).
  - **`SEC-GAP-001`:** `docker-compose.staging.yml` omits `cpus`, `mem_limit`, `no-new-privileges:true`, and `read_only` hardening that `docker-compose.production.yml` enforces.
  - **`REPO-001`:** DeliveryCaptain workspace is not yet initialized as a Git repository (`.git` missing).

---

## 2. Verified Blocker Register

| ID | Category | Severity | Status | Evidence / Resolution |
|---|---|---|---|---|
| **BLK-001** | Infrastructure | **CRITICAL** | **BLOCKED** | No authorized isolated staging server identified/accessible; local Windows host has no Docker/PG/Redis/MinIO/`adb`/`gradle`. |
| **BLK-002** | Live DB | **HIGH** | **BLOCKED** | `prisma migrate deploy`, `pnpm test:pg`, PostGIS runtime, and backup restore drill not executed. Static audit verified (`10` migrations, `83/83` tables, `60/60` types, `82` FKs, `218` indexes, `0` destructive SQL, `0` `public` refs). |
| **BLK-003** | Redis / BullMQ (`OPEN-004`, `OPEN-006`, `SEC-OPEN-2`, `DEP-001`) | **HIGH** | **BLOCKED** | Live Redis-Live/Redis-Queue unavailable; `bullmq` package not installed; JWT revocation & distributed rate limiting not yet Redis-backed. |
| **BLK-004** | MinIO (`DEP-002`) | **HIGH** | **BLOCKED** | Live MinIO unavailable; S3/MinIO SDK not installed (`MockMinioStorageAdapter` only). |
| **BLK-005** | Browser & Android E2E | **MEDIUM** | **BLOCKED** | No live staging stack, `adb`, `gradle`, EAS signing keystore, FCM credentials, or physical test devices available. |
| **BLK-006** | Source Control (`REPO-001`) | **MEDIUM** | **OPEN** | No `.git` repo initialized in `D:\qelvora.in\delivery captain`. |
| **BLK-007** | External Providers & Tax (`OPEN-012`) | **MEDIUM** | **OPEN (INTENTIONAL)** | All 5 provider adapters locked to `mock`; `taxTotalMinor` stays `0n` pending CA-approved GST rules. |
| **BLK-008** | Architecture (`OPEN-003`) | **MEDIUM** | **OPEN** | Mode C checkout routing still deferred (`MODE_C_DEFERRED_TO_PHASE_7`); Phase 4 `MOCK_3PL_EXPRESS` not yet unified with Phase 7 `CourierAdapterRegistry`. |
| **BLK-009** | Perf (`OPEN-005` residual) | **MEDIUM** | **PARTIALLY FIXED** | Sequential branch lookup waterfalls parallelized via `Promise.all`; DB-level `COUNT`/`GROUP BY`/role filters remain pending live PG `EXPLAIN ANALYZE`. |
| **BLK-010** | Seller Hub UI (`OPEN-007`) | **LOW** | **FIXED (code)** | `SellerHubPanel` mounted in `apps/seller-web/src/App.tsx` + `sellerApi.ts` hub consignment endpoints wired; live browser QA pending. |
| **BLK-011** | Checkout Retry Key (`OPEN-008` residual) | **LOW** | **FIXED (code)** | `apps/customer-web/src/App.tsx` pins `idempotencyKey` per checkout attempt via `useRef`, clearing on success or cart/address/payment change. |
| **BLK-012** | Hub Privacy (`OPEN-011`) | **LOW** | **FIXED (code)** | `HubOperationsService.listHubs` filters hubs to active staff assignments for non-admin hub roles (`hub-scoping.spec.ts` 2/2 PASS). |

---

## 3. Verification Executed After Fixes

- Builds: `@dc/api`, `@dc/seller-web` (`263.91 kB` JS / `16.42 kB` CSS), `@dc/customer-web` (`249.95 kB` JS / `19.60 kB` CSS) — **PASS**.
- Typechecks: **10 / 10** workspace projects — **PASS**.
- ESLint: **0 errors, 0 warnings** — **PASS**.
- Unit tests re-run: `@dc/api` **57/57** (14 files, incl. new `hub-scoping.spec.ts` 2/2), `@dc/seller-web` **9/9**, `@dc/customer-web` **3/3**. (Combined cumulative across all 33 workspace test files: **151/151**, `0` failed, `0` skipped; unchanged packages verified earlier in this session.)
- API integration tests: **56/56** across 11 files — **PASS**.
- Bellary Online (`D:\qelvora.in\bellaryonline`): **Untouched** (`36b0e95`, clean).
