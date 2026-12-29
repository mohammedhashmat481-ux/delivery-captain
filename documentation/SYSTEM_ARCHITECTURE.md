# System Architecture — Bellary Online Delivery & E-Commerce Ecosystem

> **Phase:** Phase 0 — Read-Only Audit & Architecture Planning  
> **Core Principle:** **Preserve & Evolve — Do NOT Rewrite Bellary Online From Scratch, and Do NOT Introduce a Second Database.**

---

## 1. Architectural Decision: Co-Existing Modular Platform API on One Shared PostgreSQL Database

Based on our source-code audit of `d:\qelvora.in\bellaryonline`, we evaluated three backend strategies:

| Option | Description | Verdict |
| :--- | :--- | :--- |
| **Option A: Extend existing Express backend directly** | Add Seller, Rider, WebSockets, BullMQ, Redis GEO, KYC, Ledger, and WooCommerce webhooks into `bellaryonline/backend/src/`. | **Rejected for full ecosystem** — Flat Express routers without DI/module isolation or async worker separation risk destabilizing live Bellary Online checkout under high-frequency GPS/dispatch bursts. |
| **Option B: Rewrite Bellary Online + create a 2nd database** | Replace Express completely and create a separate Delivery DB synced via HTTP. | **Rejected** — Unnecessary rewrite of working commerce code and introduces dual-database consistency bugs. |
| **Option C (Recommended): Co-Existing NestJS Modular Monolith (`apps/api`) Sharing the SAME PostgreSQL Database** | Keep live Bellary Online Storefront & existing Admin endpoints (`/api/v1/*`) running untouched on the existing Express service, while deploying a new **NestJS + Fastify + TypeScript Modular Monolith (`apps/api`)** under `/api/v2/*` and `/ws/*` connected to the **exact same PostgreSQL database** (via strictly additive, backward-compatible Prisma migrations) + Redis + BullMQ + Private Object Storage. | **Recommended** |

### Why Option C Is Optimal
1. **Zero Risk to Live Production:** Existing `bellaryonline.qelvora.in` storefront and Super Admin workflows keep operating uninterrupted during development and phased rollout.
2. **Single Source of Truth (One PostgreSQL Database):** Customers, Products, Orders, Sellers, Branches, Riders, Deliveries, Commissions, and Financial Ledger live in one ACID database — zero sync drift.
3. **Right Engine for Real-Time Logistics:** NestJS modular monolith provides strict domain boundaries, Fastify throughput, stateless Socket.IO gateways, BullMQ workers (`MODE=worker`), Redis GEO hot tracking, and shared Zod validation.
4. **Gradual, Optional Consolidation:** Existing Express `/api/v1/*` routes only need minimal targeted fixes (payment verification, additive `outbox_events` write on order creation, RBAC hardening) — zero risky big-bang rewrite.

---

## 2. High-Level Unified Ecosystem Architecture

```mermaid
flowchart TB
    subgraph Clients["4 Ecosystem Applications + External Channels"]
        Storefront["1. Customer Website (Existing)\nbellaryonline.qelvora.in\n(React 19 + Vite PWA)"]
        SuperAdmin["2. Super Admin Panel (Existing + Extended)\n/admin\n(Existing 12 pages + New Ops/KYC/Payout pages)"]
        RiderApp["3. Delivery Partner App (New)\napps/rider-android\n(React Native + Kotlin Location FGS)"]
        SellerWeb["4. Restaurant / Seller Panel (New)\napps/seller-web\n(React + TypeScript Responsive Web)"]
        ExtChannels["Future External Channels\n(WooCommerce, Independent Stores, External OMS)"]
    end

    subgraph Edge["Edge Layer"]
        WAF["TLS / Cloud WAF"]
        Nginx["Nginx Reverse Proxy\n/ -> Storefront & /admin\n/api/v1/* -> Existing Express API\n/api/v2/* & /ws/* -> New NestJS Platform API\n/seller/* -> Seller Web"]
    end

    subgraph Services["Backend Compute Layer (Docker / Cloud)"]
        LegacyAPI["Existing Bellary Online API\n(Express + TS + Prisma)\n/api/v1/* (Preserved)"]
        PlatformAPI["New Platform API & WS Nodes\n(NestJS + Fastify + Socket.IO)\nMODE=api (/api/v2/*, /ws/*)"]
        PlatformWorker["New Background Worker Nodes\n(NestJS + BullMQ)\nMODE=worker (Dispatch, GPS Flush, Push, Ledger, Webhooks)"]
    end

    subgraph Data["Shared Data & Storage Layer (Single PostgreSQL Core)"]
        PgBouncer["PgBouncer Connection Pooler"]
        PG[("Single PostgreSQL 16+ Cluster + PostGIS\n- Existing 20 Bellary Online tables (preserved)\n- New Seller, Branch, Rider, Delivery, Ledger,\n  Outbox, Partitioned GPS & Integration tables")]
        RedisLive[("Redis — Live & Pub/Sub\n(GEO Rider Positions, Presence TTL, Socket.IO Adapter)")]
        RedisQueue[("Redis — Durable Queues & Locks\n(BullMQ, Dispatch Locks, Rate Limits, OTPs)")]
        ObjStore[("Private Object Storage (S3/GCS + KMS)\n- Private Bucket: Rider/Seller KYC Docs, POD Photos\n- Public/CDN Bucket: Product & Store Media")]
    end

    subgraph Providers["Pluggable External Providers"]
        PayGW["Payment Gateway (Razorpay/Cashfree)"]
        FCM["Firebase Cloud Messaging"]
        GMaps["Google Maps Platform"]
        SMS["SMS / WhatsApp OTP Provider"]
        PayoutGW["Payout Provider (Bank/UPI)"]
    end

    Storefront --> WAF
    SuperAdmin --> WAF
    RiderApp --> WAF
    SellerWeb --> WAF
    ExtChannels --> WAF
    RiderApp -- "Direct Presigned Upload" --> ObjStore
    SellerWeb -- "Direct Presigned Upload" --> ObjStore

    WAF --> Nginx
    Nginx --> LegacyAPI
    Nginx --> PlatformAPI

    LegacyAPI --> PgBouncer
    PlatformAPI --> PgBouncer
    PlatformWorker --> PgBouncer
    PgBouncer --> PG

    PlatformAPI <--> RedisLive
    PlatformAPI <--> RedisQueue
    PlatformWorker <--> RedisLive
    PlatformWorker <--> RedisQueue
    PlatformAPI -- "Presigned URLs" --> ObjStore

    LegacyAPI --> PayGW
    PlatformWorker --> FCM
    PlatformAPI --> GMaps
    PlatformWorker --> SMS
    PlatformWorker --> PayoutGW
```

