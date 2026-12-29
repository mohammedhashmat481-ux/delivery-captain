# End-to-End Customer, Seller, Rider & Operations Workflows

> **Product:** DeliveryCaptain (Integrated with Bellary Online)  
> **UX Principle:** Hide internal multi-mode complexity behind crisp, role-specific workflows. Customers get one unified, honest shopping & tracking experience; Sellers see only workflows fitting their business category; Riders see only the exact instructions and large buttons required for their currently assigned job type.

---

## 1. Customer Experience (On Integrated Bellary Online Storefront)

*Note: Bellary Online's existing branding and storefront identity remain untouched. These describe the target unified checkout & tracking experience integrated via DeliveryCaptain APIs in future phases.*

1. **Multi-Category Discovery & Cart:** Customer browses Food, Grocery, Fashion, Electronics, and General Retail from multiple sellers and adds items into one unified cart. Each item clearly displays its **Seller/Restaurant name**, category badge, and fulfilment speed tag (e.g., *Instant ~35 min*, *Local Store ~55 min*, *Standard Delivery 2–3 days*).
2. **Honest Grouped Checkout Preview:** Before paying, the checkout screen groups items transparently into their delivery shipments:
   - *Delivery 1 (Restaurant A — Hot Food):* Arriving in ~35 mins • Delivery fee ₹30
   - *Delivery 2 (Grocery Store B — Milk & Fruits):* Arriving in ~55 mins • Delivery fee ₹20
   - *Delivery 3 (Clothing C + Electronics D):* Arriving in 2–3 days *(shipped together via Consolidation Hub — or separately via courier if hub unavailable)* • Delivery fee ₹40
   - **Never show one misleading delivery date across separate schedules!**
3. **Single Payment Checkout:** Customer completes one verified prepaid payment (or COD where all groups qualify) → receives one Parent Order number (`COG-2026-000142`).
4. **Unified Multi-Shipment Tracking:** One order details page lists stacked progress cards for each `FulfilmentGroup` / `Shipment`:
   - Live rider map + rider name + 4-digit **Delivery OTP** for active Mode A / Mode B deliveries.
   - Parcel milestone stepper + carrier AWB link for Mode C / Mode D shipments.
   - Explicit **Partial Delivery Status** (*"2 of 3 deliveries completed; 1 in transit"*).
5. **Eligible Cancellations, Item/Parcel Returns & Support:** Customer cancels eligible pre-prep/pre-dispatch seller items independently (receiving instant partial refund visibility), requests item-level returns with photo proof, and raises order/item-scoped support tickets.

---

## 2. DeliveryCaptain Seller Panel Workflows (`apps/seller-web/`)

Branded under **DeliveryCaptain** (`#173B57` Deep Navy, `#FF7043` Coral Orange, `#FFFFFF`, `#F5F7FA`, `#249B65` Success Green), responsive for desktop and kitchen/counter tablets.

### Adaptive Category Workflows (Zero Clutter)

| Workflow Stage | Food Seller (`FOOD`) | Grocery Seller (`GROCERY`) | Fashion / Electronics / Retail (`RETAIL` / `ECOMMERCE`) |
| :--- | :--- | :--- | :--- |
| **Onboarding & KYC** | FSSAI (mandatory) + PAN + GSTIN (if applicable) + Bank + Branch GPS pin | FSSAI (packaged) + Trade License + Bank + Branch GPS pin | GSTIN/PAN + Trade License + Bank + Pickup Warehouse/Shop GPS pin |
| **Catalog Management** | Menu Sections, Veg/Non-Veg/Egg dot, Prep Time, Relational Add-ons, Instant In/Out of Stock toggle | Weight packs, Fresh stock toggle, Cold/Fragile tags, Branch stock qty | Variants (Size/Color), SKU, Weight/Dimensions, GST/HSN, Warranty, Return Window |
| **Order Acceptance** | Audible chime + 3–5 min timer → Accept & set `prepEtaMins` (or Reject with reason) | Accept & confirm stock → `PACKING` (set bag count) | Accept → `PACKING` (split into 1 or more `HubParcels` if needed) |
| **Dispatch & Handover** | Mark `READY_FOR_PICKUP` → Verify Rider 4-digit Pickup Code | Mark `READY_FOR_PICKUP` → Verify Rider Pickup Code + Bag count | **Option 1 (3PL):** Generate Carrier AWB & Shipping Label PDF → Hand over to Carrier<br>**Option 2 (Hub):** Print DeliveryCaptain Parcel Barcode → First-Mile Rider Scan or Hub Self-Drop |
| **Tracking & Returns** | Live assigned rider ETA to restaurant; issue dispute notes | Live rider ETA + RTO handover OTP | Live parcel/carrier tracking + Return inspection & RTO OTP confirmation |
| **Finance** | Sales, commission, net payable, settlement UTR statements | Same | Same + parcel return/RTO charge transparency |

