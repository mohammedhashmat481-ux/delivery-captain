# Phase 5 — DeliveryCaptain Implementation Plan
## Local Delivery Operations, Rider Management, Dispatch & Proof of Delivery

> **Workspace:** `D:\qelvora.in\delivery captain\`  
> **Phase 4 Prerequisite Review Result:** **SATISFACTORY — ZERO BLOCKERS.** All 49 Prisma models (49 SQL tables, 35 enums, 0 `public` references), unified multi-seller checkout, Modes A/B/D routing, inventory reservations, seller order workflows, and 67/67 non-PostgreSQL tests passed cleanly.  
> **Strict Phase Boundary:** Modes A (`INSTANT_DELIVERY`) and B (`LOCAL_STORE_DELIVERY`) ONLY. Zero COD cash collection/reconciliation/settlement changes (Phase 6), zero live 3PL/Mode D automation (Phase 7), zero Mode C hub operations, zero Docker/VPS/Bellary Online changes, zero real maps/SMS/push/payment calls.

---

## 1. Database & Prisma Plan (Forward-Only Migration 5)

- **Reuse & Extend (Zero Duplication):**
  - Extend `RiderDutyStatus` (`ONLINE`, `BUSY`, `PAUSED` added alongside existing values).
  - Extend `DeliveryJobStatus` (`CREATED`, `WAITING_FOR_ASSIGNMENT`, `ACCEPTED`, `PICKUP_CONFIRMED`, `IN_TRANSIT`, `ARRIVED_AT_CUSTOMER`, `DELIVERY_FAILED`, `RETURN_REQUIRED`, `RETURN_IN_PROGRESS`, `RETURNED_TO_SELLER`).
  - Extend `RiderProfile` (application metadata, emergency contact, driving licence masked, `onboardingStatus`, review feedback, `internalAdminNotes`, `maxConcurrentJobs`, `supportedFulfilmentModes`, `phoneVerified`, lifecycle timestamps).
  - Extend `DeliveryJob` (`idempotencyKey`, hashed OTP expiry/attempts/consumed flags, `otpRequired`, `failureReason`, `failureNote`, `returnInitiatedAt`, `returnedToSellerAt`, `priority`).
- **Add 6 New Enums (Total: 41 Enums) & 8 Focused New Models (Total: 57 Models strictly in `deliverycaptain`):**
  1. `RiderDocument` (`rider_documents`) — private `dc-private-kyc` metadata.
  2. `RiderOnboardingReview` (`rider_onboarding_reviews`) — immutable admin decisions (`internalNote` hidden from riders).
  3. `RiderServiceArea` (`rider_service_areas`) — configurable city, pincodes, branch eligibility, radius.
  4. `RiderAssignment` (`rider_assignments`) — active assignment partial unique index `WHERE is_active = true` per `delivery_job_id` + scoring breakdown + timeout tracking.
  5. `DeliveryAttempt` (`delivery_attempts`) — immutable delivery attempt & failure history.
  6. `DeliveryProof` (`delivery_proofs`) — OTP verified flag, recipient name, private `dc-private-kyc` photo ref, notes, location metadata.
  7. `DeliveryStatusHistory` (`delivery_status_history`) — immutable job transition audit log.
  8. `RiderNotification` (`rider_notifications`) — persisted mock notification inbox for Rider Android.
- **Migration File:** `apps/api/prisma/migrations/20261228040000_phase5_rider_dispatch_pod_returns/migration.sql`.

---

## 2. Backend Module & Repository Plan

- **2 New Prisma Repositories (Total: 20 Prisma Repositories bound strictly in `PrismaModule`, zero silent fallback):**
  - `RIDER_MANAGEMENT_REPOSITORY` (`PrismaRiderManagementRepository`)
  - `DELIVERY_DISPATCH_REPOSITORY` (`PrismaDeliveryDispatchRepository`)
- **Segregated Test-Only Adapters:** `apps/api/src/persistence/testing/phase5-in-memory-repositories.ts`.
- **Module (`apps/api/src/modules/local-delivery/`):**
  - `RiderManagementService` & `RiderController` (`/api/dc/v1/rider/*`)
  - `DispatchEngineService` & `AdminRiderDispatchController` (`/api/dc/v1/admin/riders/*`, `/api/dc/v1/admin/dispatch/*`, `/api/dc/v1/admin/deliveries/*`)
  - `DeliveryExecutionService` (state machine, concurrent accept/reject, hashed OTP with expiry/attempt-limit/replay protection, private POD, failed deliveries & return-to-seller without altering Phase 6 financials)
  - `SellerDeliveryController` (`/api/dc/v1/seller/delivery-jobs/*` — strictly read-only & tenant-isolated)

---

## 3. Frontend & Testing Plan

- **Rider Android (`apps/rider-android`):** Real API client (`src/api/riderApi.ts`) + all 17 operational screens (`src/screens/RiderScreens.tsx` & `src/App.tsx`), hardware SecureStore tokens, offline mutation queue preserved, zero fake completed deliveries, zero earnings/payout screens.
- **Operations Admin (`apps/operations-admin`):** Rider Onboarding & Directory panel + Dispatch Board & Active/Failed/Returns monitoring panel (MFA + RBAC enforced).
- **Seller Web (`apps/seller-web`):** Read-only Delivery Tracking visibility panel (strictly tenant-isolated, zero rider KYC docs).
- **Verification:** Prisma validate/generate, SQL parity check (`57 Models = 57 Tables`, `41 Enums = 41 Types`, `0 public refs`), Mock-Prisma repository unit tests, full HTTP integration + all **24 adversarial security scenarios**, Rider Android + Seller Web + Operations Admin tests, and full Phase 1B–4 regression suites.
