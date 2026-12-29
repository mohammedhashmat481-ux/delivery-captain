# Mobile Architecture — Android Delivery Partner Application

> **App Path:** `apps/rider-android/`  
> **Target Platform:** Android-first (Android 10 / API 29 through Android 15+ / API 35+)  
> **Core Stack:** React Native (New Architecture + Hermes) + TypeScript + Native Android Kotlin Modules

---

## 1. Architectural Strategy & Key Decisions

### 1.1 React Native Setup: Bare React Native or Expo CNG (Prebuild) — Never Expo Go
A delivery partner app requires deep native Android integrations that cannot run reliably inside pure JavaScript timers or Expo Go:
- A native Android **Foreground Service** (`foregroundServiceType="location"`) for uninterrupted background GPS updates.
- High-priority **FCM data-message wakeups** that trigger a loud, persistent ringtone and full-screen/high-priority heads-up alert for incoming delivery offers even when the phone is locked or in Doze mode.
- Hardware-aware **FusedLocationProviderClient** configuration and OEM battery optimization guidance.

**Recommendation:** Use **React Native CLI (Bare workflow)** or **Expo Prebuild / Continuous Native Generation (CNG)** with custom Kotlin native modules (TurboModules). Enable **React Native New Architecture (Fabric + TurboModules)** and **Hermes JS engine** from Phase 1 for faster cold starts and lower memory usage on budget 3–4 GB RAM Android devices.

### 1.2 Target Hardware & Network Reality
Riders operate outdoors in bright sunlight, on moving two-wheelers, inside concrete basements/elevators with dropped 4G connections, and often on budget OEM Android phones (Xiaomi/Redmi, Realme, Oppo, Vivo, Samsung A-series). The mobile architecture is explicitly engineered for:
- **Aggressive OEM background killing** (MIUI, ColorOS, FunTouchOS).
- **Intermittent connectivity** (offline mutation queue + idempotent retries).
- **One-handed, high-contrast UX** (large touch targets, swipe-to-confirm on irreversible actions like Pickup and Delivery Complete).
- **8–10 hour shift battery endurance** (adaptive GPS sampling).

---

## 2. Internal Application Architecture

```mermaid
flowchart TB
    subgraph UI["Presentation Layer (React Native + TypeScript)"]
        Screens["Feature Screens\n(Auth, KYC, Home/Map, Offer Modal, Active Delivery, Earnings, Support)"]
        Components["Shared UI Kit\n(SwipeConfirm, StatusBanner, OfflineIndicator, MapOverlay)"]
    end

    subgraph State["State & Domain Layer"]
        RQ["TanStack Query\n(Server Cache: Profile, Earnings, Payouts, History)"]
        Zustand["Zustand Stores\n(Session, Duty Status, Active Offer, Active Delivery, Network)"]
        SM["Client Delivery Mirror\n(Read-only projection of server state machine)"]
    end

    subgraph Sync["Connectivity & Persistence Layer"]
        API["Typed HTTP Client (Axios/Fetch + Zod)\n(Auto Token Refresh + Idempotency-Key)"]
        WS["Socket.IO Client Manager\n(Reconnect + Bootstrap Resync + Deduplication)"]
        OfflineQ["Offline Action & GPS Queue\n(SQLite / op-sqlite durable store)"]
        MMKV["Encrypted MMKV + Android Keystore\n(Tokens, Session Metadata, Feature Flags)"]
    end

    subgraph Native["Native Android Kotlin Bridge (TurboModules)"]
        LocFGS["LocationForegroundService\n(FusedLocationProvider + Adaptive Intervals)"]
        FCMNat["FCM Messaging Service\n(High-Priority Offer Ring + Notification Channels)"]
        OEM["Device Health Helper\n(GPS State, Mock Location Check, Battery Settings Intent)"]
    end

    Screens --> Components
    Screens --> RQ
    Screens --> Zustand
    Zustand --> SM
    RQ --> API
    Zustand --> WS
    Zustand --> OfflineQ
    API --> MMKV
    OfflineQ --> API
    LocFGS --> OfflineQ
    LocFGS --> WS
    FCMNat --> Zustand
    OEM --> Screens
```

---

## 3. Proposed Directory Structure (`apps/rider-android/`)

