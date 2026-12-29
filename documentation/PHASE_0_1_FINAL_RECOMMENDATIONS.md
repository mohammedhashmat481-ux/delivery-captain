# Phase 0.1 — Final Recommendations & Decision Gate

> **Review Status:** Phase 0.1 Read-Only Audit & Architecture Review Complete  
> **Products:** **DeliveryCaptain** (Independent Delivery & Merchant Operations Platform) integrating with **Bellary Online** (Existing Customer Platform — Branding & Existing Code Preserved)  
> **Implementation Status:** **NOT STARTED** — Waiting for Explicit User Approval

---

## 1. Executive Verdict on Phase 0 Architecture

The Phase 0 technical foundation (NestJS modular monolith, PostgreSQL + PostGIS, Split Redis + BullMQ, Socket.IO, React Native + Kotlin Foreground Service, React Seller Web, Double-Entry Ledger, Private S3/GCS KYC) is **directionally strong**, **but** our Phase 0.1 review identified **critical refinements** required before Phase 1 starts:

1. **Enforce Clean Product Boundary (`DeliveryCaptain` vs `Bellary Online`):** Do not fuse DeliveryCaptain code into Bellary Online's storefront repo or replace Bellary Online's branding. Build DeliveryCaptain as an independent product with its own brand identity (`BELLARYONLINE_DESIGN_SYSTEM.md`) and integrate Bellary Online as its first anchor commerce channel via a clean connector.
2. **Isolate Database Schemas Inside One PostgreSQL Cluster:** Avoid a second database server early on, **and** avoid breaking Bellary Online's `public` tables — keep Bellary Online in `public` (20 existing tables preserved) and host all DeliveryCaptain tables inside a dedicated **`deliverycaptain` PostgreSQL schema** (with zero-reset `0000_baseline` verified on staging first).
3. **Fix 8 Database Defects Caught in Review Before Writing Prisma Schemas:**
   - Change `Order ↔ Delivery` from 1:1 to **1:N** (supporting Return Pickups, re-attempts, and split shipments).
   - Add missing models: `payment_transactions`, `refund_transactions`, `cod_settlements`, `rider_duty_sessions`, `product_addon_groups/options`, `order_cancellations`, `delivery_tracking_tokens`.
   - Fix PostgreSQL nullable `UNIQUE` trap on `branch_inventory` (`NULLS NOT DISTINCT`), replace array FK `store_staff.branch_ids` with a join table, enforce typed nullable FKs with `CHECK` constraints on `kyc_reviews`/`payout_accounts`, and keep external WooCommerce orders in `deliverycaptain.fulfilment_orders` so they never corrupt Bellary Online's P&L.
   - Leave `public."User".email` untouched (house DeliveryCaptain identities in `deliverycaptain.dc_users`).
4. **Separate Ops Admin Cleanly:** Preserve Bellary Online's existing 12-page Super Admin (`/admin`) untouched for Bellary Online storefront commerce; build **DeliveryCaptain Operations Console (`apps/operations-admin`)** for Rider KYC, Seller KYC, Live Dispatch Map, Rate Cards, Commissions, Payouts, Support, and External Integrations.
5. **Treat Existing Bellary Online Payment Verification (`CRIT-01`) as a Separate, Explicit Security Track:** Never silently alter existing checkout/payment logic; schedule payment gateway integration (`Razorpay`/`Cashfree`) as an explicit, user-approved workstream in Phase 1A before live multi-vendor traffic.

---

## 2. Recommended Backend & Database Architecture Summary

| Component | Recommended Decision | Rationale |
| :--- | :--- | :--- |
| **Existing Bellary Online (`d:\qelvora.in\bellaryonline`)** | **Preserve as-is** (Express `/api/v1` + React/Vite storefront + existing `/admin`). Apply only explicitly approved security fixes (payment verification, status transition guards, outbox hook) in Phase 1A. | Zero disruption to live `bellaryonline.qelvora.in` customers and branding. |
| **DeliveryCaptain Backend (`apps/api`)** | **New NestJS + Fastify Modular Monolith** (`/api/dc/v1/*`, `/ws/*`) with dual runtime modes (`MODE=api/ws`, `MODE=worker`) + Split Redis (`Redis-Live` + `Redis-Queue`) + BullMQ. | Keeps real-time GPS, WebSockets, BullMQ dispatch, Seller/Rider RBAC, and external webhooks cleanly separated from Express storefront while remaining a reusable independent product. |
| **Database Topology** | **One PostgreSQL 16+ Cluster (+ PostGIS)** with **two logical schemas**: `public` (Bellary Online) and `deliverycaptain` (DeliveryCaptain). | Avoids second DB server cost/complexity today, guarantees ACID safety, prevents schema collision, and lets DeliveryCaptain move to its own DB cluster cleanly in Stage 3 if needed. |
| **Order & Inventory Ownership** | Bellary Online owns commercial `Order`, cart, payment capture, and storefront display; DeliveryCaptain owns `fulfilment_orders`, `deliveries`, seller prep, rider dispatch, OTP/POD/RTO, and pushes status sync back to Bellary Online. Single authoritative stock table per store type. | Eliminates dual-writer status/stock collisions. |
| **External Integrations (Future)** | `ExternalIntegrationsModule` (WooCommerce HMAC webhooks + Partner REST API + outbound sync workers + DLQ) feeding the exact same `deliverycaptain.fulfilment_orders` pipeline. | Zero coupling to Bellary Online; scales smoothly to any external website or OMS. |

---

## 3. Recommended Implementation Sequence (Requires Explicit Approval)

All phases below are **NOT STARTED**. Recommended order maximizes safety and delivers working value incrementally:

