# Phase 3 — Seller Profile & Branch Management Report

> **Modules:** `apps/api/src/modules/seller-onboarding/seller-onboarding.module.ts`, `apps/api/src/modules/branches/branches.module.ts`  
> **Repositories:** `SELLER_ONBOARDING_REPOSITORY`, `BRANCH_REPOSITORY` (`PrismaBranchRepository`)  
> **Status:** **PASS**

## 1. Seller Profile Management & Field-Level Locks

- `GET /api/dc/v1/seller/profile` and `PATCH /api/dc/v1/seller/profile` resolve `sellerId` strictly from the verified JWT principal (`req.principal.sellerId`).
- **Field-Level Protection:** Once a seller is `APPROVED`, sensitive verified fields (`legalName`, `ownerName`, `gstinNumber`) are locked (`403 VERIFIED_FIELD_LOCKED`). Modifying them requires `requestReverification: true`, which atomically moves the seller into `UNDER_REVIEW` with `reverificationRequired: true` and writes an audit record.
- `internalAdminNotes` is never included in seller-facing profile or onboarding responses.

## 2. Multi-Branch Store Management

- Reused and extended Phase 2 `SellerBranch` (PostGIS `geometry(Point, 4326)` + decimal coordinates) and added `SellerBranchOperatingHour` (`dayOfWeek 0..6`, `openTimeMinutes < closeTimeMinutes` enforced by Zod and PostgreSQL `CHECK`).
- Endpoints: `POST /api/dc/v1/seller/branches`, `GET /api/dc/v1/seller/branches`, `GET /api/dc/v1/seller/branches/:branchId`, `PATCH /api/dc/v1/seller/branches/:branchId`, `POST /api/dc/v1/seller/branches/:branchId/activate`, `POST /api/dc/v1/seller/branches/:branchId/deactivate`, and Admin `GET /api/dc/v1/admin/sellers/:sellerId/branches`.
- Supports contact info, street address, city/state/country/PIN, latitude/longitude, configurable `serviceRadiusMeters` (`100..100000`), `servicePincodes`, `pickupInstructions`, and `supportedFulfilmentModes`. Does **not** invent or promise delivery availability/serviceability.
- Cross-tenant and branch-manager isolation verified by automated HTTP security tests.
