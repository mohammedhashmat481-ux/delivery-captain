# Warehouse, Fulfilment Hub & Reverse Logistics Architecture

> **Product:** DeliveryCaptain  
> **Asset-Light Principle:** **Do NOT assume DeliveryCaptain owns a physical warehouse on Day 1.** The architecture supports **Option 1 (Seller Direct → 3PL Courier)** immediately at zero warehouse capex, and activates **Option 2 (Consolidation Hubs — Owned or Partner Facility)** cleanly via configuration whenever regional retail density justifies hub investment.

---

## 1. Two Supported Operational Logistics Models

| Dimension | Option 1: Direct Seller → Third-Party Courier *(Day-1 Retail Default)* | Option 2: Consolidation Hub Network *(Volume-Triggered Activation)* |
| :--- | :--- | :--- |
| **Capex / Real Estate** | Zero warehouses required. | Owned micro-hub OR revenue-share partner drop-off/consolidation facility. |
| **Flow** | Seller packs → prints 3PL AWB label → 3PL picks up directly from seller → delivers to customer. | Seller packs → prints DeliveryCaptain Parcel Barcode → First-Mile Rider/Drop-off → Hub Inbound Scan → Consolidation Bin → Combined Outbound Shipment (DeliveryCaptain Last-Mile Rider OR 3PL). |
| **Best For** | Launch stage, low-density cities, inter-state single-seller retail orders, WooCommerce direct shipping. | High-density cities where customers frequently buy Fashion + Electronics + Retail from multiple local sellers in one checkout (lowering total shipping cost & doorstep deliveries). |
| **Activation Switch** | Active by default (`hubConsolidationEnabled = false`). | Enabled per `ServiceZone` + `FulfilmentHub` capacity cap (`maxDailyParcels`). Automatic fallback to Option 1 when hub is at capacity or disabled. |

---

## 2. Multi-Hub Consolidation & Transfer Flow

```mermaid
flowchart LR
    S1["Clothing Seller C\n(Packs Parcel P3 +\nBarcode DC-P-301)"]
    S2["Electronics Seller D\n(Packs Parcel P4 +\nBarcode DC-P-302)"]

    FM["First-Mile Collection\n(DeliveryCaptain Pickup Rider\nor Seller Hub Drop-Off)"]

    subgraph OriginHub["Origin Hub (e.g., Ballari Hub #1)"]
        Rec["1. Inbound Barcode Scan\n(Verify Weight & Condition)"]
        Sort["2. Sort to Parent Order Bin\n(COG-2026-000142: 2/2 Arrived)"]
        Cons["3. Consolidation / Repack\n(Create Outbound Shipment SH-3)"]
        Man["4. Manifest Generation\n(Outbound Bag / Run Sheet)"]
    end

    LH["Optional Hub-to-Hub\nLinehaul Transfer\n(Inter-City Bag Manifest)"]
    DestHub["Destination City Hub\n(Inbound Scan + Zone Sort)"]

    LM["Last-Mile Delivery\n(DeliveryCaptain Hub-to-Customer Rider\nor 3PL Carrier Handover)"]
    Cust["Customer Doorstep\n(Unified Tracking + OTP + POD)"]

    S1 --> FM
    S2 --> FM
    FM --> Rec --> Sort --> Cons --> Man
    Man -- "Intra-City" --> LM
    Man -- "Inter-City" --> LH --> DestHub --> LM
    LM --> Cust
```

---

## 3. Core Hub Operations Modules (`HubLogisticsModule`)

### 3.1 Hub Registry & Service Area Mapping
- `FulfilmentHub` stores: `hubCode` (e.g., `BLR-HUB-01`, `BLY-HUB-01`), `ownershipType` (`OWNED` | `PARTNER`), `cityId`, PostGIS `location`, served `serviceZoneIds`, operating shift hours, `maxDailyParcelCapacity`, `currentLoadCount`, and `isActive`.
- Each `ServiceZone` maps to a primary origin/destination hub with configurable **consolidation cutoff rules** (e.g., `maxConsolidationWaitHours = 24`).

