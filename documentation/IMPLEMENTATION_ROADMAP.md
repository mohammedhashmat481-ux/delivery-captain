# Implementation Roadmap — Bellary Online Ecosystem Expansion

> **Current Status:** **Phase 0 Complete (Read-Only Audit & Planning) — Awaiting Explicit Stakeholder Approval**  
> **Strict Rule:** Zero existing Bellary Online code, database tables, Nginx rules, or VPS services have been modified. Every implementation phase below (Phases 1–7) is **NOT STARTED**.

---

## 1. Phased Execution Flow

```mermaid
flowchart TD
    P0["Phase 0: Existing Audit & Architecture\n(CURRENT — Awaiting Approval)"]
    --> P1["Phase 1: Security Hardening, DB Baseline,\nMonorepo Setup & Shared Auth/RBAC"]
    --> P2["Phase 2: Multi-Vendor Foundation &\nRestaurant / Seller Web Panel"]
    --> P3["Phase 3: Rider Onboarding, KYC Pipeline\n& Extended Super Admin Controls"]
    --> P4["Phase 4: Native Android Foreground GPS,\nDispatch Engine, Offers & Live Delivery (OTP/RTO)"]
    --> P5["Phase 5: Double-Entry Ledger, Commissions,\nRider & Seller Payouts, Support Center"]
    --> P6["Phase 6: Security Audit, Play Store Compliance,\nLoad Testing & Ballari Pilot Launch"]
    --> P7["Phase 7: Multi-City Expansion &\nWooCommerce / Independent Store Integrations"]
```

---

## 2. Phase-by-Phase Deliverables & Verification Gates

### Phase 0: Audit, Requirements & Architecture *(Current — Pending Approval)*
- **Status:** Complete (14 specification & audit documents delivered; zero production modifications).
- **Exit Gate:** User approves audit findings, architectural approach (Single PostgreSQL + Co-existing NestJS `/api/v2`), and open decisions in `RISKS_AND_DEPENDENCIES.md`.

---

### Phase 1: Bellary Online Hardening, DB Baseline & Monorepo Foundation *(Status: NOT STARTED)*
- **Goal:** Eliminate critical security/ops blockers in existing Bellary Online and set up the shared platform foundation safely in staging.
- **Scope:**
  - Capture existing VPS Nginx/PM2/PostgreSQL details; create `0000_baseline` Prisma migration matching live DB without altering data; enable PostGIS in staging/target DB.
  - Remediate critical audited vulnerabilities in existing Bellary Online (staging first): wire real payment gateway (`Razorpay`/`Cashfree`) verification on `/api/v1/orders` (fixing `SEC-01`), enforce valid `OrderStatus` transitions (`SEC-04`), move rate limiting to Redis (`SEC-06`), add `/health/ready` DB check.
  - Initialize `pnpm` monorepo (`packages/shared-types`, `packages/validation`, `packages/config`, `apps/api`, `apps/seller-web`, `apps/rider-android`) + `infrastructure/docker-compose.yml` (PG+PostGIS, Split Redis, MinIO, observability).
  - Apply strictly additive Phase 1 DB migrations (`cities`, `service_zones`, `auth_sessions`, `rbac_roles`, `outbox_events`, `idempotency_keys`, nullable `User`/`AuditLog` enhancements) + implement `IdentityAuthModule` (unified OTP login, rotating refresh tokens, Admin TOTP MFA).
  - Add minimal `outbox_events` insert inside existing `POST /api/v1/orders` transaction.
- **Exit Gate:** Existing Bellary Online storefront & all 12 Super Admin screens pass regression tests with zero breaking changes; real payment sandbox verification passes; unified auth & MFA verified.

---

### Phase 2: Multi-Vendor Core & Restaurant / Seller Management Panel *(Status: NOT STARTED)*
- **Goal:** Onboard multiple restaurants, grocery stores, and retail shops without breaking existing BellaryNow flagship catalog.
- **Scope:**
  - Additive DB tables (`sellers`, `seller_documents`, `stores`, `store_branches`, `store_staff`, `store_menu_sections`, `branch_inventory`) + nullable `storeId`/`branchId` on `Product`/`Order` (backfilling existing catalog to default *BellaryNow Flagship Store*).
  - Build `SellersModule`, `CatalogExtensionModule`, and `SellerOrdersModule` in `apps/api` + Private S3/GCS presigned uploads.
  - Build responsive `apps/seller-web` (Registration/KYC, Multi-branch GPS pin & Open/Pause/Close controls, adaptive Food Menu vs Grocery vs Retail catalog editor, branch instant Out-of-Stock toggle, live WebSocket `/ws/seller` incoming order board with Accept/Reject/Prep ETA/Ready-for-Pickup/Pickup Code).
  - Extend Super Admin Panel with Seller KYC Verification Queue & Store Management.
- **Exit Gate:** Test restaurant and test retail shop onboard, get approved by Super Admin, publish items, toggle stock/hours, and accept/prepare incoming Bellary Online orders in real time.

---

