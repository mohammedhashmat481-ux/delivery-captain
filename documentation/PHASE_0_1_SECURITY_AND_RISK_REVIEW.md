# Phase 0.1 — Security & Risk Review

> **Review Type:** Read-Only Security Audit & Risk Assessment  
> **Inspected Sources:** `RISKS_AND_DEPENDENCIES.md`, `SECURITY_REQUIREMENTS.md`, `SYSTEM_ARCHITECTURE.md`, `DATABASE_DESIGN.md`, and verified Bellary Online source code (`d:\qelvora.in\bellaryonline`)  
> **Important Note on Existing Payment Flow:** The existing Bellary Online payment verification issue is treated explicitly as a **separate production security concern** requiring your dedicated approval and testing — it was **NOT** silently modified and will NOT be touched without explicit authorization.

---

## 1. Verified Facts vs Assumptions

### Verified Facts (Confirmed Directly in Source Code)
- **Unverified Online Payment Acceptance (`orders.routes.ts`):** Selecting `UPI`, `CARD`, `NETBANKING`, or `WALLET` on Bellary Online checkout immediately writes `status: PAYMENT_CONFIRMED` and `paymentStatus: 'PAID'` without invoking or verifying any payment gateway (`ManualCodAndTestGateway` is unused; `CheckoutPage.tsx` still displays Test Mode controls).
- **Unrestricted Admin `paymentStatus` & `status` Mutation (`admin/orders.routes.ts`):** Any `STAFF` or `ADMIN` account can arbitrarily overwrite `Order.paymentStatus` (`PAID`/`REFUNDED`/`FAILED`) and jump `Order.status` across any states without state-machine validation.
- **Admin Token & Role Posture (`auth.ts`, `api.ts`, `reports.routes.ts`):** Admin JWTs have a 7-day expiry, no refresh rotation, no revocation, no MFA, are stored in browser `localStorage`, and `STAFF` users have access to full company COGS & Net P&L reports.
- **Public Local Disk Uploads (`uploads.routes.ts`, `app.ts`):** Uploaded files are written to local `backend/uploads/` and served publicly at `/uploads/*` with no access control.
- **In-Memory Rate Limiter (`app.ts`):** `express-rate-limit` uses default process RAM (no Redis sharing; resets on restart).
- **No Prisma Migrations Folder:** `backend/prisma/` has no versioned migrations (`db push` risk).

### Assumptions Requiring Live Verification
- **A-SEC-01:** TLS termination (HTTPS) and firewall rules are properly configured on the live VPS *(unverified — VPS/Nginx configs are outside the repository)*.
- **A-SEC-02:** Automated PostgreSQL backups and off-host snapshot storage status on the live VPS are **unknown** and must be verified before any schema work.

---

## 2. Comprehensive Risk & Security Classification Matrix

Every audited and architectural security concern is classified by severity (**Critical / High / Medium / Low**) with concrete, practical mitigations.

### CRITICAL Risks (Must Resolve Before Production Rollout of New Ecosystem)

