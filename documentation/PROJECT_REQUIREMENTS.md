# Project Requirements — Delivery Partner Platform

> **Phase:** Phase 0 — Planning and Architecture  
> **Status:** Draft for Stakeholder Approval (No Production Implementation Started)  
> **Document Scope:** Product objectives, user personas, functional and non-functional requirements, multi-vertical extensibility, and out-of-scope boundaries for the Android Delivery Partner Application and its supporting backend and operations platform.

---

## 1. Executive Summary & Project Objective

The objective of this project is to design and build a production-grade, **Android-first Delivery Partner Application** (comparable in operational reliability and rider workflow quality to Zomato and Swiggy delivery partner apps) backed by a scalable modular monolith platform and an internal Operations Admin portal.

The platform must begin with a focused, rock-solid core delivery workflow and be architected to support:

- **Food delivery** (time-sensitive, short-radius, high-concurrency meal peaks, batching-ready).
- **Grocery / quick-commerce delivery** (variable weight/bag counts, store/dark-store pickup queues, potential cold-chain or fragile-item flags).
- **General e-commerce delivery** (multi-parcel runs, scheduled delivery windows, return-to-origin (RTO) workflows, optional future cash-on-delivery (COD) reconciliation).

This document defines **what** the system must do before any application code, migrations, or deployments are created.

---

## 2. Target Personas & Roles

| Role | Interface | Primary Responsibilities |
| :--- | :--- | :--- |
| **Delivery Partner (Rider)** | Android App (`apps/rider-android`) | Onboarding, KYC upload, going online/offline, accepting/rejecting delivery offers, navigating to pickup/drop, verifying pickup and OTP delivery, tracking earnings/payouts, contacting support. |
| **KYC Reviewer** | Operations Admin (`apps/operations-admin`) | Reviewing rider identity, driving license, vehicle RC, and bank/payout details; approving, rejecting with structured reasons, or requesting document re-upload. |
| **Dispatcher / Fleet Ops** | Operations Admin (`apps/operations-admin`) | Monitoring live online riders and active orders, resolving stuck deliveries, performing audited manual assignments/reassignments, managing operating zones. |
| **Support Agent** | Operations Admin (`apps/operations-admin`) | Handling rider in-delivery issues (customer unreachable, wrong address, merchant delay, vehicle breakdown, OTP escalation) and post-delivery tickets. |
| **Finance Admin** | Operations Admin (`apps/operations-admin`) | Configuring city/vertical rate cards and incentives, auditing ledger entries, approving and reconciling payout batches, handling adjustments/disputes. |
| **Super Admin** | Operations Admin (`apps/operations-admin`) | Managing admin users, RBAC permissions, system configuration, feature flags, and security/audit compliance reviews. |
| **External Order Sources (Future)** | Webhooks & REST APIs | Upstream commerce channels (e.g., WooCommerce stores, future consumer food/grocery apps) pushing orders and receiving delivery status updates. |

---

## 3. Core Functional Requirements

### 3.1 Rider Onboarding & Authentication (`FR-AUTH`)

- **FR-AUTH-01:** Riders shall register and log in using their mobile phone number verified via SMS OTP (pluggable SMS provider).
- **FR-AUTH-02:** The system shall maintain persistent, revocable rider sessions using short-lived access tokens and rotating refresh tokens bound to the rider's device instance.
- **FR-AUTH-03:** A rider account shall only allow one active duty session at a time (preventing credential sharing across multiple concurrent phones).
- **FR-AUTH-04:** Riders shall be able to log out cleanly (which automatically transitions them `OFFLINE` if not on an active delivery; logout during an active delivery must warn and require support intervention or completion).

### 3.2 Identity, Vehicle & Bank Verification (`FR-KYC`)

