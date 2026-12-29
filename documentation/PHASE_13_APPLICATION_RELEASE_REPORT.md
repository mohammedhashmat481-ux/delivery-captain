# PHASE 13 — APPLICATION RELEASE REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Automated Build, Typecheck & Test Verification:** **PASS (149 / 149 tests across 32 files)**

---

## 1. All Five Application Areas Release Status

| Application | Package | Release Build / Check | Automated Tests | Production Env Template | Live Runtime / Device Status |
|---|---|---|---|---|---|
| **1. Customer Web** | `@dc/customer-web` | Vite build **PASS** (`249.81 kB` JS / `19.60 kB` CSS, `1.76s`) | **3 / 3 PASS** | `apps/customer-web/.env.production.example` | `BLOCKED / NOT VERIFIED` (no browser E2E against live stack) |
| **2. Customer Android** | `@dc/customer-android` | `tsc --noEmit` **PASS**, `version: 1.0.0`, `versionCode: 1`, HTTPS guard **PASS** | **5 / 5 PASS** | `apps/customer-android/.env.production.example` | `BLOCKED / NOT VERIFIED` (no Gradle/`adb`/signing keystore/AAB) |
| **3. Seller Web** | `@dc/seller-web` | Vite build **PASS** (`261.45 kB` JS / `16.42 kB` CSS, `1.82s`) | **9 / 9 PASS** | `apps/seller-web/.env.production.example` | `BLOCKED / NOT VERIFIED` (no browser E2E against live stack) |
| **4. Rider Android** | `@dc/rider-android` | `tsc --noEmit` **PASS**, `version: 1.0.0`, `versionCode: 1`, HTTPS guard **PASS** | **5 / 5 PASS** | `apps/rider-android/.env.production.example` | `BLOCKED / NOT VERIFIED` (no Gradle/`adb`/signing keystore/AAB) |
| **5. Super Admin / Ops Web** | `@dc/operations-admin` | Vite build **PASS** (`312.89 kB` JS / `16.68 kB` CSS, `1.98s`) | **9 / 9 PASS** | `apps/operations-admin/.env.production.example` | `BLOCKED / NOT VERIFIED` (no browser E2E against live stack) |
| **Backend API** | `@dc/api` | `tsc` **PASS**, ESLint `0` errors, Prisma valid | **55 / 55 unit + 56 / 56 integration PASS** | `apps/api/.env.production.example` | `BLOCKED / NOT VERIFIED` (no live PG/Redis/MinIO) |

Shared packages (`@dc/shared-types` 3/3, `@dc/validation` 2/2, `@dc/ui-tokens` 2/2) all build, typecheck, and pass unit tests.

---

## 2. Android Release Signing & Push Preparation

- Both `eas.json` files define `production` profile with `android.buildType: "app-bundle"` (AAB for Google Play / internal testing track).
- **Customer Android (`in.qelvora.deliverycaptain.customer`):**
  - Strictly excludes `ACCESS_BACKGROUND_LOCATION`.
  - Uses isolated `dc_customer_*` Keystore tokens.
  - `extra.pushProviderMode` flips to `'PROVIDER_CONFIG_PENDING'` in production builds until Firebase/FCM credentials are configured and approved.
  - Verified guard: refuses `http://10.0.2.2` when `DC_APP_ENV=production`.
- **Rider Android (`in.qelvora.deliverycaptain.rider`):**
  - Requests `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `POST_NOTIFICATIONS`, `CAMERA` (background location requires Prominent Disclosure + Play review before activation).
  - Verified guard: refuses `http://10.0.2.2` when `DC_APP_ENV=production`.
- **Pending before Play/Pilot APK distribution:** Generate & securely vault production upload keystore (or EAS managed credentials), verify FCM `google-services.json`, build signed AAB/APK on authorized CI/EAS runner, and test on physical Android devices.

---

## 3. Financial, Payment & COD Readiness

- **COD workflow verified (automated tests):** Customer pays full combined COD amount → rider collects cash (`CASH_COLLECTED_BY_RIDER`) → rider submits handover batch → Ops Admin MFA verifies & reconciles (self-verification blocked via `DEF-002`, sequential shortage allocation via `DEF-001`) → server calculates seller-wise payables (`netDriftMinor === 0n`) → partial refund pre-verification handled cleanly (`OPEN-002`) → courier remittance reversal downgrades `ELIGIBLE` payable to `ON_HOLD_RESERVE` (`OPEN-001`).
- **Online payment gateway:** **NOT ACTIVATED.** All 5 adapters (`payment`, `carrier`, `sms`, `notification`, `payout`) remain locked to `mock` in `env.ts` and `.env.production.example`. No gateway may be enabled until merchant KYC, live credentials, webhook signature verification, and explicit owner approval are complete.

---

## 4. Minor Open App Items

- `OPEN-007`: Mount `SellerHubPanel` in `seller-web` navigation (Mode C UI).
- `OPEN-008` residual: Pin `customer-web` checkout `idempotencyKey` per submission attempt instead of per click.
- `OPEN-012`: CA-approved GST calculation (`taxTotalMinor` currently `0n`).
