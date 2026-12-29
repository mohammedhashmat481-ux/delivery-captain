# Phase 4 — Unified Multi-Seller Checkout Engine Report

> **Project:** DeliveryCaptain  
> **Scope:** Local isolated backend foundation (`/api/dc/v1/checkout/preview`, `/api/dc/v1/checkout`)  
> **Payment Gateway Status:** `PAYMENT_GATEWAY_STATUS = NOT_VERIFIED` (Local mock adapter only; no live gateway calls)

---

## 1. Architecture Overview

The unified checkout engine (`apps/api/src/modules/checkout-fulfilment/checkout.service.ts`) lets a customer submit one multi-seller, multi-category cart and receive one parent `CustomerOrderGroup`, while decomposing fulfilment cleanly into independent branch-scoped `SellerOrder`s, `FulfilmentGroup`s, `DeliveryJob`s (Modes A/B) or `CarrierShipment`s (Mode D), and per-delivery COD obligations.

```mermaid
flowchart LR
  Cart["Customer Cart\n(Multi-Seller / Multi-Category)"] --> Val["Server Validation\n& Duplicate Line Merge"]
  Val --> Group["Group by\n(sellerId, branchId)"]
  Group --> Route["FulfilmentRoutingService\n(Modes A / B / D; Reject C)"]
  Route --> Price["Server BigInt Paise\nPricing & COD Limits"]
  Price -->|POST /checkout/preview| Prev["Read-Only Preview\n(Zero Stock Reservation)"]
  Price -->|POST /checkout| Tx["Serializable Prisma Tx:\nReserve Stock + Create Graph\n+ Per-Delivery COD + Outbox + Audit"]
```

---

## 2. Server-Side Validation & Pricing Guarantees

| Invariant | Enforcement Implementation |
|---|---|
| **Zero Client Price Trust** | `checkoutPreviewSchema` and `checkoutSubmitSchema` omit price/total/fee fields; `CheckoutService.validateAndPlanCheckout` reads authoritative `ProductVariant.sellingPriceMinor` from DB and calculates `computeLineSubtotalMinor(unitPriceMinor, qtyMilli)` using pure `BigInt` paise & milli-units. |
| **Duplicate Cart Lines** | Duplicate `(sellerId, branchId, productId, variantId)` items are merged by summing `qtyMilli` prior to stock validation so split lines cannot bypass branch inventory limits. |
| **Seller & Branch Eligibility** | Rejects non-existent, inactive, `DRAFT`, `SUBMITTED`, `UNDER_REVIEW`, `REJECTED`, or `SUSPENDED` sellers (`SELLER_NOT_ELIGIBLE_FOR_CHECKOUT`) and inactive/closed branches (`BRANCH_INACTIVE_OR_CLOSED`). |
| **Catalogue & Variant Eligibility** | Rejects non-`APPROVED` or unavailable products (`PRODUCT_NOT_AVAILABLE`), inactive/unavailable or mismatched variants (`VARIANT_UNAVAILABLE`), and inactive categories (`CATEGORY_INACTIVE`). |
| **Preview Purity** | `POST /api/dc/v1/checkout/preview` executes strictly read-only — zero permanent inventory holds and zero order/payment writes. |
| **Atomic Checkout & Idempotency** | `POST /api/dc/v1/checkout` executes inside a single `Prisma.TransactionIsolationLevel.Serializable` transaction. Duplicate `idempotencyKey` replays return `{ orderGroup, duplicatePrevented: true }` only for the owning customer (`IDEMPOTENCY_KEY_OWNERSHIP_MISMATCH` -> HTTP 403 for cross-customer attempts). |
| **Tax Integrity** | Taxes remain `0` paise with explicit notice pending verified CA/GST configuration (Phase 0.4 rule). |

---

## 3. Endpoints Implemented

- `POST /api/dc/v1/checkout/preview` (`CUSTOMER_CHECKOUT`): Returns seller/branch breakdown, fulfilment mode, honest separate-delivery ETA notice, per-delivery COD payable amounts, and grand total.
- `POST /api/dc/v1/checkout` (`CUSTOMER_CHECKOUT`): Atomically persists the entire order graph, reserves tracked branch inventory, creates per-delivery COD / payable / online clearing ledger records, appends initial `OrderStatusHistory` + `DeliveryTrackingEvent`, and enqueues `CHECKOUT_ORDER_CREATED` outbox & audit records.
