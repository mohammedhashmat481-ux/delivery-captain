# PHASE 7 — SERVICEABILITY AND RATE QUOTE REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Deterministic Mock Quotes Only; Marked `isMockQuote: true`)

---

## 1. Serviceability & Rate Estimation Workflow

Implemented in `CourierProviderAndQuoteService` (`apps/api/src/modules/courier-logistics/courier-provider-quote.service.ts`) and persisted in `deliverycaptain.courier_rate_quotes`.

### Inputs Validated via Zod (`courierServiceabilityQuoteSchema`)
- `pickupPincode` and `dropPincode` (strict 6-digit Indian pincode validation)
- `weightGrams` (positive integer), `lengthCm`, `widthCm`, `heightCm` (positive dimensions)
- `declaredValueMinor` (`BIGINT` paise, non-negative)
- `isCod` (boolean) and `codAmountMinor` (`BIGINT` paise)
- Optional `sellerId`, `branchId`, `providerCode`, `serviceCode`

### Normalized Multi-Provider Response
For every active matching provider, the service queries `checkServiceability` and `calculateShippingRate` through `CourierAdapterRegistry`, computes volumetric weight cleanly, persists each `CourierRateQuote` with a **30-minute expiry window (`expiresAt`)**, and returns:
- `quoteCode`, `providerCode`, `serviceCode`
- `serviceable` (boolean) and `codAvailable` (boolean)
- `estimatedChargeMinor` (stringified `BIGINT` paise)
- `estimatedDaysMin`, `estimatedDaysMax`
- `failureReason` (populated when pincode unserviceable, weight/dimension exceeded, or COD exceeds provider ceiling)
- `isMockQuote: true` (explicitly surfaced to Operations Admin and Seller Web UI so mock estimates are never mistaken for live carrier tariffs)
- `serviceableCount` and `isMockQuotes: true` summary flags

---

## 2. API Endpoints

| Endpoint | Actor | Behavior |
|---|---|---|
| `POST /api/dc/v1/admin/couriers/quotes` | Operations Admin (`OPS_CARRIERS_MANAGE`) | Multi-provider serviceability & mock quote lookup across all active providers |
| `POST /api/dc/v1/seller/shipping/quotes` | Seller (`SELLER_ORDERS_READ`) | Tenant-scoped serviceability & mock quote lookup (`sellerId` forced from JWT principal) |

---

## 3. Booking-Time Revalidation & Expiry Protection

Quotes are **not** blindly trusted during shipment booking (`CourierShipmentAndPickupService.bookShipment`):
1. If a `quoteId` is supplied, the booking service verifies it exists, matches the selected `providerCode`, was marked `serviceable: true`, and has **not expired** (`expiresAt > now`). Expired quotes fail with `HTTP 400 QUOTE_EXPIRED`.
2. Even with a valid quote, the booking service revalidates active provider status, COD support, weight/dimension limits, and pincode serviceability against the provider adapter before calling `adapter.createShipment`.
3. Unserviceable routes (e.g., pincode `999001`) return `serviceable: false` with clear `failureReason` and are blocked from booking (`HTTP 400 ROUTE_NOT_SERVICEABLE`).

---

## 4. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Tests 1 & 2) and `apps/api/src/persistence/phase7-prisma-repositories.spec.ts`:
  - Valid route (`583101 -> 560038`) returns quotes from both `MOCK_EXPRESS_AIR` and `MOCK_SURFACE_LOGISTICS` with `isMockQuotes: true`.
  - Unserviceable route (`583101 -> 999001`) returns `serviceableCount: 0`.
  - Expired quote (`expiresAt` in past) is strictly rejected on shipment booking (`400 QUOTE_EXPIRED`).
- **NOT VERIFIED:** Live courier rate tables, live pincode serviceability feeds, and live fuel/COD surcharge APIs.
