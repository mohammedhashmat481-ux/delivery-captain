# Existing Backend Technical Analysis

> **Audited Directory:** `d:\qelvora.in\bellaryonline\backend\`  
> **Runtime:** Node.js + Express 4.21.2 + TypeScript 5.7.3 + Prisma Client 6.4.1 + Zod 3.24.2

---

## 1. Current Backend Architecture

The existing backend is a clean, lightweight **modular Express REST monolith** compiled with `tsc` (`dist/server.js`) and run on `PORT` (default `5000`).

### Middleware Pipeline (`src/app.ts`)
1. `assertAuthConfig()` — validates `JWT_SECRET` in production (falls back to a hardcoded insecure string in non-production).
2. `app.set('trust proxy', 1)` — configured for single-hop reverse proxy (Nginx).
3. `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })` + `compression()` + `cors({ origin: CORS_ORIGIN, credentials: true })`.
4. `express.json({ limit: '1mb' })` + `morgan('combined')`.
5. Static file serving: `GET /uploads/*` mapped directly to local disk `backend/uploads/` with `maxAge: '30d', immutable: true`.
6. In-memory global rate limiter (`express-rate-limit`: 180 req/min per IP) mounted on `/api/v1`.
7. Cache-Control middleware in `routes/v1/index.ts` sets `no-store` on `/admin`, `/auth`, `/orders`, `/bookings`, `/returns`, and all non-GET methods; public catalog GET routes set short public cache headers (`30s–60s` + `stale-while-revalidate`).
8. Centralized error handler (`src/lib/http.ts`) cleanly formats `HttpError`, `ZodError`, Prisma `P2002` unique constraint errors, and `MulterError`.

---

## 2. Existing API Endpoint Inventory (`/api/v1`)

### Public & Customer Endpoints
| Module | Method & Path | Auth | Behavior Summary |
| :--- | :--- | :--- | :--- |
| Health / Status | `GET /health`, `GET /api/v1/status` | Public | Liveness check (does **not** ping PostgreSQL); lists configured modules. |
| Auth | `POST /api/v1/auth/admin/login` | Public (10 req / 15m) | Email + bcrypt password login for `ADMIN`/`STAFF` only. Returns 7-day JWT. |
| Auth | `GET /api/v1/auth/me` | Bearer JWT | Fetches authenticated user (`id, email, fullName, phone, role`). |
| Catalog | `GET /api/v1/settings/public`, `/categories`, `/products`, `/products/:slug`, `/home-ads`, `/services`, `/offers/public` | Public | Storefront catalog queries with `PriceHistory` 30-day lowest price enrichment. |
| Coupons | `POST /api/v1/coupons/validate` | Public | Validates coupon code against date window, usage limit, and min order value. |
| Delivery | `POST /api/v1/delivery/check`, `POST /api/v1/delivery/quote` | Public | PIN-prefix zone lookup + item-level free delivery, COD eligibility, and CGST/SGST/IGST quote. |
| Orders | `POST /api/v1/orders` | Public (Guest) | Idempotent order creation with atomic stock decrement, coupon increment, GST breakdown, and console notification. |
| Orders | `GET /api/v1/orders/track` | Public (`orderNumber` + `phone`) | Returns 7-stage status, courier fields, and line items. |
| Bookings | `GET /api/v1/bookings/slots`, `POST /api/v1/bookings`, `PATCH /api/v1/bookings/:referenceNo` | Public (Phone match) | Fixed technician slot availability, transactional booking, cancel/reschedule. |
| Returns | `POST /api/v1/returns` | Public (`orderNumber` + `phone`) | Validates returnable flag, return window, and duplicate quantity before creating `ReturnRequest`. |

### Admin Endpoints (`/api/v1/admin/*` — Protected by `requireAuth` + `requireRole('ADMIN', 'STAFF')`)
| Module | Endpoints | RBAC Distinction (`ADMIN` vs `STAFF`) |
| :--- | :--- | :--- |
| Dashboard | `GET /dashboard` | Both `ADMIN` and `STAFF`. |
| Products & Stock | `GET/POST /products`, `GET/PUT/DELETE /products/:id`, `PATCH /products/:id/quick`, `POST /products/bulk`, `POST /products/:id/duplicate`, `GET /stock`, `PATCH /stock/*` | `DELETE /products/:id` is `ADMIN` only; all other edits allow `STAFF`. |
| Categories | `GET/POST /categories`, `PUT/DELETE /categories/:id`, `POST /categories/reorder` | `DELETE` is `ADMIN` only. |
| Orders | `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id` | Both `ADMIN` and `STAFF` can mutate any status & paymentStatus. |
| Bookings / Services | `GET/PATCH /bookings`, `CRUD /services` | `DELETE /services/:id` is `ADMIN` only. |
| Returns | `GET/PATCH /returns` | Both `ADMIN` and `STAFF` can set refundAmount & status. |
| Offers & Home Ads | `CRUD /offers`, `CRUD /home-ads`, `POST /home-ads/reorder` | `DELETE` is `ADMIN` only. |
| Delivery Zones | `CRUD /delivery-zones` | `DELETE` is `ADMIN` only. |
| Reports | `GET /reports/profit-loss?period=daily\|monthly\|annual&date=...` | Both `ADMIN` and `STAFF` (exposes full COGS and net profit!). |
| Settings & Staff | `GET/PUT /settings`, `GET/POST /users`, `PATCH /me/password` | `settings` and `users` are `ADMIN` only. |
| Uploads | `POST /admin/uploads` (up to 8 images, `UPLOAD_MAX_MB` default 5 MB) | Both `ADMIN` and `STAFF`. |

---

## 3. Code Quality, Strengths & Structural Limitations

### Verified Strengths
- **Clean TypeScript + Zod validation** on all request inputs and clean `Prisma` Decimal serialization helpers (`src/lib/serialize.ts`).
- **Transactional stock safety** using conditional `updateMany` inside `prisma.$transaction`.
- **Provider abstraction mindset** (`src/interfaces/providers.ts`) already anticipates swapping payment, SMS/WhatsApp, delivery, and analytics providers.
- **Compliance awareness** (`PriceHistory` for 2026 rules, CGST/SGST/IGST & HSN support, `AuditLog` writes on admin mutations).

### Technical Limitations for Multi-Vendor & Real-Time Delivery
1. **No Real-Time / Async Infrastructure:** No Redis, no BullMQ background queues, no WebSockets (`Socket.IO`), and no transactional outbox. Long-running tasks (dispatch timeouts, FCM fan-out, GPS batch flushes, WooCommerce retries) cannot safely run inside Express HTTP request handlers.
2. **In-Memory Rate Limiter & Local Disk Uploads:** `express-rate-limit` default memory store and `multer` local `uploads/` break immediately once a second backend instance is added behind Nginx.
3. **No Payment Gateway Enforcement:** `POST /api/v1/orders` trusts client `paymentMethod !== 'COD'` and sets `paymentStatus: 'PAID'` immediately — a critical financial vulnerability if online checkout is enabled in production.
4. **No Order State Machine Enforcement:** `PATCH /api/v1/admin/orders/:id` accepts any `OrderStatus` value in any direction (e.g., `DELIVERED → PLACED` or `CANCELLED → DELIVERED` without re-deducting stock).
5. **Single-Store Hardcoding:** `isIntraStateKarnataka` (`src/lib/gst.ts`), `StoreSetting` global store details, and `Order` creation assume every product belongs to one BellaryNow seller.
6. **Memory-Heavy Listing & Reporting Queries:** `GET /admin/products` fetches **all** matching products into Node.js memory before filtering `lowStockOnly` and slicing pagination (`filtered.slice(...)`), and `GET /admin/reports/profit-loss` loads full period order/item arrays into Node.js memory. Both will degrade under high catalog/order volume.
7. **Health Check Does Not Verify Database:** `/health` always returns `200 OK` even if PostgreSQL is unreachable.
8. **No Customer Auth or Refresh Tokens:** Only static 7-day JWTs exist for Admin/Staff; no OTP login, no session table, no token revocation, no MFA.

---

## 4. Can the Existing Backend Safely Support Rider & Seller Functionality?

### Assessment Verdict: **Partially — Do NOT Bolt High-Frequency Real-Time Delivery Workloads Directly onto Flat Express Routers**

| Option | Evaluation | Verdict |
| :--- | :--- | :--- |
| **Option A: Add everything into existing Express backend** | Reuses existing process, but mixes high-frequency GPS WebSockets, BullMQ dispatch workers, multi-tenant Seller RBAC, and Rider Android auth into a flat Express codebase that lacks DI, module boundaries, Redis, and automated tests — high risk of destabilizing live Bellary Online checkout. | **Not Recommended for Full Ecosystem** |
| **Option B: Rewrite Bellary Online backend in NestJS + build a 2nd DB** | Breaks the rule against unnecessary rewrites and creates severe dual-database sync complexity for products, orders, and customers. | **Rejected** |
| **Option C (Recommended): Co-Existing Modular Platform API (`apps/api` in NestJS) Sharing the SAME PostgreSQL Database + Redis** | Keeps live Bellary Online Storefront API (`/api/v1/*`) completely stable while introducing a dedicated NestJS modular monolith (`apps/api`, routed via Nginx at `/api/v2/*` and `/ws/*`) with BullMQ workers, Socket.IO, Redis GEO, Seller modules, Rider modules, and External Integrations — all backed by **one single PostgreSQL database** with strictly additive, backward-compatible schema migrations. | **Recommended** |

See [SYSTEM_ARCHITECTURE.md](file:///d:/qelvora.in/delivery%20captain/documentation/SYSTEM_ARCHITECTURE.md) and [INTEGRATION_ARCHITECTURE.md](file:///d:/qelvora.in/delivery%20captain/documentation/INTEGRATION_ARCHITECTURE.md) for the complete bridge design between the existing Express API and the new modular platform API.
