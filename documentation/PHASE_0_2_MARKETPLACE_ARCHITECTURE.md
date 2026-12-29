# Phase 0.2 — DeliveryCaptain Unified Marketplace Architecture

> **Phase:** Phase 0.2 — Unified Marketplace Checkout & Category-Based Fulfilment Architecture (Documentation-Only)  
> **Product Identity:** **DeliveryCaptain** (Independent Multi-Vendor Marketplace Delivery & Fulfilment Management Platform)  
> **Integrated Storefront:** **Bellary Online** (`bellaryonline.qelvora.in` — Existing branding, storefront code, Express backend, Super Admin, and `public` DB schema preserved untouched)

---

## 1. Executive Architecture Summary

DeliveryCaptain evolves from a single-workflow rider dispatch system into a **full multi-category marketplace fulfilment & logistics platform** capable of supporting **Swiggy/Zomato-style instant local delivery** alongside **Flipkart-style multi-seller retail, consolidation hubs, and third-party courier shipping** — all behind **one unified customer checkout experience**.

### Core Architectural Mandate
1. **Unified Customer Experience:** A customer on Bellary Online can browse Food, Groceries, Clothing, Electronics, and General Retail from multiple sellers, complete **one single checkout**, and track all resulting shipments in one place — with **honest, category-accurate delivery promises** whenever items arrive separately.
2. **Heterogeneous Backend Fulfilment:** Internally, one checkout is **never** treated as one physical delivery. Checkout decomposes into a **Parent Order Group → Seller Orders → Category-Based Fulfilment Groups → Parcels / Shipments → Delivery Jobs or Carrier Shipments**.
3. **Four First-Class Fulfilment Modes:**
   - **Mode A (`INSTANT_DELIVERY`):** Restaurants, hot food, ready-to-eat, urgent local orders.
   - **Mode B (`LOCAL_STORE_DELIVERY`):** Vegetables, fruits, milk, groceries, nearby retail.
   - **Mode C (`HUB_CONSOLIDATED_SHIPMENT`):** Clothing, fashion, electronics, general retail (multi-seller consolidation at hubs when operationally justified).
   - **Mode D (`THIRD_PARTY_SHIPPING`):** WooCommerce, external e-commerce platforms, and sellers dispatching via independent couriers.
4. **Asset-Light First, Hub-Ready by Design:** DeliveryCaptain does **not** assume it owns physical warehouses on Day 1. The architecture supports **Option 1 (Seller Direct → Third-Party Courier)** from launch and seamlessly activates **Option 2 (Seller → DeliveryCaptain/Partner Consolidation Hub)** per city/service area when order density justifies hub investment.

---

## 2. System-Wide Architecture Topology