### 3.2 Parcel Lifecycle Inside the Hub
1. **Parcel Creation & Labeling:** When Seller C marks `SellerOrder #3` packed, DeliveryCaptain generates a unique scannable barcode/QR (`parcelCode`, e.g. `DCP-2026-884120`) linked to `HubParcel` + `ParcelItem` rows (exact item quantities and weight).
2. **Seller Dispatch / First-Mile Collection:**
   - *First-Mile Rider Pickup:* Rider scans `parcelCode` at seller store (transitioning `HubParcel` to `PICKED_UP_FIRST_MILE`) and hands parcels over at the hub.
   - *Seller Self-Drop:* Seller drops parcel at hub counter; hub operator scans inbound directly.
3. **Hub Inbound Receiving & Exception Scanning:**
   - Hub staff scans barcode (`POST /api/dc/v1/hubs/:hubId/parcels/scan-in`) verifying parcel exists, matches expected hub, and checks physical condition (`GOOD` vs `DAMAGED_PACKAGING` vs `WEIGHT_MISMATCH`).
   - Damaged/missing parcels immediately trigger an exception ticket + Ops alert without letting bad goods ship to the customer.
4. **Parent-Order Completeness & Consolidation Check:**
   - Each inbound scan queries sibling `HubParcel` records in the same `FulfilmentGroup`.
   - **All Arrived (e.g. 2/2):** System prompts hub operator to combine parcels into one `Shipment` (via `ShipmentParcel` join rows) or ship as a linked multi-piece consignment, printing one outbound label + Delivery OTP.
   - **Partial Arrival / Delayed Seller Cutoff:** A scheduled BullMQ job monitors `FulfilmentGroup.consolidationDeadlineAt`. If Seller D misses the cutoff while Seller C is already sitting in Bin #14:
     - The engine automatically splits out **Shipment 1** (Seller C) so the customer isn't kept waiting indefinitely.
     - Seller D's parceleither ships later as **Shipment 2** (if still within seller SLA) OR auto-cancels Seller D with a partial refund — and updates the customer's tracking view honestly (`PARTIALLY_SHIPPED` / `PARTIALLY_DELIVERED`).
5. **Outbound Manifest & Handover:**
   - Hub staff groups outbound shipments by delivery zone/route (or by 3PL carrier) into a **Shipment Manifest** (`HubManifest` with `manifestCode`, assigned rider/linehaul vehicle/carrier, parcel count, and handover timestamp).
   - Last-mile rider or carrier scans the manifest/parcel barcodes to assume custody (`DISPATCHED_OUTBOUND`).
6. **Hub-to-Hub Linehaul Transfers (Multi-City Expansion):**
   - For inter-city orders (e.g., Seller in Bengaluru → Customer in Ballari), Origin Hub bags parcels into a sealed `LINEHAUL` manifest (`IN_HUB_TRANSFER`) → Destination Hub scans bag arrival (`RECEIVED_AT_DEST_HUB`) → sorts to Ballari last-mile run.

---

## 4. Returns & Reverse Logistics Architecture

Reverse logistics works cleanly for BOTH Option 1 (3PL) and Option 2 (Hubs):

1. **Item or Parcel-Level Return Request:** Customer selects specific eligible item(s) (e.g., Clothing Shirt from Seller C) → `ReturnRequest` created with reason + optional photos.
2. **Approval & Reverse Pickup Routing:**
   - *Local / Hub Zone:* DeliveryCaptain creates a `ReverseShipment` + `DeliveryJob (jobType = REVERSE_RETURN_PICKUP)` assigned to a rider with a **Quality-Check (QC) Checklist** on the Rider App (tags intact, seal/photo proof, OTP from customer).
   - *Remote / 3PL Zone:* `CarrierAdapter` books a reverse-pickup AWB with the external courier.
3. **Return Destination & Seller Handover:**
   - *Direct Local RTO/Return:* Rider returns item directly to Seller branch → Seller verifies condition and enters **RTO/Return Handover OTP**.
   - *Hub Return:* Rider scans item into Hub (`RTO_AT_HUB`) → Hub batches returns back to the Seller → Seller confirms receipt.
4. **Refund Trigger:** Configurable policy triggers `RefundTransaction` upon verified pickup QC (fast-trust customers) or upon Seller/Hub inspection approval (high-value electronics).