| ID | Category | Issue & Evidence | Status | Practical Mitigation |
| :--- | :--- | :--- | :--- | :--- |
| **CRIT-01** | **Payment Verification (Separate Existing Prod Concern)** | Bellary Online `POST /api/v1/orders` marks non-COD orders `PAID` without payment gateway verification. | **Verified** | **Separate Track (Requires Dedicated User Approval):** Integrate Razorpay/Cashfree server-side order intent creation + raw-body HMAC-SHA256 webhook verification (`payment_transactions` table with unique `gateway_payment_id` and `webhook_event_id`) + remove Test Mode checkout buttons before live paid traffic. Never modify silently. |
| **CRIT-02** | **Database Migration / Data Loss Risk** | No `prisma/migrations/` folder exists; running `migrate dev` directly could trigger a destructive DB reset. | **Verified** | Follow the strict 7-step zero-reset baselining procedure (`pg_dump` → staging clone → `prisma db pull` drift check → `migrate diff` → `migrate resolve --applied` → staging test → `migrate deploy`), isolating DeliveryCaptain inside the `deliverycaptain` schema. |
| **CRIT-03** | **Atomic Order Assignment Race Condition** | Two DeliveryCaptain riders tapping "Accept" simultaneously during peak bursts could double-assign one delivery. | **Planned Design** | Enforce **3-layer atomicity**: (1) Redis `SET NX PX` lock on `lock:order:{id}` & `lock:rider:{id}`, (2) PostgreSQL `SELECT ... FOR UPDATE` inside `SERIALIZABLE`/`READ COMMITTED` transaction verifying `status = 'OFFERED'` + `expires_at > NOW()`, and (3) partial unique index on pending offers (`WHERE status = 'PENDING'`). |
| **CRIT-04** | **Financial & COD Transaction Integrity** | Mutable balance columns, retried webhook/delivery requests, or unmonitored rider COD cash could cause silent money loss or double payouts. | **Planned Design** | Immutable double-entry ledger (`SUM(DEBIT) == SUM(CREDIT)`, `amount_minor > 0`), unique `idempotency_key` on every ledger transaction, `BIGINT` paise minor units, `cod_settlements` + per-rider `cod_cash_limit_minor`, OTP re-auth + cooling period on bank changes, Maker-Checker approval on payout batches, and automated daily reconciliation alerts. |

### HIGH Risks

| ID | Category | Issue & Evidence | Status | Practical Mitigation |
| :--- | :--- | :--- | :--- | :--- |
| **HIGH-01** | **Unauthorized Payment Status & Order State Changes** | Existing `PATCH /api/v1/admin/orders/:id` allows `STAFF` to change `paymentStatus` to `PAID`/`REFUNDED` and jump `Order.status` arbitrarily (even un-cancelling without re-deducting stock). | **Verified** | Restrict `paymentStatus` overrides strictly to `FINANCE_ADMIN`/`SUPER_ADMIN` with mandatory reason + audit log; enforce server-side state machine transitions; lock DeliveryCaptain-assigned orders from manual status overwrites in legacy Bellary Online Admin. |
| **HIGH-02** | **Rider & Seller Document Protection (KYC/POD)** | Existing `uploads/` is local disk & public (`/uploads/*`). Storing Aadhaar/PAN/DL/FSSAI/bank proofs there would be a severe data breach. | **Verified** | Mandatory private S3/GCS bucket with **Block Public Access + SSE-KMS**; direct short-lived (≤ 5 min) presigned `PUT` with MIME/size/magic-byte validation; 60–120s presigned `GET` URLs for KYC reviewers with `Cache-Control: no-store` and mandatory `KYC_DOCUMENT_VIEWED` audit logs; AES-256-GCM encryption for ID/bank numbers. |
| **HIGH-03** | **Rider, Seller & Admin Account Security** | Existing Admin JWT lives 7 days in `localStorage` without MFA or revocation; Rider/Seller accounts need protection against credential sharing & cross-tenant access. | **Verified (Admin) / Planned (DC)** | Short-lived access tokens (10–15m) + rotating SHA-256-hashed opaque refresh tokens with reuse-detection revocation (`HttpOnly; Secure; SameSite=Strict` cookies for Web, Android Keystore + `allowBackup="false"` for Rider App); TOTP MFA for Ops/Finance Admins; single active device per Rider; strict tenant `sellerId`/`branchId` authorization guards on every Seller query. |
| **HIGH-04** | **Customer Address & GPS Location Privacy** | Exposing full customer addresses/phones on pre-accept offers or tracking riders while offline violates privacy & Google Play policies. | **Planned Design** | **Stage-gated PII disclosure** (coarse area pre-accept → pickup details after accept → drop address/masked contact only after pickup → permanently redacted after delivery); stop `LocationForegroundService` immediately on `OFFLINE`; expire Redis live GPS (`TTL 120s`); purge/archive historical GPS after 30–90 days; scrub PII from Pino/Sentry logs. |
| **HIGH-05** | **Delivery & RTO OTP Security** | Weak or client-checked OTPs let fraudulent riders mark undelivered orders complete. | **Planned Design** | Server-generated CSPRNG 4–6 digit OTP stored salted-hashed (`otp_hash`, `otp_salt`), constant-time verified, hard cap of **5 failed attempts** before lockout & Ops escalation, paired with drop geofence proximity verification and audited Ops override trail. |
| **HIGH-06** | **Google Play Location & Foreground Service Policy** | Play Store rejects or suspends apps requesting `ACCESS_BACKGROUND_LOCATION` or `FOREGROUND_SERVICE_LOCATION` without strict disclosures. | **Planned Design** | Mandatory in-app full-screen **Prominent Disclosure** before background location prompt; persistent visible notification while Online; Play Console declaration forms + review video; avoid restricted `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`. |
| **HIGH-07** | **Webhook Replay & Spoofing (WooCommerce / Gateways)** | Forged or replayed webhooks could inject fake orders or fake `PAID` confirmations. | **Planned Design** | Raw-body `HMAC-SHA256` constant-time signature verification, timestamp freshness window (e.g., ±5 min where supported), unique `(channel_id, external_delivery_id)` in `webhook_inbox`, dual-secret zero-downtime rotation, fail-closed `401` alerting. |
| **HIGH-08** | **Backup & Disaster Recovery Unknown on Live VPS** | No verified automated backup/PITR/restore test exists in the audited repo. | **Assumed / Unverified** | Verify current VPS backup status immediately; implement automated daily encrypted off-host PostgreSQL snapshots + WAL PITR archiving and execute a staging restore drill before Phase 1 production cutover. |

