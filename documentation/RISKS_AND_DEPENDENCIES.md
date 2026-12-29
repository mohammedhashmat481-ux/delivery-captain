# Risks, Dependencies & Pre-Phase-1 Decision Register

> **Phase:** Phase 0 — Planning and Architecture  
> **Purpose:** Consolidate verified technical risks, missing operational artifacts, external vendor dependencies, and unresolved business decisions that MUST be addressed before approving Phase 1.

---

## 1. High-Priority Technical & Operational Risks

| Risk ID | Risk Description | Likelihood | Impact | Mitigation Strategy |
| :--- | :--- | :---: | :---: | :--- |
| **RSK-01** | **Live Unverified Payment Flow in Bellary Online (`SEC-01`):** Non-COD orders currently mark `PAID` without payment gateway verification. | High (Verified in code) | **Critical** | Must integrate verified payment gateway (Razorpay/Cashfree) + webhook signature check in Phase 1 before marketing or onboarding third-party sellers. |
| **RSK-02** | **Schema Drift Without Prisma Migrations:** `bellaryonline/backend/prisma/` has no `migrations/` folder (synced via `db push`). Blindly running migrations against live DB risks data loss or drift errors. | High (Verified in code) | **Critical** | Dump live schema structure (read-only) before Phase 1, create a verified `0000_baseline` migration, test strictly on a staging clone of the DB first, and enforce `prisma migrate deploy` in CI/CD. |
| **RSK-03** | **Google Play Rejection on Background Location / Foreground Services:** Strict Play review for `ACCESS_BACKGROUND_LOCATION` and Android 14+ `FOREGROUND_SERVICE_LOCATION`. | Medium | **High** | Build Prominent Disclosure UI, persistent online-only notification, and Play Console review video into Phase 3–4; avoid restricted `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`. |
| **RSK-04** | **Budget Android OEM Background Killing (MIUI/ColorOS/FunTouchOS):** Missed delivery offers and frozen GPS maps during shifts. | High | **High** | Native Kotlin `LocationForegroundService` + high-priority FCM wakeups + in-app Device Readiness Check + server stale-rider detection. |
| **RSK-05** | **Multi-Store Cart Complexity on Existing Storefront:** Existing `CheckoutPage.tsx` and `POST /api/v1/orders` assume a single store per order. Adding multi-restaurant & multi-shop items to one cart creates split pickup/prep/delivery fees. | High | **High** | Define clear cart policy upfront: **single-restaurant cart** for Food (standard Swiggy/Zomato UX) and **per-seller order splitting (`checkoutGroupId`)** for Retail/E-Commerce. |
| **RSK-06** | **Cash-on-Delivery (COD) Cash Leakage & Fraud:** Existing Bellary Online enables COD up to ₹10,000. Riders collecting cash for third-party sellers create settlement risk. | High | **High** | Track COD cash-in-hand in double-entry `RIDER_COD_LIABILITY` ledger account, enforce per-rider `cod_cash_limit_minor` (auto-pausing COD offers until cash deposited/netted against earnings), and require OTP + COD confirmation. |
| **RSK-07** | **Public Local Disk Uploads Breaking Horizontal Scaling & KYC Privacy:** Existing `multer` saves to local `backend/uploads/` and exposes `/uploads/*` publicly. | High (Verified in code) | **High** | Never put KYC or POD files in `backend/uploads/`; provision S3-compatible / GCS private KMS bucket + public CDN bucket in Phase 1/2. |
| **RSK-08** | **Google Maps & SMS/WhatsApp Cost Escalation:** Uncached Directions/Geocoding calls or OTP pumping rapidly burn budget. | Medium | **Medium** | Server-side Maps proxy + geohash caching + native Google Maps app deep-linking for navigation; strict per-IP/per-phone OTP rate limits & spend alerts. |
| **RSK-09** | **Unused Root Next.js Scaffold & Circular `"bellaryonline": "file:.."` Dependency:** Observed in `bellaryonline/package.json`, `frontend/package.json`, and `backend/package.json` — can confuse builds/deployments. | Low | **Medium** | Clean up only during controlled Phase 1 repo hygiene (NOT touched in Phase 0). |

