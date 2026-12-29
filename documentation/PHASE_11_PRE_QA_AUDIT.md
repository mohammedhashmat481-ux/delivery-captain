# PHASE 11 — PRE-QA AUDIT REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 11 — Complete Platform-Wide QA, Security Audit, Performance Testing & Reliability Hardening  
**Audit Date:** 2026-12-29  
**Audit Scope:** Read-only code, schema, config, test, API contract, RBAC, and integration audit across Phases 1B–10  
**Workspace:** `D:\qelvora.in\delivery captain\` (not initialized as a Git repository)  
**Bellary Online Status:** Untouched (`D:\qelvora.in\bellaryonline\`, HEAD `36b0e95`, clean)

---

## 1. Applications Audited (6/6)

| # | Application | Path | Stack / Port | Status |
|---|---|---|---|---|
| 1 | Customer Android App | `apps/customer-android` | React Native 0.76.7 + Expo 52 (`5100` API default) | Audited (source + TS + unit tests; no APK/device runtime) |
| 2 | Customer Website | `apps/customer-web` | React 19 + Vite 6 + Tailwind v4 (port `5176`) | Audited (source + build + TS + unit tests) |
| 3 | Seller Website | `apps/seller-web` | React 19 + Vite 6 + Tailwind v4 (port `5174`) | Audited (source + build + TS + unit tests) |
| 4 | Rider Android App | `apps/rider-android` | React Native 0.76.7 + Expo 52 (**port `4000` mismatch found**) | Audited (source + TS + unit tests; no APK/device runtime) |
| 5 | Super Admin / Operations Admin Website | `apps/operations-admin` | React 19 + Vite 6 + Tailwind v4 (port `5175`) | Audited (source + build + TS + unit tests) |
| 6 | Shared Backend API | `apps/api` | NestJS 11 + Fastify 5 + Prisma 6.4.1 (port `5100`) | Audited (25 Prisma repos, 10 migrations, 83 models, 60 enums) |

Shared workspace packages audited: `@dc/shared-types`, `@dc/validation`, `@dc/ui-tokens`, `@dc/config`.

---

## 2. Phase-by-Phase Verification Matrix (Phases 1B–10)

| Phase | Domain | Verified Implementations | Gaps / Findings |
|---|---|---|---|
| **1B** | Local foundation | `bootstrap.ts`, `env.ts`, `guards.ts`, `crypto.ts`, `password.ts`, `totp.ts`, `health.module.ts`, mock adapters, Bellary Online DB refusal guard | Missing prod checks for default MFA key & webhook secret; `DC_CORS_ORIGINS` missing port `5176`; Swagger enabled in prod; JWT algorithm not pinned; `loginAttempts` unbounded `Map`; `setupAdminMfa` can overwrite already-enabled MFA |
| **2** | Persistence architecture | 25 Prisma repos strictly bound in `PrismaModule` (zero silent in-memory fallback); 10 migrations; `Migrations=10 Models=83 Tables=83 Enums=60 Types=60 SqlPublicRefs=0 SchemaPublicRefs=0`; zero `$queryRawUnsafe`/`$executeRawUnsafe` | Live PostgreSQL 16 + PostGIS unreachable locally (`127.0.0.1:55432` down; no Docker on Windows) |
| **3** | Seller & catalogue | `SellerOnboardingModule`, `BranchesModule`, `SellerStaffModule`, `CategoriesModule`, `CatalogueModule`, `InventoryModule`, `SellerAccessService` tenant/branch/role isolation | Clean; seller web sign-out clears local state without calling `/auth/logout` |
| **4** | Unified checkout & fulfilment | `CheckoutService` (server-side BigInt paise pricing, idempotency, Serializable tx, per-branch split, optimistic inventory reservation), `OrderFulfilmentService` | `taxTotalMinor` hardcoded `0n` (pending CA/GST config); `MODE_C_DEFERRED_TO_PHASE_7` still rejects Mode C checkout; `InventoryReservationService.expireStaleReservations` has no live cron/scheduler wired; `ONLINE` uses `MockPaymentAdapter` |
| **5** | Rider & local delivery | `RiderManagementService`, `DispatchEngineService` (eligibility + deterministic scoring), `DeliveryExecutionService` (hashed single-use OTP, max 5 attempts, POD, returns) | Rider Android `riderApi.ts` defaults to port `4000` instead of `5100`; live GPS streaming not implemented (status-based tracking) |
| **6** | COD & financial accounting | `CodOperationsService`, `SettlementAndRefundService`, `FinancialLedgerService` (double-entry, immutable, balanced, reversals), Maker-Checker settlements | **HIGH:** `verifyHandoverAdmin` multiplies batch shortage across every COD collection (`N×` inflation); **HIGH:** self-verification check compares `batch.riderId` (`RiderProfile.id`) vs `principal.sub` (`User.id`); **MEDIUM:** `createRefundRequest` does not verify `payable.orderGroupId === input.orderGroupId`; **LOW:** `release-reserve`/`complete` endpoints lack Zod pipes |
| **7** | Third-party courier | `CourierProviderAndQuoteService`, `CourierShipmentAndPickupService`, `CourierTrackingWebhookCodService` (HMAC-SHA256 + 300s timestamp replay window, 18-state tracking, 1:N partial remittances) | **MEDIUM:** `bootstrap.ts` never captures `req.rawBody` so webhook HMAC falls back to `JSON.stringify(req.body)`; **MEDIUM:** `reverseCourierRemittance` does not downgrade/reverse previously allocated `SellerPayable` |
| **8** | Customer App & Website | `CustomerStorefrontService`, `CustomerAccountCartTrackingService`, `CustomerNotificationsService`, `apps/customer-web`, `apps/customer-android` | **MEDIUM:** `DC_CORS_ORIGINS` missing `5176`; **MEDIUM:** `authRateCounters` unbounded `Map`; **MEDIUM:** `getCart` uses `Number()` float math instead of `parseDecimalToMilliUnits`; **MEDIUM:** push adapter failure blocks in-app notification persistence; **MEDIUM:** storefront/cart N+1 DB queries; **LOW:** `customer-web/src/App.tsx` uses `Math.random()` for checkout idempotency key |
| **9** | Super Admin / Ops Admin | `AdminPlatformModule` (16 tabs in `apps/operations-admin`, 7 admin roles, MFA governance, support cases, notification monitor, CSV exports) | **MEDIUM:** `admin-platform-dashboard-reports.service.ts` `escapeCsvCell` missing CSV formula-injection neutralization; **MEDIUM:** dashboard & list endpoints use in-memory JS filtering over 500–1000 row caps and N+1 branch lookups |
| **10** | Hub & consolidated fulfilment | `HubOperationsModule`, 10 hub tables, `PrismaPhase10HubRepository`, `AdminHubOperationsWorkspace`, `SellerHubPanel`, customer hub tracking | **MEDIUM:** `createInboundConsignment` checks placeholder `hub.servicePincodes[0]` instead of actual `orderGroup.deliveryPincode`; `SellerHubPanel` not wired into `apps/seller-web/src/App.tsx`; `fulfilment-routing.service.ts` still defers Mode C checkout routing; `listHubs` does not filter by assigned hub for non-admin staff |

---

## 3. Baseline Verification Snapshot (Pre-Fix)

| Check | Result |
|---|---|
| ESLint (`apps/*/src`, `packages/*/src`, `tests/**/*.ts`) | **PASS** (0 errors, 0 warnings) |
| TypeScript (`pnpm`/direct `tsc` across all 9 packages/apps) | **PASS** (9/9 exit 0) |
| Builds (`shared-types`, `validation`, `ui-tokens`, `api`, `seller-web`, `operations-admin`, `customer-web`) | **PASS** (7/7 built cleanly; 2 mobile apps TS-checked) |
| Prisma Schema Validate (v6.4.1 with placeholder local `DATABASE_URL`) | **PASS** (exit 0) |
| SQL Schema Parity | `Migrations=10 Models=83 Tables=83 Enums=60 Types=60 SqlPublicRefs=0 SchemaPublicRefs=0` |
| Static Security Scan | 0 `dangerouslySetInnerHTML`, 0 `innerHTML=`, 0 `eval(`, 0 `new Function`, 0 `console.log`, 0 `rejectUnauthorized: false`, 0 `0.0.0.0`; 1 `Math.random()` hit; 6 `bellaryonline` hits (all isolation refusal guards) |
| Unit Tests (all 9 workspaces) | **PASS** (85/85 across 19 files) |
| Integration Tests (`apps/api`, hermetic + real-wiring 503 test) | **PASS** (45/45 across 9 files) |
| Live PostgreSQL / Redis / MinIO / Payment / Courier / SMS / FCM / Android Device | **BLOCKED / NOT VERIFIED** (no Docker on Windows; external/remote access forbidden) |

---

## 4. Security & Reliability Concerns Identified (Summary)

1. **HIGH (Financial Integrity):** Batch shortage multiplication (`N×`) in `CodOperationsService.verifyHandoverAdmin`.
2. **HIGH (Authorization):** `batch.riderId === principal.sub` ID-space mismatch in `CodOperationsService.verifyHandoverAdmin`.
3. **HIGH (Config Hardening):** Production guard in `env.ts` omits default `DC_MFA_ENCRYPTION_KEY` and `DC_WEBHOOK_HMAC_SECRET`.
4. **MEDIUM (MFA Hardening):** `AuthService.setupAdminMfa` permits overwriting an already-enabled MFA secret without MFA verification.
5. **MEDIUM (Webhook Integrity):** Fastify `bootstrap.ts` lacks raw-body capture for `CourierWebhookController` HMAC verification.
6. **MEDIUM (CSV Injection):** `admin-platform-dashboard-reports.service.ts` lacks formula-character neutralization.
7. **MEDIUM (Cross-Order Validation):** `SettlementAndRefundService.createRefundRequest` does not check `payable.orderGroupId === input.orderGroupId`.
8. **MEDIUM (CORS / Local Integration):** `DC_CORS_ORIGINS` defaults omit `customer-web` (`5176`); `riderApi.ts` defaults to port `4000` instead of `5100`.
9. **MEDIUM (DoS / Memory Leaks):** Unbounded in-memory rate-limit `Map`s in `AuthService` and `CustomerAccountCartTrackingService`.
10. **MEDIUM (Reliability):** Push adapter errors in `CustomerNotificationsService.emitNotification` block persisting in-app notifications.
11. **MEDIUM (Monetary Precision):** `CustomerAccountCartTrackingService.getCart` uses float `Number()` for quantity milli-unit conversion instead of `parseDecimalToMilliUnits`.
12. **MEDIUM (Hub Validation):** `HubOperationsService.createInboundConsignment` checks placeholder `hub.servicePincodes[0]` instead of the order's actual `deliveryPincode`.
13. **MEDIUM (Architectural / Deferred):** Mode C checkout routing still deferred (`MODE_C_DEFERRED_TO_PHASE_7`); `reverseCourierRemittance` does not downgrade already-allocated `SellerPayable`; N+1 queries in storefront/cart/dashboard; live infra unverified.
14. **LOW:** Swagger mounted in production; JWT `algorithms: ['HS256']` not explicitly pinned; `Math.random()` used for web checkout idempotency key; `SellerHubPanel` unmounted in `seller-web/src/App.tsx`; `seller-web` logout skips `/auth/logout`; `release-reserve`/`complete` endpoints lack Zod pipes.

---

## 5. Missing / Unverified Live Infrastructure Prerequisites

- **PostgreSQL 16 + PostGIS** on `127.0.0.1:55432` (not running; Docker forbidden on Windows).
- **Redis-Live (`56379`) & Redis-Queue (`56380`)** (not running; rate limits and BullMQ workers fall back/unverified).
- **MinIO (`59000`)** (not running; file uploads use `MockMinioStorageAdapter` key generation only).
- **Payment gateway, third-party courier APIs, SMS/email/WhatsApp/FCM push** (local mock adapters only).
- **Android Studio / Gradle / Emulator / physical devices** (`gradle` not installed; APK builds and runtime UX unverified).
