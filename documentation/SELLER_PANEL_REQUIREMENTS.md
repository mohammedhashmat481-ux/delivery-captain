# Restaurant & Seller Management Panel Requirements

> **Component:** New Responsive Web Application (`apps/seller-web/`)  
> **Proposed Stack:** React + TypeScript + Vite + Tailwind CSS (sharing `packages/shared-types`, `packages/validation`, and design tokens aligned with Bellary Online)  
> **Ecosystem Role:** Enables restaurants, grocery stores, sweet shops, clothing/retail merchants, and e-commerce sellers to onboard, manage multi-branch catalogs/menus, accept & prepare incoming Bellary Online orders, coordinate pickup with Delivery Partners, and track sales/commissions/payouts.

---

## 1. Multi-Category Design Principle (No Forced Restaurant Workflows on Retailers)

Bellary Online serves **Food (Restaurants, Sweet Shops, Bakeries), Grocery/Vegetables, Fashion/Clothes, Electronics, and General Retail**. The Seller Panel MUST adapt dynamically to each store's `businessCategory` (`FOOD`, `GROCERY`, `RETAIL`, `ECOMMERCE`) using capability flags rather than forcing every merchant through restaurant-only UI:

| Capability | Food / Restaurant (`FOOD`) | Grocery / Fresh (`GROCERY`) | General Retail / E-Commerce (`RETAIL` / `ECOMMERCE`) |
| :--- | :--- | :--- | :--- |
| **Catalog Model** | Menu Sections, Veg/Non-Veg/Egg indicator, Spice/Dietary tags, Add-ons & Customizations (e.g., Half/Full, Extra Cheese), Prep Time (mins), Meal-slot availability (Breakfast/Lunch/Dinner) | Weight/Unit packs (250g, 500g, 1kg), MRP vs Selling Price, Daily fresh stock toggles, Cold/Fragile flags | Multi-attribute Variants (Size, Color, SKU), Brand, Specs, FAQs, Warranty, Return Window, Indian GST slab & HSN code, 30-day `PriceHistory` |
| **Order Workflow** | `PLACED` → `SELLER_ACCEPTED` (set prep ETA e.g. 15m) → `PREPARING` → `READY_FOR_PICKUP` → `PICKED_UP` | `PLACED` → `SELLER_ACCEPTED` → `PACKING` (bag count) → `READY_FOR_PICKUP` → `PICKED_UP` | `PLACED` → `SELLER_ACCEPTED` → `PACKED` (invoice/label/dimensions) → `READY_FOR_PICKUP` / `SHIPPED` |
| **Auto-Accept / Timeout** | Short acceptance window (e.g., 3–5 min) with loud audible browser alert so hungry customers aren't left waiting | Medium acceptance window (e.g., 10–15 min) | Standard acceptance window (e.g., 2–24 hours for scheduled/parcel retail) |
| **Returns / RTO** | Non-returnable (issue/refund dispute only) | Perishable/damaged claim window | Full Return Window & Return-to-Store (`RTO`) receipt confirmation |

---

## 2. Seller Personas & Store RBAC

| Seller Role | Permissions |
| :--- | :--- |
| **Seller Owner (`SELLER_OWNER`)** | Full access across all branches: business KYC, bank details, staff management, catalog/pricing, orders, financial/commission reports, payout statements. |
| **Branch Manager (`BRANCH_MANAGER`)** | Scoped to assigned branch(es): open/close branch, manage branch stock/menu availability, accept/reject/prepare orders, handover to riders, view branch sales. |
| **Kitchen / Packing Staff (`STORE_OPERATOR`)** | Order live-board only: view incoming orders, mark `PREPARING`/`PACKING` and `READY_FOR_PICKUP`, verify rider pickup code. No access to bank details, payouts, or pricing edits. |

---

## 3. Core Functional Requirements

### 3.1 Seller Registration, Login & Business Verification (`SP-AUTH`, `SP-KYC`)
- **SP-AUTH-01:** Seller self-registration via mobile OTP + email/password (with optional Super Admin invite-onboarding).
- **SP-AUTH-02:** Secure login with short-lived access token + `HttpOnly` refresh token and role-based branch scoping.
- **SP-KYC-01:** Multi-step business verification dossier:
  - Legal business name, trade name, business category (`FOOD`, `GROCERY`, `RETAIL`, `ECOMMERCE`), primary city.
  - Tax & regulatory details: PAN, GSTIN (optional if below GST threshold; mandatory when applicable), **FSSAI License number & expiry** (mandatory for `FOOD` and packaged `GROCERY`), Shop & Establishment / Trade License.
  - Document uploads via direct presigned URLs to private encrypted object storage.
  - Payout bank account details (account holder, account number encrypted, IFSC, cancelled cheque/bank proof).
- **SP-KYC-02:** Verification states: `DRAFT` → `SUBMITTED` → `UNDER_REVIEW` → `ACTION_REQUIRED` → `APPROVED` / `REJECTED` / `SUSPENDED`. Stores cannot publish products or receive live orders until `APPROVED` by Super Admin.

### 3.2 Store Profile & Multiple Store Branches (`SP-STORE`)
- **SP-STORE-01:** Store brand profile (logo, banner, description, support phone, default GST settings, return policy).
- **SP-STORE-02:** **Multi-Branch Management:** A single seller brand (e.g., a restaurant chain or multi-outlet supermarket) can create and manage multiple physical branches, each with:
  - Exact street address, PIN code, **pinned GPS latitude/longitude** (critical for rider pickup navigation & geofencing), city, and assigned service zone.
  - Operating hours schedule per day of week (including split shifts e.g. 11:00–15:00 & 18:30–23:00).
  - **One-click Store Open / Pause / Close toggle** (e.g., "Pause incoming orders for 30 mins during kitchen rush" or "Close for today") immediately reflected on the Bellary Online storefront.
  - Independent branch-level stock availability (`BranchInventory`) and average prep time.

