# Existing Bellary Online System Audit

> **Phase:** Phase 0 — Read-Only Audit & Planning  
> **Audited Repository:** `d:\qelvora.in\bellaryonline` (Local Source Code Verified — Zero Files Modified)  
> **Live Production Domain:** `https://bellaryonline.qelvora.in` (Live VPS/Nginx/Runtime NOT Inspected or Touched)  
> **Brand Identity Observed in Code:** Storefront branded **BellaryNow** / **Bellary Online** (serving Ballari & Vijayanagara local zone `583*`, Bengaluru `560*`, and Pan-India fallback).

---

## 1. Executive Summary

Bellary Online is a **working, single-store full-stack e-commerce web application** with an integrated **Super Admin Panel**, built on **React 19 + Vite + Tailwind CSS v4** (`frontend/`) and **Node.js + Express + TypeScript + PostgreSQL + Prisma** (`backend/`).

It already implements solid core commerce capabilities: product catalog with variants and Indian GST (CGST/SGST/IGST + HSN), India Consumer Protection (E-Commerce) Amendment Rules 2026 30-day lowest price tracking (`PriceHistory`), PIN-code delivery zones, idempotent guest checkout with atomic stock deduction, order tracking, returns, technician service bookings, stock valuation, and Daily/Monthly/Annual Profit & Loss reporting.

However, **four major architectural gaps** must be understood before expanding into a Swiggy/Zomato/Flipkart-grade multi-vendor & hyperlocal delivery ecosystem:

1. **Zero Multi-Vendor / Restaurant / Store Architecture:** Products, stock, orders, and GST base state (`Karnataka`) assume a single merchant store. There are no Seller, Restaurant, Store Branch, Menu, Prep-Time, or Commission entities.
2. **Zero Delivery Partner / Real-Time Dispatch Architecture:** Delivery is currently PIN-code table lookup (`etaMinDays`/`etaMaxDays` in days) plus manual courier text fields (`courierName`, `trackingNumber`). There are no Rider entities, KYC, WebSockets, Redis, BullMQ, GPS tracking, Delivery OTP, or Rider Payouts.
3. **Critical Production Readiness Gaps in Existing Commerce Flow:**
   - Online payment methods (`UPI`, `CARD`, `NETBANKING`, `WALLET`) currently mark orders `PAYMENT_CONFIRMED` / `PAID` **without calling any real payment gateway verification** (`CheckoutPage.tsx` still displays "Test Mode" buttons).
   - Customer authentication is **not implemented** (checkout is 100% guest; `AccountPage.tsx` shows placeholder toasts).
   - Notifications are stubbed to `console.log` (`ConsoleNotificationProvider`).
   - File uploads write to local server disk (`backend/uploads/`) and serve publicly via `/uploads`.
4. **Repository & Deployment Hygiene Gaps:**
   - An unused Next.js starter template (`next@16.4.6`) sits at the repository root alongside the real `frontend/` (Vite) and `backend/` (Express) folders.
   - No `prisma/migrations/` folder, `Dockerfile`, `nginx.conf`, PM2/systemd config, or CI/CD pipeline exists in the inspected repository (live VPS deployment details are external to this repo).

---

## 2. Verified Technology Stack Matrix

| Layer | Verified Technology | Evidence in Source Code |
| :--- | :--- | :--- |
| **Customer Frontend** | React 19.0 + TypeScript + Vite 6.2 + Tailwind CSS v4 + Framer Motion + Lucide React + PWA (`sw.js`, `manifest.webmanifest`) | `frontend/package.json`, `frontend/vite.config.ts`, `frontend/src/App.tsx` |
| **Super Admin Panel** | Same Vite React SPA, route-split at `window.location.pathname.startsWith('/admin')` via lazy-loaded `AdminApp.tsx` | `frontend/src/main.tsx`, `frontend/src/admin/AdminApp.tsx` |
| **Backend API** | Node.js + Express 4.21 + TypeScript 5.7 + Zod 3.24 | `backend/package.json`, `backend/src/app.ts` |
| **Database & ORM** | PostgreSQL + Prisma 6.4.1 (`@prisma/client`) | `backend/prisma/schema.prisma` |
| **Auth & Security** | `jsonwebtoken` (7-day JWT), `bcryptjs` (cost 12), `helmet`, `cors`, `express-rate-limit` (in-memory) | `backend/src/lib/auth.ts`, `backend/src/app.ts` |
| **Media Storage** | `multer` local disk storage (`backend/uploads/`) served publicly at `/uploads` | `backend/src/modules/uploads/uploads.routes.ts` |
| **Providers (Stubbed)** | Pluggable interfaces defined (`providers.ts`), currently wired only to free in-process defaults (`freeDefaults.ts`) | `backend/src/interfaces/providers.ts`, `backend/src/providers/freeDefaults.ts` |
| **Unused Root Scaffold** | Next.js 16.4.6 (`package.json`, `src/app/`) — unused boilerplate; strangely referenced as `"bellaryonline": "file:.."` in sub-package manifests | `package.json`, `backend/package.json`, `frontend/package.json` |

---

## 3. Feature-by-Feature Functional Inventory

