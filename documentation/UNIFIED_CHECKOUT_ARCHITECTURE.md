# Unified Marketplace Checkout Architecture

> **Product:** DeliveryCaptain (Integrated with Bellary Online)  
> **Core Principle:** **One Customer Checkout Experience → Multiple Independent Seller Orders, Category-Driven Fulfilment Groups, and Physical Shipments.** Never collapse a multi-seller checkout into a single physical delivery.

---

## 1. End-to-End Walkthrough: Reference Multi-Seller Cart

Consider a customer in Ballari building one unified cart containing 4 sellers across 4 categories:

| Cart Line | Seller | Category | Item Total | Assigned Fulfilment Mode | Physical Delivery Behavior |
| :--- | :--- | :--- | :---: | :--- | :--- |
| 1 | **Restaurant A** | Hot Food | ₹250 | `INSTANT_DELIVERY` (Mode A) | Dedicated immediate Rider Job #1 (30–40 min ETA) |
| 2 | **Grocery Store B** | Milk & Fruits | ₹180 | `LOCAL_STORE_DELIVERY` (Mode B) | Dedicated local Rider Job #2 (45–60 min ETA) |
| 3 | **Clothing Seller C** | Cotton Shirt | ₹700 | `HUB_CONSOLIDATED_SHIPMENT` (Mode C) *or `THIRD_PARTY_SHIPPING` (Mode D)* | Combined retail shipment (1–3 days ETA) |
| 4 | **Electronics Seller D** | Earphones | ₹900 | `HUB_CONSOLIDATED_SHIPMENT` (Mode C) *or `THIRD_PARTY_SHIPPING` (Mode D)* | Consolidated with Seller C at Ballari Hub if hub enabled, else separate carrier shipment |

**Cart Item Subtotal:** ₹2,030 (+ category-specific delivery fees + applicable taxes − applicable discounts) → **Paid in ONE single customer checkout transaction.**

---

## 2. Parent-Child Order Decomposition Hierarchy

```mermaid
flowchart TD
    Pay["Single Customer Payment\n(1 PaymentTransaction: Prepaid Gateway or Split COD)"]
    COG["1 Parent CustomerOrderGroup\n(COG-2026-000142 | Status: PARTIALLY_IN_PROGRESS)"]

    FG1["FulfilmentGroup #1\nMode: INSTANT_DELIVERY\nETA: Today, 35 mins\nDelivery Fee: ₹30"]
    FG2["FulfilmentGroup #2\nMode: LOCAL_STORE_DELIVERY\nETA: Today, 55 mins\nDelivery Fee: ₹20"]
    FG3["FulfilmentGroup #3\nMode: HUB_CONSOLIDATED_SHIPMENT\n(or THIRD_PARTY_SHIPPING if hub disabled)\nETA: 2-3 Days | Delivery Fee: ₹40"]

    SO1["SellerOrder #1\nRestaurant A (₹250)"]
    SO2["SellerOrder #2\nGrocery Store B (₹180)"]
    SO3["SellerOrder #3\nClothing Seller C (₹700)"]
    SO4["SellerOrder #4\nElectronics Seller D (₹900)"]

    DJ1["DeliveryJob #1\n(Instant Food Rider)"]
    DJ2["DeliveryJob #2\n(Local Grocery Rider)"]
    P3["HubParcel #3\n(First-Mile -> Hub)"]
    P4["HubParcel #4\n(First-Mile -> Hub)"]
    SH3["Consolidated Shipment #3\n(Hub -> Customer DeliveryJob #3\nor 3PL CarrierShipment)"]

    Pay --> COG
    COG --> FG1
    COG --> FG2
    COG --> FG3

    FG1 --> SO1 --> DJ1
    FG2 --> SO2 --> DJ2
    FG3 --> SO3 --> P3 --> SH3
    FG3 --> SO4 --> P4 --> SH3
```

### Decomposition Rules (Deterministic Server-Side Algorithm)
1. **Step 1 — Seller Grouping:** Group cart line items by `(sellerId, branchId)`. Each unique `(sellerId, branchId)` produces **exactly one `SellerOrder`**.
2. **Step 2 — Fulfilment Mode Resolution:** Each `SellerOrder` is assigned a `FulfilmentMode` based on:
   - Product category / vertical (`FOOD` → `INSTANT_DELIVERY`; `GROCERY`/`FRESH` → `LOCAL_STORE_DELIVERY`; `FASHION`/`ELECTRONICS`/`RETAIL` → `HUB_CONSOLIDATED_SHIPMENT` or `THIRD_PARTY_SHIPPING`).
   - Seller branch location vs customer drop coordinates (service zone check).
   - Active hub/logistics configuration for the customer's service area (e.g., if no consolidation hub is active in the zone, retail defaults cleanly to `THIRD_PARTY_SHIPPING` per seller).
   - Customer delivery speed choice (if Express Local vs Standard Shipping is offered for nearby retail).