- **FR-KYC-01:** New riders shall complete a structured multi-step onboarding profile: personal details, operating city/zone preference, vehicle type (bicycle, two-wheeler, three-wheeler, van), vehicle registration details, and payout bank/UPI account details.
- **FR-KYC-02:** Riders shall capture and upload required documents (government ID, driving license if motorized, vehicle registration certificate, profile selfie, bank proof) directly to encrypted private object storage.
- **FR-KYC-03:** The system shall track rider onboarding state explicitly: `DRAFT` → `SUBMITTED` → `UNDER_REVIEW` → `ACTION_REQUIRED` (resubmission) / `APPROVED` / `REJECTED` / `SUSPENDED`.
- **FR-KYC-04:** Riders shall NOT be permitted to go `ONLINE` or receive delivery offers until KYC status is `APPROVED` and required documents are non-expired.
- **FR-KYC-05:** The system shall track document expiry dates (e.g., driving license, vehicle insurance/RC) and notify riders proactively before expiry.

### 3.3 Duty Status, Shift Availability & Live Location (`FR-DUTY`)

- **FR-DUTY-01:** Approved riders shall toggle their availability between `OFFLINE` and `ONLINE` (idle/available).
- **FR-DUTY-02:** When `ONLINE` or on an active delivery, the Android app shall run a visible **Android Foreground Service** with a persistent notification to stream battery-optimized GPS updates to the backend.
- **FR-DUTY-03:** When `OFFLINE` (and not on an active delivery), the app shall stop all background location collection immediately.
- **FR-DUTY-04:** The system shall automatically mark stale riders as `OFFLINE` (heartbeat timeout) if location/presence signals cease while idle, notifying the rider via push notification.

### 3.4 Order Dispatch, Offer Acceptance & Rejection (`FR-DISPATCH`)

- **FR-DISPATCH-01:** When a delivery order is ready for assignment, the dispatch engine shall match eligible `ONLINE` riders based on operating zone, vehicle capability (weight/volume/vertical), proximity, and fairness/acceptance heuristics.
- **FR-DISPATCH-02:** Matched riders shall receive a time-bounded delivery offer (e.g., configurable 30–45 second countdown) via WebSocket (when foregrounded) and high-priority FCM push notification (to wake the device from background/Doze).
- **FR-DISPATCH-03:** The offer screen shall show pickup area, estimated pickup distance, drop area (coarse neighborhood/distance, not full customer PII until accepted), estimated payout, vertical type (food/grocery/e-commerce), and countdown timer.
- **FR-DISPATCH-04:** Riders shall be able to **Accept** or **Reject** (with optional reason code) before the timer expires.
- **FR-DISPATCH-05:** Order assignment shall be strictly atomic — at most one rider can claim an order; expired or rejected offers automatically cascade to the next candidate rider or escalate to Operations Admin after max retries.

### 3.5 End-to-End Delivery Lifecycle (`FR-DELIVERY`)

- **FR-DELIVERY-01:** Once accepted, the rider shall follow a strict server-enforced state machine:
  `ASSIGNED` → `EN_ROUTE_TO_PICKUP` → `ARRIVED_AT_PICKUP` → `PICKED_UP` → `EN_ROUTE_TO_DROP` → `ARRIVED_AT_DROP` → `DELIVERED` (with controlled exception states: `CANCELLED`, `FAILED_DELIVERY`, `RETURN_TO_ORIGIN`).
- **FR-DELIVERY-02:** The app shall render pickup/drop route previews via Google Maps and provide one-tap deep-link handoff to Google Maps turn-by-turn navigation.
- **FR-DELIVERY-03:** Arrival at pickup and drop locations shall validate rider GPS proximity against configurable geofence radii (with audited override/support flow for GPS drift in dense buildings).
- **FR-DELIVERY-04:** Pickup confirmation shall display order summary/item count/package ID, merchant instructions, and optional pickup verification (merchant code or package photo depending on vertical).
- **FR-DELIVERY-05:** Customer drop-off shall reveal the full delivery address and masked/controlled customer contact action only during the active delivery leg, and hide customer PII immediately after completion.
- **FR-DELIVERY-06:** Delivery completion shall require **Delivery OTP verification** (validated server-side with attempt throttling) and optional Proof of Delivery (POD) photo/notes based on vertical rules (e.g., leave-at-door or e-commerce parcel photo).
- **FR-DELIVERY-07:** The app shall tolerate intermittent connectivity (basements, elevators) by queuing offline state-change attempts safely with client timestamps and idempotency keys, reconciling cleanly on reconnect without double-charging or losing state.