| Capability | Current Status | Observed Implementation Details |
| :--- | :---: | :--- |
| **Product Catalog & Variants** | Implemented | Categories (tree-ready `parentId`), Products, Variants (`attributes` JSON, SKU, MRP/Sale/Cost price, GST slab, HSN, `PriceHistory`). |
| **Cart & Wishlist** | Client-Side Only | Managed in React memory (`StoreContext.tsx`) — not persisted to backend DB; lost on page reload unless extended. |
| **Coupons & Offers** | Implemented | `Offer` table (`PERCENT`/`FLAT`, `minOrderValue`, `usageLimit`, date window), server-validated at `/api/v1/coupons/validate` and checkout. |
| **Checkout & Order Creation** | Implemented (Guest / Test Payment) | 4-step UI (`Cart → Address → Payment → Confirmed`), `POST /api/v1/orders` with `idempotencyKey`, atomic stock decrement, GST calculation, PIN-based delivery fee. **No real payment gateway verification yet.** |
| **Customer Authentication** | Missing | `User` table exists in Prisma, but only `/auth/admin/login` and `/auth/me` exist. `AccountPage.tsx` displays placeholder toasts. |
| **Order Tracking** | Implemented (Basic) | `GET /api/v1/orders/track?orderNumber=...&phone=...` shows 7-stage static progress bar + manual courier tracking ID/URL. No live map or rider details. |
| **Returns & Refunds** | Implemented (Manual) | Customer submits return via order number + phone (`POST /api/v1/returns`); Admin updates status and refund amount manually (no automated gateway refund). |
| **Technician Service Bookings** | Implemented | `BookableService` + fixed 4 daily slots (Sundays closed), capacity-checked in transaction (`POST /api/v1/bookings`). |
| **Homepage Ads & Settings** | Implemented | Dynamic Bento ad slots (`spotlight`, `side`, `mini`) and `StoreSetting` key-value configuration (COD cap, free delivery threshold, grievance officer). |
| **Stock & P&L Analytics** | Implemented | Stock valuation (retail vs cost) and Daily/Monthly/Annual Profit & Loss (`GET /api/v1/admin/reports/profit-loss`). |
| **Seller / Restaurant Portal** | **Not Implemented** | Zero seller accounts, store profiles, branches, food menus, prep timers, or seller order acceptance. |
| **Delivery Partner System** | **Not Implemented** | Zero rider accounts, KYC, live GPS, offer dispatch, delivery OTP, rider earnings, or payout ledger. |

---

## 4. Existing End-to-End Order Processing Workflow

```mermaid
flowchart LR
    C["Customer Browser\n(Guest Checkout)"] -->|"1. POST /delivery/quote"| Q["PIN-Prefix Zone\n+ GST Calculation"]
    C -->|"2. POST /orders\n(idempotencyKey)"| TX["Prisma $transaction\n- Check idempotencyKey\n- Atomic stock decrement\n- Validate coupon\n- Compute CGST/SGST/IGST\n- Create Order + OrderItems"]
    TX -->|"COD -> PLACED\nOnline -> PAYMENT_CONFIRMED (unverified)"| DB[("PostgreSQL")]
    TX -->|"3. Console log stub"| N["ConsoleNotificationProvider"]
    Admin["Super Admin\n(/admin/orders)"] -->|"4. Manual PATCH /admin/orders/:id\n(Any status + courier text)"| DB
    C -->|"5. GET /orders/track\n(orderNumber + phone)"| DB
```

### Critical Workflow Observations
1. **Atomic Inventory Protection Exists:** Stock decrements use conditional `updateMany({ where: { id, stockQty: { gte: qty } }, data: { stockQty: { decrement: qty } } })` inside `prisma.$transaction`, preventing overselling under concurrent checkouts.
2. **Idempotency Exists on Order Creation:** `Order.idempotencyKey` is unique and checked both before and inside the transaction.
3. **No Address Geocoordinates:** `shippingAddress` stores plain text (`addressLine1`, `city`, `state`, `pinCode`) with no `lat`/`lng`, which is insufficient for hyperlocal rider dispatch and geofenced arrival.
4. **Manual Fulfilment Only:** After placement, an Admin must manually open `/admin/orders/:id`, click status buttons (`PROCESSING → PACKED → SHIPPED → OUT_FOR_DELIVERY → DELIVERED`), type a courier tracking string, and optionally copy a WhatsApp message to clipboard.

---

## 5. Deployment & Environment Audit (What Is Known vs Missing)

### Known From Source Code
- `backend/.env` exists locally with keys: `NODE_ENV`, `PORT`, `CORS_ORIGIN`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `UPLOAD_MAX_MB` *(values intentionally never read or disclosed)*.
- `backend/.env.example` also defines provider toggle placeholders (`PAYMENT_PROVIDER`, `BOOKING_PROVIDER`, `NOTIFICATION_PROVIDER`, `DELIVERY_PROVIDER`, `ANALYTICS_PROVIDER`) which are **not yet wired** in code.
- Frontend calls relative `/api/v1/*` and `/uploads/*` paths (proxied to `localhost:5000` in Vite dev; presumably reverse-proxied by Nginx on the VPS in production).

### Not Present in Repository (Required Before Phase 1 / Staging)
The following operational artifacts are **not committed in `d:\qelvora.in\bellaryonline`** and must be provided or verified on the VPS before any deployment phase:
- Production Nginx configuration (`/etc/nginx/sites-enabled/...`) for `bellaryonline.qelvora.in`.
- Process manager configuration (PM2 / systemd / Docker Compose) running `backend` and serving `frontend/dist`.
- PostgreSQL version, extensions (`PostGIS` availability), and current backup schedule on the VPS.
- Confirmation of whether the live database uses `prisma db push` (since no `backend/prisma/migrations/` folder exists).