3. **Step 3 — Fulfilment Group Creation:**
   - Every `INSTANT_DELIVERY` `SellerOrder` creates its **own** `FulfilmentGroup` (1 restaurant = 1 delivery job by default).
   - Every `LOCAL_STORE_DELIVERY` `SellerOrder` creates its **own** `FulfilmentGroup` (1 local store = 1 delivery job by default).
   - Eligible `HUB_CONSOLIDATED_SHIPMENT` `SellerOrders` sharing the same destination address, target consolidation hub, and compatible delivery window are grouped into **one** `FulfilmentGroup` (with independent parcel tracking and partial-release fallback if one seller is delayed).
   - Every `THIRD_PARTY_SHIPPING` `SellerOrder` creates its own `FulfilmentGroup` (direct seller → carrier shipment).

---

## 3. Checkout Validation & Transaction Boundaries

### Pre-Checkout Quote API (`POST /api/dc/v1/checkout/quote`)
Before the customer clicks **Pay**, the backend computes and returns a transparent, grouped breakdown:
- Per-group seller names, items, stock/menu availability check, **individual delivery fee**, and **honest separate ETA promise** (*"Arriving in 35 mins"*, *"Arriving in 55 mins"*, *"Arriving in 2–3 days — 2 items shipped together"*).
- Clear UI notice whenever items will arrive in separate deliveries — **never** show one misleading single date across food and retail.
- Coupon validation: clearly separates **Platform-funded coupons** (allocated proportionally across eligible `SellerOrders`) from **Seller-funded coupons** (applied strictly to that seller's `SellerOrder`).
- **COD Eligibility Evaluation:** Evaluates COD per `FulfilmentGroup`! If Food allows COD up to ₹500 but Electronics requires Prepaid (or total cart exceeds COD cap), checkout either enforces Prepaid for the whole unified checkout OR offers explicit *"Pay Online for Retail, COD for Local"* only if business approves split-tender checkout (recommended MVP: **single tender per checkout** — COD allowed only if ALL groups in the cart permit COD and total ≤ COD cap; otherwise Prepaid required, with clear inline reason).

### Atomic Checkout Creation (`POST /api/dc/v1/checkout/confirm`)
1. **Idempotency:** Requires unique client `Idempotency-Key` stored in `idempotency_keys` and `customer_order_groups.idempotency_key`.
2. **Inventory & Open-Store Lock:** Inside a PostgreSQL transaction (using deterministic `ORDER BY id` lock ordering to prevent deadlocks across multi-seller carts):
   - Verify each `StoreBranch` is `is_open_now = true` (for Mode A/B) and within service radius.
   - Verify & reserve/decrement stock atomically (`branch_inventory` or legacy `Product.stockQty`).
   - Validate relational add-on prices (`product_addon_options`) server-side — never trust client prices.
3. **Payment Gate (Fixes `CRIT-01`):**
   - **Prepaid:** Creates `CustomerOrderGroup` in `AWAITING_PAYMENT` + `PaymentTransaction` in `INITIATED` (with soft stock reservation TTL, e.g. 10–15 min). Only after verified payment gateway HMAC webhook confirms `CAPTURED` does the order transition to `CONFIRMED` and emit `outbox_events` to notify all sellers simultaneously!
   - **COD (where eligible):** Creates `CustomerOrderGroup` in `CONFIRMED` immediately and emits `outbox_events` to notify sellers.

---

## 4. Partial Cancellation, Seller Rejection & Unified Tracking

- **If Restaurant A rejects after unified Prepaid checkout:**
  - `SellerOrder #1` moves to `REJECTED_BY_SELLER`; `FulfilmentGroup #1` moves to `CANCELLED`.
  - **Other sellers (`Grocery B`, `Clothing C`, `Electronics D`) are NOT disrupted!**
  - Automatic partial `RefundTransaction` is initiated for ₹250 + Food delivery fee (₹30) + Food tax, linked directly to the parent `PaymentTransaction`.
  - Parent `CustomerOrderGroup` transitions to `PARTIALLY_CANCELLED` / `PARTIALLY_IN_PROGRESS`.
- **Customer Cancellation Eligibility:**
  - *Mode A (Food):* Cancellable only before `PREPARING` (or with configurable cancellation fee after preparation starts).
  - *Mode B (Grocery):* Cancellable before `PICKED_UP`.
  - *Mode C/D (Retail/Hub):* Individual items/seller orders cancellable before `DISPATCHED_TO_HUB` / `HANDED_TO_CARRIER`; post-dispatch requires RTO or return after delivery.
- **Unified Customer Tracking View:** Displays one parent order card (`COG-2026-000142`) with stacked progress cards for each `FulfilmentGroup` / `Shipment` — live map for Mode A & Mode B active riders, milestone timeline + carrier AWB link for Mode C & Mode D parcels — and never marks the parent order `DELIVERED` until every non-cancelled `FulfilmentGroup` reaches terminal completion.