```mermaid
flowchart TB
    subgraph Channels["Customer & External Order Channels"]
        BO["Bellary Online Storefront\n(Existing Branding Preserved)\nUnified Multi-Seller Cart & Tracking"]
        BOAdmin["Bellary Online Super Admin\n(Existing /admin Preserved)"]
        WC["Future WooCommerce &\nIndependent E-Commerce Websites"]
    end

    subgraph DCApps["DeliveryCaptain Branded Applications (#173B57 / #FF7043)"]
        SellerWeb["DeliveryCaptain Seller Panel\n(Food, Grocery, Retail, Hub/Courier Dispatch)"]
        RiderApp["DeliveryCaptain Rider Android App\n(Instant, Local, First-Mile, Last-Mile, Reverse)"]
        OpsConsole["DeliveryCaptain Operations Console\n(Sellers, Riders, Hubs, Dispatch, Carriers, Finance)"]
    end

    subgraph Core["DeliveryCaptain Modular Monolith (NestJS + Fastify + BullMQ + Socket.IO)"]
        CheckoutOrch["Unified Checkout & Order Decomposition Engine\n(OrderGroup -> SellerOrders -> FulfilmentGroups)"]
        FulfilRouter["Category Fulfilment Router\n(Mode A | Mode B | Mode C | Mode D)"]
        DispatchEng["Intelligent Delivery Assignment Engine\n(Workload-Protected Rider Matching)"]
        HubMgr["Hub & Parcel Consolidation Module\n(Scan, Sort, Consolidate, Manifest, Transfer)"]
        CarrierMgr["External Carrier & Commerce Adapters\n(Pluggable 3PL Couriers + WooCommerce)"]
        FinanceEng["Immutable Double-Entry Financial Engine\n(Parent Payment, Splits, Refunds, Settlements)"]
        StateCoord["Multi-Entity State Machine Coordinator\n(Transactional Outbox + Idempotency)"]
    end

    subgraph Data["Infrastructure Layer"]
        PG[("PostgreSQL + PostGIS\n- public schema: Bellary Online (Untouched)\n- deliverycaptain schema: Marketplace & Logistics")]
        Redis[("Split Redis\nRedis-Live (GEO, WS, Cache)\nRedis-Queue (BullMQ, Locks, Rate Limits)")]
        ObjStore[("Object Storage\nPrivate KMS (KYC, POD, Labels)\nPublic CDN (Catalog Media)")]
    end

    BO -- "Checkout & Status Sync" --> CheckoutOrch
    WC -- "HMAC Webhooks / Partner API" --> CarrierMgr
    CarrierMgr --> CheckoutOrch
    SellerWeb --> Core
    RiderApp --> Core
    OpsConsole --> Core
    BOAdmin -. "Nav / SSO Link" .-> OpsConsole

    CheckoutOrch --> FulfilRouter
    FulfilRouter --> DispatchEng
    FulfilRouter --> HubMgr
    FulfilRouter --> CarrierMgr
    Core --> StateCoord
    Core --> FinanceEng
    Core --> PG
    Core <--> Redis
    Core --> ObjStore
```

---

## 3. Strict Product & Brand Separation

