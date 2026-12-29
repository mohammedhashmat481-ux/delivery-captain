# Security Requirements & Existing Vulnerability Audit

> **Phase:** Phase 0 — Read-Only Audit & Security Architecture  
> **Scope:** (1) Verified security findings in existing Bellary Online (`d:\qelvora.in\bellaryonline`); and (2) Target security architecture across Customer Storefront, Super Admin, Seller Panel, Delivery Partner Android App, and External Integrations.

---

## 1. Verified Security Findings in Existing Bellary Online Codebase

No code was modified during this audit. The following findings were verified directly in `d:\qelvora.in\bellaryonline` and **MUST be remediated in Phase 1 before scaling traffic or onboarding sellers/riders**:

| ID | Severity | Verified File & Evidence | Risk & Required Remediation |
| :--- | :---: | :--- | :--- |
| **SEC-01** | **CRITICAL** | `backend/src/modules/orders/orders.routes.ts` (lines 397–405) | **Unverified Online Payment Trust:** Any checkout with `paymentMethod !== 'COD'` immediately sets `status = PAYMENT_CONFIRMED` and `paymentStatus = 'PAID'` without verifying any payment gateway signature. **Fix (Phase 1):** Integrate real payment gateway (`Razorpay`/`Cashfree`) order intent + HMAC webhook signature verification; disable fake "Test Mode" pay buttons in production. |
| **SEC-02** | **HIGH** | `backend/src/lib/auth.ts`, `frontend/src/lib/api.ts` | **Long-Lived Non-Revocable Admin JWT in `localStorage`:** Admin tokens last 7 days (`JWT_EXPIRES_IN="7d"`), have no refresh rotation or server-side revocation, have no MFA, and live in `localStorage` (exposed to any XSS). **Fix (Phase 1):** Short-lived (15m) access tokens + `HttpOnly; Secure; SameSite=Strict` rotating refresh cookies + TOTP MFA for Admin & Finance roles. |
| **SEC-03** | **HIGH** | `backend/src/modules/uploads/uploads.routes.ts`, `backend/src/app.ts` | **Public Local-Disk Uploads:** Uploaded files save to `backend/uploads/` and are publicly readable at `/uploads/*`. **Never** store Rider/Seller KYC documents or POD photos here! **Fix (Phase 2):** Private SSE-KMS Object Storage (S3/GCS) with short-lived presigned PUT/GET URLs. |
| **SEC-04** | **HIGH** | `backend/src/modules/admin/orders.routes.ts` | **Unrestricted Order Status Transitions:** `PATCH /api/v1/admin/orders/:id` allows jumping from any status to any status (e.g., un-cancelling a cancelled order without re-deducting stock, or changing `paymentStatus` freely by `STAFF`). **Fix (Phase 1):** Enforce server-side state machine and restrict `paymentStatus` overrides to `FINANCE_ADMIN`/`SUPER_ADMIN`. |
| **SEC-05** | **MEDIUM** | `backend/src/routes/v1/index.ts`, `backend/src/modules/admin/reports.routes.ts` | **Coarse RBAC (`ADMIN` vs `STAFF`):** Low-privilege `STAFF` accounts can view full company COGS and Net Profit & Loss reports and issue refund amounts. **Fix (Phase 1):** Introduce granular RBAC roles (`CATALOG_STAFF`, `DISPATCHER`, `KYC_REVIEWER`, `FINANCE_ADMIN`, `SUPPORT_AGENT`, `SUPER_ADMIN`). |
| **SEC-06** | **MEDIUM** | `backend/src/app.ts` | **In-Memory Rate Limiter:** `express-rate-limit` default memory store resets on restart and does not coordinate across replicas. **Fix (Phase 1):** Move rate limiting to `Redis-Queue` sliding window + Nginx edge `limit_req_zone`. |
| **SEC-07** | **MEDIUM** | `backend/src/modules/orders/orders.routes.ts` (`/orders/track`), `returns.routes.ts` | **Order Enumeration / Tracking Exposure:** Guest tracking requires only `orderNumber` + 10-digit phone with no dedicated brute-force throttle beyond the 180 req/min general limiter. **Fix (Phase 1):** Add strict per-IP/per-order rate limit on `/orders/track` and `/returns` + add Customer OTP authentication. |
| **SEC-08** | **LOW** | `backend/src/lib/auth.ts` (line 23) | **Hardcoded Dev JWT Secret Fallback:** Falls back to `'dev-only-insecure-secret-replace-in-production'` if `NODE_ENV !== 'production'`. **Fix (Phase 1):** Fail-fast if `JWT_SECRET` is unset in all non-test environments. |

