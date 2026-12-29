# BROWSER & ANDROID VERIFICATION PLAN

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Execution Status:** **PLAN PREPARED — NOT EXECUTED** (no live staging server, browser runner, `adb`/`gradle`, signing keystore, or physical devices available locally)

---

## 1. Browser E2E Test Plan (Playwright / Manual Against Isolated Staging HTTPS)

Viewports: Desktop `1440×900`, Tablet `768×1024`, Mobile Web `390×844`.

### A. Customer Web (`apps/customer-web`)
- [ ] Register test customer → login → verify session persistence & profile edit.
- [ ] Browse home feed, search products, filter by category/stock, open product detail.
- [ ] Add items from **2 sellers** (Grocery Mode B + Fashion Mode D) to unified cart.
- [ ] Verify address book CRUD & out-of-service-area block (`400`).
- [ ] Click Place Order twice rapidly → confirm single OrderGroup created (pinned `checkoutAttemptKeyRef`).
- [ ] Check unified tracking screen & partial cancellation of one seller order without affecting sibling.
- [ ] Verify notifications tab & logout clears state cleanly.

### B. Seller Web (`apps/seller-web`)
- [ ] Seller login → verify dashboard counts match backend DB (zero fake stats).
- [ ] Store branch creation, operating hours, product creation & inventory adjustment.
- [ ] Orders tab: Accept → Preparing → Packed → Ready for Pickup.
- [ ] Delivery Tracking (read-only), Third-Party Shipping (mock quotes/AWB/label), **Hub Consignments (NEW mounted tab)**, Finance & Settlements (read-only CSV download).
- [ ] Verify cross-tenant URL/ID tampering blocked (`403`/`404`).
- [ ] Sign Out triggers `POST /api/dc/v1/auth/logout` and clears session.

### C. Super Admin / Operations Web (`apps/operations-admin`)
- [ ] Admin login **with TOTP MFA**; verify sensitive actions return `403 MFA_REQUIRED` without MFA.
- [ ] Dashboard overview metrics match real staging DB counts.
- [ ] Approve test seller & test rider; assign rider to local delivery job.
- [ ] Verify COD handover batch (confirm self-verification blocked & shortage allocated sequentially).
- [ ] Check ledger invariant (`netDriftMinor === 0n`), CSV formula-injection neutralization, audit logs, hubs tab, and support cases.

---

## 2. Expo Build & EAS Signing Checklist

- [ ] Initialize Git repo (`REPO-001`) so EAS / CI tracks exact commit SHAs.
- [ ] Install/verify Expo CLI & EAS CLI on authorized CI/build runner (not local dev if prohibited).
- [ ] Set `DC_APP_ENV=production` / `staging` and HTTPS `EXPO_PUBLIC_DC_API_URL` (both `app.config.ts` files already fail-fast on `http://10.0.2.2` or placeholder URLs).
- [ ] Generate & vault **separate** Android upload keystores for:
  - Customer Android: `in.qelvora.deliverycaptain.customer`
  - Rider Android: `in.qelvora.deliverycaptain.rider`
- [ ] Run EAS `preview` APK build first for internal QA; promote to `production` AAB (`eas.json` already configured with `buildType: "app-bundle"`).
- [ ] Record APK/AAB SHA-256 checksums, `version` (`1.0.0`), and `versionCode` (`1`).

---

## 3. FCM Push Notification Checklist

- [ ] Create isolated Firebase project(s) for staging vs production (do NOT reuse Bellary Online Firebase project).
- [ ] Register both Android package names (`in.qelvora.deliverycaptain.customer` & `.rider`).
- [ ] Store `google-services.json` outside public Git (inject via CI/EAS secret file).
- [ ] Configure server-side FCM HTTP v1 service account key in server secrets manager only.
- [ ] Keep `DC_NOTIFICATION_ADAPTER=mock` until owner approves live push testing with controlled test devices.

---

## 4. Android Physical-Device Test Plan (Minimum 2 Android Devices)

### Customer Android
- [ ] Fresh install, login, Keystore token persistence across app restart & logout wipe.
- [ ] Confirm `ACCESS_BACKGROUND_LOCATION` is **never** requested.
- [ ] Notification permission grant & deny handling (3 channels visible).
- [ ] Offline banner / retry when airplane mode toggled during browse or order history.
- [ ] End-to-end multi-seller checkout & unified tracking against staging HTTPS API.

### Rider Android
- [ ] Fresh install, login, Keystore token isolation from Customer app on same device.
- [ ] Toggle duty status `ONLINE`/`OFFLINE`; foreground location permission & camera permission for POD.
- [ ] Accept assigned job → Pickup (confirm OTP) → Arrived → Verify OTP → Photo POD.
- [ ] Record full combined COD cash collection → Submit handover batch.
- [ ] Toggle airplane mode mid-update → verify offline mutation queue preserves action & replays idempotently on reconnect.
- [ ] Verify battery behavior during 30-min active shift test.