### Phase 3: Rider Onboarding, KYC & Super Admin Fleet Foundations *(Status: NOT STARTED)*
- **Goal:** Enable end-to-end Delivery Partner onboarding, encrypted document verification, and multi-city service zone management.
- **Scope:**
  - Additive DB tables (`riders`, `rider_devices`, `rider_vehicles`, `rider_documents`, `kyc_reviews`).
  - Build `RidersModule` and `ZonesGeoModule` (PostGIS zone CRUD + geofence helpers).
  - Bootstrap `apps/rider-android` (React Native New Architecture + Hermes + Android Keystore secure storage + Phone OTP login + Multi-step KYC/Vehicle/Bank upload wizard + English/Kannada/Hindi language support).
  - Extend Super Admin Panel with Rider KYC Review Queue (audited 90s presigned viewer), Rider Suspend/Reactivate, and Cities/Service Zones polygon editor.
- **Exit Gate:** Rider registers on physical Android device, uploads KYC docs to private S3/GCS, gets approved in Super Admin with full audit log; unapproved riders strictly blocked from going Online.

---

### Phase 4: Native Background GPS, Dispatch Engine & End-to-End Delivery *(Status: NOT STARTED)*
- **Goal:** Launch Swiggy/Zomato-grade live dispatch, background tracking, OTP delivery, failed delivery, and Return-to-Store (RTO).
- **Scope:**
  - Build native Kotlin `LocationForegroundService` (API 29–35+, Prominent Disclosure UX, adaptive GPS, SQLite offline buffer, mock-location reporting) and high-priority ringing FCM offer notification channels.
  - Build `LocationIngestionModule` (Redis GEO + Stream + BullMQ batch flush to partitioned `rider_location_history`), `DispatchModule` (atomic Redis+DB locks, timed offer cascade, JIT food dispatch), `DeliveryLifecycleModule` (strict state machine, pickup code, geofenced arrival, CSPRNG Delivery OTP, POD photo, Failed Delivery & Seller RTO confirmation, auto-sync back to `Order.status`), and `NotificationsModule` (FCM + real SMS/WhatsApp provider replacing `ConsoleNotificationProvider`).
  - Build Rider Android Duty Dashboard, Offer Modal, Active Delivery Stepper (Google Maps deep-link nav, OTP/POD/COD/RTO flows), Seller Panel live rider tracking view, and Super Admin **Live Delivery Control Room** (live map + manual dispatch + audited overrides).
- **Exit Gate:** Physical Android device end-to-end tests confirm zero double-assignments, Doze-mode offer wakeup, multi-hour GPS battery stability, OTP/POD/RTO verification, and live customer tracking sync.

---

### Phase 5: Financial Ledger, Commissions, Payouts & Unified Support *(Status: NOT STARTED)*
- **Goal:** Establish auditable financial integrity across riders, sellers, commissions, COD, refunds, and support operations.
- **Scope:**
  - Additive DB tables (`delivery_rate_cards`, `commission_rules`, `incentive_campaigns`, `ledger_accounts`, `ledger_transactions`, `ledger_entries`, `payout_accounts`, `payout_batches`, `payouts`, `support_tickets`, `support_messages`).
  - Build `FinanceLedgerModule` (automatic double-entry posting on delivery completion, COD cash liability tracking, seller commission/GST breakdown, daily balance reconciliation, maker-checker payout batches, pluggable `PayoutProvider`) and `SupportModule` (Rider SOS + Seller/Customer tickets).
  - Build Android Earnings/Incentives/Payouts/Support screens, Seller Sales/Commission/Payout Reports, and Super Admin Rate Cards, Commissions, Payout Approvals, Refund Execution, Support Queue, and **Audit Log Viewer**.
- **Exit Gate:** 100% zero-variance ledger reconciliation across prepaid, COD, cancelled, refunded, and RTO orders; maker-checker approval enforced; CSV/PDF GST payout statements verified.

---

### Phase 6: Security Audit, Google Play Compliance, Load Testing & Pilot *(Status: NOT STARTED)*
- **Goal:** Validate security, Play Store approval, and empirical capacity prior to public rollout.
- **Scope:**
  - Full OWASP MASVS/ASVS security audit & tenant-isolation penetration test (Seller A vs Seller B, Rider IDOR checks, payment webhook fuzzing).
  - Google Play Console Location & Foreground Service declarations + review video + Data Safety form + closed-track approval.
  - Execute `k6` load & chaos test suites (`LT-01` to `LT-06` in `SCALABILITY_PLAN.md`) in production-mirror staging + PostgreSQL PITR backup restore drill.
  - Controlled Ballari single-city pilot with initial restaurants, retail stores, and rider cohort.
- **Exit Gate:** Zero critical/high vulnerabilities; Play Store closed-track approved; load test capacity signed off; PITR drill passed.

---

### Phase 7: Multi-City Expansion & External E-Commerce Integrations *(Status: NOT STARTED)*
- **Goal:** Scale to additional cities/states and open the delivery fleet to WooCommerce and independent e-commerce websites.
- **Scope:**
  - Build `ExternalIntegrationsModule` (`integration_channels`, `webhook_inbox`, `external_order_links`, `integration_delivery_logs`): WooCommerce HMAC-SHA256 webhook ingestion + REST status sync, signed Partner REST API for independent websites/OMS, DLQ replay UI in Super Admin, and public embeddable live-tracking link.
  - Scale infrastructure per Stage 2 triggers (PgBouncer, Read Replicas, dedicated WS pods, multi-city onboarding).
- **Exit Gate:** Live WooCommerce test store and external REST client complete full order → rider pickup → OTP delivery → external status sync cycle with verified retry/DLQ recovery.
