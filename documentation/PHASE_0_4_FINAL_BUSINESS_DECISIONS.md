# Phase 0.4 — DeliveryCaptain Final Business & Architecture Decisions Lock

> **Phase:** Phase 0.4 — Final Business Decisions Lock & Implementation Blueprint (Documentation-Only)  
> **Status:** Canonical Decision Registry — Awaiting Final Owner Sign-Off for **Phase 1 — DeliveryCaptain Foundation**  
> **Strict Rule:** Zero application code, Bellary Online files, databases, migrations, dependencies, or production infrastructure were touched.

---

## 1. Decision Status Legend

Every decision in this registry is explicitly classified into one of four immutable statuses:
- **`CONFIRMED`** — Locked by owner decision; authoritative for Phase 1+ engineering.
- **`RECOMMENDED`** — Principal architect recommendation aligned with confirmed goals; finalized upon owner checklist sign-off.
- **`DEFERRED`** — Architecturally supported in schema/contracts, intentionally inactive at launch to avoid premature cost/complexity.
- **`EXTERNAL_VERIFICATION_REQUIRED`** — Cannot be assumed or fabricated; requires formal external evidence (CA/tax counsel, payment provider, courier, or live VPS inspection).

---

## 2. Master Locked Decisions Registry

### 2.1 Product, Branding & Platform Boundaries
| ID | Decision Area | Locked Specification | Status |
| :--- | :--- | :--- | :---: |
| **BD-01** | **Product Identity** | **DeliveryCaptain** is the independent multi-vendor delivery & fulfilment platform (`apps/api`, `apps/seller-web`, `apps/rider-android`, `apps/operations-admin`). | **`CONFIRMED`** |
| **BD-02** | **Bellary Online Preservation** | **Bellary Online** (`bellaryonline.qelvora.in`) keeps its existing branding, customer website, Express `/api/v1` backend, 12-page Super Admin (`/admin`), and PostgreSQL `public` schema completely untouched. | **`CONFIRMED`** |
| **BD-03** | **Backend Stack & Namespace** | Independent **NestJS + Fastify** modular monolith (`apps/api`) under canonical prefix **`/api/dc/v1/`** (and `/ws/*`), integrating later via Transactional Outbox & secure HMAC webhooks. | **`CONFIRMED`** |
| **BD-04** | **Database Schema Isolation** | All DeliveryCaptain tables live strictly inside the dedicated **`deliverycaptain` PostgreSQL schema** (with PostGIS); existing Bellary Online `public` schema stays untouched. | **`CONFIRMED`** |
| **BD-05** | **DeliveryCaptain Design System** | `#173B57` (Deep Navy), `#FF7043` (Coral Orange), `#FFFFFF` (White), `#F5F7FA` (Soft Grey), `#249B65` (Success Green), light-first, ultra-simple, shared via `packages/ui-tokens` across Rider, Seller, and Operations apps. | **`CONFIRMED`** |

### 2.2 Categories, Unified Checkout & Launch Delivery Modes
| ID | Decision Area | Locked Specification | Status |
| :--- | :--- | :--- | :---: |
| **BD-06** | **Marketplace Categories** | Support all categories from Day 1 architecture: Food/Restaurants, Grocery, Vegetables/Fruits, Milk/Essentials, Clothing/Fashion, Electronics, General Retail, and future External E-Commerce sellers. | **`CONFIRMED`** |
| **BD-07** | **Unified Multi-Seller Checkout** | One cart → one checkout → one Parent `CustomerOrderGroup` → separate `SellerOrders`, `FulfilmentGroups`, and physical deliveries/shipments with transparent per-delivery ETAs and payable amounts. | **`CONFIRMED`** |
| **BD-08** | **Launch Delivery Modes** | Launch with **Mode A (`INSTANT_DELIVERY`)**, **Mode B (`LOCAL_STORE_DELIVERY`)**, and **Mode D (`THIRD_PARTY_SHIPPING`)**. Zero Day-1 warehouse ownership required. | **`CONFIRMED`** |
| **BD-09** | **Mode C (`HUB_CONSOLIDATED_SHIPMENT`)** | Keep schema, state machines, and split-shipment COD math architecturally ready; activate operationally only in **Phase 7** when retail density justifies physical/partner hubs. | **`DEFERRED`** |
| **BD-10** | **Multi-Pickup Food Batching** | Disabled by default (1 Restaurant = 1 Delivery Job). Optional guarded plaza/corridor batching deferred post-pilot. | **`DEFERRED`** |

