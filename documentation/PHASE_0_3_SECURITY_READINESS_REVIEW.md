# Phase 0.3 — Security & Operational Readiness Review

> **Phase:** Phase 0.3 — Read-Only Security Audit & Readiness Assessment  
> **Strict Rule:** Zero existing Bellary Online security issues were modified in Phase 0.3. Existing Bellary Online issues are strictly separated from new DeliveryCaptain security requirements below.

---

## 1. Existing Bellary Online Security Issues (Verified in Repo — NOT Modified)

These issues exist in `d:\qelvora.in\bellaryonline` today and must be addressed on a dedicated, explicitly approved Bellary Online hardening track (staging first):

| ID | Severity | Verified Issue in `bellaryonline` | Operational Impact |
| :--- | :---: | :--- | :--- |
| **BO-SEC-01** | **CRITICAL** | Unverified online payment acceptance (`orders.routes.ts` marks non-COD orders `PAID` with zero gateway verification; `PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`). | Anyone can place fraudulent "PAID" orders if non-COD options are active publicly. |
| **BO-SEC-02** | **HIGH** | Unrestricted `PATCH /api/v1/admin/orders/:id` allows `STAFF` to edit `paymentStatus` (`PAID`/`REFUNDED`) and jump `Order.status` arbitrarily (no transition rules). | Financial tampering, broken stock restore, and status collision with DeliveryCaptain. |
| **BO-SEC-03** | **HIGH** | Static 7-day Admin JWT stored in `localStorage`, no refresh token rotation, no server-side revocation, no MFA. | Compromised browser/token grants week-long unrevocable Admin access. |
| **BO-SEC-04** | **HIGH** | Local disk `multer` uploads exposed publicly at `/uploads/*`. | Cannot safely hold any private/sensitive files and blocks horizontal scaling. |
| **BO-SEC-05** | **MEDIUM** | Coarse `STAFF` role has full access to company COGS & Net P&L reports (`reports.routes.ts`). | Internal confidential margin exposure. |
| **BO-SEC-06** | **MEDIUM** | In-memory `express-rate-limit`; no dedicated brute-force cap on `/orders/track` and `/returns`. | Order enumeration risk and non-shared throttling across instances. |
| **BO-SEC-07** | **LOW** | Hardcoded dev JWT fallback secret in `lib/auth.ts` when `NODE_ENV !== 'production'`. | Risk of accidental weak signing in misconfigured staging environments. |

---

## 2. New DeliveryCaptain Security Requirements (Built-In From Phase 1B)

