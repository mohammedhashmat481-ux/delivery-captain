# PHASE 7 — COURIER PROVIDER ARCHITECTURE REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration, Shipment Management, Tracking, Webhooks & COD Remittance (Mode D — `THIRD_PARTY_SHIPPING`)  
**Status:** Verified Locally (Mock Adapters Only; Live Courier APIs Deferred & Not Connected)

---

## 1. Architectural Principle — Provider Independence

DeliveryCaptain decouples all Mode D order fulfilment, parcel preparation, tracking, RTO, and courier COD accounting from individual third-party courier APIs through a strict **Adapter + Registry + Repository** pattern inside the `CourierLogisticsModule` (`apps/api/src/modules/courier-logistics/`).

- Order, checkout, and financial modules never call courier provider HTTP clients directly.
- Adding a new real courier provider (e.g., Delhivery, Blue Dart, DTDC, Xpressbees) in a future authorized integration phase requires implementing `ICourierProviderAdapter`, registering its adapter type in `CourierAdapterRegistry`, and adding a `CourierProvider` configuration row with a secret reference — with zero changes to order, checkout, seller portal, or financial ledger modules.
- Mode A (`INSTANT_DELIVERY`) and Mode B (`LOCAL_STORE_DELIVERY`) local rider workflows remain 100% untouched. Mode C (`HUB_CONSOLIDATED_SHIPMENT`) remains deferred to Phase 10.

---

## 2. Canonical Adapter Interface (`ICourierProviderAdapter`)

Defined in `apps/api/src/modules/courier-logistics/courier-adapter.interface.ts`, every courier adapter implements 10 standardized operations:

| Method | Responsibility |
|---|---|
| `healthCheck()` | Deterministic / live provider health probe returning status, latency, and `isMock` marker |
| `checkServiceability(input)` | Validates origin/destination pincodes, parcel weight/dimensions, COD eligibility, and service availability |
| `calculateShippingRate(input)` | Computes normalized shipping rate estimate in `BIGINT` paise (`estimatedChargeMinor`) and ETA day range |
| `createShipment(input)` | Books external shipment, generates AWB/tracking URL, supports deterministic timeout simulation (`simulateTimeout`) |
| `cancelShipment(input)` | Requests pre-pickup shipment cancellation at the courier provider |
| `schedulePickup(input)` | Schedules courier pickup slot with idempotency support and deterministic failure simulation (`simulateFailure`) |
| `getLabel(input)` | Generates carrier label payload (`PDF` / `ZPL` / `PNG`) for storage in private `dc-private-kyc` bucket |
| `getTracking(input)` | Retrieves normalized shipment tracking events mapped to the 18-state `CourierNormalizedStatus` model |
| `getShipmentStatus(input)` | Queries current provider shipment state (used during booking-timeout recovery to prevent duplicate bookings) |
| `getCODRemittance(input)` | Queries provider COD remittance status for reconciliation verification |
| `verifyWebhook(input)` | Cryptographically verifies HMAC-SHA256 signature (`crypto.timingSafeEqual`) and timestamp replay window (`<= 300s`) |

---

## 3. Local Deterministic Mock Providers

Implemented in `apps/api/src/modules/courier-logistics/mock-courier.adapters.ts` and registered via `CourierAdapterRegistry`:

1. **`MOCK_EXPRESS_AIR` (`MockExpressAirAdapter`)**
   - Services: `EXPRESS_AIR`, `STANDARD`
   - Limits: up to 15 kg (`15000g`), 100 × 100 × 100 cm
   - Unserviceable test prefix: pincodes starting with `999`
   - COD blocked above ₹50,000 (`5000000` paise) or pincodes starting with `998`
   - Faster ETA (2–3 days), higher air-express rate formula in `BIGINT` paise
   - Clearly flagged `isMockProvider: true`, `isMockQuote: true`, `isMockShipment: true`
2. **`MOCK_SURFACE_LOGISTICS` (`MockSurfaceLogisticsAdapter`)**
   - Services: `SURFACE`, `STANDARD`
   - Limits: up to 30 kg (`30000g`), 150 × 150 × 150 cm
   - Unserviceable test prefix: pincodes starting with `999` or `997`
   - Economy surface rate formula in `BIGINT` paise (4–6 days ETA)
   - Supports multi-provider comparison and multi-carrier checkouts in the same parent `CustomerOrderGroup`

---

## 4. Resilience, Timeout Recovery & Integration Logging

- **Timeouts & Circuit Tracking:** Each `CourierProvider` stores `timeoutMs`, `maxRetries`, `rateLimitPerMinute`, `circuitState` (`CLOSED` / `OPEN`), `consecutiveFailures`, `lastHealthCheckAt`, and `lastErrorMessage`.
- **Booking Timeout Recovery:** If `createShipment` throws `CourierProviderTimeoutError`, DeliveryCaptain does **not** blindly retry and double-book. It records `bookingState = 'BOOKING_TIMEOUT_RECOVERY'` and logs an auditable `CourierIntegrationLog` entry. Operations Admin triggers `POST /api/dc/v1/admin/couriers/shipments/:shipmentId/recover-timeout` (MFA-protected), which queries `adapter.getShipmentStatus` before deciding whether to reconcile an existing AWB or safely rebook.
- **Structured Integration Logs:** Every adapter call writes a PII-scrubbed `CourierIntegrationLog` record (`correlationId`, `providerCode`, `operation`, `success`, `latencyMs`, `errorCode`, `errorMessage`, `isMockCall`).

---

## 5. Verification Status

- **Verified:** Adapter contract suite (`apps/api/src/persistence/phase7-prisma-repositories.spec.ts`), multi-provider routing & timeout recovery (`apps/api/src/modules/phase7.integration.spec.ts`), and production `AppModule` wiring to `PrismaPhase7CourierRepository` (Repository #22 of 22).
- **NOT VERIFIED / DEFERRED:** Real third-party courier HTTP/REST/SOAP integrations and real carrier credentials (explicitly prohibited in Phase 7).
