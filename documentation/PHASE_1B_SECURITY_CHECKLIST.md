# Phase 1B — Security Verification Checklist

> **Scope:** DeliveryCaptain Phase 1B Isolated Local Foundation (`apps/api`, `apps/seller-web`, `apps/operations-admin`, `apps/rider-android`, `infrastructure/`)

| # | Security Control | Implementation Location | Status |
| :---: | :--- | :--- | :---: |
| 1 | **Modern Password Hashing (`crypto.scrypt` N=16384, r=8, p=1 + `timingSafeEqual`)** | `apps/api/src/common/password.ts` | Implemented & Tested |
| 2 | **Short-Lived JWT Access Tokens (15m default, issuer verified)** | `apps/api/src/modules/auth/auth.module.ts`, `guards.ts` | Implemented & Tested |
| 3 | **Rotating Opaque Refresh Tokens (SHA-256 hashed — never plaintext in DB)** | `apps/api/src/modules/auth/auth.module.ts` | Implemented & Tested |
| 4 | **Refresh Token Reuse Detection (Revokes Entire Token Family)** | `apps/api/src/modules/auth/auth.module.ts` | Implemented & Tested |
| 5 | **Session Revocation (`POST /api/dc/v1/auth/logout`) & Account Status Checks** | `apps/api/src/modules/auth/auth.module.ts` | Implemented & Tested |
| 6 | **Login Rate Limiting (`429 RATE_LIMITED`) & Generic Auth Error Messages** | `apps/api/src/modules/auth/auth.module.ts` | Implemented & Tested |
| 7 | **API-Level Granular RBAC (7 Roles, 26 Permissions)** | `apps/api/src/modules/permissions/`, `guards.ts` | Implemented & Tested |
| 8 | **Seller Multi-Tenant Isolation & IDOR Prevention (`SellerTenantGuard`)** | `apps/api/src/common/guards.ts`, `users.module.ts` | Implemented & Tested |
| 9 | **Admin TOTP MFA (RFC 6238, AES-256-GCM Secret Encryption, SHA-256 Recovery Codes)** | `apps/api/src/common/totp.ts`, `auth.module.ts` | Implemented & Tested |
| 10 | **Maker-Checker Settlement Enforcement (Service + PostgreSQL `CHECK` Constraint)** | `cod-and-settlement.service.ts`, `migration.sql` | Implemented & Tested |
| 11 | **Structured Logging with Automatic PII Redaction (Pino)** | `apps/api/src/common/logger.ts`, `audit.module.ts` | Implemented & Verified |
| 12 | **Controlled Object Keys & Private MinIO KYC Bucket (`dc-private-kyc`)** | `apps/api/src/common/crypto.ts`, `init-buckets.sh` | Implemented & Tested |
| 13 | **Constant-Time Raw-Body HMAC-SHA256 Webhook Verification** | `apps/api/src/common/crypto.ts`, `adapters.module.ts` | Implemented & Tested |
| 14 | **Idempotency Payload Hash Conflict Detection (`409 IDEMPOTENCY_CONFLICT`)** | `apps/api/src/modules/idempotency/idempotency.module.ts` | Implemented & Tested |
| 15 | **Android Keystore Token Storage + `android:allowBackup="false"` Config Plugin** | `apps/rider-android/src/storage/secureTokens.ts`, `plugins/` | Implemented & Verified |
| 16 | **Production Guard Refusing `LOCAL_DEV_TEST_ONLY` Limits & Bellary Online DB URL** | `apps/api/src/config/env.ts` | Implemented & Tested |
| 17 | **Zero Secrets Committed (`.gitignore` excludes `.env`, keystores, certs)** | `.gitignore`, `.env.example` | Verified |
| 18 | **Live Bellary Online & Production/Staging Untouched** | Verified via `git status` & `git log` | Verified |