### 3.6 Earnings, Incentives & Payouts (`FR-FINANCE`)

- **FR-FINANCE-01:** Upon delivery completion, the backend shall calculate rider earnings using versioned city/vertical rate cards (base fee, distance pay, wait-time compensation, surge multiplier, customer tips).
- **FR-FINANCE-02:** All monetary movements (delivery earnings, incentives, tips, penalties/adjustments, payout disbursements) shall be recorded in an immutable, append-only double-entry ledger.
- **FR-FINANCE-03:** Riders shall view daily, weekly, and per-order earnings breakdowns, active incentive targets/progress, and current withdrawable balance.
- **FR-FINANCE-04:** The system shall support scheduled payout cycles (e.g., weekly/daily settlement batches) and track payout statuses (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`, `REVERSED`) with provider references and downloadable summaries.
- **FR-FINANCE-05:** Payout provider integration shall be abstracted behind a pluggable provider adapter (no hardcoded bank/gateway assumptions in Phase 0/1).

### 3.7 Notifications & Support (`FR-COMMS`)

- **FR-COMMS-01:** Riders shall receive push notifications (FCM) for new order offers, order cancellations/reassignments, KYC approval/rejection, incentive milestones, payout settlements, and critical ops announcements.
- **FR-COMMS-02:** Riders shall access an in-app Support center featuring quick-action SOS/live-order issue reporting, ticket creation with optional photo attachment, and ticket status history.

### 3.8 Operations Admin Portal (`FR-OPS`)

- **FR-OPS-01:** Web-based Operations Admin dashboard (`apps/operations-admin`) with role-based access control.
- **FR-OPS-02:** KYC review queue with secure time-limited document viewer and structured approval/rejection reasons.
- **FR-OPS-03:** Live operations map showing active riders, unassigned/stuck orders, and audited manual dispatch/cancellation tools.
- **FR-OPS-04:** Zone/geofence management, rate card & incentive configuration, support ticket triage, and payout batch review/approval.

### 3.9 Future Multi-Vertical & External Commerce Integrations (`FR-EXT`)

- **FR-EXT-01:** Core domain models shall support multiple verticals (`FOOD`, `GROCERY`, `ECOMMERCE`) via extensible order metadata, package attributes (weight, fragility, cold-chain, parcel count), and vertical-specific verification policies.
- **FR-EXT-02 (Future Phase):** External commerce integration adapter starting with WooCommerce (inbound order webhooks with HMAC verification, canonical order translation, and outbound REST API delivery status synchronization).

---

## 4. Non-Functional Requirements (NFRs)

| Category | Requirement | Verification Approach |
| :--- | :--- | :--- |
| **Platform Target** | Android 10 (API 29) through latest Android (API 35+), optimized for mid/low-tier Android devices (3–4 GB RAM, 4G/flaky 3G networks). | Physical device matrix testing + Android Vitals profiling. |
| **Availability & Resilience** | Graceful degradation when WebSockets drop (automatic FCM + REST fallback); zero lost financial entries or duplicate order assignments under retries. | Fault-injection tests, idempotency tests, network-drop simulations. |
| **Battery Efficiency** | Adaptive GPS sampling (slower when stationary/idle, tighter when moving on active order) to sustain 8–10 hour rider shifts. | Battery Historian profiling over multi-hour simulated shift runs. |
| **Security & Privacy** | Encryption in transit (TLS 1.2+) and at rest; private KYC storage; RBAC; masked/scoped customer PII; audit logging; Google Play background location compliance. | Threat modeling, OWASP MASVS/ASVS checklist, Play policy pre-review. |
| **Scalability** | Modular monolith with stateless API/WebSocket tiers, hot Redis geospatial state, and partitioned telemetry ready to scale horizontally across cities/states. | Empirical load testing (see `SCALABILITY_PLAN.md`); no unverified throughput guarantees claimed upfront. |
| **Observability** | Structured JSON logs, correlation IDs across REST/WS/BullMQ, OpenTelemetry traces, Prometheus metrics, and mobile crash reporting. | Dashboards & alert validation in staging prior to launch. |
| **Maintainability** | Strict TypeScript across monorepo, shared Zod schemas & types, automated CI lint/typecheck/unit/integration tests. | CI pipeline gates on every pull request. |

---

## 5. Multi-Vertical Design Considerations

To prevent expensive rewrites when expanding from food to grocery and general e-commerce:

| Dimension | Food Delivery | Grocery / Quick-Commerce | General E-Commerce |
| :--- | :--- | :--- | :--- |
| **Time Sensitivity** | Very high (minutes) | High (15–60 min) | Standard (same-day / scheduled slots) |
| **Order Topology** | Primarily 1 pickup → 1 drop (future 1:N batching) | 1 store → 1 drop (heavy bags) | 1 hub → N stops (future route manifest) |
| **Vehicle Fit** | Bicycle / Two-wheeler | Two-wheeler / Three-wheeler (weight cap) | Two-wheeler / Three-wheeler / Van |
| **Pickup Verification** | Order code / Merchant tap | Bag count + optional barcode | Parcel barcode scan |
| **Drop Verification** | Delivery OTP (default) | Delivery OTP + optional POD photo | Delivery OTP + mandatory POD photo + RTO flow |
| **Data Model Hook** | `order.vertical = 'FOOD'`, `metadata` JSONB + `order_stops` table | `order.vertical = 'GROCERY'`, weight/volume fields | `order.vertical = 'ECOMMERCE'`, multi-stop & RTO states |

Designing orders with a **`deliveries` + `delivery_stops` (or pickup/drop stop model)** from Phase 1 allows single pickup/drop on Day 1 while cleanly supporting multi-stop e-commerce and batched food orders later without breaking core schemas.

---

## 6. Explicit Out-of-Scope Items (Phase 0 & Initial MVP Boundaries)

To avoid scope creep and premature complexity, the following are **explicitly excluded from Phase 0** (and deferred to later roadmap phases):

- **No production code, database migrations, or deployments** in Phase 0.
- **No iOS application** in initial delivery phases (Android-first; React Native keeps iOS viable later).
- **No customer-facing ordering app or merchant POS app** in this repository (orders enter via Operations Admin, test harness, or future external commerce adapters like WooCommerce).
- **No automated real-time ML/AI route optimization or dynamic batching** in MVP (deterministic distance + zone + eligibility scoring first; pluggable dispatch scoring strategy allows ML later).
- **No live payout bank integration or WooCommerce webhook activation** until core delivery lifecycle and ledger are validated in staging.
- **No voice/video calling infrastructure** in MVP (use system dialer with masked/proxy number adapter hook when provider is onboarded).

---

## 7. Open Product Decisions Required Before Phase 1

1. **Geographic Launch Scope:** Initial target country/region and currency (e.g., India / INR — determines KYC document types like Aadhaar/PAN/DL, UPI payout support, SMS DLT templates, and data residency rules).
2. **Cash-on-Delivery (COD):** Will Phase 1/2 orders be strictly prepaid, or must rider floating cash / COD collection limits be supported early?
3. **Rider Onboarding Model:** Open self-registration via Android app, or invite-only/fleet-partner onboarding initially?
4. **Delivery OTP Source:** Generated by our platform and sent to customers via SMS/WhatsApp, or provided by the upstream commerce system (e.g., WooCommerce/consumer app)?
5. **Operations Admin Tech Stack:** Confirm Next.js / React + TypeScript (Vite or Next.js) inside `apps/operations-admin` sharing `packages/shared-types` and `packages/validation`.
