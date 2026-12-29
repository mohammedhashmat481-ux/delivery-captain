# Phase 3 — Seller Web Panel Report

> **Application:** `apps/seller-web/` (`@dc/seller-web`, React 19 + Vite 6 + Tailwind CSS v4 + `@dc/ui-tokens`)  
> **Build Status:** **PASS** (`tsc -b && vite build` succeeded in `1.79s`, bundle `230.93 kB`)  
> **Automated Frontend Tests:** **PASS** (**4 / 4 passed** in `apps/seller-web/src/seller-web.spec.tsx`)

## 1. Functional Modules Implemented (All 10 Required Navigation Sections)

1. **Dashboard:** Displays real API metrics from `GET /api/dc/v1/seller/dashboard` — approval status, active/total branches, total/active/pending products, low-stock & out-of-stock counts, and account notifications. **Zero fake sales or order statistics.**
2. **My Business:** View & edit permitted business profile fields via `GET/PATCH /api/dc/v1/seller/profile` with locked GSTIN/legal-name indicator after approval.
3. **Verification:** Displays configurable required vs. optional documents (explicitly noting GST is optional), private KYC document submission (`POST /seller/onboarding/documents`), application submission (`POST /seller/onboarding/submit`), and seller-visible admin feedback.
4. **Stores & Branches:** List, create (`POST /seller/branches`), activate/deactivate (`POST /seller/branches/:id/{activate,deactivate}`) with address, PIN, and fulfilment mode selection.
5. **Staff & Permissions:** List, create (`POST /seller/staff`) across all 6 `SellerStaffRole` values with branch assignment, and deactivate (`POST /seller/staff/:id/deactivate`).
6. **Product Catalogue:** Search, status filter, create product (`POST /seller/products`), submit for review, archive, and view rejection feedback.
7. **Categories:** Displays API-backed global marketplace categories (`GET /categories`) — never hardcoded.
8. **Product Variants:** Product selector, variant creation (`POST /seller/products/:id/variants`), exact `rupeesToPaiseString` conversion (no floating-point errors), and INR formatting.
9. **Inventory:** Branch & variant stock adjustment (`POST /seller/inventory/adjustments`) supporting fractional quantities (e.g. `1.5`, `-0.75`), `IN_STOCK`/`LOW_STOCK`/`OUT_OF_STOCK` badges, and stock movement audit table (`GET /seller/inventory/movements`).
10. **Account Settings:** Authenticated user & tenant summary, role list, and Sign Out.

## 2. Design System & Usability

- Built exclusively with DeliveryCaptain light-theme tokens (`#173B57` Deep Navy, `#FF7043` Coral Orange, `#FFFFFF` White, `#F5F7FA` Soft Grey, `#249B65` Success Green), responsive sidebar layout, clear error/success alerts, loading/empty states, and minimum 40–44px accessible controls.
- Authentication screen supports both Seller Login (`/auth/login`) and New Seller Registration (`/seller/onboarding`).
