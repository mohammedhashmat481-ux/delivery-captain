# Phase 0.1 — Architecture Review (DeliveryCaptain + Bellary Online)

> **Review Type:** Read-Only Principal Architect Peer Review  
> **Inspected Documents:** `SYSTEM_ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `RISKS_AND_DEPENDENCIES.md` + Source-Verified Bellary Online Audit (`d:\qelvora.in\bellaryonline`)  
> **Critical Product Boundary:** **DeliveryCaptain** is an independent software product (Rider Android App, Seller/Restaurant Web Panel, Delivery/Dispatch/Ledger Backend, DeliveryCaptain Operations Console). **Bellary Online** (`bellaryonline.qelvora.in`, branded *BellaryNow*) is the existing customer-facing e-commerce platform integrating with DeliveryCaptain. **Bellary Online's branding, customer storefront, and existing Super Admin Panel must NOT be renamed or overwritten.**

---

## 1. Classification of Inputs: Verified Facts vs Assumptions

### Verified Facts (Confirmed in Local Codebase & Phase 0 Docs)
- Bellary Online's live repository (`d:\qelvora.in\bellaryonline`) consists of a **React 19 + Vite + Tailwind v4 SPA** (`frontend/`) hosting both the customer storefront and the 12-page Super Admin Panel (`/admin`), backed by an **Express 4.21 + TypeScript + PostgreSQL + Prisma 6.4.1** REST API (`backend/`) mounted at `/api/v1/*`.
- Bellary Online currently has **zero** seller/restaurant/branch entities, **zero** rider/GPS/WebSocket/Redis/BullMQ components, **zero** customer authentication endpoints, **no** `prisma/migrations/` folder, and **no** payment gateway verification on non-COD checkout (`orders.routes.ts`).
- `SYSTEM_ARCHITECTURE.md` proposed **Option C**: keeping Bellary Online's Express `/api/v1` running while adding a co-existing NestJS + Fastify `/api/v2` + `/ws` backend sharing the same PostgreSQL database.

### Assumptions (Must Be Validated Before Phase 1)
- **A-01:** Live `bellaryonline.qelvora.in` runs behind Nginx on a single VPS with PostgreSQL accessible locally and sufficient spare RAM/CPU for staging or initial co-hosted services *(unverified — VPS/Nginx configs are not in the repository)*.
- **A-02:** PostgreSQL on the VPS is version 15+ and permits installing the `PostGIS` extension *(unverified)*.
- **A-03:** Bellary Online will remain the first integrated customer storefront, while DeliveryCaptain will later onboard WooCommerce and independent stores as independent tenants.

---

## 2. Critical Review of the Proposed Architecture (Issues Found in Phase 0)

Do not assume Phase 0's `SYSTEM_ARCHITECTURE.md` is automatically optimal. Our peer review uncovered **five concrete architectural flaws/ambiguities** in Phase 0 that must be resolved before Phase 1:

### Finding ARC-01: Product Boundary & Schema Coupling Risk
- **Phase 0 Problem:** `SYSTEM_ARCHITECTURE.md` coupled DeliveryCaptain's new NestJS backend tightly into Bellary Online's internal tables (`Product`, `Order`, `User`) and suggested embedding DeliveryCaptain UI pages directly inside `bellaryonline/frontend/src/admin/`.
- **Why This Is Risky:** Because **DeliveryCaptain is an independent product**, tightly fusing DeliveryCaptain's core code and tables into Bellary Online's storefront schema makes it harder to onboard WooCommerce/independent websites later and risks accidental regressions in Bellary Online whenever DeliveryCaptain evolves.
- **Resolution:** Enforce a clean **product boundary**:
  - **Bellary Online** remains the independent customer storefront + commerce admin (`public` schema in PostgreSQL, `/api/v1/*`, existing branding preserved).
  - **DeliveryCaptain** operates as an independent modular platform (`deliverycaptain` PostgreSQL schema or clearly isolated domain tables, `/api/dc/v1/*` + `/ws/*`, DeliveryCaptain branding) with a clean **Bellary Online Connector** (outbox/webhook bridge) alongside future WooCommerce & Partner REST connectors.

### Finding ARC-02: Duplicate & Conflicting Authentication Paths
- **Phase 0 Problem:** Phase 0 kept `POST /api/v1/auth/admin/login` (7-day JWT in Express, `localStorage`) alongside `POST /api/v2/auth/admin/login` (15m JWT + rotating refresh + TOTP MFA in NestJS).
- **Risk:** Admins would face split sessions, inconsistent security postures (weak 7-day non-revocable token on `/api/v1` vs strong MFA token on `/api/v2`), and duplicated user-management code.
- **Resolution:**
  - Keep **Bellary Online's** existing `/admin` auth intact during Phase 0/1A while hardening its session security as a dedicated Bellary Online security fix.
  - Give **DeliveryCaptain** its own clean, unified identity & RBAC realm (`IdentityAuthModule`) for **Riders** (Phone + OTP), **Sellers** (Email/Phone + Password/OTP), and **DeliveryCaptain Ops Admins** (Email + Password + TOTP MFA).
  - Optional later SSO link allows a Bellary Online Super Admin to open DeliveryCaptain Operations Console seamlessly via a short-lived signed SSO handoff without duplicating auth logic across two backends.

### Finding ARC-03: Order Ownership & Status Synchronization Collision
- **Phase 0 Problem:** `SYSTEM_ARCHITECTURE.md` proposed DeliveryCaptain updating `Order.status` directly while Bellary Online's existing `PATCH /api/v1/admin/orders/:id` STILL allows any `ADMIN` or `STAFF` to freely jump `Order.status` to any state (`DELIVERED`, `CANCELLED`, etc.).
- **Risk:** If a Bellary Online staff member clicks `DELIVERED` or `CANCELLED` in the existing `/admin/orders/:id` panel while a DeliveryCaptain rider is mid-delivery, both systems diverge — breaking OTP verification, rider payouts, and stock counts!
- **Resolution — Strict Single-Writer Ownership Contract:**
  - **Bellary Online owns Commercial Order State:** Cart, pricing, coupons, GST, customer payment capture, and customer storefront order display (`Order`).
  - **DeliveryCaptain owns Fulfilment & Delivery State:** Seller acceptance/prep (`FulfilmentJob` / `SellerOrder`) and Rider dispatch/pickup/OTP drop/RTO (`Delivery`).
  - Once an Order is dispatched to DeliveryCaptain, **DeliveryCaptain is the sole writer of fulfilment progression**, pushing mapped status updates (`PROCESSING`, `PACKED`, `OUT_FOR_DELIVERY`, `DELIVERED`) to Bellary Online via an idempotent status-sync webhook/outbox handler. Cancellation requests from Bellary Online Admin/Customer must call DeliveryCaptain's `POST /cancel` API first (which succeeds atomically pre-pickup or triggers RTO post-pickup) rather than mutating DB status blindly.

### Finding ARC-04: Duplicate Inventory & Catalog Responsibility
- **Phase 0 Problem:** Bellary Online Express checkout decrements `Product.stockQty` / `ProductVariant.stockQty`, while Phase 0 introduced `branch_inventory.stock_qty` edited by Seller Web — creating **two conflicting stock counters**.
- **Resolution:** Define one explicit inventory ownership rule per integration mode:
  - **Mode 1 (Bellary Online Native Multi-Vendor Sellers):** Seller Panel manages branch-level stock (`branch_inventory`), and Bellary Online checkout reads/decrements via the unified inventory lock (or for single-branch legacy BellaryNow store, `Product.stockQty` remains authoritative until cutover).
  - **Mode 2 (External WooCommerce / Independent Websites):** External store owns its own catalog & stock; DeliveryCaptain only receives confirmed fulfilment orders (zero catalog duplication!).

### Finding ARC-05: Ambiguity Between Bellary Online Super Admin vs DeliveryCaptain Operations Admin
- **Phase 0 Problem:** Phase 0 listed `apps/operations-admin/` as "optional" while also proposing to add 10+ new pages into `bellaryonline/frontend/src/admin/`.
- **Resolution:** Separate concerns cleanly:
  - **Bellary Online Super Admin (`/admin` in `bellaryonline/frontend`):** Preserved untouched for Bellary Online storefront commerce (Products, Stock, Categories, Storefront Orders, Bookings, Returns, Coupons, Homepage Ads, P&L).
  - **DeliveryCaptain Operations Console (`apps/operations-admin`):** Standalone DeliveryCaptain-branded web portal for **Rider KYC & Fleet**, **Seller KYC & Stores**, **Live Dispatch Map**, **Delivery Rate Cards & Commissions**, **Rider/Seller Payouts**, **Support/SOS**, **External Integrations (WooCommerce)**, and **Audit Logs**. Link directly from Bellary Online Admin sidebar ("Open DeliveryCaptain Ops") so existing Bellary Online code stays clean and DeliveryCaptain remains a reusable product.

---

## 3. Comparative Evaluation of Backend Architecture Alternatives

Is a separate NestJS backend genuinely necessary, or should we extend Express?

| Criterion | Alternative 1: Extend Existing Express Backend In-Place | Alternative 2 (Refined Phase 0.1 Recommendation): Co-Existing DeliveryCaptain NestJS API on Shared PostgreSQL Cluster (Isolated `deliverycaptain` Schema) | Alternative 3: Fully Separate DeliveryCaptain DB + Strict HTTP/Webhook Only |
| :--- | :--- | :--- | :--- |
| **Risk to Live Bellary Online** | **High** — Mixing Socket.IO GPS, BullMQ workers, Seller RBAC, and Rider auth into flat Express routers risks storefront outages. | **Very Low** — Existing Express `/api/v1` stays untouched; DeliveryCaptain runs in its own NestJS process (`apps/api` + workers). | **Very Low** — Zero shared process or DB. |
| **Independent Product Reusability (`DeliveryCaptain`)** | **Poor** — Permanently tangled with Bellary Online Express code. | **High** — Clean NestJS modular monolith in its own repo + its own `deliverycaptain` PostgreSQL schema; can be moved to its own DB server later with zero code rewrite! | **Highest** — Physically separate DB from Day 1. |
| **Operational & Infra Cost (Early Stage)** | Lowest (1 process, 1 DB). | **Low-Moderate** (1 PostgreSQL cluster with 2 logical schemas, 1 Redis split, 2 Node runtimes). | Higher (2 PostgreSQL clusters, cross-DB reconciliation, higher VPS/cloud bill). |
| **Data Consistency & Joins** | Native ACID transactions. | **ACID within same PG cluster** + clean logical boundary via `outbox_events` & Bellary Online adapter. | Eventual consistency only; requires distributed sagas for every order/refund. |
| **Suitability for High-Frequency GPS & WebSockets** | Poor without major Express refactor (no DI, no native WS/worker architecture). | **Excellent** — Fastify adapter, stateless Socket.IO + Redis adapter, isolated BullMQ worker pods. | Excellent. |

### Verdict: **Alternative 2 (Refined) Is Strongly Recommended**
Deploying **DeliveryCaptain** as an independent **NestJS + Fastify Modular Monolith (`apps/api`)** using a dedicated **`deliverycaptain` PostgreSQL schema inside the existing PostgreSQL cluster** (avoiding a second database server while preserving strict logical ownership):
1. Justifies a separate backend because DeliveryCaptain is an **independent product** requiring WebSockets, BullMQ workers, Redis GEO, and multi-tenant isolation that the existing flat Express storefront API cannot safely absorb.
2. Keeps **one PostgreSQL server** (no second database infrastructure overhead) while preventing schema entanglement with Bellary Online's `public` schema.
3. Allows Bellary Online to integrate via a lightweight, clean **Bellary Online Integration Adapter** — using the exact same canonical DeliveryCaptain pipeline that WooCommerce and independent e-commerce sites will use in Phase 7!

---

## 4. Integration Boundary Diagram (Refined)

```mermaid
flowchart TB
    subgraph BO["Bellary Online (Existing Product — Branding & Code Preserved)"]
        BOWeb["Customer Storefront\n(BellaryNow UI)"]
        BOAdmin["Existing Super Admin\n(/admin — 12 Commerce Pages)"]
        BOApi["Existing Express API\n(/api/v1/*)"]
    end

    subgraph DC["DeliveryCaptain (Independent Product — Own Brand Identity)"]
        RiderApp["DeliveryCaptain Rider App\n(Android React Native + Kotlin FGS)"]
        SellerWeb["DeliveryCaptain Seller Panel\n(React + TypeScript Web)"]
        OpsWeb["DeliveryCaptain Ops Console\n(React + TypeScript Web)"]
        DCApi["DeliveryCaptain NestJS API & WS\n(/api/dc/v1/*, /ws/*)"]
        DCWorker["DeliveryCaptain BullMQ Workers\n(Dispatch, GPS Flush, Push, Ledger, Sync)"]
    end

    subgraph Ext["Future External Channels"]
        WC["WooCommerce Stores"]
        Indep["Independent Websites / OMS"]
    end

    subgraph Data["Shared Infrastructure (Logical Schema Isolation)"]
        PG[("Single PostgreSQL Cluster + PostGIS\n- Schema: public (Owned by Bellary Online)\n- Schema: deliverycaptain (Owned by DeliveryCaptain)")]
        Redis[("Split Redis\nRedis-Live (GEO/WS) + Redis-Queue (BullMQ/Locks)")]
        S3[("Object Storage\nPrivate KMS (KYC/POD) + Public CDN")]
    end

    BOWeb --> BOApi
    BOAdmin --> BOApi
    BOAdmin -. "SSO / Nav Link" .-> OpsWeb
    BOApi -->|"public.* + Outbox Bridge"| PG

    RiderApp --> DCApi
    SellerWeb --> DCApi
    OpsWeb --> DCApi
    WC -- "HMAC Webhooks" --> DCApi
    Indep -- "Signed Partner API" --> DCApi

    DCApi -->|"deliverycaptain.*"| PG
    DCWorker -->|"deliverycaptain.* + Status Sync"| PG
    DCApi <--> Redis
    DCWorker <--> Redis
    DCApi --> S3
```

---

## 5. Unresolved Questions & Items Requiring User Approval

1. **Product & Admin Separation Approval:** Approve keeping Bellary Online's existing `/admin` untouched for storefront commerce and building **DeliveryCaptain Operations Console (`apps/operations-admin`)** under DeliveryCaptain's brand for Rider/Seller KYC, Live Dispatch, Payouts, and Integrations.
2. **PostgreSQL Multi-Schema Approval:** Approve hosting DeliveryCaptain tables in a dedicated `deliverycaptain` schema inside the existing PostgreSQL database instance (single DB server, clean logical isolation, portable to a separate DB cluster in the future).
3. **Catalog Strategy for Bellary Online Multi-Vendor:** Decide whether new Restaurants/Sellers onboarded into DeliveryCaptain will publish their catalog into Bellary Online's customer storefront (`public."Product"` synced/linked) in Phase 2, OR whether Phase 1–2 focuses first on fulfilment/delivery for existing Bellary Online orders + Seller order acceptance.
