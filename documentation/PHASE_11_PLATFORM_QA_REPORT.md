# PHASE 11 — PLATFORM-WIDE QA REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-29  
**Verdict:** **CONDITIONAL PASS** (All local automated checks, builds, typechecks, lint, security fixes, and regression suites pass; live PostgreSQL/Redis/MinIO/payment/courier/SMS/FCM/Android device runtime remain `BLOCKED / NOT VERIFIED`.)

---

## 1. Platform Scope Covered

All 6 applications and shared packages were audited and verified:

1. **Customer Android App** (`apps/customer-android`) — React Native 0.76.7 + Expo 52
2. **Customer Website** (`apps/customer-web`) — React 19 + Vite 6 + Tailwind v4 (`5176`)
3. **Seller Website** (`apps/seller-web`) — React 19 + Vite 6 + Tailwind v4 (`5174`)
4. **Rider Android App** (`apps/rider-android`) — React Native 0.76.7 + Expo 52 (`5100` API fixed)
5. **Super Admin / Operations Admin Website** (`apps/operations-admin`) — React 19 + Vite 6 + Tailwind v4 (`5175`)
6. **Shared Backend API** (`apps/api`) — NestJS 11 + Fastify 5 + Prisma 6.4.1 (`5100`)

Shared packages: `@dc/shared-types`, `@dc/validation`, `@dc/ui-tokens`, `@dc/config`.

---

## 2. Testing Levels Executed

| Level | Scope | Environment | Status |
|---|---|---|---|
| **Level 1 — Static** | TypeScript, ESLint, Vite/tsc builds, Prisma schema validate, SQL parity, static security scan | Local Windows | **PASS** |
| **Level 2 — Unit** | Shared types/money, validation, UI tokens, crypto/config/adapters, ledger, Prisma repos, web & mobile component/logic suites | Local Vitest | **PASS** (85/85 across 19 files) |
| **Level 3 — Integration** | NestJS + Fastify HTTP integration suites across Phases 1B–11 (hermetic test repos + real `AppModule` wiring 503 test) | Local Vitest | **PASS** (51/51 across 10 files) |
| **Level 4 — E2E Workflows** | Customer, Seller, Rider, Admin, Multi-seller mixed-mode checkout, COD handover, courier webhooks, hub custody | Local mocked E2E | **PASS** (automated) / **BLOCKED** (browser/device live stack) |
| **Level 5 — Security** | Auth, MFA, RBAC, IDOR, tenant isolation, HMAC raw-body, CSV injection, `alg:none`, prod secret guards, financial integrity | Local automated | **PASS** (all Critical/High fixed) |
| **Level 6 — Performance & Reliability** | Fastify in-process concurrency benchmark (50–500 concurrent requests), push outage fallback, duplicate order/webhook replay | Local in-process | **PASS** (0.00% errors / 7,210 reqs) |

---

## 3. Automated vs. Live Infrastructure Separation

- **Automated Local Verification:** Verified against local Node v22.15.1, Fastify `inject()`, Vitest 3.0.9, Prisma CLI 6.4.1, and in-memory test repositories (plus production `AppModule` wiring verification confirming honest `503 DATABASE_UNAVAILABLE` when PostgreSQL is unreachable).
- **Live Infrastructure (`BLOCKED / NOT VERIFIED`):**
  - PostgreSQL 16 + PostGIS (`127.0.0.1:55432` not running; Docker forbidden on Windows)
  - Redis-Live (`56379`) & Redis-Queue (`56380`)
  - MinIO Object Storage (`59000`)
  - Live payment gateways, live courier APIs, live bank payouts
  - Live SMS / Email / WhatsApp / FCM push providers
  - Native Android Gradle/APK build, emulator, and physical device testing

---

## 4. Key Fixes Applied in Phase 11

1. **DEF-001 (HIGH):** Fixed `N×` batch shortage inflation in `CodOperationsService.verifyHandoverAdmin`.
2. **DEF-002 (HIGH):** Fixed `batch.riderId === principal.sub` ID-space mismatch in self-verification guard.
3. **DEF-003 (HIGH):** Hardened `env.ts` production checks for default MFA encryption key & webhook HMAC secret; added port `5176` (`customer-web`) to default `DC_CORS_ORIGINS` and `.env.example`.
4. **DEF-004 (MEDIUM):** Blocked overwriting already-enabled admin MFA without verification; bounded `AuthService.loginAttempts` map.
5. **DEF-005 (MEDIUM):** Added CSV formula-injection neutralization to `AdminPlatformDashboardReportsService.escapeCsvCell`.
6. **DEF-006 (MEDIUM):** Enforced `payable.orderGroupId === input.orderGroupId` in `SettlementAndRefundService.createRefundRequest`.
7. **DEF-007 (MEDIUM):** Fixed `riderApi.ts` default port from `4000` to `5100`.
8. **DEF-008 (MEDIUM):** Added Fastify `preParsing` raw-body capture (1 MB cap) for `/webhooks/` routes in `bootstrap.ts`.
9. **DEF-009 (MEDIUM):** Bounded `CustomerAccountCartTrackingService.authRateCounters` map and replaced float `Number()` with `parseDecimalToMilliUnits` in `getCart`.
10. **DEF-010 (MEDIUM):** Isolated push adapter failures in `CustomerNotificationsService.emitNotification` so in-app notifications always persist.
11. **DEF-011 (MEDIUM):** Validated real `orderGroup.deliveryPincode` and `sellerOrder`/`sellerId` membership in `HubOperationsService.createInboundConsignment`.
12. **DEF-012 (LOW):** Gated Swagger UI to `NODE_ENV !== 'production'` and updated title/version.
13. **DEF-013 (LOW):** Pinned `algorithms: ['HS256']` in `JwtAuthGuard`.
14. **DEF-014 (LOW):** Replaced `Math.random()` with `crypto.randomUUID()` fallback for checkout idempotency key in `customer-web/src/App.tsx`.

---

## 5. Bellary Online & Workspace Safety

- `D:\qelvora.in\bellaryonline\` verified untouched at commit `36b0e95` (clean working tree).
- `deliverycaptain` schema parity verified: `Migrations=10 Models=83 Tables=83 Enums=60 Types=60 SqlPublicRefs=0 SchemaPublicRefs=0`.
- Zero Docker installations, zero VPS/staging/production access, zero real payments/shipments/notifications.