---

## 3. End-to-End Unified Order & Delivery Orchestration

Regardless of whether an order comes from **Bellary Online Storefront**, **Manual Super Admin**, **WooCommerce**, or an **Independent E-Commerce Website**, it flows through one canonical fulfilment pipeline:

```mermaid
sequenceDiagram
    participant Cust as Customer (Bellary Online / External)
    participant OrderSvc as Order Intake (v1 or v2)
    participant Outbox as PostgreSQL + Outbox
    participant Seller as Seller Web (/ws/seller)
    participant Dispatch as Dispatch Worker (BullMQ + Redis GEO)
    participant Rider as Rider Android (/ws/rider + FCM)

    Cust->>OrderSvc: Place Order (Verified Payment or COD)
    OrderSvc->>Outbox: TX: Create Order + Delivery + Outbox(order.created)
    Outbox->>Seller: Push New Order Alert + Audible Chime
    Seller->>Outbox: Accept Order (set prepEtaMins) -> SELLER_ACCEPTED
    Note over Seller,Dispatch: For Food: JIT dispatch scheduled before prep completes.<br/>For Retail/Grocery: Dispatch triggered on READY_FOR_PICKUP.
    Seller->>Outbox: Mark PREPARING -> READY_FOR_PICKUP
    Outbox->>Dispatch: Enqueue dispatch.assign(deliveryId)
    Dispatch->>Rider: Atomic Lock + Offer (WS + High-Priority FCM, 35s TTL)
    Rider->>Outbox: Accept Offer (Idempotency-Key) -> ASSIGNED
    Outbox-->>Seller: Show Assigned Rider + 4-Digit Pickup Code + Live ETA
    Rider->>Outbox: ARRIVED_AT_PICKUP -> PICKED_UP (Pickup Verified)
    Outbox-->>Cust: Order OUT_FOR_DELIVERY + Live Rider Tracking + Delivery OTP
    Rider->>Outbox: ARRIVED_AT_DROP -> Verify Delivery OTP (+ POD) -> DELIVERED
    Outbox->>Outbox: TX: Sync Order=DELIVERED + Post Double-Entry Ledger (Rider Earning, Seller Payable, Commission, COD)
```

---

## 4. New Platform Backend Modular Structure (`apps/api/`)

The new NestJS modular monolith enforces strict internal boundaries (each module exposes facade services or emits transactional outbox events):

