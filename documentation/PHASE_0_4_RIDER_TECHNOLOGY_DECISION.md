# Phase 0.4 — DeliveryCaptain Rider Android Technology Decision

> **Locked Technology Stack:** **`CONFIRMED`** — **React Native + Expo CNG (Continuous Native Generation / Prebuild) + TypeScript, Android-First**  
> **App Location:** `apps/rider-android/` (Zero code implemented in Phase 0.4)  
> **Critical Rule:** **NEVER use Expo Go** for DeliveryCaptain Rider builds — always use **Expo Development Builds (`expo-dev-client`)** generated via **Expo CNG (`npx expo prebuild`)** so full native Android Kotlin capabilities, Foreground Services, and custom FCM notification channels work identically in dev, staging, and production.

---

## 1. Why React Native + Expo CNG (Android-First) Was Locked

| Benefit | Engineering Rationale |
| :--- | :--- |
| **Full Native Android Control Without Upgrade Pain** | Expo CNG (`app.config.ts` + Expo Config Plugins + Expo Modules API in Kotlin) generates clean, reproducible `android/` native projects on demand while giving 100% access to Android `ForegroundService`, `FusedLocationProviderClient`, `FirebaseMessagingService`, and Gradle signing. |
| **Shared TypeScript Monorepo** | Shares `packages/shared-types`, `packages/validation` (Zod), and `packages/ui-tokens` (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`) seamlessly with `apps/api`, `apps/seller-web`, and `apps/operations-admin`. |
| **Performance on Budget Android Devices** | Ships with **React Native New Architecture (Fabric + TurboModules)** and **Hermes JS Engine** for fast startup and low RAM usage on 3–4 GB RAM Android 10–15 devices. |
| **Clean Future iOS Expansion** | Keeps 85–90% of TypeScript UI, state, offline sync, and API logic portable to iOS later without rewriting the app. |

---

## 2. Expo CNG Development & Build Workflow

1. **Configuration-Driven Native Generation:** Native Android manifest declarations, permissions, notification channels, Google Maps API key injection (from build-time env/secrets, never committed), and `allowBackup="false"` live in typed **Expo Config Plugins** (`plugins/` inside `apps/rider-android`).
2. **Local Development:** Developers run `npx expo prebuild --platform android` and build a local **Development Client** (`npx expo run:android` via local Android SDK/Gradle) on physical Android devices and emulators — testing real background location, camera, and FCM behavior from Day 1.
3. **Staging & Production Release Builds:** Build signed Android App Bundles (`.aab`) and test APKs via either **local/CI Gradle builds** or **EAS Build** (with Play App Signing + R8 obfuscation enabled; keystores stored strictly outside Git in encrypted CI secrets).
4. **OTA Updates Policy:** If `expo-updates` is ever added later, limit OTA strictly to non-breaking JS UI fixes — never bypass Google Play review for permission or native service changes.

---

## 3. Native Module & Capability Architecture

| Capability | Recommended Library / Native Module Approach | Critical Production Details |
| :--- | :--- | :--- |
| **Background Location & Foreground Service** | Custom **Expo Module (Kotlin)** wrapping Android `LocationForegroundService` (`android:foregroundServiceType="location"`) + `FusedLocationProviderClient` *(or vetted native background-location library validated on Android 14/15 — custom Kotlin Expo Module preferred for full control over adaptive intervals, SQLite buffering, and `isMock` reporting)* | Runs **ONLY while `ONLINE` or on an active job**; shows persistent visible notification on silent channel `duty_tracking_silent`; stops immediately on `OFFLINE`; adaptive sampling (15–30s idle, 5–8s active, 3–5s near geofence). |
| **Location Permissions & Prominent Disclosure** | `expo-location` permission checks + custom full-screen **Prominent Disclosure Modal** | Strictly follows Google Play two-step consent: (1) Foreground location first → (2) Full-screen Prominent Disclosure explaining *what/why/when* with explicit *Agree* / *Not Now* → (3) System `ACCESS_BACKGROUND_LOCATION` settings flow. |
| **Push Notifications (FCM Offers)** | `@react-native-firebase/messaging` + `@notifee/react-native` (via Expo Config Plugins) | Separate Android Notification Channels: `order_offers_urgent` (`IMPORTANCE_HIGH`, custom ringing offer tone + strong vibration to wake Doze/locked devices), `active_order_updates`, `duty_tracking_silent`, `payouts_and_kyc`. Event ID deduplication against Socket.IO `/ws/rider`. |
| **Offline Delivery & COD Workflow** | `expo-sqlite` (WAL mode) + `@tanstack/react-query` + `zustand` | Durable local SQLite queues for GPS breadcrumbs (`location_buffer`) and offline-safe mutations with client UUID `Idempotency-Key`s. Contended/security actions (`Accept Offer`, `Verify Delivery OTP`, `Submit COD Collection`) require live server confirmation with clear offline retry guidance; reconnect always triggers `GET /api/dc/v1/rider/bootstrap`. |
| **Secure Token Storage** | `expo-secure-store` (backed by **Android Keystore / EncryptedSharedPreferences**) | Stores rotating refresh token & device binding ID; `android:allowBackup="false"` enforced via Config Plugin so ADB backup cannot extract tokens or local SQLite queues. |
| **Camera, KYC, POD & QR/Barcode Scanning** | `react-native-vision-camera` (or `expo-camera` + `expo-image-manipulator`) | Camera-only capture for Rider Selfie, Proof-of-Delivery (POD), Return QC photos, and COD cash deposit receipts; client-side resize/JPEG compression (< 500 KB) + EXIF stripping → direct presigned PUT upload to private S3/MinIO; fast QR/barcode scanning for Mode C/D parcel & manifest codes. |
| **Maps & Turn-by-Turn Navigation** | `react-native-maps` (Google Maps provider) + Android Intent (`google.navigation:q=lat,lng`) | Embedded map for duty & route preview; one-tap deep-link handoff to native Google Maps app for turn-by-turn navigation (avoids heavy per-trip Navigation SDK licensing early on). |

---

## 4. Google Play Background Location & Store Policy Compliance

- **Manifest Declarations (via Expo Config Plugin):** `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `ACCESS_BACKGROUND_LOCATION` (API 29+), `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` (API 34+), `POST_NOTIFICATIONS` (API 33+), `CAMERA`.
- **No Restricted Battery-Exemption Abuse:** Do **NOT** request `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` unless formally exempt; provide a calm *Device Readiness Check* linking riders to standard OEM battery settings (Xiaomi/Oppo/Vivo/Realme/Samsung).
- **Play Console Review Readiness:** Prepare Prominent Disclosure screen recording, Foreground Service declaration, accurate **Data Safety** disclosure (location, KYC personal/financial info, photos, device ID), account deletion path, and 14-day closed testing track (mandatory for new Play Developer accounts).

---

## 5. Future iOS Expansion Path

Because the app uses **Expo CNG + TypeScript + Expo Modules API**, future iOS expansion (deferred post-Android pilot) requires:
- Implementing the iOS Swift counterpart of the background location Expo Module (`CLLocationManager` with `allowsBackgroundLocationUpdates = true` and `NSLocationAlwaysAndWhenInUseUsageDescription`).
- Configuring APNs with `@react-native-firebase/messaging` and iOS Keychain (handled automatically by `expo-secure-store`).
- Reusing 100% of API clients, Zod schemas, `packages/ui-tokens`, Zustand/TanStack Query state, and UI screens.