```text
apps/rider-android/
├── android/                           # Native Android Gradle project + Kotlin modules
│   └── app/src/main/java/.../
│       ├── location/                  # LocationForegroundService, FusedLocation controller
│       ├── notifications/             # Custom FCM service, offer ringtone player, channels
│       └── device/                    # Battery optimization & GPS diagnostics module
├── src/
│   ├── app/                           # App entry, providers, navigation root, bootstrapper
│   ├── core/
│   │   ├── api/                       # HTTP client, interceptors, token refresh lock
│   │   ├── realtime/                  # Socket.IO lifecycle, reconnect sync, event dedup
│   │   ├── storage/                   # Android Keystore secure storage, MMKV, SQLite offline queue
│   │   ├── permissions/               # Prominent disclosures & Android permission state machine
│   │   └── telemetry/                 # Sentry crash reporting, structured client diagnostics
│   ├── features/
│   │   ├── auth/                      # Phone entry, OTP verification, session lock
│   │   ├── onboarding/                # Personal info, vehicle details, KYC upload, bank details
│   │   ├── duty/                      # Online/offline toggle, shift dashboard, zone map
│   │   ├── offers/                    # Incoming offer full-screen modal, countdown, accept/reject
│   │   ├── delivery/                  # Active delivery steps, pickup/drop map, OTP & POD capture
│   │   ├── earnings/                  # Daily/weekly ledger, incentive progress, payout history
│   │   ├── notifications/             # Notification inbox & channel preferences
│   │   └── support/                   # SOS/live-order issue flow & support tickets
│   ├── native/                        # TypeScript wrappers for Kotlin TurboModules
│   └── shared/                        # High-contrast UI components, swipe buttons, formatters
└── __tests__/                         # Jest unit & component tests
```

---

## 4. Native Android Background GPS Architecture

JavaScript background intervals are unreliable on Android 10–15. All duty-time location tracking is owned by a native Kotlin `LocationForegroundService`.

### 4.1 Lifecycle Rules
1. **Started ONLY when** `rider.dutyStatus === 'ONLINE'` OR `activeDelivery !== null`.
2. **Immediately stopped when** rider goes `OFFLINE` (and has no active delivery) or logs out.
3. Displays an **uncancellable foreground notification** on a low-importance silent channel (`duty_tracking_channel`): *"You are Online — Sharing live location for deliveries"*, with a quick action to open the app.
4. Declares `android:foregroundServiceType="location"` in `AndroidManifest.xml` (mandatory on Android 14+ / API 34+).

### 4.2 Adaptive Battery-Aware Sampling Profile

| Rider State | Update Interval | Fastest Interval | Min Displacement | Priority (`FusedLocationProvider`) |
| :--- | :--- | :--- | :--- | :--- |
| `OFFLINE` | Disabled | Disabled | N/A | Service Stopped |
| `ONLINE_IDLE` (Stationary) | 30–45 sec | 15 sec | 30 meters | `PRIORITY_BALANCED_POWER_ACCURACY` |
| `ONLINE_IDLE` (Moving) | 15–20 sec | 10 sec | 25 meters | `PRIORITY_BALANCED_POWER_ACCURACY` |
| `ACTIVE_DELIVERY` (En Route) | 5–8 sec | 4 sec | 15 meters | `PRIORITY_HIGH_ACCURACY` |
| `NEAR_GEOFENCE` (< 200m to pickup/drop) | 3–5 sec | 2 sec | 5 meters | `PRIORITY_HIGH_ACCURACY` |

### 4.3 Location Sanity & Offline Buffering
- Native module discards points with poor accuracy (e.g., `accuracy > 100m` unless no better fix is available) and attaches `isMock` (`Location.isFromMockProvider()` / `isMock()` on API 31+), `batteryPct`, `speed`, `bearing`, and monotonic/UTC timestamps.
- If WebSocket is connected, coordinates flush immediately in lightweight batches; if offline, they persist to the local SQLite `location_buffer` table (capped at e.g. last 2,000 points FIFO) and upload via `POST /v1/location/batch` once connectivity returns.

---

## 5. Incoming Order Offer & Notification Pipeline

Missing an order offer because the phone is locked or in Doze mode directly hurts dispatch acceptance rates.

### 5.1 Android Notification Channels

| Channel ID | Importance | Sound / Vibration | Usage |
| :--- | :--- | :--- | :--- |
| `order_offers_urgent` | `IMPORTANCE_HIGH` | Custom repeating offer alert sound + strong vibration pattern | Incoming delivery offer (30–45s TTL) |
| `active_order_updates` | `IMPORTANCE_HIGH` | Standard chime | Order cancelled, reassigned, or urgent ops message |
| `duty_tracking_silent` | `IMPORTANCE_LOW` | Silent, no vibration | Persistent Foreground Service notification while online |
| `account_and_payouts` | `IMPORTANCE_DEFAULT` | Default sound | KYC approval/rejection, incentive earned, payout completed |

### 5.2 Offer Delivery Flow
1. Backend sends **both** a Socket.IO `offer.created` event and a **high-priority FCM data-only message** (`priority: "high"`, `ttl: "40s"`).
2. If the app is in foreground, Socket.IO triggers the Offer Modal immediately; the duplicate FCM payload with the same `offerId` is ignored.
3. If the app is backgrounded/killed, the native Kotlin `FirebaseMessagingService` wakes up, checks `expiresAt > now`, triggers a high-priority heads-up notification with a custom alert tone, and opens the Offer Modal directly upon tap.
4. Countdown timer always computes remaining time from server-synchronized `serverTimeOffset` (`expiresAt - syncedNow`) rather than raw local device clock (preventing clock-skew failures).