| Module | Ownership |
| :--- | :--- |
| `IdentityAuthModule` | Unified token management (Rider phone+OTP, Seller email/phone+OTP, upgraded Admin MFA + granular RBAC, rotating refresh tokens, device binding). |
| `SellersModule` | Seller onboarding & business KYC (FSSAI/GSTIN/PAN), multi-branch management (GPS coordinates, open/close toggles, operating hours), seller staff RBAC. |
| `CatalogExtensionModule` | Multi-seller product/menu management, food customizations/add-ons, branch-level inventory & instant out-of-stock toggles (writing cleanly to shared `Product`/`ProductVariant` + new `BranchInventory` tables). |
| `SellerOrdersModule` | Live seller order board, accept/reject with prep ETA, `PREPARING`/`PACKING`/`READY_FOR_PICKUP` transitions, pickup code generation, RTO handover confirmation. |
| `RidersModule` | Rider profile, KYC document presigned uploads, vehicle capability registry, expiry tracking, duty status (`OFFLINE`/`ONLINE`/`ON_DELIVERY`), `/bootstrap` snapshot. |
| `ZonesGeoModule` | Multi-city/state hierarchy + PostGIS service-area polygons & geofence validation (coexisting with Bellary Online's PIN-prefix `DeliveryZone` table). |
| `LocationIngestionModule` | High-frequency GPS ingestion over Socket.IO + REST batch fallback, mock-location/speed anomaly detection, Redis GEO hot state, buffered batch flush to partitioned PostgreSQL telemetry. |
| `DispatchModule` | Candidate matching (zone, vehicle weight/vertical, proximity, fairness), distributed Redis locks, timed offer cascades, escalation to Super Admin. |
| `DeliveryLifecycleModule` | Server-authoritative delivery state machine, stops, pickup verification, CSPRNG Delivery OTP verification, POD photo upload, Failed Delivery & RTO lifecycle, and automatic sync back to Bellary Online `Order.status`. |
| `RealtimeGatewayModule` | Stateless Socket.IO namespaces (`/ws/rider`, `/ws/seller`, `/ws/admin`, `/ws/customer`) backed by `Redis-Live` adapter. |
| `NotificationsModule` | FCM high-priority push, pluggable SMS/WhatsApp provider (replacing `ConsoleNotificationProvider`), event deduplication. |
| `FinanceLedgerModule` | Double-entry ledger for **Rider earnings/incentives/COD** AND **Seller revenue/commissions/refunds/TCS**, plus maker-checker payout batches & pluggable `PayoutProvider`. |
| `SupportModule` | Unified support tickets & live-delivery SOS for Riders, Sellers, and Customers. |
| `AdminOpsModule` | Backend APIs (`/api/v2/admin/*`) powering the new sections added to the existing Super Admin Panel (KYC review, Seller review, Live Dispatch Map, Rate Cards, Commissions, Payouts, Support, Audit Log Viewer). |
| `ExternalIntegrationsModule` | Future WooCommerce, independent e-commerce, and external OMS adapters (webhooks, HMAC verification, inbox idempotency, outbound status sync). |

---

## 5. Recommended Workspace & Repository Structure

**Important Phase 0 Constraint:** Do **NOT** move, rename, or restructure `d:\qelvora.in\bellaryonline` during Phase 0. Keep existing Bellary Online untouched in its repository while building the new ecosystem platform cleanly in its monorepo workspace (`d:\qelvora.in\delivery captain`), sharing contracts via packages and sharing PostgreSQL/Nginx at the infrastructure layer:

```text
Existing Repository (Untouched in Phase 0):
d:\qelvora.in\bellaryonline\
├── frontend/                 # Existing Customer Storefront + Existing Super Admin Panel (/admin)
└── backend/                  # Existing Express /api/v1 Storefront & Commerce Admin API

New Ecosystem Monorepo (d:\qelvora.in\delivery captain\):
├── apps/
│   ├── rider-android/        # NEW: React Native + TypeScript + Kotlin Android Delivery Partner App
│   ├── seller-web/           # NEW: React + TypeScript Responsive Restaurant / Seller Management Panel
│   ├── api/                  # NEW: NestJS Modular Monolith (/api/v2/*, /ws/*, BullMQ workers)
│   └── operations-admin/     # OPTIONAL: Shared admin UI micro-modules / standalone Ops Control Room
│                             # (New Rider/Seller/Dispatch/Payout views can be embedded into existing
│                             #  bellaryonline/frontend/src/admin or mounted seamlessly under /admin/ops/*)
├── packages/
│   ├── shared-types/         # Canonical domain enums, DTOs, order/delivery state types, WS contracts
│   ├── validation/           # Shared Zod schemas across rider-android, seller-web, api, and admin
│   └── config/               # Shared TypeScript, ESLint, Prettier, and test presets
├── infrastructure/           # Docker Compose (PG+PostGIS, Split Redis, MinIO), Nginx routing templates, observability
├── documentation/            # Phase 0 audit, architecture, database, API, security, scalability & roadmap docs
└── tests/                    # Cross-platform E2E tests, contract tests, and k6 load testing suites
```

### How Existing Super Admin Integrates Without Rebuilding It
- In **Phase 1–2**, new Super Admin pages (Riders/KYC, Sellers/Stores, Live Dispatch, Commissions, Payouts, Support, Audit Logs) can either be added directly as lazy-loaded modules inside `bellaryonline/frontend/src/admin/` calling `/api/v2/admin/*`, OR served cleanly under `/admin/ops/*` sharing the exact same design system and authenticated Admin session — preserving 100% of the existing 12 Admin pages untouched.
