# PHASE 8 — CUSTOMER ANDROID APP REPORT (`apps/customer-android`)

**Project:** DeliveryCaptain  
**Location:** `apps/customer-android` (`@dc/customer-android`)  
**Stack:** React Native 0.76.7, Expo SDK 52.0.37 CNG/Prebuild (`expo-dev-client`), TypeScript 5.7.3, `expo-secure-store`, `expo-notifications`, Vitest 3.0.9  
**Android Package:** `in.qelvora.deliverycaptain.customer` (URI scheme: `deliverycaptain-customer`)  
**Status:** Implemented, Typechecked, Linted & Unit-Tested (Native APK / Emulator Runtime `BLOCKED / NOT VERIFIED` locally)

---

## 1. Strict Separation from Rider Android App

- Dedicated workspace package `@dc/customer-android` completely separate from `@dc/rider-android`.
- Independent Android package ID (`in.qelvora.deliverycaptain.customer` vs `in.qelvora.deliverycaptain.rider`).
- Independent Android Keystore storage keys (`dc_customer_access_token`, `dc_customer_refresh_token`, `dc_customer_device_id`) in `src/storage/secureTokens.ts`.
- **Minimal Permissions:** Requests only `POST_NOTIFICATIONS` and optional coarse foreground location (`ACCESS_COARSE_LOCATION`). **NEVER** requests `ACCESS_BACKGROUND_LOCATION` or rider-only permissions.
- Custom Expo CNG Android plugin (`plugins/withDeliveryCaptainCustomerAndroid.js`) enforces `android:allowBackup="false"` and `android:usesCleartextTraffic="false"`.

---

## 2. Mobile Architecture & Implemented Screens

- **Navigation & Auth Guard (`src/screens/screenRegistry.ts`):** 11 registered customer screens (`HOME`, `BROWSE`, `PRODUCT_DETAIL`, `CART`, `ADDRESSES`, `CHECKOUT`, `ORDERS`, `TRACKING`, `NOTIFICATIONS`, `ACCOUNT`, `AUTH`) with `resolveGuardedRoute` automatically routing unauthenticated users to `AUTH` for protected screens.
- **Customer Screens (`src/screens/CustomerMobileScreens.tsx`, `src/App.tsx`):**
  - DeliveryCaptain light-theme palette (`@dc/ui-tokens` `dcColors`) with accessible touch targets (`minHeight: 48` primary buttons and inputs, `56dp` bottom tab bar).
  - Home, Browse/Search, Product Detail (variants, live availability, fulfilment label), Multi-Seller Cart & Unified Checkout (COD + clearly labeled dev-mock Online payment), Order History, Unified Multi-Delivery Tracking (Mode A/B status-based + Mode D courier AWB/timeline), Notifications & Account/Logout.
- **Centralized API & Offline Handling (`src/api/customerMobileApi.ts`):** Classifies offline/network failures cleanly (`CustomerMobileApiError` with `code: 'NETWORK_OFFLINE'`, `isNetworkError: true`) and surfaces retryable error banners.
- **Provider-Independent Android Push Architecture (`src/notifications/customerChannels.ts`):**
  - 3 dedicated Android notification channels (`customer_order_updates`, `customer_delivery_alerts`, `customer_refunds_account`).
  - Explicit Android 13+ notification permission rationale & `CustomerPushProviderAdapter` interface backed by `MockCustomerPushAdapter` (`MOCK_LOCAL_ADAPTER_ONLY` — Firebase/FCM is not configured and real push delivery is not claimed).

---

## 3. Verification Summary

- `pnpm --filter @dc/customer-android build` & `typecheck`: **PASSED** (0 TypeScript errors).
- `pnpm lint`: **PASSED** (0 errors).
- `apps/customer-android/src/customer-android.spec.ts`: **5 / 5 tests PASSED**.
- **NOT VERIFIED / BLOCKED:** `expo prebuild --platform android`, Gradle APK compilation, real FCM push delivery, and physical/emulator Android runtime testing (no Android SDK/emulator or Firebase project configured in local Phase 8 environment).
