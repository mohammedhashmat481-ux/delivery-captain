# Existing Super Admin Panel Audit

> **Audited Location:** `d:\qelvora.in\bellaryonline\frontend\src\admin\`  
> **Access Path:** `/admin` (lazy-loaded inside the same React 19 + Vite SPA as the storefront)  
> **Auth Mechanism:** Email + password login (`POST /api/v1/auth/admin/login`) storing 7-day JWT in `localStorage` (`bo_admin_token`)

---

## 1. Current Super Admin Panel Inventory (Preserved As-Is in Phase 0)

The existing Super Admin Panel is clean, responsive (desktop sidebar + mobile drawer), and functionally rich for **single-store e-commerce operations**.

| Existing Section | Route | Audited Capabilities | Roles Allowed |
| :--- | :--- | :--- | :--- |
| **Dashboard** | `/admin` | KPI cards (Active Products, Low Stock, Today's Orders, 30-Day Revenue, Pending Returns, Upcoming Bookings) + 8 recent orders. | `ADMIN`, `STAFF` |
| **Products** | `/admin/products`, `/new`, `/:id` | Full CRUD, search/filter, quick toggles (active, featured, free delivery, COD), bulk actions, duplicate product, live product preview, image uploader, variants, specs, FAQs, GST/HSN fields. | `ADMIN`, `STAFF` (Delete = `ADMIN`) |
| **Stock Management** | `/admin/stock` | Inventory view by stock status (`in`/`low`/`out`), inline stock & cost-price updates, retail vs cost inventory valuation summary. | `ADMIN`, `STAFF` |
| **Categories** | `/admin/categories` | Category CRUD, drag/button sort reordering, active toggle, aspect ratio (`1:1` / `4:5`). | `ADMIN`, `STAFF` (Delete = `ADMIN`) |
| **Orders** | `/admin/orders`, `/:id` | Search/date/status filter, 7-stage manual status buttons, courier name/tracking/URL inputs, payment status dropdown, internal admin note, WhatsApp update clipboard helper, order cancellation (auto-restores stock). | `ADMIN`, `STAFF` |
| **Bookings & Services** | `/admin/bookings` | Manage technician bookings & bookable service catalog/capacity. | `ADMIN`, `STAFF` (Delete = `ADMIN`) |
| **Returns & Refunds** | `/admin/returns` | Filter returns by status, update `ReturnStatus`, record `refundAmount` and notes. | `ADMIN`, `STAFF` |
| **Reports (P&L)** | `/admin/reports` | Daily (4-hour slots), Monthly (per day), and Annual (per month) Profit & Loss: product revenue, delivery collected, service revenue, COGS, refunds, net profit, margin %, and per-product profitability breakdown. | `ADMIN`, `STAFF` |
| **Offers & Coupons** | `/admin/offers` | Create/edit percent/flat coupons, min order value, usage limits, validity dates. | `ADMIN`, `STAFF` (Delete = `ADMIN`) |
| **Homepage Ads** | `/admin/home-ads` | Manage Bento homepage promo slots (`spotlight`, `side`, `mini`) and ordering. | `ADMIN`, `STAFF` (Delete = `ADMIN`) |
| **Delivery Zones** | `/admin/delivery` | CRUD for PIN-prefix zones (`pinPrefix`, fee, `freeAbove`, ETA min/max days, COD flag). | `ADMIN`, `STAFF` (Delete = `ADMIN`) |
| **Store Settings** | `/admin/settings` | Global store name, announcement, contact/WhatsApp, grievance officer, COD toggle & max cap, free delivery threshold, maintenance mode, staff user creation, password change. | `ADMIN` Only |

---

## 2. Gap Analysis: Existing vs Missing Super Admin Functionality

The existing Super Admin Panel **must be preserved and extended incrementally** — NOT rebuilt from scratch. Below is the exact separation of what exists today versus what must be added to run the full multi-vendor delivery ecosystem:

| Domain | Existing in Super Admin Today | Missing — Must Be Added Incrementally |
| :--- | :--- | :--- |
| **Rider Management** | None | Rider directory, onboarding/KYC verification queue with audited private document viewer, approve/reject/request-reupload, suspend/reactivate, vehicle & document expiry alerts, duty status overview. |
| **Seller / Restaurant Management** | None | Seller onboarding & business verification queue (FSSAI, GSTIN, PAN, bank proof), store & multi-branch directory, business category assignment (Food/Grocery/Retail/E-Commerce), store open/close override, catalog moderation. |
| **Delivery & Dispatch Ops** | PIN-prefix zone table + manual courier text fields on orders | **Live Delivery Control Room** (real-time city map of online riders & active orders via WebSockets), unassigned/escalated order queue, manual rider assignment/reassignment, audited delivery OTP/geofence override, failed-delivery & RTO tracking. |
| **Zones & Cities** | Flat PIN-prefix table (`583`, `560`) | Multi-city / multi-state hierarchy + **PostGIS service-area polygon editor** (for hyperlocal food/grocery radius dispatch) alongside legacy PIN-code zones for retail parcels. |
| **Pricing, Delivery Charges & Commissions** | Global/PIN delivery fee only | City + vertical **Delivery Rate Cards** (customer delivery fee rules + rider payout rate cards + surge multipliers) and **Seller Commission Rules** (per category / per seller %, fixed fee, GST on commission). |
| **Refund Management** | Manual status + `refundAmount` text field on `ReturnRequest` | Automated/gateway-linked refund execution, partial item refunds, order-cancellation refund ledger entries, and customer refund audit trail. |
| **Payout Management** | None | **Rider Payouts** (incentives, weekly/daily settlement batches, maker-checker approval, provider reference & failure reconciliation) AND **Seller Payouts** (order revenue minus commission/refunds/TCS/TDS settlement batches). |
| **Support & Complaints** | None (only grievance officer contact text) | Unified Support Ticketing Queue (Rider SOS / live-delivery issues, Seller order disputes, Customer complaints) with SLA priority, assignment, and resolution history. |
| **Reports & Analytics** | Single-store P&L & stock valuation | Multi-city / per-seller / per-vertical GMV, delivery SLA metrics (prep time, pickup wait, delivery time, acceptance rate, cancellation rate), commission revenue, rider utilization, and GST/TCS tax reports. |
| **Audit Logs & RBAC** | `AuditLog` written in DB, **no UI viewer**; only 2 coarse roles (`ADMIN`, `STAFF`) | Searchable read-only **Audit Log Viewer** in UI + granular RBAC (`SUPER_ADMIN`, `KYC_REVIEWER`, `DISPATCHER`, `FINANCE_ADMIN`, `SUPPORT_AGENT`, `CATALOG_STAFF`) + mandatory Admin MFA + restricting `Reports (P&L)` from non-finance staff. |

---

## 3. Recommended Extension Strategy (Preserve Existing Panel)

1. **Do NOT discard `frontend/src/admin/`:** Its design system (`AdminUI.tsx`), routing (`adminRouter.ts`), authentication shell (`AdminApp.tsx`), and existing 12 pages work cleanly and are familiar to existing operators.
2. **Modular Sidebar Grouping:** Extend `AdminLayout` sidebar into clear operational groups (shown strictly according to the logged-in admin's granular RBAC permissions):
   - *Commerce (Existing):* Dashboard, Products, Stock, Categories, Orders, Bookings, Returns, Offers, Homepage Ads
   - *Partners (New):* Sellers & Stores, Delivery Partners & KYC
   - *Logistics (New):* Live Dispatch Map, Active Deliveries, Cities & Service Zones
   - *Finance (New + Existing):* Reports (P&L & Platform), Rate Cards & Commissions, Rider Payouts, Seller Payouts
   - *Governance (New + Existing):* Support Tickets, Audit Logs, Staff & Roles, Settings
3. **API Routing Split:** Existing Admin pages continue calling `/api/v1/admin/*` seamlessly, while new Rider/Seller/Dispatch/Payout Admin pages call `/api/v2/admin/*` (and `/ws/admin`) served by the new modular backend — sharing the exact same upgraded Admin authentication token and PostgreSQL database.
4. **Security Quick Wins on Existing Admin (Phase 1):**
   - Move Admin session from `localStorage` static 7-day JWT to `HttpOnly` secure refresh cookie + short-lived access token + TOTP MFA.
   - Restrict `GET /api/v1/admin/reports/profit-loss` and `paymentStatus` overrides from low-privilege `STAFF` roles.
   - Fix `PATCH /api/v1/admin/orders/:id` to enforce valid state transitions instead of arbitrary status jumps.
