# Phase 0.4 — DeliveryCaptain Final System Architecture

> **Status:** **`CONFIRMED`** Master Architecture Blueprint (Pre-Phase 1 Lock)  
> **Product:** **DeliveryCaptain** (`apps/api`, `apps/seller-web`, `apps/rider-android`, `apps/operations-admin`)  
> **Integrated Customer Platform:** **Bellary Online** (`bellaryonline.qelvora.in` — Branding, Storefront, Express `/api/v1`, Super Admin `/admin`, and PostgreSQL `public` schema preserved untouched)  
> **Payment Gateway Status:** **`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`** (Pluggable online payment adapter strictly decoupled from COD accounting)

---

## 1. Master System Architecture Diagram

```mermaid
flowchart TB
    subgraph BO["Bellary Online (Existing — Branding, Code & public Schema Untouched)"]
        BOWeb["Bellary Online Storefront\n(Existing Branding Preserved)"]
        BOAdmin["Bellary Online Super Admin\n(Existing /admin Preserved)"]
        BOApi["Existing Express API\n(/api/v1/*)"]
    end

    subgraph DCApps["DeliveryCaptain Branded Applications (#173B57 / #FF7043 / #249B65)"]
        RiderApp["DeliveryCaptain Rider App\napps/rider-android\n(React Native + Expo CNG + Kotlin FGS)"]
        SellerWeb["DeliveryCaptain Seller Panel\napps/seller-web\n(React + TS Responsive Web)"]
        OpsWeb["DeliveryCaptain Operations Console\napps/operations-admin\n(KYC, Dispatch, COD Cash Desk, Settlements, Carriers)"]
    end

    subgraph Ext["Future External Platforms & 3PL Couriers"]
        WC["WooCommerce & External E-Commerce\n(HMAC Webhooks / Partner REST API)"]
        Carriers["Mode D Third-Party Couriers\n(Pluggable ICarrierAdapter — Provider TBD)"]
    end

    subgraph DCBackend["DeliveryCaptain Modular Monolith — apps/api (NestJS + Fastify)"]
        API["API & WebSocket Nodes\n/api/dc/v1/* + /ws/*\n(Auth/RBAC/MFA, Checkout Decomp,\nSellers, Riders, Ops, Cash Desk)"]
        Workers["BullMQ Worker Nodes\n(Dispatch Engine, GPS Batch Flush,\nFCM/SMS, Carrier Sync, Outbox Relay,\nCOD Aging & Ledger Reconciliation)"]
    end

    subgraph Data["Data & State Layer"]
        PG[("PostgreSQL 16+ + PostGIS\n- public schema: Bellary Online (Untouched)\n- deliverycaptain schema: Marketplace,\n  6-Stage Local COD, 7-State Courier COD,\n  Double-Entry Ledger, Hubs (Deferred), Audit")]
        RedisLive[("Redis-Live\n(GEO Rider Positions, Presence TTL,\nSocket.IO Adapter, Route/Menu Cache)")]
        RedisQueue[("Redis-Queue (AOF + noeviction)\n(BullMQ Queues, Atomic Offer Locks,\nSliding-Window Rate Limits, OTPs)")]
        ObjStore[("Object Storage (MinIO Local / S3 Prod)\n- Private KMS: KYC, POD, COD Receipts, Labels\n- Public CDN: Seller Catalog Media")]
    end

    BOWeb --> BOApi
    BOAdmin --> BOApi
    BOApi -. "Future Outbox / Webhook Bridge" .-> API

    RiderApp -- "HTTPS + WSS" --> API
    SellerWeb -- "HTTPS + WSS" --> API
    OpsWeb -- "HTTPS + WSS" --> API
    RiderApp -- "Direct Presigned Upload" --> ObjStore
    SellerWeb -- "Direct Presigned Upload" --> ObjStore

    WC -- "HMAC Webhooks" --> API
    Workers <--> Carriers
    API --> PG
    Workers --> PG
    API <--> RedisLive
    API <--> RedisQueue
    Workers <--> RedisLive
    Workers <--> RedisQueue
    API --> ObjStore
    Workers --> ObjStore
```

---

## 2. Locked Domain Modules Inside `apps/api` (NestJS + Fastify Modular Monolith)