---

## 3. DeliveryCaptain Rider Android App Workflows (`apps/rider-android/`)

Branded under **DeliveryCaptain**, light-first, ultra-simple UI with `52dp–56dp` large primary buttons and Swipe-to-Confirm on irreversible steps. **Riders see ONLY the screen flow matching their assigned `DeliveryJobType`:**

| Job Type | Offer Card Summary | Pickup Step | Drop Step |
| :--- | :--- | :--- | :--- |
| **1. Restaurant Pickup & Delivery (`INSTANT_FOOD`)** | Coral *Food* badge, Restaurant area, coarse drop area, est. payout, 35s countdown | Navigate → Arrive (geofence) → See live Kitchen status (`PREPARING`/`READY`) → Enter 4-digit Pickup Code → Swipe *Picked Up* | Navigate → Arrive → Collect COD (if any) → Enter Customer **Delivery OTP** → Swipe *Delivered* |
| **2. Grocery Store Pickup & Delivery (`LOCAL_STORE`)** | *Grocery* badge, Store area, bag/weight indicator, payout, countdown | Navigate → Arrive → Confirm bag count & Pickup Code → Swipe *Picked Up* | Navigate → Arrive → Collect COD → Enter **Delivery OTP** (+ optional POD photo) → Swipe *Delivered* |
| **3. Local Retail Pickup & Delivery (`LOCAL_STORE`)** | *Retail* badge, Store area, fragile/weight tag, payout | Navigate → Arrive → Verify parcel seal & Pickup Code | Navigate → Arrive → Collect COD → **Delivery OTP** + POD photo → Swipe *Delivered* |
| **4. Hub Parcel Collection (`FIRST_MILE_HUB_COLLECTION`)** | *Hub Pickup* badge, Seller count, parcel count, weight, target Hub, payout | Navigate to Seller(s) → **Camera Barcode Scan** each `HubParcel` (`parcelCode`) → Confirm pickup | Navigate to **Consolidation Hub** → Hub operator scans inbound custody → Job auto-completes |
| **5. Hub-to-Customer Delivery (`HUB_LAST_MILE`)** | *Hub Route* badge, Hub location, stop count, zone, payout | Arrive at Hub → Scan Outbound Manifest / Parcels → Confirm custody | Step through ordered customer stops → For each stop: **Delivery OTP** + mandatory **POD Photo** + COD check (or Failed Delivery → RTO back to Hub) |
| **6. Reverse Pickup & Returns (`REVERSE_RETURN_PICKUP`)** | *Return Pickup* badge, Customer area, return destination (Store/Hub), payout | Navigate to Customer → Enter Return Pickup OTP → Complete short **QC Photo Checklist** (tags/condition) → Swipe *Picked Up* | Navigate to Store/Hub → Verify **RTO/Return Handover OTP** (or Hub scan) → Swipe *Return Handed Over* |

### Android Location & Google Play Compliance Flow (All Job Types)
- Full-screen **Prominent Disclosure** shown before requesting `ACCESS_BACKGROUND_LOCATION`.
- Native Kotlin `LocationForegroundService` (`foregroundServiceType="location"`) starts ONLY when Rider toggles **ONLINE** or has an active job, displays a persistent transparent notification, and stops immediately on **OFFLINE**.

---

## 4. DeliveryCaptain Operations Console (`apps/operations-admin/`)

Independent DeliveryCaptain-branded internal portal (preserving Bellary Online's `/admin` untouched for storefront commerce):

- **Partners:** Seller KYC Queue (FSSAI/GST/PAN audited viewer), Rider KYC Queue (Aadhaar/DL/RC/Bank audited viewer), Store & Fleet suspension controls.
- **Hubs & Logistics:** Hub Registry & Capacity Dashboard, Service Zone Consolidation toggles, Inbound/Outbound Parcel Scanner screen, Delayed-Parcel Consolidation Cutoff override (trigger partial shipment split), Manifest & Linehaul tracker.
- **Live Dispatch Control Room:** Real-time Google Map of online riders + active/escalated jobs, manual rider assignment/reassignment, audited OTP/geofence override, SOS emergency alert banner.
- **Carriers & External Integrations:** 3PL Carrier adapters & serviceability config, WooCommerce/Partner channel onboarding, `webhook_inbox` Dead-Letter Queue (DLQ) replay tool.
- **Returns, Finance & Governance:** Return/RTO exception queue, Rate Cards & Commission Rules editor, Maker-Checker Seller & Rider Settlement batch approvals, COD cash deposit approvals, Support Ticketing, Platform Analytics, and searchable **Audit Log Viewer**.