---

## 6. Offline Resilience & Synchronization Design

### 6.1 Server-Authoritative Bootstrap
Whenever the app cold-starts, resumes from background after > 15 seconds, or reconnects its WebSocket, it calls `GET /v1/rider/bootstrap`. This returns the single authoritative snapshot:
- Rider profile, KYC status, and duty status.
- Any active pending offer (if not expired).
- Current active delivery (including current state, allowed next actions, and scoped pickup/drop info).
- Server UTC timestamp for clock-skew correction.

### 6.2 Offline Mutation Queue
Delivery state transitions initiated in low-signal zones (e.g., `ARRIVED_AT_DROP`, `PICKED_UP` where online check isn't strictly required, or POD photo upload):
- Stored durably in SQLite with a **client-generated UUID `Idempotency-Key`**, `capturedAt` timestamp, and `capturedLocation`.
- Replayed sequentially in strict FIFO order on network restoration.
- **Exception — Strict Online Actions:** `ACCEPT_OFFER` (short expiry + contention) and `VERIFY_DELIVERY_OTP` (server-side hash validation) require live server confirmation; if offline, the UI displays clear network-retry guidance without faking success.

---

## 7. Maps, Navigation & Media Capture

### 7.1 Google Maps Strategy
- **In-App Embedded Map:** `react-native-maps` (Google Maps provider) used for:
  - Duty home screen (rider position + operating zone boundary / demand heat indicators in future).
  - Active delivery screen (pickup/drop pin + server-cached polyline route preview).
- **Turn-by-Turn Navigation:** One-tap **"Navigate"** button launches the native **Google Maps app** via Android Intent (`google.navigation:q=lat,lng&mode=d` or `two_wheeler` where supported).
  - *Why:* Avoids expensive per-trip Google Navigation SDK licensing and heavy in-app memory footprint during MVP/growth stages, while keeping navigation isolated behind a `NavigationLauncher` interface if embedded navigation is adopted later.
- **Cost Control:** Geocoding, Directions polylines, and Distance Matrix queries are **proxied and cached through the backend**, never called directly from the mobile app with unrestricted client API keys.

### 7.2 Document & Proof-of-Delivery (POD) Camera Pipeline
1. Capture via dedicated camera view (or gallery for KYC documents if allowed by policy; camera-only for selfie and POD photos to prevent spoofing).
2. Client-side processing: resize (max 1600px long edge), JPEG compress (~75–80% quality, target < 500 KB), strip unnecessary EXIF metadata while retaining explicit GPS/timestamp fields in the API metadata payload.
3. Request short-lived presigned PUT URL from backend → upload directly to private S3/GCS → confirm upload with backend.

---

## 8. Android Permissions & Google Play Compliance UX

Every sensitive permission follows a **just-in-time, transparent flow** compliant with Google Play policies:

1. **Before `ACCESS_FINE_LOCATION`:** Contextual explanation when rider first enters the duty dashboard.
2. **Before `ACCESS_BACKGROUND_LOCATION` (API 29+):** Mandatory full-screen **Prominent Disclosure** modal (explicitly stating *"Delivery Partner collects location data to match you with nearby orders and show live delivery tracking even when the app is closed or not in use — only while you are Online or on an active delivery"*) with explicit *Accept* / *Not Now* buttons BEFORE invoking Android's system settings screen.
3. **`POST_NOTIFICATIONS` (API 33+):** Requested prior to going online so offers and foreground service notifications are guaranteed visible.
4. **`CAMERA`:** Requested only when starting KYC document capture or POD capture.
5. **OEM Battery Optimization Guidance:** Instead of abusing Google Play's restricted `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` permission (which causes Play Store rejections unless strictly justified), provide a guided *"Device Readiness Check"* screen linking users to standard Android battery settings when OEM throttling is detected.

---

## 9. Mobile Performance & Testing Strategy

- **Performance Budgets (Mid-tier Android, 4 GB RAM):**
  - Cold start to interactive home screen: target < 2.5s (to be benchmarked on physical hardware in Phase 1).
  - JS frame drops minimized via Reanimated / Gesture Handler for swipe confirmations and map bottom sheets.
  - Strictly clean up map listeners, WebSocket subscriptions, and location observers on unmount.
- **Observability:** Sentry React Native SDK (native NDK + JS crash capture, scrubbed of PII/tokens/addresses) + Android Vitals (ANR rate, crash-free sessions, excessive wakeups).
- **Testing Layers:**
  - Unit tests (Jest) for state transitions, offline queue ordering, timer skew math, and shared Zod schemas.
  - Component tests (React Native Testing Library) for Offer Modal, SwipeConfirm, and OTP entry.
  - End-to-end tests (Maestro or Detox) on Android emulators & physical devices covering Login → Online → Offer → Pickup → OTP Delivery → Earnings.
