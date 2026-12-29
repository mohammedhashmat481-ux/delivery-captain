# PHASE 11 — CUSTOMER ANDROID APP & CUSTOMER WEBSITE TEST REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-29  
**Applications Tested:** `apps/customer-web` (React 19 + Vite 6) and `apps/customer-android` (React Native 0.76.7 + Expo 52)

---

## 1. Test Coverage Matrix

| Workflow Area | Customer Web (`customer-web.spec.tsx` + Build) | Customer Android (`customer-android.spec.ts` + TS) | Backend Integration (`phase8` + `phase11`) | Status |
|---|---|---|---|---|
| Self-registration (`RoleCode.CUSTOMER` enforced) | Verified (API client + form) | Verified (API client) | PASS (`phase8.integration.spec.ts`) | **PASS** |
| Login / Logout / Token refresh | Verified (`CustomerApiClient` auto-refresh on 401) | Verified (`dc_customer_*` secure keys) | PASS (`phase8`, `app.integration.spec.ts`) | **PASS** |
| Password reset (anti-enumeration, no OTP leak) | Verified | API-ready | PASS (`phase8.integration.spec.ts`) | **PASS** |
| Profile update & notification preferences | Verified | API-ready | PASS (`phase8.integration.spec.ts`) | **PASS** |
| Address book CRUD, default, IDOR block | Verified | Verified (`listAddresses`) | PASS (`403` cross-customer IDOR) | **PASS** |
| Home feed, category browse, search, filters, seller view | Verified | Verified | PASS (`phase8.integration.spec.ts`) | **PASS** |
| Persistent multi-seller cart + live stock/price validation | Verified | Verified | PASS (exact `parseDecimalToMilliUnits` fixed) | **PASS** |
| Multi-seller checkout preview & submission | Verified | Verified | PASS (`phase4`, `phase8`, `phase11`) | **PASS** |
| Duplicate checkout prevention | Fixed `crypto.randomUUID()` (DEF-014) | `idempotencyKey` required | PASS (`duplicatePrevented: true`) | **PASS** |
| Order history, partial cancel & refund status | Verified | Verified | PASS (`PARTIALLY_CANCELLED`) | **PASS** |
| Unified multi-delivery tracking (local + courier + hub) | Verified (`getHubOrderTracking` present) | Verified (`getHubTracking` present) | PASS (`liveLocationSupported: false` honest) | **PASS** |
| In-app notifications, read/unread & push failure resilience | Verified | Verified (Android channels + mock push) | PASS (`DEF-010` push outage preserves DB row) | **PASS** |
| CORS local dev integration (`http://127.0.0.1:5176`) | Verified proxy + CORS fix | N/A | PASS (`DEF-003` preflight verified) | **PASS** |

---

## 2. Automated Test Results

- `apps/customer-web`: `tsc -b` PASS, `vite build` PASS, `customer-web.spec.tsx` **3/3 PASS**.
- `apps/customer-android`: `tsc -p tsconfig.json --noEmit` PASS, `customer-android.spec.ts` **5/5 PASS**.
- Backend `phase8.integration.spec.ts`: **5/5 PASS**.
- Backend `phase11.integration.spec.ts` (customer mixed checkout, CORS 5176, push outage fallback): **PASS**.

---

## 3. Defects Found & Fixed

- **DEF-003 (HIGH):** `DC_CORS_ORIGINS` defaults in `apps/api/src/config/env.ts` and `.env.example` omitted port `5176` (`customer-web`). **Fixed & regression-tested.**
- **DEF-009 (MEDIUM):** `CustomerAccountCartTrackingService.authRateCounters` unbounded `Map` + float `Number()` conversion in `getCart`. **Fixed (`parseDecimalToMilliUnits` + bounded pruning).**
- **DEF-010 (MEDIUM):** `CustomerNotificationsService.emitNotification` threw before persisting the in-app notification if `pushAdapter.sendPush` failed. **Fixed & regression-tested.**
- **DEF-014 (LOW):** `apps/customer-web/src/App.tsx` used `Math.random()` for checkout `idempotencyKey`. **Fixed (uses `crypto.randomUUID()` with safe fallback).**

---

## 4. Open Limitations / Recommendations (Not Changed in Phase 11)

1. **Checkout idempotency key stability:** `customer-web/src/App.tsx` currently generates a new `idempotencyKey` per click rather than pinning one key per cart/address/payment checkout attempt (double-submit guarded by `placingOrder` UI flag, but retrying after a network timeout could create a new key). Recommend persisting attempt-scoped key until cart/address/payment changes.
2. **Storefront & cart N+1 DB queries:** `CustomerStorefrontService.getHomeFeed` and `CustomerAccountCartTrackingService.getCart` execute per-seller/per-item/per-variant lookups; batch before staging load test.
3. **Browser & Android Runtime (`BLOCKED / NOT VERIFIED`):** Automated headless browser E2E, live viewport screenshots, Gradle/APK build, emulator/physical device testing, keyboard/touch-target checks, and real FCM push delivery could not run locally (no Gradle/Android SDK/device).
4. **Live GPS & map pin:** Honest status-based tracking only (`liveLocationSupported: false`).