| Dimension | Bellary Online (Existing) | DeliveryCaptain (Independent Product) |
| :--- | :--- | :--- |
| **Role** | Customer-facing storefront & e-commerce brand (`bellaryonline.qelvora.in`). | Multi-vendor delivery, seller operations, hub logistics, carrier & rider platform. |
| **Branding** | Existing *BellaryNow* / *Bellary Online* visual identity — **preserved untouched**. | Dedicated DeliveryCaptain visual identity (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`) in [DELIVERYCAPTAIN_DESIGN_SYSTEM.md](file:///d:/qelvora.in/delivery%20captain/documentation/DELIVERYCAPTAIN_DESIGN_SYSTEM.md). |
| **Admin Portal** | Existing Bellary Online Super Admin (`/admin`) preserved for storefront commerce. | Separate **DeliveryCaptain Operations Console** (`apps/operations-admin`) for Sellers, Riders, Hubs, Dispatch, Carriers, Settlements & Audit Logs. |
| **Backend & Schema** | Existing Express `/api/v1/*` + PostgreSQL `public` schema (untouched in Phase 0.2). | DeliveryCaptain NestJS Modular Monolith (`/api/dc/v1/*`, `/ws/*`) + isolated PostgreSQL `deliverycaptain` schema. |
| **Multi-Platform Growth** | Anchor integrated customer storefront. | Designed to onboard WooCommerce, independent e-commerce sites, and multi-city marketplaces cleanly. |

---

## 4. Modular Monolith & Scalability Strategy (No Premature Microservices)

DeliveryCaptain starts as a **single NestJS Modular Monolith** deployed with separated runtime roles (`MODE=api`, `MODE=ws`, `MODE=worker`) backed by:
- **PostgreSQL + PostGIS** (with PgBouncer connection pooling as concurrency grows, Read Replicas for reporting/catalog, and range-partitioned GPS telemetry).
- **Split Redis:** `Redis-Live` (GEO rider index, presence TTLs, Socket.IO pub/sub adapter, route/menu cache) and `Redis-Queue` (`noeviction` + AOF for BullMQ queues, distributed assignment locks, OTPs, sliding-window rate limits).
- **Transactional Outbox + Idempotency:** Guarantees at-least-once event propagation across Parent Order → Seller Orders → Hub Scans → Rider Dispatch → Carrier Sync → Ledger Postings, with dead-letter queues (DLQ) for failed external calls.
- **No Unverified Capacity Guarantees:** All throughput, concurrency, and latency numbers MUST be empirically established via `k6` load testing in a production-mirror staging environment covering all 9 marketplace load scenarios (detailed in [PHASE_0_2_FINAL_RECOMMENDATIONS.md](file:///d:/qelvora.in/delivery%20captain/documentation/PHASE_0_2_FINAL_RECOMMENDATIONS.md)).

---

## 5. Phase 0.2 Documentation Index

| Document | Focus |
| :--- | :--- |
| [UNIFIED_CHECKOUT_ARCHITECTURE.md](file:///d:/qelvora.in/delivery%20captain/documentation/UNIFIED_CHECKOUT_ARCHITECTURE.md) | Multi-seller cart decomposition, parent-child orders, delivery promises, COD & cancellation rules. |
| [CATEGORY_BASED_FULFILMENT.md](file:///d:/qelvora.in/delivery%20captain/documentation/CATEGORY_BASED_FULFILMENT.md) | Detailed design of Modes A, B, C, and D with routing decision matrix. |
| [ORDER_AND_SHIPMENT_STATE_MACHINES.md](file:///d:/qelvora.in/delivery%20captain/documentation/ORDER_AND_SHIPMENT_STATE_MACHINES.md) | 8 independent state machines, valid transitions, partial delivery & cancellation semantics. |
| [WAREHOUSE_AND_HUB_ARCHITECTURE.md](file:///d:/qelvora.in/delivery%20captain/documentation/WAREHOUSE_AND_HUB_ARCHITECTURE.md) | Option 1 (Direct 3PL) vs Option 2 (Consolidation Hubs), scanning, manifests, transfers & reverse logistics. |
| [DELIVERY_ASSIGNMENT_ARCHITECTURE.md](file:///d:/qelvora.in/delivery%20captain/documentation/DELIVERY_ASSIGNMENT_ARCHITECTURE.md) | Multi-factor assignment engine, rider workload protection, atomic locks & failure/RTO handling. |
| [MARKETPLACE_DATABASE_DESIGN.md](file:///d:/qelvora.in/delivery%20captain/documentation/MARKETPLACE_DATABASE_DESIGN.md) | Full `deliverycaptain` PostgreSQL schema covering all marketplace, hub, carrier, ledger & return entities. |
| [MARKETPLACE_FINANCIAL_FLOW.md](file:///d:/qelvora.in/delivery%20captain/documentation/MARKETPLACE_FINANCIAL_FLOW.md) | Parent payment splits, commissions, hub/carrier fees, partial refunds, COD & tax review checklist. |
| [CUSTOMER_SELLER_RIDER_WORKFLOWS.md](file:///d:/qelvora.in/delivery%20captain/documentation/CUSTOMER_SELLER_RIDER_WORKFLOWS.md) | UX & operational journeys across Customer, Seller Panel, Rider App (6 job types), and Ops Console. |
| [EXTERNAL_CARRIER_INTEGRATION.md](file:///d:/qelvora.in/delivery%20captain/documentation/EXTERNAL_CARRIER_INTEGRATION.md) | Pluggable carrier adapters, AWB/labels, HMAC webhooks, tracking sync, retries & WooCommerce bridge. |
| [DELIVERYCAPTAIN_DESIGN_SYSTEM.md](file:///d:/qelvora.in/delivery%20captain/documentation/DELIVERYCAPTAIN_DESIGN_SYSTEM.md) | Independent DeliveryCaptain visual system (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`). |
| [PHASE_0_2_FINAL_RECOMMENDATIONS.md](file:///d:/qelvora.in/delivery%20captain/documentation/PHASE_0_2_FINAL_RECOMMENDATIONS.md) | Executive blueprint, load-test plan, risks, rollout sequence & decisions needed before Phase 1. |
