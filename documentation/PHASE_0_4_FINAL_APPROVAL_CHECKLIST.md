# Phase 0.4 — Final Owner Approval Checklist (Pre-Phase 1 Gate)

> **Purpose:** Single concise executive checklist summarizing every **Confirmed**, **Recommended**, **Deferred**, and **Externally Verified** item so the business owner can review and explicitly approve starting **Phase 1 — DeliveryCaptain Foundation**.

---

## 1. Confirmed Decisions (Locked in Phase 0.4)

- [x] **Product & Brand Separation:** **DeliveryCaptain** (`apps/api`, `apps/seller-web`, `apps/rider-android`, `apps/operations-admin`) is an independent product; **Bellary Online** branding, customer website, Express backend, Super Admin, and `public` PostgreSQL schema remain untouched.
- [x] **Canonical Technical Core:** NestJS + Fastify modular monolith, API prefix `/api/dc/v1/`, isolated `deliverycaptain` PostgreSQL schema + PostGIS, Split Redis (`Redis-Live` + `Redis-Queue` AOF/`noeviction`), Private Object Storage, Transactional Outbox & HMAC Webhooks.
- [x] **Launch Delivery Modes:** Launch with **Mode A (`INSTANT_DELIVERY`)**, **Mode B (`LOCAL_STORE_DELIVERY`)**, and **Mode D (`THIRD_PARTY_SHIPPING`)** across all marketplace categories; defer **Mode C (`HUB_CONSOLIDATED_SHIPMENT`)** operationally to Phase 7 (no Day-1 warehouse ownership).
- [x] **Multi-Seller Unified Checkout & Delivery-Group COD:** One cart & checkout → separate seller orders & delivery groups → per-delivery COD collections (never charging customers for undelivered items, never holding one rider liable for another rider's or courier's cash).
- [x] **Separated COD Lifecycles:** 6-stage Local Rider Cash Lifecycle (+ 5 exception states) strictly separated from 7-state Third-Party Courier COD Remittance Lifecycle; never mark cash received on mere delivery tap.
- [x] **Owner-Controlled Seller Settlements:** Immutable double-entry ledger, eligibility strictly on verified collections + return reserves, Maker-Checker approval, full audit trail, zero unsupported escrow claims.
- [x] **Configurable Risk Limits:** Zero hardcoded limits in application code; audited DB configuration with `LOCAL_DEV_TEST_ONLY` safeguards during Phase 1 and owner-approved production limits required before live launch.
- [x] **Rider Android Technology:** **React Native + Expo CNG (Prebuild), Android-first** (never Expo Go) + DeliveryCaptain Design System (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`).

---

## 2. Recommended Defaults for Phase 1 Foundation (Approve to Start Phase 1)

- [ ] **Approve Isolated Local Phase 1 Execution (`PHASE_0_4_PHASE_1_IMPLEMENTATION_BLUEPRINT.md`):** Authorize starting all 14 local foundation work areas inside `d:\qelvora.in\delivery captain\` using local Docker (PostgreSQL 16 + PostGIS, Split Redis, MinIO) and Mock Adapters — with **zero connection to Bellary Online production/VPS**.
- [ ] **Confirm Local Environment Ready:** Confirm Docker Desktop, Node.js (LTS 20/22), and `pnpm` (and Android Studio / SDK when testing Expo CNG native builds) are available on the development machine.

---

## 3. Deferred Items (Architecturally Ready — Do Not Block Phase 1–6)

- **Mode C Consolidation Hubs** (Phase 7 operational activation).
- **Guarded Multi-Pickup Food Batching** (post-pilot optimization).
- **WooCommerce & External E-Commerce Live Onboarding** (Phase 7).
- **Gateway Automated Split-Settlements** (only if/when payment provider approves marketplace split capabilities).
- **iOS Rider App & Dark Mode Theme** (post-Android pilot).

---

## 4. Remaining External Verification Gates (Tracked Separately — Do NOT Claim Verified)

| External Dependency | Current Status | Blocks Which Milestone? |
| :--- | :---: | :--- |
| **Existing Bellary Online Payment Gateway** | **`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`** | Blocks Bellary Online payment remediation & live online checkout (does **NOT** block Phase 1 Foundation or COD architecture). |
| **Live VPS / PostgreSQL Version / PostGIS / Drift / Backups / Staging** | **`NOT VERIFIED`** | Blocks Phase 1A / Staging DB Baseline & Bellary Online integration (does **NOT** block local Phase 1 Foundation). |
| **Qualified CA / Tax Counsel Sign-Off (GST 9(5), TCS, TDS, SAC, Collection Compliance)** | **`NOT VERIFIED`** | Blocks Phase 5 Commercial Financial/Tax Go-Live. |
| **3PL Courier Selection (10-Criteria Ballari `583*` Checklist)** | **`NOT VERIFIED`** | Blocks Phase 5 Live Mode D Carrier Integration (Mock adapter covers Phases 1–4). |
| **TRAI DLT SMS, Firebase FCM, Google Maps Keys, S3 Cloud Storage & Play Store Console** | **`NOT VERIFIED`** | Blocks Phase 3–6 Live OTP, Push, Cloud KYC & Play Store Closed-Track Release. |
| **Production COD & Settlement Risk Limit Values** | **Pending Owner Sign-Off** | Blocks Production Go-Live (local dev uses `LOCAL_DEV_TEST_ONLY` placeholders). |

---

## 5. Explicit Owner Sign-Off Required to Proceed

> **Next Step:** Please review Phase 0.4 deliverables and reply with explicit approval (e.g., **"Approved — Start Phase 1: DeliveryCaptain Foundation"**) to begin isolated local Phase 1 implementation inside `d:\qelvora.in\delivery captain\`.
