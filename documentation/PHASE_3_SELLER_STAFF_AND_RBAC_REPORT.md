# Phase 3 — Seller Staff & RBAC Access Report

> **Modules:** `apps/api/src/modules/seller-staff/seller-staff.module.ts`, `apps/api/src/modules/seller-onboarding/seller-access.service.ts`, `apps/api/src/modules/permissions/permissions.module.ts`  
> **Repository:** `SELLER_STAFF_REPOSITORY` (`PrismaSellerStaffRepository`)  
> **Status:** **PASS**

## 1. Reusing Existing RBAC Foundation (No Parallel System)

- Extended existing `PermissionCode` enum in `@dc/shared-types` with granular permissions (`OPS_CATEGORIES_MANAGE`, `OPS_PRODUCTS_REVIEW`, `SELLER_BRANCHES_MANAGE`, `SELLER_CATALOG_READ`, `SELLER_CATALOG_WRITE`, `SELLER_INVENTORY_READ`, `SELLER_INVENTORY_WRITE`, `SELLER_STAFF_MANAGE`) mapped cleanly inside `PermissionsService`.
- Added `SellerStaffMembership` and `SellerBranchMembership` models scoped strictly to `sellerId` supporting all 6 required seller staff roles (`SellerStaffRole`):
  1. `SELLER_OWNER` — full tenant & all-branch access including staff management
  2. `SELLER_MANAGER` — operational profile/branch/catalogue/inventory access across seller branches
  3. `BRANCH_MANAGER` — **explicitly restricted to assigned `branchIds` ONLY** (`403 BRANCH_ACCESS_DENIED` on unassigned branches)
  4. `CATALOGUE_MANAGER` — catalogue read/write only (blocked from admin approval, staff creation, inventory writes)
  5. `INVENTORY_MANAGER` — inventory read/write + catalogue read only
  6. `READ_ONLY_STAFF` — strictly read-only seller endpoints

## 2. Endpoints & Enforcement

- Endpoints: `GET /api/dc/v1/seller/staff`, `POST /api/dc/v1/seller/staff`, `PATCH /api/dc/v1/seller/staff/:staffId`, `POST /api/dc/v1/seller/staff/:staffId/deactivate`.
- Server-side `SellerAccessService.resolveAccess()` verifies tenant existence, blocks suspended sellers (`403 SELLER_ACCOUNT_SUSPENDED`), blocks unapproved sellers from operational mutations (`403 SELLER_NOT_APPROVED`), blocks deactivated staff (`403 STAFF_MEMBERSHIP_INACTIVE`), validates branch ownership when assigning staff, and prevents self-deactivation.
