# Phase 0.2 — Final Recommendations, Load-Test Plan & Decision Gate

> **Phase:** Phase 0.2 — Documentation-Only Architecture Finalization  
> **Products:** **DeliveryCaptain** (Independent Multi-Vendor Marketplace Delivery & Fulfilment Platform) + **Bellary Online** (Existing Customer Platform — Preserved Untouched)  
> **Implementation Status:** **NOT STARTED** — Waiting for Explicit Stakeholder Review & Approval

---

## 1. Executive Blueprint Summary

Phase 0.2 establishes a production-grade marketplace architecture uniting **Swiggy/Zomato-style instant local delivery** and **Flipkart-style multi-seller retail, consolidation hubs, and third-party courier shipping** behind one seamless customer checkout:

1. **Unified Customer Checkout → Parent-Child Order Decomposition:** One customer checkout payment creates 1 `CustomerOrderGroup`, N `SellerOrders` (one per seller branch), and category-driven `FulfilmentGroups` across **4 Fulfilment Modes** (`INSTANT_DELIVERY`, `LOCAL_STORE_DELIVERY`, `HUB_CONSOLIDATED_SHIPMENT`, `THIRD_PARTY_SHIPPING`), with honest separate delivery ETAs and unified tracking.
2. **Eight Dedicated State Machines:** Separate server-enforced lifecycles for Parent Order Group, Seller Order, Fulfilment Group, Parcel, Shipment, Delivery Job, Payment, and Refund — preventing partial-delivery bugs and invalid status jumps.
3. **Asset-Light Logistics Path (No Premature Warehouse Capex):** Launch retail on **Option 1 (Seller Direct → Pluggable 3PL Carrier via `ICarrierAdapter`)** alongside Mode A/B local riders; activate **Option 2 (Owned or Partner Consolidation Hubs)** per service zone only when multi-seller retail density justifies hub investment.
4. **Rider Workload Protection:** Strict job-type compatibility matrix prevents chaining unrelated restaurants by default, forbids mixing hot food with slow parcel hub runs, enforces vehicle weight/volume/thermal-bag checks, and caps COD cash-in-hand exposure.
5. **Financial & Schema Safety:** Dedicated **`deliverycaptain` PostgreSQL schema** (leaving Bellary Online's `public` schema untouched), immutable double-entry ledger in `BIGINT` paise handling partial cancellations/refunds/COD/commissions/hub/carrier fees cleanly, and explicit CA/tax review gates for Indian GST/TCS/Section 9(5).
6. **Independent DeliveryCaptain Brand Identity:** Dedicated [DELIVERYCAPTAIN_DESIGN_SYSTEM.md](file:///d:/qelvora.in/delivery%20captain/documentation/DELIVERYCAPTAIN_DESIGN_SYSTEM.md) (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`) across Seller Panel, Rider Android App, and Operations Console — while preserving Bellary Online's branding and existing Super Admin untouched.

---

## 2. Recommended Phased Delivery Sequence (All NOT STARTED)

| Phase | Scope & Business Value | Key Operational Gate |
| :--- | :--- | :--- |
| **Phase 1A** | **Bellary Online Safety & DB Baseline (Staging First):** Zero-reset `0000_baseline`, separate approved remediation of existing `CRIT-01` payment verification, `HIGH-01` status guards, Redis rate limit, VPS backup/PITR verification. | Live storefront regression passes; zero DB reset; staging PITR restore verified. |
| **Phase 1B** | **DeliveryCaptain Core Platform:** Monorepo (`apps/api`, `apps/seller-web`, `apps/rider-android`, `apps/operations-admin`, `packages/ui-tokens`, `shared-types`, `validation`), `deliverycaptain` PG schema, Split Redis, Auth/RBAC + MFA, Outbox Bridge. | CI green; unified auth/MFA + tenant isolation tests pass. |
| **Phase 2** | **Unified Checkout Engine + Seller Panel + Ops KYC:** Parent-child checkout decomposition (`CustomerOrderGroup` → `SellerOrder` → `FulfilmentGroup`), Seller KYC & multi-branch Food/Grocery/Retail catalogs, relational add-ons, `/ws/seller` live board, DeliveryCaptain Ops Console KYC queues. | Multi-seller test checkout splits cleanly across categories with honest separate ETAs. |
| **Phase 3** | **Rider Android App & Native Background GPS:** OTP login, private S3 KYC uploads, Google Play Prominent Disclosure UX, native Kotlin `LocationForegroundService`, Redis GEO + partitioned GPS history, Ops Live Fleet Map. | Physical Android multi-hour shift test + clean Offline tracking stop verified. |
| **Phase 4** | **Mode A & Mode B Live Fulfilment + Assignment Engine:** Workload-protected atomic dispatch, JIT food dispatch, high-priority ringing FCM offers, Pickup Code, Delivery OTP, POD, COD tracking, Failed Delivery & RTO + Bellary Online sync. | Zero double-assignments under concurrency; end-to-end Food + Grocery pilot ready. |
| **Phase 5** | **Mode D Third-Party Shipping + Financial Ledger & Settlements:** Pluggable `ICarrierAdapter` (Day-1 Option 1 retail shipping without owning a warehouse), AWB/label storage, carrier webhooks, double-entry ledger, partial refunds, Maker-Checker Seller & Rider payouts, Support/SOS & Audit Log Viewer. | 100% zero-variance ledger across prepaid, COD, partial-cancel, partial-refund & RTO flows. |
| **Phase 6** | **Security Audit, Play Store Approval, Marketplace Load Testing & Pilot Launch:** Execute all 9 `k6` load-test scenarios (Section 3 below), OWASP & tenant isolation pen-test, Google Play closed-track approval, Ballari pilot launch. | All 9 load scenarios pass at 1.5×–2.0× target pilot load; Play approved. |
| **Phase 7** | **Mode C Consolidation Hubs + WooCommerce & Independent Store Integrations:** Activate physical/partner `FulfilmentHub` scanning, consolidation bins, partial-split cutoff rules, linehaul manifests, and WooCommerce / Partner REST API channels. | End-to-end multi-seller hub consolidation + WooCommerce order sync verified. |

---

## 3. Mandatory Marketplace Load-Test Validation Suite (Zero Invented Capacity Claims)

No concurrency, order-rate, or user-count guarantee is claimed in Phase 0.2. All capacity targets MUST be established empirically via automated `k6` scripts (`tests/load/`) against production-mirror staging infrastructure:

| Test ID | Required Marketplace Scenario | Metrics & Invariants to Verify |
| :--- | :--- | :--- |
| **MLT-01** | **Concurrent Unified Checkouts** | Checkout p95/p99 latency; zero overselling on shared inventory locks; zero PostgreSQL deadlocks under deterministic `ORDER BY id` locking. |
| **MLT-02** | **Multi-Seller Checkouts (3–6 Sellers per Cart)** | Parent-child creation latency (`CustomerOrderGroup` + N `SellerOrders` + M `FulfilmentGroups`); fan-out speed to all `/ws/seller` rooms via Outbox. |
| **MLT-03** | **High-Volume Order Creation Burst (Meal + Festival Peak)** | Sustained PostgreSQL TX/sec, WAL growth rate, PgBouncer connection saturation, Outbox relay lag (< 2s target). |
| **MLT-04** | **Rider Assignment & Atomic Offer Contention** | Redis GEO query latency, BullMQ `dispatch` queue depth, offer delivery latency, **zero duplicate `ACCEPTED` assignments** under concurrent accepts. |
| **MLT-05** | **Hub Parcel Scanning & Consolidation Burst** | High-rate `scan-in` / `manifest` barcode throughput; parent-order completeness query latency; hub cutoff split worker stability. |
| **MLT-06** | **GPS Ingestion & Carrier Tracking Events Flood** | WS + REST GPS pings/sec per node (event-loop lag < 50ms); `location-flush` batch insert rate; duplicate carrier webhook idempotency under replay storms. |
| **MLT-07** | **Partial Shipments & Split Delivery Sync** | Accuracy of `CustomerOrderGroup` derived status (`PARTIALLY_DELIVERED` → `DELIVERED`) under concurrent parcel completions without race overwrites. |
| **MLT-08** | **Concurrent Partial Refunds & Settlement Batches** | `RefundTransaction` idempotency, gateway rate-limit queueing, **100% zero-variance double-entry ledger balance** under parallel completions + refunds + COD postings. |
| **MLT-09** | **WebSocket Concurrency & Reconnect Thundering Herd** | Max concurrent sockets across `/ws/rider`, `/ws/seller`, `/ws/admin`, `/ws/customer`; RAM/FD ceiling per WS node; jittered `/bootstrap` recovery time after forced disconnect. |

---

## 4. Security & Scalability Risk Summary

- **Top Security Priorities:** Separate approved remediation of existing Bellary Online unverified online payment flow (`CRIT-01`), zero-reset Prisma baselining (`CRIT-02`), strict Seller tenant isolation, private KMS S3 KYC/label storage, atomic 3-layer assignment locking, CSPRNG Delivery/RTO OTPs, raw-body HMAC webhook verification (gateways, carriers, WooCommerce), Maker-Checker payouts, COD cash caps, and Google Play background location compliance.
- **Top Scalability Risks:** Multi-seller cart lock ordering (deadlock prevention), BullMQ queue starvation if slow carrier/WooCommerce retries share worker pools with `dispatch` (solved via dedicated worker concurrency pools + per-channel circuit breakers), PostgreSQL connection exhaustion (solved via PgBouncer + Read Replicas at Tier 2), and unbounded GPS telemetry growth (solved via Redis GEO + capped Stream + range-partitioned PostgreSQL archival).

---

## 5. Unresolved Business & Technical Decisions Required Before Phase 1

1. **Fulfilment Rollout Scope:** Confirm launching Phases 1–5 with **Mode A (Instant Food) + Mode B (Local Store) + Mode D (Direct 3PL Courier for Retail — zero warehouse capex)** and activating **Mode C (Consolidation Hubs)** in Phase 7 once retail density justifies it.
2. **Multi-Seller COD Policy:** Confirm whether unified carts containing mixed categories permit COD only when *all* groups allow COD and total ≤ cap (recommended MVP: single tender per checkout), or whether COD is restricted on high-value Electronics/Mode C orders.
3. **Partial Fulfilment / Hub Consolidation Cutoff:** Confirm default maximum wait time at a Consolidation Hub (e.g., 24 hours) before automatically splitting arrived parcels into Partial Shipment 1.
4. **Existing Bellary Online Payment Gateway (`CRIT-01`):** Confirm preferred Indian gateway (**Razorpay / Cashfree / PhonePe PG**) and authorize the separate Phase 1A remediation track.
5. **Indian Tax & GST Sign-Off:** Engage a qualified CA/tax advisor to confirm Section 9(5) restaurant GST, Section 52 TCS, Section 194-O TDS, and multi-state Place-of-Supply invoice rules before Phase 5 financial go-live.
6. **Preferred First 3PL Carrier(s):** Confirm initial courier partner(s) (e.g., Shiprocket aggregator vs direct Delhivery/BlueDart) for the first `ICarrierAdapter` implementation.
7. **VPS, Staging & Vendor Readiness:** Confirm live PostgreSQL version, PostGIS support, current backup status, staging server availability, Bare React Native vs Expo CNG, and S3-compatible storage provider.
8. **Design System & Schema Approval:** Approve [DELIVERYCAPTAIN_DESIGN_SYSTEM.md](file:///d:/qelvora.in/delivery%20captain/documentation/DELIVERYCAPTAIN_DESIGN_SYSTEM.md) and the isolated `deliverycaptain` PostgreSQL schema blueprint before Phase 1 begins.
