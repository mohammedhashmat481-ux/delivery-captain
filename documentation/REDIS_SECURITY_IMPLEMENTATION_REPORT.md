# REDIS SECURITY IMPLEMENTATION REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Issues Addressed:** `OPEN-004`, `SEC-OPEN-2`, JWT `sessionId` enforcement, suspension revocations, rate-limit key PII hashing  
**Code Status:** **PASS (Local Automated Verification)**  
**Live Redis Verification:** **NOT VERIFIED** (no Redis-Live server running locally)

---

## 1. Fixes Completed

1. **Explicit Single-Flight Redis Connection Lifecycle (`apps/api/src/modules/redis-security/redis-security.module.ts`):**
   - Replaced missing `connect()` call with explicit `ensureConnected()` using a single-flight `connectPromise` to prevent concurrent connection storms.
   - Handles `connecting`, `connect`, `ready`, `close`, `end`, and `error` events safely (never logs credentials or URLs).
   - Bounded `connectTimeout: 1000`, `commandTimeout: 1500`, `maxRetriesPerRequest: 1`, bounded `retryStrategy` (max 3 attempts capped at 1000ms), and graceful `quit()` + `disconnect()` on `onModuleDestroy()`.
2. **JWT `sessionId` Enforcement (`apps/api/src/common/guards.ts`):**
   - `JwtAuthGuard` now **rejects (`401`)** any token missing a non-empty `sessionId`, preventing revocation bypass. Always verifies both session and user revocation keys.
3. **Suspension Token Revocations:**
   - Customer suspension (`AdminPlatformGovernanceService.updateCustomerAccountStatus`) → `revokeUserTokens`.
   - Admin suspension/deactivation (`AdminPlatformGovernanceService.updateAdminUserStatus`) → `revokeUserTokens`.
   - Seller suspension (`SellerOnboardingService.adminTransitionSeller`) → revokes `createdByUserId` + all `staffRepo.listBySeller()` users.
   - Rider suspension (`RiderManagementService.adminDecideRider`) → revokes `rider.userId`.
4. **Rate-Limit Key Privacy (`buildHashedRateLimitKey`):**
   - SHA-256 hashes raw identifiers before forming `dc:rl:<scope>:<sha256>` keys — **zero raw email addresses or phone numbers** appear in Redis keyspace.
5. **Production Config Guard (`apps/api/src/config/env.ts`):**
   - Production refuses boot unless `DC_REDIS_SECURITY_MODE=redis` and `DC_RATE_LIMIT_FAIL_MODE=closed`.

## 2. Verification Results

- `apps/api/src/modules/redis-security/redis-security.spec.ts`: **5 / 5 PASS** (single-flight concurrent connect, hashed keys, reconnect recovery, fail-closed `503`, explicit double opt-in fail-open, graceful shutdown).
- `apps/api/src/common/jwt-guard-revocation.spec.ts`: **2 / 2 PASS** (missing `sessionId` blocked, revoked user blocked).
- Integration suites verify immediate **`401 TOKEN_REVOKED`** on logout (`phase12`), seller suspension (`phase3`), and rider suspension (`phase5`).
- Live Redis-Live verification remains **`NOT VERIFIED`**.
