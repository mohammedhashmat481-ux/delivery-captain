# Phase 0.3 — Open Decisions, Dependencies & Scope Classification

> **Purpose:** Clearly separate what can start independently in Phase 1 from what blocks staging/production integration, what can be safely deferred, and what requires external CA, payment-provider, or courier confirmation.

---

## Bucket A — Requirements That Can Be Implemented Independently (Phase 1 Local/Dev Foundation)

Once the owner approves Phase 1 start, engineering can safely execute these items inside `d:\qelvora.in\delivery captain` with **zero touch on Bellary Online or production**:
1. Monorepo bootstrap (`pnpm` workspace, `packages/config`, `packages/shared-types`, `packages/validation`, `packages/ui-tokens` implementing `#173B57` / `#FF7043` / `#FFFFFF` / `#F5F7FA` / `#249B65`).
2. Local containerized dev environment (`infrastructure/docker-compose.yml`: PostgreSQL 16 + PostGIS, `Redis-Live`, `Redis-Queue`, MinIO S3-compatible storage).
3. DeliveryCaptain NestJS modular monolith scaffold (`apps/api` at `/api/dc/v1/*` and `/ws/*`) + `deliverycaptain` PostgreSQL schema models (Orders, Sellers, Branches, Riders, Deliveries, 6-stage COD tables, Double-Entry Ledger, Outbox, Webhook Inbox, Audit Logs) running strictly against local Docker PostgreSQL.
4. DeliveryCaptain Auth/RBAC + rotating refresh tokens + TOTP MFA + private MinIO presigned upload/download pipelines + pluggable mock adapters (`MockSmsProvider`, `MockCarrierAdapter`, `MockPayoutProvider`).
5. Initial UI application shells (`apps/seller-web`, `apps/operations-admin`, `apps/rider-android`) using `packages/ui-tokens`.

---

## Bucket B — Owner Decisions Required Before Phase 1 / Staging Integration

| ID | Decision Required | Why It Matters |
| :---: | :--- | :--- |
| **DEC-01** | **Phase 1 Go/Approval Sign-Off** | Explicit owner authorization to begin Phase 1 — DeliveryCaptain Foundation inside `d:\qelvora.in\delivery captain`. |
| **DEC-02** | **Canonical API Prefix & Schema Isolation Lock** | Confirm locking `/api/dc/v1/*`, isolated `deliverycaptain` PostgreSQL schema, and standalone `apps/operations-admin` (resolving Phase 0 vs 0.1/0.2 doc drifts). |
| **DEC-03** | **Live Bellary Online Payment Reality (`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`)** | Owner confirmation of what payment methods are currently active on live `bellaryonline.qelvora.in` (COD-only vs online test mode) and whether to schedule a separate Phase 1A Bellary Online payment remediation track. |
| **DEC-04** | **Staging & VPS Infrastructure Access Info** | Confirm live PostgreSQL version, PostGIS availability, existing backup/restore setup, Nginx/PM2/Docker layout, and provision of an **isolated staging environment** before any DB baseline or Bellary Online integration. |
| **DEC-05** | **COD Operational Policies** | Confirm: (a) default rider `cod_cash_limit_minor` (e.g., ₹2,000 / ₹3,000 / ₹5,000); (b) max unhanded cash SLA (e.g., 24h); (c) seller settlement holding window per category (e.g., Food T+1/T+2, Retail post-return window); (d) short-cash platform policy (fund seller immediately while recovering from rider vs hold until resolved). |
| **DEC-06** | **Mobile & Cloud Tooling Choices** | Confirm Bare React Native CLI vs Expo CNG (Prebuild) for `apps/rider-android`, and preferred cloud S3-compatible storage vendor (AWS S3 / Cloudflare R2 / GCS / DigitalOcean Spaces). |

---

## Bucket C — Decisions Safely Deferred to Later Phases (Do NOT Block Phase 1–4)

1. **Mode C Physical / Partner Consolidation Hubs:** Schema & state machines are ready; physical hub leases, hub scanning hardware, and `maxConsolidationWaitHours` cutoffs can wait until Phase 7 when multi-seller retail volume justifies them.
2. **Guarded Multi-Pickup Food Batching:** Keep 1 Restaurant = 1 Rider Job default through pilot; defer multi-pickup optimization until order density is proven.
3. **WooCommerce & External E-Commerce Store Onboarding:** Adapter interface & `webhook_inbox` are designed; live external store onboarding safely defers to Phase 7.
4. **Automated Gateway Split-Settlements (e.g., Razorpay Route / Cashfree Easy Split):** Defer until payment provider grants marketplace aggregator approval; manual/batch seller settlements from verified ledger work cleanly on Day 1.
5. **Dark Mode UI & iOS Rider App:** Light theme + Android-first cleanly serve launch; defer dark mode and iOS builds until post-pilot feedback.
6. **Service Extraction / Multi-Region Cellular Sharding:** Stay modular monolith until `k6` load tests or production metrics prove saturation.

---

## Bucket D — Actions Requiring External CA, Payment Provider, or Courier Confirmation

| External Party | Required Confirmation / Action | Blocks Which Phase? |
| :--- | :--- | :--- |
| **Qualified Chartered Accountant (CA) & Tax Counsel** | Confirm Indian GST Section 9(5) (restaurant food), Section 52 TCS (GSTR-8), Section 194-O TDS, SAC/GST on commissions/delivery/hub fees, multi-state Place-of-Supply invoice rules, unregistered seller thresholds, and legal wording for rider COD shortage recovery & customer fund collection accounting. | Blocks **Phase 5 Financial/Tax Go-Live** (does NOT block Phase 1–4 dev). |
| **Payment Gateway Provider (TBD)** | Verify existing/selected gateway, obtain sandbox/prod merchant KYC, verify raw-body webhook signing spec, partial refund APIs, and confirm whether standard collection + separate payouts vs approved marketplace split-settlement applies. | Blocks **Bellary Online `BO-SEC-01` remediation & Online Checkout Go-Live** (does NOT block COD or Phase 1B DeliveryCaptain foundation). |
| **3PL Courier Providers (Shiprocket / Delhivery / Blue Dart / etc.)** | Verify all 10 checklist items in `PHASE_0_3_CARRIER_READINESS_REVIEW.md` (especially Ballari `583*` pickup serviceability, multi-seller pickup location API, COD remittance cycle, RTO fees, and webhook security). | Blocks **Phase 5 Mode D Live Carrier Integration** (mock adapter unblocks Phase 1–4). |
| **India TRAI DLT / SMS Provider & Google Play / Firebase / Maps** | Complete DLT entity + OTP template registration (3–7 business days lead time), Firebase project, Google Play Developer account (14-day closed testing rule for new accounts), and Google Maps billing/restricted keys. | Blocks **Phase 3–6 Live OTP, Push & Play Store Pilot** (start paperwork early in Phase 1!). |
