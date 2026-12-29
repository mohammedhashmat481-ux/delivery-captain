# Phase 4 — Fulfilment Mode Routing Architecture Report

> **Service:** `FulfilmentRoutingService` (`apps/api/src/modules/checkout-fulfilment/fulfilment-routing.service.ts`)

---

## 1. Central Routing Matrix

Category-to-mode routing is centralized in `FulfilmentRoutingService` rather than scattered across controllers:

| Marketplace Vertical (`BusinessCategory`) | Default Fulfilment Mode | Physical Logistics Entity | Server Delivery Fee (Local Dev) | Honest ETA Window |
|---|---|---|---|---|
| `FOOD` | **Mode A — `INSTANT_DELIVERY`** | Unassigned `DeliveryJob` (`INSTANT_DELIVERY`) | `3500n` paise (₹35.00) | 30–45 mins |
| `GROCERY`, `VEGETABLES_FRUITS`, `MILK_ESSENTIALS` | **Mode B — `LOCAL_STORE_DELIVERY`** | Unassigned `DeliveryJob` (`LOCAL_STORE_DELIVERY`) | `2500n` paise (₹25.00) | 45–90 mins |
| `FASHION`, `ELECTRONICS`, `GENERAL_RETAIL`, `EXTERNAL_ECOMMERCE` | **Mode D — `THIRD_PARTY_SHIPPING`** | Mock `CarrierShipment` (`MOCK_CARRIER_ADAPTER_LOCAL_ONLY`) | Mock carrier estimate (`4500n` / `7500n` paise) | 2–4 business days (Local Mock) |
| Any request for `HUB_CONSOLIDATED_SHIPMENT` | **Mode C — DEFERRED TO PHASE 7** | **Rejected (`400 MODE_C_DEFERRED_TO_PHASE_7`)** | N/A | N/A |

*Configurable exception:* A `GENERAL_RETAIL` branch configured exclusively for `LOCAL_STORE_DELIVERY` (without Mode D) routes cleanly to Mode B.

---

## 2. Serviceability & Validation Guardrails

1. **Branch Active & Open Check:** Rejects closed or deactivated branches (`BRANCH_UNAVAILABLE_FOR_FULFILMENT`).
2. **Branch Capability Check:** Rejects any fulfilment mode not listed in `branch.supportedFulfilmentModes` (`BRANCH_FULFILMENT_MODE_UNSUPPORTED`).
3. **Mixed Mode Protection:** Rejects mixed incompatible fulfilment modes inside a single seller-branch group (`MIXED_FULFILMENT_MODES_IN_SINGLE_BRANCH_GROUP`).
4. **Honest Local Coverage (Modes A & B):** Never invents delivery coverage. If `branch.servicePincodes` is populated, customer PIN must be explicitly included (`DELIVERY_ADDRESS_OUT_OF_SERVICE_AREA`); otherwise customer city must match `branch.city` (`DELIVERY_ADDRESS_OUT_OF_CITY_COVERAGE`).
5. **Mode D Mock Carrier Serviceability:** Validates 6-digit pickup/drop PINs and COD eligibility through `MockCarrierAdapter.checkServiceability` (zero live courier API calls).
6. **Mode C Data Model Readiness:** `FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT` and `DeliveryJobType.HUB_CONSOLIDATED_SHIPMENT` remain preserved in Prisma enums for Phase 7 without exposing misleading warehouse/hub workflows in Phase 4.
