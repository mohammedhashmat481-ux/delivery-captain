# Phase 6 — Seller Financial Portal Report

**Project:** DeliveryCaptain (`apps/seller-web`)  
**Phase:** Phase 6  
**Status:** IMPLEMENTED, BUILT & TESTED (`vite build`, `tsc -b`, 7/7 Vitest specs passing)

## 1. Read-Only Seller Financial Portal
Implemented in `apps/seller-web/src/components/SellerFinancePanel.tsx`, backed by `SellerApiClient` methods in `apps/seller-web/src/api/sellerApi.ts`, and wired into `apps/seller-web/src/App.tsx` under `Finance & Settlements`:
- **API Endpoints (All `GET`, strictly read-only):**
  - `GET /api/dc/v1/seller/finance/summary`
  - `GET /api/dc/v1/seller/finance/payables`
  - `GET /api/dc/v1/seller/finance/settlements`
  - `GET /api/dc/v1/seller/finance/statement.csv` (raw RFC-4180 `text/csv` with formula-injection sanitization)
- **Displayed Information:**
  - Gross sales, commission total, authorized adjustments, refunds deducted, pending verification / on-hold reserve payable, eligible payable, and settled payouts (all formatted from integer paise).
  - Order-level payable breakdown table, authorized adjustment list, settlement batch history with bank/UTR references, and CSV statement download.

## 2. Tenant Isolation & Non-Mutation Enforcement
- Every endpoint resolves `sellerId` strictly from the authenticated JWT / `SellerAccessService.resolveAccess(principal)` and requires `PermissionCode.SELLER_SETTLEMENTS_READ`.
- Sellers have **zero** mutation endpoints or UI controls to edit payables, release reserves, or approve/initiate payouts.
- Cross-tenant isolation verified in `phase6.integration.spec.ts`: Seller A's summary, settlements, and CSV contain strictly Seller A records; Seller B sees zero Seller A records; Seller A attempting `/admin/finance/settlements` receives `403 FORBIDDEN`.