| Security Domain | Mandatory DeliveryCaptain Control |
| :--- | :--- |
| **1. Authentication & Session Security** | Short-lived JWT access tokens (10–15 min) + rotating SHA-256-hashed opaque refresh tokens (`auth_sessions` with token-family reuse revocation). Web (`seller-web`, `operations-admin`): `HttpOnly; Secure; SameSite=Strict` refresh cookies. Android (`rider-android`): Android Keystore encrypted storage + `android:allowBackup="false"`. Mandatory **TOTP MFA** for Operations/Finance Admins. Single active duty device enforced per Rider. |
| **2. Role-Based Access Control (RBAC)** | Granular permissions across `RIDER`, `SELLER_OWNER`, `BRANCH_MANAGER`, `STORE_OPERATOR`, `KYC_REVIEWER`, `DISPATCHER`, `HUB_OPERATOR`, `CASH_VERIFIER`, `FINANCE_ADMIN`, `SUPPORT_AGENT`, `SUPER_ADMIN`. City-scoped admin guards where applicable. |
| **3. Strict Seller Data Isolation** | Every `/api/dc/v1/seller/*` endpoint derives `sellerId` and allowed `branchIds` strictly from the verified JWT/membership table (`store_staff_branches`), **never** trusting client-supplied `sellerId` query/body params — verified by automated cross-tenant pen-tests (Seller A vs Seller B). |
| **4. Rider Access Restrictions** | Riders can ONLY read/mutate their own profile, active offers (`offer.rider_id === auth.riderId`), active assigned job (`job.assigned_rider_id === auth.riderId`), and own earnings/handovers. Stage-gated PII hides customer street address/phone until pickup and permanently redacts them after delivery. |
| **5. Operations Admin Permissions** | Strict separation of duties: `DISPATCHER` cannot approve payouts; `KYC_REVIEWER` cannot override delivery OTPs; `CASH_VERIFIER` cannot approve their own settlement batch without Maker-Checker sign-off. |
| **6. COD Fraud Prevention (Phase 0.3 Hardened)** | (a) Hard per-rider `cod_cash_limit_minor` enforced at dispatch; (b) `UNIQUE(delivery_job_id)` prevents duplicate cash collection records; (c) Mandatory physical **Operations Admin cash count & verification** (`CASH_VERIFIED_BY_OPS`) before unlocking seller settlement; (d) Automatic `CASH_SHORTAGE_DISPUTE` booking + COD block on short cash; (e) Automated >24h unhanded cash aging alerts; (f) Daily end-of-day cash reconciliation report. |
| **7. Financial Maker-Checker Approvals** | Dual-control enforcement (`approved_by_admin_id !== created_by_admin_id`) mandatory on all **Seller Settlement batches**, **Rider Payout batches**, **Manual Ledger Adjustments/Reversals**, and **COD Bank/UPI Refunds**. Bank/UPI account updates by Riders or Sellers require fresh OTP re-authentication + configurable cooling period + immediate SMS/push alert. |
| **8. Webhook Signature & Replay Protection** | Raw-body `HMAC-SHA256` constant-time verification (`crypto.timingSafeEqual`) on all carrier, payment gateway, and WooCommerce webhooks; replay defense via `UNIQUE(channel_id, external_delivery_id)` in `webhook_inbox` + timestamp window (±5 min where supported); dual-secret rotation; fail-closed `401` alerting. |
| **9. Idempotent Payment, Delivery & Cash Ops** | Mandatory `Idempotency-Key` header (`idempotency_keys` 24h store + payload hash conflict check) on checkout, offer accept/reject, delivery transitions, COD collection, cash handover, refunds, and payouts. |
| **10. Private KYC & Document Storage** | Dedicated Private Object Storage bucket (Block Public Access + SSE-KMS). Single-use presigned `PUT` (≤ 5 min, MIME/size/magic-byte check + malware scan hook). Reviewers get 60–120s presigned `GET` (`Cache-Control: no-store`) with mandatory `KYC_DOCUMENT_VIEWED` audit logs. Sensitive IDs (Aadhaar/PAN/GSTIN/Bank No.) encrypted with AES-256-GCM. |
| **11. OTP Hashing & Verification** | CSPRNG Login OTPs, Pickup Codes, Delivery OTPs, and RTO Handover OTPs stored **salted-hashed** (never plaintext or logged), constant-time verified, 5-attempt hard cap with lockout + Ops escalation, paired with drop geofence proximity verification. |
| **12. Location Privacy & Google Play Compliance** | Background GPS runs **strictly while `ONLINE` or on an active job** via Android 14+ `FOREGROUND_SERVICE_LOCATION` with visible persistent notification; terminates immediately on `OFFLINE`. Mandatory full-screen **Prominent Disclosure** before `ACCESS_BACKGROUND_LOCATION`; Play Console declaration forms + review video; no restricted `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` abuse; Redis live GPS TTL `120s` + 30–90 day historical partition purge/archive. |
| **13. Layered Rate Limiting** | Nginx edge `limit_req_zone` + `Redis-Queue` sliding-window throttles: strict per-IP/per-phone OTP limits (preventing SMS pumping), per-rider GPS throttle, per-delivery OTP cap, and per-partner webhook quotas. |
| **14. Immutable Audit Logging** | `dc_audit_logs` records every admin mutation, KYC view/decision, COD verification, short-cash resolution, OTP/geofence override, commission/rate-card change, settlement approval, and role change with IP, user-agent, and PII-redacted before/after diffs. |
| **15. Backup & Disaster Recovery** | Automated encrypted daily full PostgreSQL snapshots + continuous WAL PITR stored off-host, plus mandatory quarterly restore drills establishing verified RPO/RTO before production scale. |
