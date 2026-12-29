# Phase 5 — Rider Availability & Service Area Eligibility Report

> **Endpoints:** `PATCH /api/dc/v1/rider/availability`, `PUT /api/dc/v1/admin/riders/:riderId/service-areas`  
> **Models:** `RiderProfile.dutyStatus`, `RiderServiceArea` (`rider_service_areas`)

---

## 1. Availability State Enforcement

Supported duty states: `OFFLINE`, `ONLINE` (plus legacy `ONLINE_AVAILABLE`), `BUSY`, `PAUSED`, `SUSPENDED`.

- **Unapproved Riders Blocked:** Attempting `PATCH /rider/availability { dutyStatus: "ONLINE" }` before `onboardingStatus === APPROVED` fails with `403 RIDER_NOT_APPROVED`.
- **Suspended Riders Blocked:** Suspended/inactive riders cannot change duty status (`403 RIDER_SUSPENDED`).
- **Active Job Protection:** A rider with active assigned/accepted/in-transit jobs cannot go `OFFLINE` (`409 RIDER_HAS_ACTIVE_DELIVERIES`).
- **Capacity Sync:** Accepting jobs up to `maxConcurrentJobs` transitions rider to `BUSY`; completing or returning jobs restores `ONLINE` when below capacity.
- **Location Privacy Boundary:** Device-reported `lastLatitude`/`lastLongitude` are recorded strictly as operational metadata — NEVER treated as verified identity or proof of delivery.

---

## 2. Configurable Service Areas & Eligibility

- `RiderServiceArea` stores configurable `city`, `pincodes[]`, `branchIds[]`, `serviceRadiusMeters`, and `isActive` per rider.
- `DispatchEngineService.evaluateRiderEligibility` checks ALL 6 criteria deterministically:
  1. `isActive === true` and `onboardingStatus === APPROVED`
  2. `dutyStatus === ONLINE` (or `ONLINE_AVAILABLE`)
  3. `activeJobs < maxConcurrentJobs`
  4. `supportedFulfilmentModes` includes job's mode (`INSTANT_DELIVERY` or `LOCAL_STORE_DELIVERY`)
  5. Vehicle compatibility (`INSTANT_DELIVERY`: `BICYCLE | ELECTRIC_SCOOTER | MOTORCYCLE`; `LOCAL_STORE_DELIVERY`: all 5 vehicle types)
  6. Configured `RiderServiceArea` city, pincode, and branch match (never invents coverage).