### 3.3 Product, Food Menu, Pricing & Inventory Management (`SP-CAT`)
- **SP-CAT-01:** Create/edit products or food menu items mapped to Bellary Online global categories + optional store-specific menu sections (e.g., *Starters*, *Biryani*, *Beverages*).
- **SP-CAT-02:** Product image uploads (direct to cloud object storage / CDN, automatic thumbnail/WebP optimization, multiple angles).
- **SP-CAT-03:** Pricing with full compliance: MRP (`basePrice`), selling/sale price (`salePrice`), scheduled sale dates, Indian GST slab (`0%, 5%, 12%, 18%, 28%`), `taxInclusive` flag, HSN/SAC code, and automatic `PriceHistory` logging (preserving Bellary Online's 2026 compliance rules).
- **SP-CAT-04:** **Food-Specific Attributes** (shown when `businessCategory === 'FOOD'`): dietary type (`VEG`/`NON_VEG`/`EGG`/`VEGAN`), spice level, prep time minutes, packaging charge, variant/portion groups, and add-on groups.
- **SP-CAT-05:** **Retail/Grocery Attributes:** SKU, variants (size/color/weight), stock quantity, low-stock threshold, weight in grams (used for rider vehicle matching), COD eligibility, return window.
- **SP-CAT-06:** **Instant Out-of-Stock Toggle:** One-tap "In Stock / Out of Stock" toggle per branch (especially vital for restaurants and vegetable/grocery shops) updating storefront availability immediately.
- **SP-CAT-07:** Optional Admin moderation toggle (Super Admin can require approval for new seller listings or allow auto-publish for trusted sellers).

### 3.4 Real-Time Incoming Orders & Fulfilment Board (`SP-ORD`)
- **SP-ORD-01:** Live WebSocket-powered Order Board (`/ws/seller`) with audible notification chime + browser push alert for incoming orders, grouped into clear tabs: **New**, **Preparing / Packing**, **Ready for Pickup**, **Out for Delivery**, **Completed / Cancelled / RTO**.
- **SP-ORD-02:** **Accept or Reject Order:** Seller views items, customizations/variants, quantity, customer notes (e.g., "less spicy"), and payout summary.
  - *Accept:* Optionally confirms/adjusts estimated preparation time (`prepEtaMins`) → notifies customer & pre-triggers rider dispatch at the optimal lead time (JIT dispatch so rider arrives right as food is ready!).
  - *Reject:* Requires structured rejection reason (`ITEM_OUT_OF_STOCK`, `KITCHEN_OVERLOADED`, `STORE_CLOSING`, `OTHER`) → automatically triggers customer notification & refund/cancellation workflow.
- **SP-ORD-03:** **Preparation & Ready-for-Pickup Transitions:** Seller moves order `SELLER_ACCEPTED` → `PREPARING` (or `PACKING`) → `READY_FOR_PICKUP` (printing optional thermal KOT / GST packing slip).
- **SP-ORD-04:** **Delivery Partner Visibility & Handover:** Once a rider is assigned, the Seller Panel displays the assigned rider's name, photo, phone/masked contact, live status (`EN_ROUTE_TO_PICKUP` / `ARRIVED_AT_PICKUP`), ETA to store, and a **4-digit Pickup Verification Code** to confirm safe handover to the right rider.
- **SP-ORD-05:** **RTO Handover Confirmation:** For failed retail/e-commerce deliveries returned by a rider, the Seller verifies parcel condition and enters/confirms the **RTO Handover OTP** to close the loop and restock inventory if undamaged.

### 3.5 Sales Reports, Commissions, Payouts & Order History (`SP-FIN`)
- **SP-FIN-01:** Searchable, filterable order history by branch, date range, status, and payment mode (Prepaid vs COD).
- **SP-FIN-02:** **Sales Reports:** Daily/weekly/monthly gross sales, net sales, cancelled orders, top-selling items, average prep time, and rejection rate.
- **SP-FIN-03:** **Commission & Tax Breakdown:** Transparent per-order statement showing: Item Subtotal − Seller Discount − Platform Commission (configured % or flat fee) − GST on Commission − Payment Gateway / TCS deductions (where applicable) = **Net Seller Payable**.
- **SP-FIN-04:** **Payout Information:** Current unsettled balance, upcoming payout cycle date, historical payout batches (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`), bank UTR reference, and downloadable CSV/PDF settlement statements for GST filing.

---

## 4. Seller Panel UX & Responsiveness Architecture (`apps/seller-web/`)

- **Responsive Tablet-First & Desktop Layout:** Restaurants frequently run order boards on 8"–10" Android tablets or counter PCs; general retailers use laptops/phones. The live Order Board must work seamlessly across desktop, tablet landscape, and mobile browsers (with PWA manifest support for "Add to Home Screen").
- **Real-Time Resilience:** Connects to `/ws/seller` (branch-scoped room `branch:{branchId}`) with automatic reconnection, visible connection health badge, and full state resync (`GET /api/v2/seller/branches/:branchId/orders/live`) on reconnect so no incoming order is ever missed during Wi-Fi blips.