### MEDIUM & LOW Risks

| ID | Severity | Category | Issue & Mitigation |
| :--- | :---: | :--- | :--- |
| **MED-01** | **Medium** | **Admin Role Over-Privilege** | Existing `STAFF` can view full COGS/P&L (`reports.routes.ts`). **Mitigation:** Granular RBAC (`CATALOG_STAFF`, `KYC_REVIEWER`, `DISPATCHER`, `FINANCE_ADMIN`, `SUPPORT_AGENT`, `SUPER_ADMIN`) with city scoping. |
| **MED-02** | **Medium** | **API Rate Limiting & Order Enumeration** | In-memory limiter resets on restart; `/orders/track` lacks dedicated brute-force cap. **Mitigation:** Layered Nginx edge `limit_req_zone` + Redis sliding-window rate limits (strict per-IP & per-phone caps on OTP, login, and guest tracking). |
| **MED-03** | **Medium** | **Duplicate Request Handling** | Mobile/seller flaky 4G retries can duplicate accept/pickup/payout actions. **Mitigation:** Mandatory `Idempotency-Key` header persisted in `idempotency_keys` (24h TTL, payload hash conflict check). |
| **MED-04** | **Medium** | **Audit Log Visibility** | Bellary Online writes `AuditLog` rows, but no UI viewer exists and IP/before/after snapshots aren't captured. **Mitigation:** Add `ipAddress`, `userAgent`, `beforeJson`, `afterJson` (PII-redacted) + searchable Audit Log viewer in DeliveryCaptain Ops Console. |
| **LOW-01** | **Low** | **Hardcoded Dev JWT Fallback** | `backend/src/lib/auth.ts` has a hardcoded fallback secret when `NODE_ENV !== 'production'`. **Mitigation:** Fail-fast if `JWT_SECRET` is unset in all environments except unit tests. |
| **LOW-02** | **Low** | **Unused Root Next.js Scaffold & Local Dependency** | Stray Next.js files and `"bellaryonline": "file:.."` in package manifests. **Mitigation:** Clean up during controlled Phase 1 repo hygiene (untouched in Phase 0.1). |

---

## 3. Items Requiring Explicit User Approval

1. **Separate Remediation Plan for Existing Payment Verification (`CRIT-01`):** Confirm whether Bellary Online's live site currently takes real online payments or COD-only, and approve addressing `CRIT-01` as a dedicated, explicitly tested Phase 1A security task with your chosen Indian payment gateway (Razorpay / Cashfree / PhonePe).
2. **Backup & VPS Audit Authorization:** Provide read-only details of the current VPS backup schedule, PostgreSQL version, and Nginx setup so `HIGH-08` and `CRIT-02` can be verified before Phase 1.
