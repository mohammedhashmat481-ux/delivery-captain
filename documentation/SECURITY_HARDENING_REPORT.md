# SECURITY HARDENING REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29

| Control | Status | Implementation Detail | Test Evidence |
|---|---|---|---|
| **JWT `sessionId` Mandatory** | **PASS** | `JwtAuthGuard` rejects any token lacking non-empty `sessionId` with `401 UNAUTHORIZED` before checking revocation. | `jwt-guard-revocation.spec.ts` (2/2 PASS) |
| **Customer Suspension Revocation** | **PASS** | `AdminPlatformGovernanceService.updateCustomerAccountStatus` calls `revokeUserTokens` on non-`ACTIVE`. | `redis-security.spec.ts` + `phase9` |
| **Admin Suspension Revocation** | **PASS** | `AdminPlatformGovernanceService.updateAdminUserStatus` now calls `revokeUserTokens` on non-`ACTIVE`. | `phase9` integration PASS |
| **Seller Suspension Revocation** | **PASS** | `SellerOnboardingService.adminTransitionSeller` revokes `createdByUserId` + all `staffRepo.listBySeller()` staff tokens on `SUSPENDED`. | `phase3.integration.spec.ts` (`401 TOKEN_REVOKED`) |
| **Rider Suspension Revocation** | **PASS** | `RiderManagementService.adminDecideRider` revokes `rider.userId` tokens on `SUSPEND`. | `phase5.integration.spec.ts` (`401 TOKEN_REVOKED`) |
| **Logout Revocation** | **PASS** | `AuthService.revokeSession` immediately revokes `sessionId` TTL key. | `phase12.staging.integration.spec.ts` (`401 TOKEN_REVOKED`) |
| **Rate-Limit Key Privacy** | **PASS** | `buildHashedRateLimitKey()` SHA-256 hashes raw emails/phones into `dc:rl:<scope>:<sha256>`. | `redis-security.spec.ts` |
| **Production Config Guards** | **PASS** | `env.ts` rejects `DC_REDIS_SECURITY_MODE !== 'redis'`, `DC_RATE_LIMIT_FAIL_MODE !== 'closed'`, and `DC_STORAGE_DRIVER !== 'minio'` when `DC_APP_ENV === 'production'`. | `production-env.spec.ts` (5/5 PASS) |
| **Environment Templates** | **PASS** | All 7 new variables documented across `.env.staging.example`, `.env.production.example`, `apps/api/.env.staging.example`, `apps/api/.env.production.example` (zero secrets). | Static inspection |
| **Fail-Closed Redis Outage** | **PASS** (logic) / **NOT VERIFIED** (live Redis) | Returns `503` on Redis outage for revocation and auth rate limits. | `redis-security.spec.ts` |
