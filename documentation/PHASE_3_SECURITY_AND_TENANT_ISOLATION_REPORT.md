# Phase 3 — Security & Tenant Isolation Report

> **Verification Status:** **PASS** (All 12 Phase 3 Section 21 attack scenarios tested and blocked cleanly; all Phase 1B & Phase 2 security controls preserved with zero regressions)

## 1. Phase 3 Attack Matrix — Direct Test Verification

| # | Attack Scenario Tested (`phase3.integration.spec.ts`) | Verified HTTP Response & Behavior | Status |
| :-: | :--- | :--- | :---: |
| 1 | Seller A attempts to read Seller B's profile or internal admin notes | `GET /seller/profile` always resolves `sellerId` strictly from JWT (`seller-a`); `internalAdminNotes` stripped (`not.toContain('SECRET_ADMIN_RISK_NOTE_DO_NOT_LEAK')`) | **PASS** |
| 2 | Seller B attempts to edit Seller A's branch | `PATCH /seller/branches/:branchA1Id` → `404 BRANCH_NOT_FOUND` (tenant-scoped repo hides existence) | **PASS** |
| 3 | Seller B attempts to modify Seller A's product | `PATCH /seller/products/:prodId` → `404 PRODUCT_NOT_FOUND` | **PASS** |
| 4 | Seller B attempts to change Seller A's variant price | `PATCH /seller/products/:prodId/variants/:variantId` → `404 VARIANT_NOT_FOUND` | **PASS** |
| 5 | Seller B attempts to alter Seller A's inventory | `POST /seller/inventory/adjustments` with Seller A's branch/variant → `404` | **PASS** |
| 6 | Seller A attempts to access Seller B's private documents | `GET /admin/sellers/seller-b/documents/:id/access` → `403 FORBIDDEN` | **PASS** |
| 7 | Branch Manager (assigned to Branch 1 only) accesses Branch 2 | `GET /seller/branches/:branchA2Id` → `403 BRANCH_ACCESS_DENIED` | **PASS** |
| 8 | Catalogue Manager attempts admin product approval or staff creation | `POST /admin/products/:id/approve` → `403`; `POST /seller/staff` → `403` | **PASS** |
| 9 | Seller attempts to approve own onboarding application | `POST /admin/sellers/seller-a/approve` → `403 FORBIDDEN` + service-level `SELF_APPROVAL_FORBIDDEN` check | **PASS** |
| 10 | Seller attempts to edit locked legalName after approval | `PATCH /seller/profile` → `403 VERIFIED_FIELD_LOCKED` (must trigger explicit re-verification) | **PASS** |
| 11 | Seller attempts to modify global marketplace categories or self-assign admin roles | `POST /admin/categories` → `403 FORBIDDEN`; `SellerStaffRole` restricted strictly to seller roles | **PASS** |
| 12 | Suspended seller attempts to create branches or mutate operations | `POST /seller/branches` → `403 SELLER_ACCOUNT_SUSPENDED` | **PASS** |

## 2. Authentication, Rate Limiting & Zero Silent Fallback Notes

- Preserved `scrypt` password hashing, 15m JWTs, rotating hashed refresh tokens, reuse family revocation, Admin TOTP MFA (`@RequireAdminMfa()` on seller approve/reject/suspend/reactivate), and audit logging.
- **Distributed Rate Limiting Status:** `AuthService.loginAttempts` remains an in-memory local sliding window; Redis-Live distributed rate limiting is honestly documented as **PENDING** until a local Redis-Live container environment is authorised (no fake distributed rate limiting claimed).
- **Zero Silent Fallback Verified:** Production `AppModule` resolves all 16 repository tokens strictly to `Prisma*Repository` classes and returns `503 DATABASE_UNAVAILABLE` when PostgreSQL is unreachable.
