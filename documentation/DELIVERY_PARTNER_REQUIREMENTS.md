# Delivery Partner Application Requirements

> **Component:** New Android Application (`apps/rider-android/`)  
> **Proposed Stack:** React Native (New Architecture + Hermes) + TypeScript + Native Android Kotlin Modules (Android-first: Android 10 / API 29 through Android 15+ / API 35+)  
> **Ecosystem Role:** Connects Bellary Online customers, restaurants/sellers, and Super Admin dispatch into real-time hyperlocal & retail fulfilment.

---

## 1. Rider Personas & Operational Context

Bellary Online riders will deliver across diverse verticals:
- **Food Delivery:** Hot/perishable orders from restaurants; short prep windows (10–25 min), tight delivery SLAs, strict thermal-bag handling.
- **Grocery & Quick-Commerce:** Heavy multi-bag orders from supermarkets/kiranas/dark stores; bag count verification, fragile/cold items.
- **General Retail & E-Commerce:** Multi-item parcels from local shops and future external e-commerce channels (WooCommerce); barcode/package verification, Proof-of-Delivery (POD) photos, and Return-to-Store (RTO) handling.

The Android app must operate reliably on budget 3–4 GB RAM Android devices (Xiaomi, Realme, Oppo, Vivo, Samsung) over fluctuating 4G/3G connections and survive 8–10 hour delivery shifts.

---

## 2. Functional Requirements

