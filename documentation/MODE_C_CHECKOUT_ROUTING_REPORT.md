# MODE C CHECKOUT ROUTING REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29

## 1. Defect Found & Fixed

Previously, `apps/api/src/modules/checkout-fulfilment/checkout.service.ts` used a binary `if (INSTANT_DELIVERY || LOCAL_STORE_DELIVERY) { ... } else { /* book Mode D CarrierShipment */ }`. If `DC_ENABLE_MODE_C_CHECKOUT=true` were ever toggled on, a `HUB_CONSOLIDATED_SHIPMENT` order would silently fall into the `else` branch and book a third-party courier shipment.

## 2. Explicit Branch Handling Implemented

| Fulfilment Mode | Default Flag (`false`) | Flag Enabled (`true`) | Checkout Execution Path |
|---|---|---|---|
| `INSTANT_DELIVERY` (Mode A) | Allowed | Allowed | Creates local `DeliveryJob` (`INSTANT_FOOD`), ₹35 fee |
| `LOCAL_STORE_DELIVERY` (Mode B) | Allowed | Allowed | Creates local `DeliveryJob` (`LOCAL_STORE`), ₹25 fee |
| `THIRD_PARTY_SHIPPING` (Mode D) | Allowed | Allowed | Unified `CourierAdapterRegistry` (`MockExpressAirAdapter`), preserved **₹45 / ₹75** fee policy, summed quantity weight estimate |
| `HUB_CONSOLIDATED_SHIPMENT` (Mode C) | Rejected (`MODE_C_DEFERRED_TO_PHASE_7`) | Routing allows non-perishables (blocks perishables); checkout throws **`400 MODE_C_CHECKOUT_NOT_WIRED`** | **Never** books a third-party `CarrierShipment` |
| Unknown / unsupported | Rejected | Rejected | Throws **`400 UNSUPPORTED_FULFILMENT_MODE`** |

## 3. Preserved Guarantees

- `DC_ENABLE_MODE_C_CHECKOUT` remains **`false`** by default (and in all `.env.*.example` templates).
- COD collection, seller-wise settlement, inventory reservation, and idempotency logic are completely unchanged.
- Verified in `mode-c-checkout.spec.ts` (**1/1 PASS**), `open003-routing.spec.ts` (**3/3 PASS**), `phase4.integration.spec.ts` (**6/6 PASS**), and `phase7.integration.spec.ts` (**5/5 PASS**).
