# PHASE 8 — CUSTOMER WEBSITE REPORT (`apps/customer-web`)

**Project:** DeliveryCaptain  
**Location:** `apps/customer-web` (`@dc/customer-web`)  
**Stack:** React 19.0.0, Vite 6.2.2, TypeScript 5.7.3, Tailwind CSS v4.0.8, Vitest 3.0.9  
**Status:** Built, Typechecked, Linted & Unit-Tested (`PASS` locally; live backend E2E requires local Postgres)

---

## 1. Customer Experience & Responsive Views Implemented

- **Brand Identity:** DeliveryCaptain light theme (`#173B57` Deep Navy, `#FF7043` Coral Orange, `#FFFFFF` White, `#F5F7FA` Soft Grey, `#249B65` Success Green), responsive desktop/tablet/mobile layouts, zero Bellary Online branding.
- **Home & Discovery (`StorefrontViews.tsx`):**
  - Delivery city & PIN code location selector.
  - Global search bar, backend-driven categories strip, featured sellers, popular products, and all 7 vertical sections (Food, Grocery, Fruits & Vegetables, Milk & Daily Essentials, Clothing & Fashion, Electronics, General Retail).
  - Clean empty, loading, and error states — zero hardcoded fake products or fake offers.
  - Search/Filter/Sort catalogue view (category vertical, price/name sort, in-stock-only toggle) and Seller storefront view.
  - Product detail view with variant selector, branch selector, live stock display, backend fulfilment badge, and Add-to-Unified-Cart action.
- **Unified Multi-Seller Cart, Saved Addresses & Checkout (`CartCheckoutViews.tsx`):**
  - Seller-grouped multi-seller cart with quantity controls, unavailable item alerts, and authoritative server subtotals.
  - Manual saved address book (add, delete, select, set default — honestly documents deferred live map pin selection).
  - Unified multi-seller checkout with server-verified `/checkout/preview` summary, honest separate delivery fees/ETAs, per-delivery COD amounts, explicit `Local Dev Mock Only` warning for Online Payment, idempotent submission, and server-confirmed order screen.
- **Order History, Unified Multi-Delivery Tracking, Notifications & Account (`OrdersTrackingAccountViews.tsx`):**
  - Filterable order history (`ALL`, `ACTIVE`, `COMPLETED`, `CANCELLED`) showing separate delivery group counts.
  - Unified tracking view rendering each local delivery (with honest status-based tracking notice — zero fabricated GPS markers) and each Mode D third-party courier shipment (AWB, carrier code, timeline) independently, plus refund status and eligible per-delivery cancellation.
  - In-app notifications center with unread badge, mark-read, mark-all-read, and direct order navigation.
  - Account profile editor, address book, logout, and honest Support / Terms / Privacy entry point.
- **Centralized API Client (`customerApi.ts`):** Typed `/api/dc/v1/` client with automatic 401 refresh-token retry, exact `BIGINT` paise INR formatting, and structured `CustomerApiError` handling.

---

## 2. Verification Summary

- `pnpm --filter @dc/customer-web build`: **PASSED** (37 modules, `dist/assets/index-BnKyvYfB.js` 249.48 kB, CSS 19.60 kB).
- `pnpm --filter @dc/customer-web typecheck`: **PASSED**.
- `pnpm lint`: **PASSED** (0 errors).
- `apps/customer-web/src/customer-web.spec.tsx`: **3 / 3 tests PASSED**.