---

## 2. Unresolved Operational & Infrastructure Dependencies (Not Present in Audited Repo)

Because the audited repository (`d:\qelvora.in\bellaryonline`) contains application code only (no DevOps manifests), the following items are **unresolved dependencies** needed before Phase 1 staging/deployment planning:

1. **Live VPS Topology & Access Specs (Read-Only Info Needed):**
   - Current VPS specs (CPU, RAM, disk, OS), PostgreSQL version, whether **PostGIS** is installed/installable, and whether Redis is already installed.
   - Current Nginx site configuration for `bellaryonline.qelvora.in` (how `/api/v1`, `/uploads`, and `frontend/dist` are routed).
   - How `bellaryonline-backend` is currently kept alive (PM2, systemd, or Docker) and how backups are currently run.
2. **Staging Environment Availability:**
   - A dedicated **staging server/environment** (or isolated staging DB + Redis + MinIO) is mandatory so Phase 1–6 changes are NEVER tested against live `bellaryonline.qelvora.in` customer data.
3. **Third-Party Vendor Accounts & Approvals (India-Specific Lead Times):**
   - **Payment Gateway:** Razorpay / Cashfree / PhonePe PG merchant account & KYC approval (for fixing `SEC-01` and enabling refunds).
   - **SMS / DLT Registration (India TRAI Requirement):** DLT entity + header + OTP template approval (required before sending real Indian SMS OTPs for Rider/Customer login and Delivery OTPs — typically takes 3–7 business days).
   - **Firebase Project & Google Play Developer Account:** Required for FCM push notifications, Play App Signing, and Google Play closed-track testing (new Play developer accounts require 14-day closed testing with 12–20 testers before production release).
   - **Google Maps Platform Billing Account:** Restricted API keys (Android SDK key + server-side Directions/Geocoding key with daily quota caps).
   - **Cloud Object Storage (S3 / GCS / Cloudflare R2 / DigitalOcean Spaces):** Private bucket (KYC/POD) + Public/CDN bucket (Store/Menu images).
   - **Payout Provider (Phase 5):** RazorpayX / Cashfree Payouts / bank corporate API for automated IMPS/NEFT/UPI settlements to Riders and Sellers.

---

## 3. Open Business & Product Decisions Required Before Phase 1 Sign-Off

Please confirm your preferences on the following items when approving Phase 0:

1. **Backend Integration Approval:** Confirm **Option C** — keeping existing Bellary Online Express API (`/api/v1/*`) running untouched for storefront compatibility while adding the new NestJS Modular Monolith (`apps/api` at `/api/v2/*` & `/ws/*`) sharing the **single existing PostgreSQL database**.
2. **Super Admin Extension Approach:** Confirm extending the existing Super Admin Panel (`/admin`) incrementally (preserving all 12 existing screens and adding new Partners/Logistics/Finance/Governance sections calling `/api/v2/admin/*`).
3. **Pilot Launch Vertical Order:** Confirm which vertical launches first in Ballari pilot — e.g., **Food + Grocery** alongside existing BellaryNow retail, or **Retail + Grocery** first followed by Restaurants.
4. **Multi-Store Cart Rule:** Confirm **single-store cart** for Food/Quick-Commerce and **automatic per-seller order splitting** for Retail/E-Commerce.
5. **COD Policy for Riders:** Confirm whether COD is enabled for third-party sellers from Day 1 (requiring `RIDER_COD_LIABILITY` floating cash cap + settlement) or prepaid-only for initial pilot.
6. **Seller Onboarding & Tax Compliance:** Confirm whether platform will handle GST **TCS (Tax Collected at Source)** / Section 9(5) restaurant GST rules in India (impacts `FinanceLedgerModule` invoice & payout breakdown in Phase 5).
7. **Mobile & Cloud Choices:**
   - Bare React Native CLI vs Expo CNG (Prebuild) with custom Kotlin modules for `apps/rider-android`.
   - Preferred cloud/storage provider for S3-compatible object storage and managed PostgreSQL/Redis scaling.
