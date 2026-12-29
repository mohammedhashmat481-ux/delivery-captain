# OPEN ISSUES — UPDATED STATUS MATRIX

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29

| Issue | Severity | Code-Level Status | Live Infra Status | Accurate Status Notes |
|---|---|---|---|---|
| **REPO-001** | MEDIUM | **PASS** | N/A | Git initialized on `main`, hardened `.gitignore`, baseline commit `378631f` intact; changes remain unstaged. |
| **DEP-001** | HIGH | **PASS** | **NOT VERIFIED** | `bullmq@^6.9.4` installed & hardened (logging, SHA-256 `jobId`, scheduler retry, duplicate reporting). |
| **DEP-002** | HIGH | **PASS** | **NOT VERIFIED** | `@aws-sdk/client-s3` + presigner wired; **all 6 callers / 10 call sites migrated** to async signed URLs; sync unsigned methods throw `503`. |
| **MODE-C-ELSE** | HIGH | **PASS** | **MOCK / NOT WIRED** | Explicit `else if (THIRD_PARTY_SHIPPING)` + `MODE_C_CHECKOUT_NOT_WIRED` guard prevents Mode C from booking `CarrierShipment`. |
| **REDIS-CONNECT** | HIGH | **PASS** | **NOT VERIFIED** | Single-flight `ensureConnected()`, lifecycle events, timeout, graceful `quit()`/`disconnect()`, fail-closed `503`. |
| **WS-EXIT** | MEDIUM | **PASS** (health server) / **PENDING** (real WS) | **NOT VERIFIED** | HTTP health/lifecycle server on `DC_WS_PORT=5101` prevents restart loops; actual Socket.IO WS upgrade/auth/channels still **pending**. |
| **OPEN-003** | MEDIUM | **PARTIAL** | **MOCK ONLY** | Mode D unified onto `CourierAdapterRegistry` (₹45/₹75 policy preserved); Mode C routing gated off (`false`) & checkout throws `MODE_C_CHECKOUT_NOT_WIRED` until hub consignment creation is wired in checkout. |
| **OPEN-004** | MEDIUM | **PASS** | **NOT VERIFIED** | `sessionId` mandatory in `JwtAuthGuard`; revocation on logout + customer/admin/seller/rider suspension verified via integration tests (`401 TOKEN_REVOKED`). |
| **OPEN-005** | MEDIUM | **PARTIAL** | **NOT VERIFIED** | DB `roleCodes` filtering/pagination & `Promise.all` / `getCart` dedupe applied; `aggregationTruncated` + `truncatedSources` warning added to dashboard. Full SQL `COUNT`/`GROUP BY` & storefront batching pending live PG `EXPLAIN ANALYZE`. |
| **OPEN-006** | MEDIUM | **PASS** | **NOT VERIFIED** | `expireStaleReservations` wired into worker runtime & retried BullMQ `upsertJobScheduler`. |
| **OPEN-007** | LOW | **PASS** | **NOT VERIFIED** | `SellerHubPanel` mounted in `seller-web`. |
| **OPEN-008** | LOW | **PASS** | **NOT VERIFIED** | `seller-web` logout + `customer-web` pinned `checkoutAttemptKeyRef`. |
| **OPEN-011** | LOW | **PASS** | **NOT VERIFIED** | `HubOperationsService.listHubs` scopes non-admin hub staff to assigned hubs. |
| **SEC-OPEN-2** | MEDIUM | **PASS** | **NOT VERIFIED** | Atomic Redis Lua distributed rate limiting, SHA-256 pseudonymized keys, fail-closed `503` on auth endpoints. |
| **OPEN-012** | LOW | **DEFERRED (safe)** | **PENDING APPROVAL** | `consumeRecoveryCode` deferred pending combined password+recovery login; `taxTotalMinor` stays `0n` pending CA/GST approval. |