### 2.3 Multi-Seller COD, Courier Remittance & Seller Settlements
| ID | Decision Area | Locked Specification | Status |
| :--- | :--- | :--- | :---: |
| **BD-11** | **Multi-Seller COD Enabled** | COD MUST be supported for multi-seller orders, collected **strictly per actual delivery/shipment group** (never charging a customer for unarrived items, and never holding one rider liable for another rider's or courier's cash). | **`CONFIRMED`** |
| **BD-12** | **Separate Local Rider vs Courier COD Lifecycles** | Local riders follow the **6-stage cash lifecycle** (`COD_AMOUNT_DUE` → `CASH_COLLECTED_BY_RIDER` → `CASH_HANDED_OVER_PENDING_VERIFY` → `CASH_VERIFIED_BY_OPS` → `SELLER_PAYABLE_ELIGIBLE` → `SELLER_SETTLED`) + 5 exception states. Couriers follow a **separate 7-state remittance lifecycle** (`COURIER_COD_EXPECTED` → ... → `COURIER_REMITTANCE_RECONCILED`). Never merged. | **`CONFIRMED`** |
| **BD-13** | **Seller Settlement Governance** | Business owner controls seller payouts via DeliveryCaptain Operations Console with **Maker-Checker approval**, immutable double-entry ledger, and eligibility gated strictly on **verified collections** (minus authorized commissions/charges/refund reserves). Never auto-pay on delivery tap; never claim unsupported escrow. | **`CONFIRMED`** |
| **BD-14** | **Configurable Risk & COD Limits** | Zero hardcoded business limits in code. All 6 limit families stored in audited DB config tables (`dc_risk_limits_config`); Phase 1 uses clearly flagged `DEV_ONLY_TEST_LIMITS`; live production values require explicit owner sign-off before go-live. | **`CONFIRMED`** |

### 2.4 Rider Mobile Technology, Payments & External Verification Gates
| ID | Decision Area | Locked Specification | Status |
| :--- | :--- | :--- | :---: |
| **BD-15** | **Rider Android Stack** | **React Native + Expo CNG (Continuous Native Generation / Prebuild), Android-first** (never Expo Go; native Kotlin modules via Config Plugins/Expo Modules API for Foreground Location Service & FCM ringing offers; iOS expansion path preserved). | **`CONFIRMED`** |
| **BD-16** | **Existing Payment Gateway** | **`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`**. Do not assume, integrate, or modify Bellary Online's payment code during Phase 1 Foundation. Keep online payments behind a pluggable adapter completely decoupled from COD accounting. | **`EXTERNAL_VERIFICATION_REQUIRED`** |
| **BD-17** | **3PL Courier Provider Selection** | No courier selected prematurely. Evaluate Shiprocket, Delhivery, Blue Dart & regional options via the 10-criteria Ballari `583*` checklist before live Mode D integration; use `MockCarrierAdapter` in Phase 1. | **`EXTERNAL_VERIFICATION_REQUIRED`** |
| **BD-18** | **Indian Tax & Regulatory Treatment** | GST Section 9(5), Section 52 TCS, Section 194-O TDS, SAC codes, multi-state Place of Supply, and customer-funds collection compliance MUST be confirmed by a qualified CA/tax counsel & payment provider before Phase 5 financial go-live. | **`EXTERNAL_VERIFICATION_REQUIRED`** |
| **BD-19** | **Live VPS / Staging Infrastructure** | Actual PostgreSQL version, PostGIS support, live schema drift, backups/PITR, Nginx/PM2 config, and staging server are `NOT VERIFIED`. Phase 1 Foundation runs **100% locally in Docker** with zero connection to live VPS or production DB. | **`EXTERNAL_VERIFICATION_REQUIRED`** |
| **BD-20** | **Phase 1 Isolated Foundation Scope** | Execute all 14 foundation work areas cleanly inside `d:\qelvora.in\delivery captain` with local Docker PG+PostGIS, Split Redis, MinIO, and mock adapters before any Bellary Online staging hook. | **`RECOMMENDED`** |
