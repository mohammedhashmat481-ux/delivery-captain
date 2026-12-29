# Phase 1B — Authentication, RBAC, Tenant Isolation & MFA Security Report

> **Verification Evidence:** 100% verified via automated unit tests (`security-and-adapters.spec.ts`) and live NestJS + Fastify HTTP integration tests (`app.integration.spec.ts`).

---

## 1. Authentication Foundation (`AuthModule`)

- **Password Hashing (`src/common/password.ts`):** Node.js native `crypto.scrypt` (`N=16384, r=8, p=1`, 64-byte key, 16-byte random salt) verified via constant-time `crypto.timingSafeEqual`.
- **Short-Lived Access Tokens & Rotating Refresh Tokens:** 15-minute JWT (`DC_JWT_ACCESS_TTL_SECONDS=900`, `issuer: 'deliverycaptain-api'`) paired with 40-byte CSPRNG opaque refresh tokens stored **SHA-256 hashed** (`refreshTokenHash`) — verified by test asserting plaintext refresh tokens never appear in stored session hashes.
- **Refresh Token Reuse Detection:** Every `/api/dc/v1/auth/refresh` rotates the session and revokes the prior token. Replaying an already-rotated token immediately revokes the **entire `tokenFamilyId`** (`401 REFRESH_TOKEN_REUSE_DETECTED`) and writes an `AUTH_REFRESH_REUSE_DETECTED` audit record.
- **Account Status, Rate Limiting & Generic Errors:** Non-`ACTIVE` accounts (e.g., `SUSPENDED`) receive `403 ACCOUNT_NOT_ACTIVE`; invalid credentials return uniform `401 INVALID_CREDENTIALS`; > 5 login attempts per minute per IP+identifier trigger `429 RATE_LIMITED`.
- **Synthetic Dev Accounts Only (`UsersModule`):** Synthetic local accounts seed ONLY when `NODE_ENV !== 'production'`. Zero production accounts exist.

---

## 2. Granular RBAC, Seller Tenant Isolation & Admin TOTP MFA

- **7 Roles / 26 Permissions (`RolesModule`, `PermissionsModule`, `PermissionsGuard`):** `SUPER_ADMIN`, `OPERATIONS_ADMIN`, `FINANCE_ADMIN`, `SUPPORT_ADMIN`, `SELLER_OWNER`, `SELLER_STAFF`, `RIDER` enforced strictly at API layer (never frontend-only).
- **Seller Tenant Isolation (`SellerTenantGuard`):** Scopes seller endpoints strictly to `req.principal.sellerId`. Verified via HTTP integration test: `seller-a` succeeds (`200`) on `/api/dc/v1/sellers/seller-a/tenant-check` and is blocked with `403 TENANT_ISOLATION_VIOLATION` on `/api/dc/v1/sellers/seller-b/tenant-check`.
- **Admin TOTP MFA (`src/common/totp.ts`, `/auth/admin/mfa/setup`, `/enable`):** RFC 6238 6-digit TOTP with AES-256-GCM encrypted secret storage and SHA-256 hashed one-time recovery codes. Verified via integration test: `PATCH /api/dc/v1/risk-limits` rejects non-MFA admin sessions with `403 MFA_REQUIRED` and succeeds (`200`) + writes `RISK_LIMIT_UPDATED` audit log once MFA is verified.
- **Maker-Checker Enforcement:** Verified in both `CodAndSettlementService` (`403 MAKER_CHECKER_VIOLATION` on self-approval) and PostgreSQL `CHECK` constraint (`approved_by_admin_id <> created_by_admin_id`).
