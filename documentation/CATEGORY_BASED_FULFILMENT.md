# Category-Based Fulfilment Architecture (4 Fulfilment Modes)

> **Product:** DeliveryCaptain  
> **Core Rule:** **Do NOT force one delivery workflow onto every product category.** Every product category and seller branch routes through the fulfilment mode matching its perishability, preparation model, speed SLA, and regional logistics capacity.

---

## 1. Fulfilment Mode Decision Matrix

| Attribute | Mode A: `INSTANT_DELIVERY` | Mode B: `LOCAL_STORE_DELIVERY` | Mode C: `HUB_CONSOLIDATED_SHIPMENT` | Mode D: `THIRD_PARTY_SHIPPING` |
| :--- | :--- | :--- | :--- | :--- |
| **Target Categories** | Restaurant food, hot meals, beverages, bakery, urgent ready-to-eat | Vegetables, fruits, milk, dairy, groceries, medicines/nearby retail | Clothing, fashion, footwear, electronics, home & kitchen, multi-seller retail | WooCommerce stores, independent e-commerce sites, inter-city/long-distance sellers, direct-courier retail |
| **Default Grouping** | **1 Restaurant = 1 Delivery Job** (strict default) | **1 Local Store = 1 Delivery Job** (strict default) | **Multiple Sellers → 1 Consolidation Hub → 1 Combined Shipment** (with partial-release fallback) | **1 Seller Order = 1 Carrier Shipment** (per seller's courier dispatch) |
| **Time Sensitivity** | Critical (20–45 mins) | High (30–90 mins / same-day slots) | Standard (1–4 days; never falsely promised same-day) | Carrier-defined (1–7 days) |
| **Prep Workflow** | Accept + set `prepEtaMins` → `PREPARING` → `READY_FOR_PICKUP` | Accept → `PACKING` (bag count / cold check) → `READY_FOR_PICKUP` | Accept → `PACKED` (print parcel barcode/label) → `FIRST_MILE_PICKUP` / `HUB_DROP` | Accept → `PACKED` → Create AWB/Label → `CARRIER_HANDOVER` |
| **Dispatch Timing** | **Just-In-Time (JIT):** Dispatch rider `X` mins before `prepEtaEnds` so hot food doesn't sit cold | On `PACKING` / `READY_FOR_PICKUP` | First-mile pickup batch to hub → Last-mile dispatch once hub consolidation completes | External carrier pickup webhook / manifest |
| **Drop Verification** | Delivery OTP (default); optional leave-at-door photo | Delivery OTP + optional bag-count/POD photo | Delivery OTP + **mandatory POD photo** (high-value electronics/fashion) | Carrier delivery webhook + carrier POD/OTP |
| **Returns / RTO** | Non-returnable (issue/refund claim only); failed delivery → policy disposal/return | Perishable/damaged claim; non-perishable RTO to store | Full item/parcel Return Request + Reverse Pickup (`RETURN_PICKUP`) to hub/seller | Carrier RTO + reverse pickup via carrier adapter |

---

## 2. Mode A — `INSTANT_DELIVERY` (Food & Urgent Ready-to-Eat)

### Workflow
`Customer Checkout` → `Restaurant Accepts (sets prepEtaMins)` → `PREPARING` → *(JIT Dispatch triggers)* → `Delivery Partner Assigned` → `Rider Arrives at Restaurant` → `Pickup Code Verified` → `Customer Live Tracking + Delivery OTP` → `DELIVERED`

### Key Architectural Rules
- **Single-Restaurant Default:** Orders from Restaurant A and Restaurant B in the same customer checkout **always create two separate `FulfilmentGroups` and two separate `DeliveryJobs` by default**. Riders are never forced to ride across multiple unrelated restaurants while hot food gets cold.
- **Short Seller Acceptance SLA:** If a restaurant does not respond within configurable timeout (e.g., 3–5 minutes), the system escalates audible alerts / auto-cancels that `SellerOrder` with automatic partial refund while leaving other items in the cart intact.
- **Just-In-Time (JIT) Dispatch:** If Restaurant A sets `prepEtaMins = 25` and nearest riders are `6 min` away, BullMQ schedules `dispatch.assign` at `T + 17 min` (dynamically pulled forward if the restaurant taps `READY_FOR_PICKUP` early), minimizing rider unpaid wait time and food temperature loss.
- **Future Optional Guarded Multi-Pickup (Disabled by Default):** Multi-pickup batching may only be enabled later under strict, hard-coded safety guards:
  1. Both restaurants are within ≤ 300m of each other (e.g., same food court/plaza).
  2. Both drop locations lie along the same route corridor (detour ≤ 1.2 km).
  3. Combined prep-ready delta ≤ 5 minutes.
  4. Thermal bag verified & neither order breaches promised customer delivery SLA.

---

## 3. Mode B — `LOCAL_STORE_DELIVERY` (Groceries, Milk, Fruits, Nearby Retail)

### Workflow
`Customer Checkout` → `Local Store Accepts & Validates Fresh Stock` → `PACKING (bag count)` → `READY_FOR_PICKUP` → `Delivery Partner Assigned (weight/bag-compatible vehicle)` → `Pickup Confirmed` → `Customer Tracking + Delivery OTP` → `DELIVERED`

### Key Architectural Rules
- **One Store per Job by Default:** Multiple local stores in the same checkout (e.g., Grocery Store B + Sweet Shop E) create independent `FulfilmentGroups` and `DeliveryJobs`.
- **Freshness & Weight Awareness:** Supports item attributes like `weightGrams`, `isColdChain`, `isFragile`, and `bagCount` so the assignment engine filters out incompatible vehicles (e.g., prevents assigning 25 kg of rice + milk crates to a bicycle rider).
- **Partial Item Out-of-Stock Handling (Optional Phase 2+):** For fresh produce/kirana stores, if 1 of 6 items is unavailable, supports seller flagging partial item unavailability with automatic item-level refund adjustment (only when customer opts in to partial fulfilment; otherwise seller rejects).

---

## 4. Mode C — `HUB_CONSOLIDATED_SHIPMENT` (Fashion, Electronics, General Retail)

### Workflow
`Customer Checkout (Sellers C & D)` → `SellerOrder C & SellerOrder D` → `Each Seller Packs & Prints Parcel Barcode` → `First-Mile Pickup / Seller Drop to Consolidation Hub` → `Hub Inbound Scan & Parent Order Association` → `Completeness Check (2/2 Parcels Arrived)` → `Consolidated Outbound Shipment Created` → `Last-Mile Delivery Partner / Carrier Assigned` → `Unified Tracking + OTP/POD` → `DELIVERED`

### Critical Operational Guardrails
1. **Configurable Activation by Zone & Capacity:** Consolidation is controlled via a `ServiceZoneHubRule` config flag (`hubConsolidationEnabled`, `maxConsolidationWaitHours`, `assignedHubId`). If a zone has no active hub — or hub capacity is full — retail orders **automatically fall back to Mode D (`THIRD_PARTY_SHIPPING`)** or direct local delivery without failing checkout!
2. **Honest Delivery Promises:** Never promise same-day or combined delivery unless all sellers are within hub cutoff time and hub SLA is green.
3. **Partial Arrival & Delay Protection (Consolidation SLA Cutoff):**
   - Suppose Seller C's shirt arrives at the hub on Day 1, while Seller D's earphones are delayed beyond `maxConsolidationWaitHours` (e.g., 24 hours).
   - The system does **NOT** trap Seller C's parcel indefinitely: an automated hub rule (or Ops trigger) splits the `FulfilmentGroup` into **Partial Shipment 1** (dispatches Seller C immediately) and **Partial Shipment 2** (dispatches Seller D when it arrives — or auto-cancels & partially refunds Seller D if seller SLA expires).
4. **Parent Order Accuracy:** The parent `CustomerOrderGroup` is marked `PARTIALLY_DELIVERED` when Shipment 1 completes, and **ONLY** reaches `DELIVERED` when every non-cancelled parcel/shipment is delivered.
5. **Item & Parcel-Level Returns:** Customers can return just the Shirt (Parcel #3) without affecting the Earphones (Parcel #4), generating a targeted `ReturnRequest` + `ReverseShipment` + item-level `RefundTransaction`.

---

## 5. Mode D — `THIRD_PARTY_SHIPPING` (External Couriers, WooCommerce & External E-Commerce)

### Workflow
`External Platform (WooCommerce / Partner API) OR Direct-Courier Seller Order` → `DeliveryCaptain CarrierAdapter selects Carrier` → `Create CarrierShipment (AWB + Shipping Label PDF)` → `Seller Packs & Hands Over to Carrier` → `Carrier Webhooks / Poller -> CarrierTrackingEvent -> Shipment Status` → `Synced back to Customer & External Store (WooCommerce REST / Webhook)`

### Key Architectural Rules
- **Zero Carrier Lock-In:** All couriers sit behind a standardized `ICarrierAdapter` interface (see [EXTERNAL_CARRIER_INTEGRATION.md](file:///d:/qelvora.in/delivery%20captain/documentation/EXTERNAL_CARRIER_INTEGRATION.md)).
- **Day-1 Retail Enabler:** Before DeliveryCaptain operates its own physical hubs (Mode C), Bellary Online retail sellers (Clothing, Electronics, Pan-India goods) run cleanly on Mode D (Option 1: Seller Direct → Third-Party Courier) with zero warehouse capex!
- **Inbound External Store Orders:** WooCommerce or independent websites can send orders into DeliveryCaptain and choose either DeliveryCaptain's **local rider fleet (Mode A/B)** for intra-city hyperlocal orders OR **Mode D carrier shipping** for inter-city parcels.

---

## 6. Routing Decision Flowchart

```mermaid
flowchart TD
    SO["Incoming SellerOrder"] --> Q1{"Category = FOOD\nor Ready-to-Eat?"}
    Q1 -- Yes --> MA["MODE A: INSTANT_DELIVERY\n(1 Restaurant = 1 Rider Job)"]
    Q1 -- No --> Q2{"Category = GROCERY / FRESH\nor Urgent Local Retail\nwithin Local Zone?"}
    Q2 -- Yes --> MB["MODE B: LOCAL_STORE_DELIVERY\n(1 Store = 1 Rider Job)"]
    Q2 -- No --> Q3{"External Carrier Forced\nor Inter-City / No Active Hub\nin Zone?"}
    Q3 -- Yes --> MD["MODE D: THIRD_PARTY_SHIPPING\n(Direct Seller -> Pluggable 3PL Carrier)"]
    Q3 -- No --> Q4{"Multiple Retail Sellers\nor Hub Consolidation Enabled\n& Under Capacity?"}
    Q4 -- Yes --> MC["MODE C: HUB_CONSOLIDATED_SHIPMENT\n(First-Mile -> Hub Scan -> Combined Outbound)"]
    Q4 -- No --> MD
```