### 2.1 Registration, OTP Login & Profile (`DP-AUTH`)
- **DP-AUTH-01:** Riders register and log in with a 10-digit Indian mobile number (`+91`) verified via SMS OTP (6-digit CSPRNG, 5-min expiry, strict resend/attempt rate limits).
- **DP-AUTH-02:** Single active duty session per rider account (logging in on a second device revokes the first device's session via refresh token revocation + WebSocket `session.revoked`).
- **DP-AUTH-03:** Profile management showing rider name, verified phone, operating city/home service area, preferred app language (`English`, `Kannada`, `Hindi` — aligned with Bellary Online storefront languages), vehicle summary, and rating/metrics.

### 2.2 KYC Verification, Vehicle & Bank Onboarding (`DP-KYC`)
- **DP-KYC-01:** Multi-step onboarding flow: Personal Details → Operating City/Zone → Vehicle Details (Bicycle, Two-Wheeler, Three-Wheeler, Cargo Van; registration number; max weight capacity) → Identity & Vehicle Document Uploads → Bank/UPI Payout Details.
- **DP-KYC-02:** Required documents (configurable by vehicle type & region): Government ID (Aadhaar/PAN), Driving License (mandatory for motorized vehicles), Vehicle RC & Insurance, Live Selfie (camera-only), and Bank Proof (cancelled cheque/passbook).
- **DP-KYC-03:** Documents are compressed client-side, stripped of unnecessary EXIF metadata, and uploaded directly via short-lived presigned URLs to **private encrypted object storage** (never stored in Bellary Online's public `/uploads` directory).
- **DP-KYC-04:** Explicit KYC state machine: `DRAFT` → `SUBMITTED` → `UNDER_REVIEW` → `ACTION_REQUIRED` (per-document rejection reasons so rider only re-uploads failed items) / `APPROVED` / `REJECTED` / `SUSPENDED`.
- **DP-KYC-05:** Unapproved or document-expired riders are strictly blocked server-side from going `ONLINE`.

### 2.3 Duty Status & Live GPS Tracking (`DP-DUTY`)
- **DP-DUTY-01:** Approved riders toggle between `OFFLINE` and `ONLINE`. Going online checks required Android permissions, GPS readiness, and active service area.
- **DP-DUTY-02:** While `ONLINE` or `ON_DELIVERY`, a **native Kotlin Android Foreground Service** (`foregroundServiceType="location"`) runs with a persistent visible notification and adaptive battery-aware `FusedLocationProviderClient` intervals (e.g., 15–30s idle, 5–8s active delivery, 3–5s near geofence).
- **DP-DUTY-03:** Going `OFFLINE` (blocked while on an active delivery) immediately terminates the Foreground Service and stops all location collection.
- **DP-DUTY-04:** Offline GPS coordinates are buffered durably in local SQLite and uploaded in batches once connectivity returns. Mock-location provider flags are reported to backend fraud detection.

### 2.4 Delivery Offers & Order Assignment (`DP-OFFER`)
- **DP-OFFER-01:** Incoming offers trigger both a foreground WebSocket modal and a **high-priority FCM data wakeup** with a custom ringing notification channel (`order_offers_urgent`) to break through lock screens and Doze mode.
- **DP-OFFER-02:** Offer card displays: vertical badge (`FOOD`/`GROCERY`/`RETAIL`/`ECOMMERCE`), store/restaurant name & pickup area, pickup distance, coarse drop area & total distance, estimated rider payout, COD collection indicator (if applicable), and server-synced countdown timer (30–45s).
- **DP-OFFER-03:** Customer street address and phone number are **hidden** until the rider accepts and reaches the appropriate delivery stage.
- **DP-OFFER-04:** Rider taps **Accept** (atomic server claim with `Idempotency-Key`) or **Reject** (with optional reason code).

### 2.5 Pickup, Navigation, OTP Delivery, Failed Delivery & RTO (`DP-EXEC`)
- **DP-EXEC-01:** Server-enforced active delivery stepper:
  `ASSIGNED` → `EN_ROUTE_TO_PICKUP` → `ARRIVED_AT_PICKUP` → `PICKED_UP` → `EN_ROUTE_TO_DROP` → `ARRIVED_AT_DROP` → `DELIVERED`.
- **DP-EXEC-02:** Embedded Google Maps route preview + one-tap deep-link handoff to Google Maps turn-by-turn navigation (for both pickup and drop legs).
- **DP-EXEC-03:** **Pickup Verification:** Shows Seller preparation status (`PREPARING` vs `READY_FOR_PICKUP` synced live from Seller Panel), item/bag summary, and requires geofenced arrival + pickup code/merchant handover confirmation (plus optional package photo for retail/e-commerce).
- **DP-EXEC-04:** **Customer Delivery Verification:** Reveals full drop address and controlled call action after pickup. Completion requires geofenced drop arrival + **server-verified Delivery OTP** (provided to customer via Bellary Online order tracking/SMS/WhatsApp; max 5 attempts) + optional/mandatory Proof-of-Delivery (POD) photo by vertical policy.
- **DP-EXEC-05:** **COD Collection Recording (When Order is COD):** Explicitly prompts rider to confirm exact cash/UPI-on-delivery amount collected before completing delivery, recording the cash liability in the rider's COD ledger account.
- **DP-EXEC-06:** **Failed Delivery & Return-to-Store (RTO) Workflow:** If the customer is unreachable, refuses delivery, or address is invalid, rider initiates `Report Failed Delivery` with mandatory reason code, call-attempt log/proof photo, and Ops/Policy confirmation → transitions to `FAILED_DELIVERY` → `RETURN_TO_ORIGIN` → rider navigates back to store/hub → store confirms receipt via **RTO Handover OTP/Confirmation** → `RTO_COMPLETED`.

### 2.6 Earnings, Incentives, Payouts, Notifications & Support (`DP-FIN`, `DP-SUP`)
- **DP-FIN-01:** Real-time earnings dashboard showing Today, This Week, and Per-Delivery breakdowns (base pay, distance pay, wait pay, surge, tips, incentives, COD cash-in-hand balance, and net withdrawable payout balance).
- **DP-FIN-02:** Active incentive campaign tracker (e.g., peak lunch/dinner order streaks, daily target milestones).
- **DP-FIN-03:** Payout history showing settlement batches, statuses (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`, `REVERSED`), bank/UPI destination (masked), and UTR/provider reference numbers.
- **DP-SUP-01:** Notification center for offers, cancellations, KYC updates, payout settlements, and Ops alerts.
- **DP-SUP-02:** In-app Support & Complaints center: one-tap **Live Order Help / SOS** during active delivery (merchant delay, customer unreachable, spill/damage, accident/emergency) plus general support tickets (payout dispute, app issue) with photo upload and message thread.

---

## 3. Mobile Architecture Highlights (`apps/rider-android/`)

```mermaid
flowchart TB
    UI["React Native UI (Fabric + Hermes)\nAuth | Onboarding/KYC | Duty Map | Offer Modal | Active Delivery | Earnings | Support"]
    State["TanStack Query (Server Cache) + Zustand (Active Session/Offer/Delivery)"]
    Sync["Typed API Client (/api/v2) + Socket.IO Client (/ws/rider) + SQLite Offline Queue + Keystore MMKV"]
    Native["Native Kotlin TurboModules\n1. LocationForegroundService (API 29-35+)\n2. High-Priority FCM Offer Ringtone & Channels\n3. Device Health / GPS / Mock-Location Diagnostics"]

    UI --> State --> Sync --> Native
```

- **Server-Authoritative Resync:** Cold start, app resume, and WebSocket reconnect always invoke `GET /api/v2/rider/bootstrap` so the UI never gets stuck in stale delivery state.
- **Offline Mutation Queue:** Non-contended steps (GPS breadcrumbs, POD photo retries) persist in SQLite with client UUID `Idempotency-Key`s and replay FIFO upon reconnect. Contended/security-critical steps (`Accept Offer`, `Verify Delivery OTP`) require live server confirmation.
- **Google Play Location Policy UX:** Mandatory full-screen **Prominent Disclosure** modal before requesting `ACCESS_BACKGROUND_LOCATION`, plus guided OEM battery-saver setup (without violating Play's `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` restriction).