---

## 2. Authentication, Authorization & Multi-Tenant RBAC

### 2.1 Authentication Standards Across All 4 Apps
- **Delivery Partner Android App:** Phone (`+91`) + 6-digit CSPRNG SMS OTP (salted hash in Redis, 5-min TTL, max 5 attempts, strict IP+phone rate limits). Short-lived JWT (15m) + rotating opaque refresh token (SHA-256 hashed in `auth_sessions`) stored exclusively in **Android Keystore encrypted storage** (`android:allowBackup="false"`). Single active device enforced per rider.
- **Seller Web Panel:** Email/Phone + password (Argon2id/bcrypt) or OTP login; `HttpOnly` secure refresh cookie; strict **tenant isolation** (`storeId` / `branchIds` validated on every query so Seller A can NEVER read or mutate Seller B's products, orders, or payouts).
- **Super Admin Panel:** Segregated JWT audience (`aud: super-admin`), mandatory **TOTP MFA**, rotating refresh sessions, and instant revocation via Redis (`revoked:user:{id}`).
- **Customer Storefront:** Upgrade guest checkout with optional/verified Phone OTP login so customers can securely save addresses, view order history, and receive Delivery OTPs.

### 2.2 Granular RBAC Matrix

| Permission Domain | `CUSTOMER` | `RIDER` | `SELLER_OWNER` / `BRANCH_MGR` | `KYC_REVIEWER` | `DISPATCHER` | `FINANCE_ADMIN` | `SUPER_ADMIN` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Browse catalog & place orders | Yes | No | No | No | No | No | No |
| Own rider KYC, duty, active delivery, earnings | No | Yes (Own) | No | No | No | No | No |
| Own store branches, catalog, branch orders | No | No | Yes (Tenant-scoped) | No | No | No | Override |
| View & decide Rider/Seller KYC documents | No | Own upload | Own upload | Yes (Audited) | No | No | Yes (Audited) |
| Live fleet map, manual dispatch, OTP override | No | No | View assigned rider only | No | Yes (City-scoped) | No | Yes (Audited) |
| Rate cards, commissions, payouts, P&L | No | Own earnings | Own statements | No | No | Yes (Maker/Checker) | Yes |
| Audit logs & role administration | No | No | No | No | No | Finance logs | Yes |

---

## 3. Document, Customer PII & Location Privacy Protection

### 3.1 Rider & Seller Document Protection (KYC + POD)
- Dedicated **Private Object Storage Bucket** (S3/GCS) with **Block Public Access**, **SSE-KMS encryption at rest**, TLS-only access, and versioning.
- Single-use presigned `PUT` URLs (TTL ≤ 5 min, constrained MIME types & max size ≤ 5 MB) + server-side magic-byte verification and malware scan hook.
- KYC Reviewers access documents ONLY via **60–120 second presigned `GET` URLs** with `Cache-Control: no-store` and mandatory `AuditLog` entries (`KYC_DOCUMENT_VIEWED`).
- Sensitive IDs (Aadhaar/PAN/GSTIN/bank account numbers) encrypted at column level with **AES-256-GCM** using KMS-managed data keys.

### 3.2 Customer Information Protection (Stage-Gated Disclosure)
- **Pre-Accept Offer:** Rider sees ONLY pickup store area, coarse drop neighborhood label, and distance — **zero customer name, street address, or phone**.
- **Assigned → Arrived at Pickup:** Rider sees pickup branch details; customer drop PII remains hidden.
- **Picked Up → Arrived at Drop:** Rider sees drop address, pin, and controlled contact action (masked/proxy call preferred when provider onboarded).
- **Delivered / Cancelled:** Customer address and phone are **immediately redacted** from rider delivery history APIs.
- **Log Scrubbing:** Pino (backend) and Sentry (mobile/web) redact `authorization`, `otp`, `phone`, `address`, `password`, `pan`, and `bankAccount` fields automatically.

### 3.3 Location Privacy
- Rider GPS is collected **strictly while `ONLINE` or `ON_DELIVERY`** and terminated immediately upon going `OFFLINE`.
- Live coordinates expire automatically in Redis (`TTL 120s`); historical GPS partitions purge/archive after 30–90 days; historical replay access is restricted to authorized Ops roles and audit-logged.

---

## 4. Operational, Financial & Webhook Security

- **Secure Order Assignment & Duplicate Prevention:** Atomic Redis lock (`lock:order:{id}`, `lock:rider:{id}`) + PostgreSQL `SELECT ... FOR UPDATE` + partial unique index on pending offers + mandatory `Idempotency-Key` header on all state mutations.
- **Delivery & RTO OTP Security:** CSPRNG 4–6 digit OTP stored salted-hashed (`otp_hash`, `otp_salt`), constant-time verified, hard limit of **5 failed attempts** before lockout & Ops escalation, coupled with drop-geofence proximity checks and audited Ops override records.
- **Financial Data Integrity:** Immutable double-entry ledger (`SUM(DEBIT) == SUM(CREDIT)`, `amount_minor > 0`), unique transaction idempotency keys, OTP re-authentication + cooling period on Rider/Seller bank account changes, **Maker-Checker approval** on all Rider & Seller payout batches, COD cash-in-hand limit enforcement, and automated daily ledger reconciliation alerts.
- **Webhook Security (WooCommerce & Payment/Payout Gateways):** Raw-body `HMAC-SHA256` signature verification using `crypto.timingSafeEqual`, replay protection via unique `(channel_id, external_delivery_id)` in `webhook_inbox`, timestamp checks, dual-secret zero-downtime rotation, and fail-closed `401` logging.
- **Audit Logging:** Extend existing Bellary Online `AuditLog` table (adding `ipAddress`, `userAgent`, `beforeJson`, `afterJson`) to log every KYC review, document view, manual order assignment, OTP override, commission/rate-card change, payout approval, refund, and role change.

---

## 5. Android Location Permissions & Google Play Policy Compliance

1. **Manifest Permissions:** `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `ACCESS_BACKGROUND_LOCATION` (API 29+), `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_LOCATION` (API 34+), `POST_NOTIFICATIONS` (API 33+), `CAMERA`.
2. **Mandatory In-App Prominent Disclosure:** Before triggering Android's background location prompt, show a full-screen disclosure stating what data is collected (precise location), why (order dispatch matching & live delivery tracking), and when (even when closed/not in use, strictly while Online or on an active delivery), requiring explicit *Agree & Continue* vs *Not Now*.
3. **Foreground Notification Compliance:** Persistent visible notification whenever `LocationForegroundService` runs; service stops immediately when `OFFLINE`.
4. **Google Play Console Declarations:** Submit the **Location Permissions Declaration Form**, **Foreground Service Declaration**, accurate **Data Safety** form (location, KYC personal/financial info, photos), account deletion flow, and a screen-recorded review video demonstrating Prominent Disclosure + online/offline lifecycle.
5. **Battery Optimization Compliance:** Do **NOT** declare restricted `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` unless strictly justified; guide riders to standard OEM battery settings via a Device Readiness screen.
6. **App Hardening:** Play App Signing, R8 obfuscation, Network Security Config (no cleartext HTTP in release builds), `allowBackup="false"`, and Phase 6 Play Integrity API evaluation for auth/payout endpoints.
