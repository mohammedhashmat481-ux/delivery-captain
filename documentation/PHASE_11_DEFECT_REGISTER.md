# PHASE 11 — DEFECT REGISTER

**Project:** DeliveryCaptain  
**Date:** 2026-12-29  

---

## 1. Fixed Defects (14 Verified Defects)

| ID | Severity | Area | File(s) | Root Cause | Fix Applied | Regression Test | Status |
|---|---|---|---|---|---|---|---|
| **DEF-001** | **HIGH** | Financial / COD | `apps/api/src/modules/finance-operations/cod-operations.service.ts` | `verifyHandoverAdmin` added full batch shortage to every COD collection in the batch (`N×` inflation) | Allocate shortage sequentially across collections so `SUM(allocatedShortage) === shortage` | `phase11.integration.spec.ts` #3 | **FIXED** |
| **DEF-002** | **HIGH** | Security / AuthZ | `apps/api/src/modules/finance-operations/cod-operations.service.ts` | Self-verification guard compared `batch.riderId` (`RiderProfile.id`) vs `principal.sub` (`User.id`) | Look up `riderProfile` and reject if `riderProfile?.userId === principal.sub \|\| batch.riderId === principal.sub` | `phase11.integration.spec.ts` #3 | **FIXED** |
| **DEF-003** | **HIGH** | Security / Config | `apps/api/src/config/env.ts`, `.env.example` | Prod guard omitted default MFA key & webhook HMAC secret; default `DC_CORS_ORIGINS` omitted port `5176` (`customer-web`) | Added prod refusal guards for default MFA key & webhook secret; added `127.0.0.1:5176` & `localhost:5176` CORS origins | `security-and-adapters.spec.ts` + `phase11` #1 | **FIXED** |
| **DEF-004** | **MEDIUM** | Security / MFA & DoS | `apps/api/src/modules/auth/auth.module.ts` | `setupAdminMfa` allowed overwriting already-enabled MFA from non-MFA session; unbounded `loginAttempts` map | Throw `403 MFA_ALREADY_ENABLED` if enabled; prune expired keys when map > 5,000 entries | `phase11.integration.spec.ts` #1 | **FIXED** |
| **DEF-005** | **MEDIUM** | Security / CSV Injection | `apps/api/src/modules/admin-platform/admin-platform-dashboard-reports.service.ts` | `escapeCsvCell` omitted neutralization of leading `=`, `+`, `-`, `@`, `\t`, `\r` | Prefix formula-triggering cells with `'` before CSV quoting | `phase11.integration.spec.ts` #4 | **FIXED** |
| **DEF-006** | **MEDIUM** | Financial / Integrity | `apps/api/src/modules/finance-operations/settlement-and-refund.service.ts` | `createRefundRequest` did not check `payable.orderGroupId === input.orderGroupId` | Throw `400 REFUND_ORDER_MISMATCH` on mismatch | `phase11.integration.spec.ts` #4 | **FIXED** |
| **DEF-007** | **MEDIUM** | Mobile Integration | `apps/rider-android/src/api/riderApi.ts` | Default `baseUrl` used port `4000` instead of API default `5100` | Updated default to `http://10.0.2.2:5100/api/dc/v1` | `rider-foundation.spec.ts` + TS check | **FIXED** |
| **DEF-008** | **MEDIUM** | Security / Webhooks | `apps/api/src/bootstrap.ts` | `req.rawBody` was never populated, forcing HMAC check onto `JSON.stringify(req.body)` | Added Fastify `preParsing` raw-byte capture (1 MB cap) for `/webhooks/` routes | `phase11.integration.spec.ts` #5 | **FIXED** |
| **DEF-009** | **MEDIUM** | Reliability / Precision | `apps/api/src/modules/customer-experience/customer-account-cart-tracking.service.ts` | Unbounded `authRateCounters` map; `getCart` used float `Number()` for quantity milli-units | Added bounded pruning; replaced with exact `parseDecimalToMilliUnits` | `phase8` + `phase11` | **FIXED** |
| **DEF-010** | **MEDIUM** | Reliability / Notifications | `apps/api/src/modules/customer-experience/customer-notifications.service.ts` | Push adapter error prevented saving in-app notification | Wrapped push send in `try/catch`, preserving DB row with `pushDispatched: false` | `phase11.integration.spec.ts` #6 | **FIXED** |
| **DEF-011** | **MEDIUM** | Hub Eligibility | `apps/api/src/modules/hub-operations/hub-operations.service.ts` | `createInboundConsignment` used placeholder `hub.servicePincodes[0]` instead of order's real pincode and skipped order-seller check | Load `orderGroup`, verify `sellerOrder`/`sellerId` membership, pass real `deliveryPincode` | `phase11.integration.spec.ts` #6 | **FIXED** |
| **DEF-012** | **LOW** | Security / Hardening | `apps/api/src/bootstrap.ts` | Swagger UI mounted unconditionally in prod; stale Phase 3 / `0.3.0` metadata | Gate Swagger to `NODE_ENV !== 'production'`; update title/version to `1.0.0` | API build + tests | **FIXED** |
| **DEF-013** | **LOW** | Security / JWT | `apps/api/src/common/guards.ts` | `jwt.verify` did not explicitly pin `algorithms: ['HS256']` | Pinned `algorithms: ['HS256']` | `phase11.integration.spec.ts` #1 | **FIXED** |
| **DEF-014** | **LOW** | Security / Randomness | `apps/customer-web/src/App.tsx` | Used `Math.random()` for checkout `idempotencyKey` | Replaced with `crypto.randomUUID()` with safe fallback | `customer-web` build + tests | **FIXED** |

