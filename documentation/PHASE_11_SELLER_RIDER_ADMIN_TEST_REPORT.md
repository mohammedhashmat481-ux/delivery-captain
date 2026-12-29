# PHASE 11 — SELLER, RIDER & SUPER ADMIN TEST REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-29  
**Applications Tested:** `apps/seller-web`, `apps/rider-android`, `apps/operations-admin`

---

## 1. Seller Website (`apps/seller-web`)

- **Static / Build / Tests:** `tsc -b` PASS, `vite build` PASS, `seller-web.spec.tsx` **9/9 PASS**, backend `phase3.integration.spec.ts` **3/3 PASS**.
- **Verified Backend & UI Capabilities:**
  - Seller onboarding (GST optional), documents to private `dc-private-kyc` bucket, approval/suspension/reactivation.
  - Branch management, staff RBAC (`SellerAccessService`), category browsing, product & variant creation, inventory movements (fractional & optimistic locking).
  - Order acceptance, rejection, preparing, packed, ready for pickup, cancellation (strict tenant isolation — cross-seller returns `403`/`404`).
  - Local delivery visibility (sanitized rider summary, zero KYC leak).
  - Third-party shipping portal (quotes, parcels, labels, pickups, exceptions, COD read view).
  - Read-only finance portal (summary, payables, adjustments, settlements, formula-safe CSV statement export).
- **Gaps / Follow-Ups Recorded:**
  - `SellerHubPanel` (`components/SellerHubPanel.tsx`) is unit-tested but **not yet mounted** in `apps/seller-web/src/App.tsx` tab navigation (Phase 10 follow-up).
  - Sign-out button in `apps/seller-web/src/App.tsx` clears client state without calling `POST /auth/logout` to revoke the refresh token family.

---

## 2. Rider Android App (`apps/rider-android`)

- **Static / Tests:** `tsc -p tsconfig.json --noEmit` PASS, `rider-foundation.spec.ts` **5/5 PASS**, backend `phase5.integration.spec.ts` **4/4 PASS**.
- **Verified Backend & App Capabilities:**
  - Rider onboarding, KYC uploads, phone OTP, availability toggles (`OFFLINE`/`ONLINE`/`PAUSED`), service area checks.
  - Job listing, acceptance, rejection, assignment concurrency, timeout handling, pickup confirmation.
  - Customer delivery OTP (hashed, single-use, constant-time compare, max 5 attempts), proof of delivery, failed delivery, return-to-seller.
  - COD custody screens (explicit `isRiderIncome: false` disclaimer), cash collection, handover batch submission with private receipt key, handover history.
  - Strict rider isolation: cannot view/accept/collect/hand over another rider's jobs or COD records (`403`).
- **Defect Fixed in Phase 11:**
  - **DEF-007 (MEDIUM):** `apps/rider-android/src/api/riderApi.ts` defaulted to port `4000` (`http://10.0.2.2:4000/api/dc/v1`) instead of `5100` (API `env.ts` default). **Fixed to `http://10.0.2.2:5100/api/dc/v1`.**
  - **DEF-002 (HIGH):** Backend self-verification guard compared `batch.riderId` (`RiderProfile.id`) to `principal.sub` (`User.id`). **Fixed & regression-tested.**
- **Blocked / Unverified:**
  - Gradle/APK build, Android emulator/device runtime, real GPS permissions, camera/storage runtime, and background push delivery (`BLOCKED / NOT VERIFIED`).

---

## 3. Super Admin / Operations Admin Website (`apps/operations-admin`)

- **Static / Build / Tests:** `tsc -b` PASS, `vite build` PASS, `operations-admin.spec.tsx` **9/9 PASS**, backend `phase9.integration.spec.ts` **5/5 PASS**.
- **Verified Backend & UI Capabilities (16 Tabs):**
  - Central dashboard (role-gated financial overview), customer management (MFA suspend/reactivate, role-gated addresses), sellers & branches, unified orders & fulfilment, riders & KYC review, dispatch board, third-party couriers & RTO (14 screens), finance/COD/settlements (12 screens), hubs & consolidation (Mode C), support & dispute cases, read-only notification monitor (body redacted by role), reports & CSV export, global categories, product oversight, admin users & RBAC (7 granular roles, anti-privilege-escalation, self-mutation block, MFA enforcement), immutable audit logs.
- **Defects Fixed in Phase 11:**
  - **DEF-005 (MEDIUM):** `AdminPlatformDashboardReportsService.escapeCsvCell` did not neutralize leading CSV formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`). **Fixed & regression-tested.**
  - **DEF-004 (MEDIUM):** `AuthService.setupAdminMfa` blocked from overwriting already-enabled MFA without verification. **Fixed & regression-tested.**
- **Open Performance / Scaling Gaps Recorded:**
  - `AdminPlatformDashboardReportsService.getDashboardOverview` performs N+1 branch lookups per seller and loads up to 1,000 rows in memory for KPI aggregation.
  - `AdminPlatformGovernanceService.listCustomers` / `listAdminUsers` filter roles in JS over 500–1,000 row caps instead of DB-level Prisma filtering.
