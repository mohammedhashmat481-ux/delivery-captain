# Phase 3 — DeliveryCaptain Implementation Plan
## Seller Onboarding, Store Management, Catalogue Management & Seller Web Panel

> **Phase:** Phase 3 — Seller Management, Catalogue, Inventory & Web Panels (Local Development Only)  
> **Workspace:** `D:\qelvora.in\delivery captain\`  
> **Date:** 2026-12-28  
> **Safety Boundary:** Strictly inside `D:\qelvora.in\delivery captain\`. Zero Docker Desktop installation, zero VPS access, zero Bellary Online modifications, zero real payment/courier/SMS/push calls, zero Phase 4 checkout/rider-assignment implementation.

---

## 1. Phase 2 Source Code Audit Summary

Direct inspection of `apps/api`, `apps/seller-web`, `apps/operations-admin`, and `packages/` verified:

### Reusable Code Already Available
- **Backend Persistence:** `PrismaModule`, `PrismaService` (`runInTransaction`, `checkDatabaseHealth`, `bellaryonline`/`schema=public` guards), `PrismaErrorMapper`, `GlobalHttpExceptionFilter`, `parsePaginationQuery` / `buildPaginatedResult`.
- **Database Foundation:** 30 Prisma models & 26 enums inside `deliverycaptain`, including `SellerTenant` (basic tenant metadata) and `SellerBranch` (PostGIS `geometry(Point, 4326)` + decimal lat/lng).
- **Security & Auth:** `JwtAuthGuard`, `PermissionsGuard`, `SellerTenantGuard`, `@RequirePermissions`, `@RequireAdminMfa`, `AuthService` (`scrypt`, rotating hashed refresh tokens, reuse family revocation, Admin TOTP MFA), `AuditService`, `OutboxService`, `IdempotencyService`, `generateControlledObjectKey` (`dc-private-kyc` / `dc-public-media`).
- **Frontend Foundation:** React 19 + Vite 6 + Tailwind CSS v4 shells in `apps/seller-web` and `apps/operations-admin` consuming `@dc/ui-tokens` (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`) and `@dc/shared-types`.

### Missing Functionality to Implement in Phase 3
1. **Seller Onboarding & Profile Lifecycle:** 7-state onboarding state machine (`DRAFT → SUBMITTED → UNDER_REVIEW → ADDITIONAL_INFORMATION_REQUIRED / APPROVED / REJECTED → SUSPENDED`), configurable non-GST-mandatory document submission, field-level edit locks on approved profiles (re-verification trigger), admin review audit trail, and internal-note hiding.
2. **Store & Branch Management:** Multi-branch CRUD, operating hours per weekday, contact/pickup details, service radius/pincodes, supported fulfilment modes, activate/deactivate, PostGIS readiness, strict tenant isolation.
3. **Seller Staff & Branch Access:** Reuse existing RBAC with granular `SellerStaffRole` (`SELLER_OWNER`, `SELLER_MANAGER`, `BRANCH_MANAGER`, `CATALOGUE_MANAGER`, `INVENTORY_MANAGER`, `READ_ONLY_STAFF`) and explicit `SellerBranchMembership` enforcement.
4. **Global Category Hierarchy:** Admin-managed parent/subcategory tree mapped to approved DeliveryCaptain marketplace verticals with category-specific attribute definitions.
5. **Product Catalogue, Variants & Pricing:** 7-state product lifecycle (`DRAFT`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`, `ACTIVE`, `INACTIVE`, `ARCHIVED`), admin approval queue, flexible category-aware variants, BIGINT paise pricing + comparison price validation + immutable `ProductPriceHistory`.
6. **Inventory Foundation:** Per-branch, per-variant stock using `Decimal(14,3)` for fractional quantities (kg, L, pieces, packets), reserved quantity column, optimistic concurrency (`version`), negative-stock prevention, low-stock/out-of-stock classification, and immutable `InventoryMovement` history.
7. **Storage Abstraction:** `IObjectStorageAdapter` + controlled `MockMinioStorageAdapter` reusing `generateControlledObjectKey` (private KYC/seller documents never exposed publicly; approved product images only in `dc-public-media`).
8. **Functional Seller Web Panel & Extended Operations Admin:** Real `/api/dc/v1/` API integration across all 10 Seller Web sections and all Operations Admin seller/category/product review panels.

---

## 2. Database & Migration Plan (`deliverycaptain` Schema Only)

- **Reuse & Extend (No Duplicates):** Extend existing `SellerTenant` and `SellerBranch` via forward-only `ALTER TABLE`.
- **Add 15 New Models (Total: 45 Models strictly in `deliverycaptain`):**
  - `SellerDocument`, `SellerOnboardingReview`, `SellerBranchOperatingHour`, `SellerStaffMembership`, `SellerBranchMembership`
  - `ProductCategory`, `ProductCategoryAttribute`, `Product`, `ProductVariant`, `ProductAttributeValue`, `ProductImage`, `ProductPriceHistory`, `ProductReview`
  - `BranchInventory`, `InventoryMovement`
- **Forward-Only Migration:** `apps/api/prisma/migrations/20261228020000_phase3_seller_catalogue_inventory/migration.sql` (zero `public` refs, zero table drops, `BIGINT` money `CHECK` constraints, `Decimal(14,3)` non-negative inventory `CHECK` constraints).

---

## 3. Repository, API & Security Plan

- **6 New Repository Interfaces + 6 Prisma Repositories** registered strictly in `PrismaModule` (zero silent fallback to in-memory storage):
  - `SELLER_ONBOARDING_REPOSITORY` (`PrismaSellerOnboardingRepository`)
  - `BRANCH_REPOSITORY` (`PrismaBranchRepository`)
  - `SELLER_STAFF_REPOSITORY` (`PrismaSellerStaffRepository`)
  - `CATEGORY_REPOSITORY` (`PrismaCategoryRepository`)
  - `CATALOGUE_REPOSITORY` (`PrismaCatalogueRepository`)
  - `INVENTORY_REPOSITORY` (`PrismaInventoryRepository`)
- **Controlled In-Memory Test Adapters** added strictly under `apps/api/src/persistence/testing/` for isolated unit & hermetic HTTP suites.
- **API Prefix:** `/api/dc/v1/` covering all seller onboarding, profile, document, branch, staff, category, product, variant, inventory, and admin review endpoints.
- **Tenant & Branch Security:** Server-derived `sellerId` from authenticated JWT principal (never trusting frontend `sellerId`), repository-level `WHERE seller_id = $1`, `SellerStaffAccessService` enforcing `BRANCH_MANAGER` branch membership and blocking suspended/rejected sellers from mutating operational resources, and Admin RBAC + `@RequireAdminMfa()` on sensitive approvals/suspensions.

---

## 4. Frontend & Testing Plan

- **Seller Web (`apps/seller-web`):** Modular React 19 + TypeScript components with `src/api/sellerApi.ts` covering Dashboard, My Business, Verification, Stores & Branches, Staff & Permissions, Product Catalogue, Categories, Product Variants, Inventory, and Account Settings.
- **Operations Admin (`apps/operations-admin`):** Extended with `src/api/opsApi.ts` and functional panels for Seller Applications & Directory (Approve/Reject/Request Info/Suspend/Reactivate), Seller Branches, Global Categories, and Product Review (Approve/Reject).
- **Testing:** Comprehensive unit tests, mock-Prisma repository tests, Phase 3 HTTP integration + security/IDOR attack matrix tests, Seller Web & Operations Admin frontend tests, Phase 1B & Phase 2 regression tests, and honest `BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE` reporting for live PostgreSQL tests/migrations.