---

## 2. Open Defects & Technical Debt (Honest Tracking — Not Blocking Local Gate)

| ID | Severity | Area | Description | Recommended Phase / Timing |
|---|---|---|---|---|
| **OPEN-001** | MEDIUM | Finance / Courier | `reverseCourierRemittance` does not reverse `courier_alloc:${acc.id}` or downgrade an already-`ELIGIBLE` `SellerPayable` | Before staging courier COD payouts |
| **OPEN-002** | MEDIUM | Finance / Refunds | Refund completed while COD payable is `PENDING_VERIFICATION` debits `SELLER_PAYABLE` early; `allocateVerifiedCodToSellers` does not subtract prior `refundsDeductedMinor` | Before staging COD refunds |
| **OPEN-003** | MEDIUM | Architecture / Mode C | `FulfilmentRoutingService` still defers Mode C checkout routing (`MODE_C_DEFERRED_TO_PHASE_7`); `CheckoutService` uses `MOCK_3PL_EXPRESS` instead of Phase 7 `CourierAdapterRegistry` | Phase 12 / staging integration |
| **OPEN-004** | MEDIUM | Security / Sessions | `JwtAuthGuard` does not check live Redis/DB revocation list for logged-out/suspended users (access JWT valid up to 900s) | Staging (with Redis-Live) |
| **OPEN-005** | MEDIUM | Performance | N+1 queries in `CustomerStorefrontService.getHomeFeed`, `CustomerAccountCartTrackingService.getCart`, and `AdminPlatformDashboardReportsService.getDashboardOverview`; 500–1,000 row JS filtering in `listCustomers`/`listAdminUsers` | Pre-staging / load test optimization |
| **OPEN-006** | MEDIUM | Reliability / Jobs | `InventoryReservationService.expireStaleReservations` is not wired to a scheduled BullMQ worker/cron | Staging (with Redis-Queue) |
| **OPEN-007** | LOW | UI Wiring | `SellerHubPanel` is unit-tested but not yet mounted in `apps/seller-web/src/App.tsx` navigation | Next UI iteration |
| **OPEN-008** | LOW | Auth / UX | `apps/seller-web/src/App.tsx` sign-out skips calling `POST /auth/logout`; `customer-web` generates fresh idempotency key per click instead of pinning per attempt | Next UI iteration |
| **OPEN-009** | LOW | Validation | `POST /admin/finance/payables/:sellerOrderId/release-reserve` and `POST /admin/finance/refunds/:refundId/complete` omit `ZodValidationPipe` | Next backend hardening |
| **OPEN-010** | LOW | Security / Timing | `AuthService.login` skips `scrypt` for unknown identifiers (timing enumeration oracle) | Before public launch |
| **OPEN-011** | LOW | Hub Privacy | `GET /api/dc/v1/hubs` returns full hub directory to any caller with `HUB_OPERATIONS_READ` without assigned-hub filter | Next hub iteration |
| **OPEN-012** | LOW | Infra / Auth | `AuthService.consumeRecoveryCode` is implemented but not wired to an HTTP route; `taxTotalMinor` remains `0n` pending CA/GST approval | Pre-production |