| Module | Locked Responsibility |
| :--- | :--- |
| `IdentityAuthModule` | Rider Phone+OTP, Seller Auth, Ops Admin TOTP MFA, 15m JWT + SHA-256 rotating refresh tokens (`auth_sessions`), granular RBAC, single active Rider device. |
| `ConfigRiskLimitsModule` | Audited DB-backed configuration (`dc_risk_limits_config`) for all 6 COD/settlement/refund limits; production boot guard rejecting `LOCAL_DEV_TEST_ONLY` limits. |
| `SellersCatalogModule` | Seller onboarding/KYC, multi-branch GPS & open/pause/close controls, adaptive Food/Grocery/Fashion/Electronics/Retail catalogs, relational `product_addon_groups/options`, `branch_inventory` (`NULLS NOT DISTINCT`), `store_staff_branches`. |
| `CheckoutDecompositionModule` | Unified multi-seller cart quoting & atomic decomposition into `CustomerOrderGroup` → `SellerOrders` → `FulfilmentGroups` (Modes A, B, D active at launch; Mode C ready). |
| `RidersLocationModule` | Rider KYC, vehicle capability registry, `rider_duty_sessions`, high-throughput GPS ingestion (`Redis-Live` GEO + capped Stream → BullMQ batch flush to partitioned `rider_location_history`), mock-location anomaly detection. |
| `DispatchAssignmentModule` | Multi-factor workload-protected rider matching (6 job types, incompatibility matrix, JIT food dispatch, COD cash ceiling check, 3-layer atomic Redis+PG locking, offer cascade, manual Ops override). |
| `DeliveryLifecycleModule` | 8 independent state machines, geofenced pickup/drop, Pickup Code, CSPRNG Delivery OTP, POD photos, Failed Delivery, Returns & Reverse Pickup/RTO. |
| `CodCashReconciliationModule` | Local Rider 6-stage COD lifecycle (`cod_collections`, `cod_handover_batches`, physical Ops verification, `CASH_SHORTAGE_DISPUTE`, >24h unhanded cash watchdog) + **separate** 7-state `CourierRemittance` lifecycle (`courier_remittance_batches`, AWB-level deductions/disputes, bank UTR reconciliation). |
| `FinanceLedgerSettlementsModule` | Immutable double-entry ledger (`BIGINT` paise, `PLATFORM_COLLECTION_CLEARING` internal clearing — NOT escrow), `SellerPayable` eligibility gated strictly on verified collections + return reserve, Maker-Checker `SellerSettlement` & `RiderSettlement` batches, partial refunds & compensating reversals, daily reconciliation. |
| `CarriersIntegrationsModule` | Pluggable `ICarrierAdapter` (Mode D 3PL couriers — `MockCarrierAdapter` in Phase 1), `IPaymentAdapter` (`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED` — `MockPaymentAdapter` in Phase 1), `INotificationAdapter` (FCM/SMS), and future WooCommerce / Partner REST HMAC `webhook_inbox` + outbound sync workers. |
| `HubLogisticsModule` *(Deferred Activation)* | Schema & contracts ready for Phase 7 Mode C Consolidation Hubs (`fulfilment_hubs`, `hub_parcels`, `parcel_items`, `hub_manifests`, partial-split cutoff rules). |
| `RealtimeGatewayModule` | Stateless Socket.IO (`/ws/rider`, `/ws/seller`, `/ws/admin`, `/ws/customer`) backed by `Redis-Live` adapter + reconnect `/bootstrap` resync. |
| `AuditObservabilityModule` | Immutable `dc_audit_logs` (with PII redaction), OpenTelemetry tracing, Pino JSON logging, Prometheus metrics, `/health/live` & `/health/ready`. |

---

## 3. Monorepo Structure (`d:\qelvora.in\delivery captain\`)

```text
deliverycaptain/
├── apps/
│   ├── api/                 # NestJS + Fastify Modular Monolith (/api/dc/v1/*, /ws/*, BullMQ workers)
│   ├── seller-web/          # React + TypeScript Responsive Seller Panel (DeliveryCaptain Design System)
│   ├── rider-android/       # React Native + Expo CNG + TypeScript Android App (Kotlin FGS/FCM)
│   └── operations-admin/    # React + TypeScript DeliveryCaptain Operations Console
├── packages/
│   ├── shared-types/        # Canonical enums, 8 state machines, DTOs, WS event contracts
│   ├── validation/          # Shared Zod schemas across API, Web, and Rider Android
│   ├── ui-tokens/           # Shared DeliveryCaptain Design System tokens (#173B57 / #FF7043 / #249B65)
│   └── config/              # Shared TypeScript, ESLint, Prettier, Vitest/Jest configs
├── infrastructure/          # Local Docker Compose (PG16+PostGIS, Split Redis, MinIO), Nginx/CI templates
├── documentation/           # Complete Phase 0 -> Phase 0.4 architecture & decision repository
└── tests/                   # Contract tests, multi-seller COD E2E suites, k6 load-test suites (MLT-01..09)
```

---

## 4. Scalability & Zero-Unverified-Claims Commitment

- Starts cleanly as a **modular monolith** (no premature microservices), scaling via stateless horizontal API/WS/Worker pods, PgBouncer, Read Replicas, partitioned GPS history, and city-keyed Redis GEO.
- No capacity guarantee is claimed without empirical `k6` staging benchmarks (`MLT-01` through `MLT-09`, including multi-seller checkouts, COD cash reconciliation, partial shipments, carrier tracking floods, and WebSocket concurrency).
