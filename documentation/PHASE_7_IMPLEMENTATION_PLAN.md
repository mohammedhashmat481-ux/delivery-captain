# Phase 7 — Implementation Plan

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration, Shipment Management, Tracking, Webhooks & COD Remittance  
**Scope:** Mode D (`THIRD_PARTY_SHIPPING`) only — isolated local development with deterministic mock courier adapters.

## 1. Schema & Migration 7 Plan (`deliverycaptain` schema ONLY)
- Extend `CarrierShipment` and `CourierRemittanceTransaction` additively (preserving all Phase 1B–6 columns & constraints).
- Add 8 new models (`CourierProvider`, `CourierRateQuote`, `CourierParcel`, `CourierPickup`, `CourierTrackingEvent`, `CourierWebhookEvent`, `CourierShipmentException`, `CourierIntegrationLog`) -> **66 models total**.
- Add 6 new enums (`CourierNormalizedStatus` [18 states], `CourierPickupStatus`, `CourierWebhookStatus`, `CourierExceptionType`, `CourierExceptionResolutionStatus`, `CourierRemittanceVerificationStatus`) -> **49 enums total**.
- Create forward-only Migration 7 (`apps/api/prisma/migrations/20261228060000_phase7_third_party_courier_logistics/migration.sql`) with zero `public` references.

## 2. Backend Architecture (`apps/api/src/modules/courier-logistics/`)
- **Repository #22 (`PHASE7_COURIER_REPOSITORY` -> `PrismaPhase7CourierRepository`):** Bound strictly in `PrismaModule` (22 Prisma repositories total, zero silent fallback). Test-only `InMemoryPhase7CourierRepository` shares `InMemoryCodAndSettlementRepository` and `InMemoryCheckoutOrderRepository`.
- **Provider Abstraction:** `ICourierProviderAdapter` + `CourierAdapterRegistry` hosting `MockExpressAirAdapter` (`MOCK_EXPRESS_AIR`) and `MockSurfaceLogisticsAdapter` (`MOCK_SURFACE_LOGISTICS`), wrapped with timeout, bounded retry, circuit-breaker, and correlation-ID logging.
- **Services:**
  1. `CourierProviderAndQuoteService`: Provider directory/config (never exposes secrets), health checks, serviceability, rate quotes (marked `isMockQuote: true`), quote expiry validation.
  2. `CourierShipmentAndPickupService`: Parcel validation/packing, idempotent shipment booking with quote revalidation, timeout/uncertain-response booking recovery, private `dc-private-kyc` label generation & authorized download, pickup request/schedule/reschedule/cancel, shipment cancellation, customer tracking read service (Phase 8 foundation).
  3. `CourierTrackingWebhookCodService`: Normalized 18-state machine with out-of-order & rollback prevention (never rolls back `DELIVERED`), hardened webhook ingestion (HMAC-SHA256 + timestamp replay window + deduplication + retry + dead-letter), RTO & shipping exception workflows (never auto-triggers refund), and two-stage Courier COD Remittance (`REPORTED` -> MFA `VERIFIED` / `DISPUTED` / `REVERSED`) integrated directly with Phase 6 `FinancialLedgerService` & `SellerPayable`.
- **Controllers (`/api/dc/v1/`):**
  - `AdminCourierController` (`/admin/couriers/*`) — RBAC (`OPS_CARRIERS_MANAGE` / `FINANCE_COURIER_RECONCILE`) + `@RequireAdminMfa()`.
  - `SellerShippingController` (`/seller/shipping/*`) — Strict server-side seller tenant isolation (`SellerAccessService`).
  - `CourierWebhookController` (`/webhooks/couriers/:providerCode`) — Signature-verified, rate-limited, payload-validated webhook receiver.
  - `CustomerShipmentTrackingController` (`/customer/orders/:orderGroupId/shipments`) — Customer-owned clean tracking foundation for Phase 8.

## 3. Frontend UI Plan (Approved Brand Light Palette `#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`)
- **Operations Admin (`apps/operations-admin`):** 14-screen `AdminCourierWorkspace` (`Courier Provider Directory`, `Provider Configuration`, `Serviceability & Rate Quotes`, `Shipment Overview`, `Shipment Details`, `Pickup Management`, `Tracking Timeline`, `Webhook Event Monitor`, `Failed Webhook Events`, `Courier COD Remittance`, `Courier COD Reconciliation`, `Shipment Exceptions`, `RTO Management`, `Courier Integration Health`).
- **Seller Web (`apps/seller-web`):** Seller-scoped `SellerShippingPanel` (eligible Mode D orders, parcel dimensions/packing confirmation, serviceability & quotes, booking/label download, pickup request, tracking timeline, RTO/exceptions, read-only courier COD status).

## 4. Verification & Restrictions
- Zero changes to Bellary Online (`D:\qelvora.in\bellaryonline\`), Mode A/B local delivery, or Phase 1B–6 regressions.
- No Docker installation, no VPS/remote DB access, no real courier/bank/payment/notification calls.
- Comprehensive unit, mock-Prisma, adapter contract, webhook security, adversarial tenant-isolation, multi-remittance COD, and Phase 1B–6 regression tests.
- Produce all 20 required `PHASE_7_*.md` documentation reports and STOP after Phase 7.
