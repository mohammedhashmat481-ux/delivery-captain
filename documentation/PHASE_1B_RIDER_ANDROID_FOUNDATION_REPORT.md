# Phase 1B — Rider Android (Expo CNG) Foundation Report

> **App Path:** `apps/rider-android/` (`@dc/rider-android`)  
> **Stack:** React Native `0.76.7` + **Expo CNG (`expo@52.0.37`, `expo-dev-client@5.0.14`, `newArchEnabled: true`)** + TypeScript `5.7.3`  
> **Verification Status:**
> - TypeScript check (`tsc --noEmit`): **PASS**
> - Expo CNG Config Resolution (`expo config --type public --json`): **PASS** (`sdkVersion: 52.0.0`)
> - Unit Tests (`vitest run`): **PASS** (2/2 tests)
> - Native Gradle `.apk`/`.aab` Compilation & Emulator Run: **`NOT VERIFIED` / `DEFERRED TO PHASE 3`** (Android SDK directory detected at `%LOCALAPPDATA%\Android\Sdk`, `ANDROID_HOME` not configured on PATH, and no emulator/native build executed in Phase 1B foundation — strictly honest reporting without claiming native APK compilation succeeded).

---

## 1. Implemented Foundations

- **Expo CNG & Development Build Config (`app.config.ts`, `eas.json`):** Configured for **Expo Development Builds** (`developmentClient: true`) — explicitly NOT Expo Go. Package ID: `in.qelvora.deliverycaptain.rider`, light theme, New Architecture enabled.
- **Custom Android Hardening Config Plugin (`plugins/withDeliveryCaptainAndroid.js`):** Injects `android:allowBackup="false"` and `android:usesCleartextTraffic="false"` into `AndroidManifest.xml` during `expo prebuild`.
- **Secure Token Storage (`src/storage/secureTokens.ts`):** Wraps `expo-secure-store` (Android Keystore / EncryptedSharedPreferences) for access token, refresh token, and device ID — zero plaintext `AsyncStorage`.
- **Offline Queue Foundation (`src/storage/offlineQueue.ts`):** Deterministic FIFO idempotent queue (`OfflineMutationQueue`, capacity-bounded) preparing for `expo-sqlite` persistence in Phase 3. Explicitly excludes contended/security actions (`Accept Offer`, `Verify Delivery OTP`, `COD Collection`) from fake offline success.
- **Notification Channels & Play Compliance (`src/notifications/channels.ts`):** Defines all 4 Android channels (`order_offers_urgent`, `active_order_updates`, `duty_tracking_silent`, `account_and_payouts`) and the Google Play Prominent Disclosure text.
- **Background Location Safety:** `ACCESS_BACKGROUND_LOCATION` and `FOREGROUND_SERVICE_LOCATION` are **deliberately NOT declared or requested in Phase 1B** (no live tracking feature yet). The Rider Home shell includes a non-intrusive *Prominent Disclosure Preview* demonstrating the Phase 3 user-facing consent copy. No Google Play approval is claimed.
- **DeliveryCaptain UI Shell (`src/App.tsx`):** Consumes `@dc/ui-tokens` (`#173B57` Deep Navy header, `#FF7043` Coral primary button, `#F5F7FA` canvas, `54dp` primary & `48dp` secondary touch targets) with clear `PHASE 1B DEV SHELL` banner.