1. **Pre-Phase 1 Gate (Discovery & Safety):** Inspect live VPS topology/PG version/backups (read-only), clone live DB to isolated staging, confirm vendor accounts (Payment Gateway, TRAI SMS DLT, Firebase/Play Console, Google Maps, S3/GCS).
2. **Phase 1A — Bellary Online Production Safety & DB Baseline (Staging First):**
   - Establish zero-reset `0000_baseline` Prisma migration on staging clone.
   - Remediate `CRIT-01` (real payment gateway verification — separate approved track), `HIGH-01` (order transition guards), `MED-01`/`MED-02` (RBAC & Redis rate limiting).
3. **Phase 1B — DeliveryCaptain Monorepo & Core Platform Foundation:**
   - Initialize `pnpm` monorepo (`apps/api`, `apps/seller-web`, `apps/rider-android`, `apps/operations-admin`, `packages/shared-types`, `packages/validation`, `packages/config`, `packages/ui-tokens` implementing `BELLARYONLINE_DESIGN_SYSTEM.md`).
   - Provision `deliverycaptain` PostgreSQL schema, Split Redis, Private/Public S3 (MinIO local), unified Auth/RBAC + MFA, Outbox Relay, and Bellary Online Outbox Bridge.
4. **Phase 2 — DeliveryCaptain Seller Web Panel & Ops KYC Foundation:**
   - Seller registration, business KYC (FSSAI/GSTIN/PAN), multi-branch GPS & open/pause/close controls, adaptive Food/Grocery/Retail catalog & relational add-ons, live `/ws/seller` order board, and DeliveryCaptain Ops Console Seller/Rider KYC Review queues.
5. **Phase 3 — DeliveryCaptain Rider Android App (Onboarding, KYC & Native Background GPS):**
   - React Native + TypeScript Android app with DeliveryCaptain design system, Phone OTP login, private KYC upload, Google Play Prominent Disclosure UX, native Kotlin `LocationForegroundService`, and Ops Live Fleet Map.
6. **Phase 4 — Real-Time Dispatch Engine, Offers & Full Delivery Lifecycle:**
   - Atomic Redis+DB dispatch, high-priority ringing FCM offers, geofenced pickup/drop, Pickup Code, CSPRNG Delivery OTP, POD photos, COD collection recording, Failed Delivery & Seller RTO Handover, and automated status sync back to Bellary Online.
7. **Phase 5 — Double-Entry Financial Ledger, Commissions, Payouts & Support:**
   - Rate cards, seller commissions, rider incentives, COD settlements, maker-checker payout batches, reconciliation alerts, unified SOS/Support center, and Audit Log viewer.
8. **Phase 6 — Security Audit, Google Play Closed-Track Approval, `k6` Load Testing & Ballari Pilot:**
   - Execute `LT-01` to `LT-06`, PITR backup restore drill, OWASP/tenant isolation audit, Play Store approval, and controlled pilot launch.
9. **Phase 7 — Multi-City Expansion & WooCommerce / Independent E-Commerce Integrations:**
   - Onboard additional cities, enable PgBouncer/Read Replicas per triggers, and activate WooCommerce & Partner REST API integrations.

---

## 4. Outstanding Questions Requiring Your Decision Before Phase 1

Please confirm your decisions on the following items to unlock Phase 1:

| # | Decision Item | Options / Recommendation |
| :---: | :--- | :--- |
| **Q1** | **Backend & Schema Architecture** | Confirm **DeliveryCaptain NestJS API (`apps/api`)** using an isolated **`deliverycaptain` PostgreSQL schema** on the existing PostgreSQL cluster (single DB server, clean product separation). |
| **Q2** | **Admin Console Boundary** | Confirm preserving Bellary Online's existing `/admin` for storefront commerce and building **DeliveryCaptain Operations Console (`apps/operations-admin`)** under DeliveryCaptain branding for KYC, Dispatch, Payouts, and Integrations. |
| **Q3** | **Existing Payment Verification (`CRIT-01`)** | Confirm whether live `bellaryonline.qelvora.in` currently accepts real online payments or COD-only, and specify preferred payment gateway (**Razorpay** vs **Cashfree** vs **PhonePe PG**) for the separate Phase 1A security remediation. |
| **Q4** | **Live VPS & Staging Readiness** | Confirm PostgreSQL version, PostGIS availability, current backup setup, and whether an isolated **staging environment** is available before any Phase 1 schema work. |
| **Q5** | **Pilot Vertical & Multi-Store Cart Rule** | Confirm pilot vertical sequence (e.g., Retail + Grocery + Food in Ballari), single-store cart for Food, and whether Seller catalog publishes directly into Bellary Online's storefront in Phase 2. |
| **Q6** | **COD & GST Tax Scope** | Confirm COD enabled for third-party sellers from pilot (with rider cash cap + `cod_settlements`) vs prepaid-only pilot, and confirm Indian GST TCS / Section 9(5) requirements. |
| **Q7** | **Mobile Workflow & Cloud Storage** | Confirm **Bare React Native CLI** vs **Expo CNG (Prebuild)** with Kotlin modules, and preferred S3-compatible object storage (AWS S3 / Cloudflare R2 / GCS / DigitalOcean Spaces). |
| **Q8** | **Design System Sign-Off** | Confirm the DeliveryCaptain visual identity & tokens defined in [BELLARYONLINE_DESIGN_SYSTEM.md](file:///d:/qelvora.in/delivery%20captain/documentation/BELLARYONLINE_DESIGN_SYSTEM.md) (preserving Bellary Online's existing storefront branding untouched). |
