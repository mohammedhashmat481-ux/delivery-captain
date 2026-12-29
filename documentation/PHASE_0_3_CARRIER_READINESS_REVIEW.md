# Phase 0.3 — Third-Party Shipping & Carrier Readiness Review (`MODE D`)

> **Phase:** Phase 0.3 — Read-Only Readiness Review  
> **Selection Status:** **NO CARRIER SELECTED YET (`CARRIER_SELECTION = NOT_VERIFIED`)** — No accounts registered, no commercial terms verified, no integrations activated.  
> **Launch Relevance:** Mode D (`THIRD_PARTY_SHIPPING`) is part of the confirmed launch trio (**Modes A + B + D**), powering Clothing, Electronics, General Retail, and future WooCommerce/external sellers without requiring Day-1 warehouse ownership.

---

## 1. Carrier Adapter Architecture Validation (`ICarrierAdapter`)

Reviewed [EXTERNAL_CARRIER_INTEGRATION.md](file:///d:/qelvora.in/delivery%20captain/documentation/EXTERNAL_CARRIER_INTEGRATION.md):
- **Architecture Verdict: READY (Cleanly Decoupled).**
- All external couriers sit behind a strict pluggable `ICarrierAdapter` interface (`checkServiceability`, `createShipment`, `cancelShipment`, `createReversePickup`, `verifyWebhookSignature`, `parseTrackingWebhook`, `fetchTrackingStatus`).
- **Critical Strengths Validated:**
  - Zero vendor lock-in: DeliveryCaptain can run an aggregator (e.g., Shiprocket) initially for broad PIN coverage and add direct carriers (e.g., Delhivery, Blue Dart) later — or run multiple carriers simultaneously routed by PIN/weight/COD/SLA.
  - Shipping labels downloaded to DeliveryCaptain's **private object storage** (`label_storage_key`) so Sellers never break on expiring external URLs.
  - Hybrid **HMAC-verified webhook + fallback stale-shipment poller** ensures dropped carrier webhooks never leave shipments stuck.
  - Carrier COD collections integrate cleanly into our Phase 0.3 COD verification flow (Carrier Remittance Advice → Ops Bank Verification → Seller Payable Eligible → Seller Settled).
- **Phase 0.3 Enhancement Needed in Adapter Contract:** Add `reconcileWeightDispute` / `fetchCodRemittanceBatch` hook (optional per provider) so Finance Admin can reconcile carrier weight surcharges and COD remittance bank credits against `carrier_shipments`.

---

## 2. Mandatory 10-Criteria Carrier Evaluation Checklist (Before Selecting Any Provider)

Do **not** pick a carrier based on marketing claims. Before Phase 5 carrier integration, evaluate candidates (**Shiprocket**, **Delhivery**, **Blue Dart**, and regional alternatives like **Xpressbees / DTDC / Shadowfax**) against verified commercial & technical evidence in this exact matrix:

| # | Evaluation Criterion | What Must Be Empirically Verified | Shiprocket | Delhivery | Blue Dart | Other Regional / 3PL |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: |
| **1** | **Ballari Pickup & Delivery Serviceability (`583101`–`5832xx`)** | Exact PIN-code pickup availability across Ballari & Vijayanagara seller zones + Pan-Karnataka / Pan-India drop reach; pickup cutoff times & Sunday/holiday pickup support. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **2** | **API Availability & Sandbox Access** | Official REST API docs, sandbox test environment, auth mechanism (OAuth/API key rotation), rate limits, multi-pickup-warehouse (multi-seller branch) registration API. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **3** | **Pricing & Hidden Surcharges** | Base 500g slab rate (local/zonal/national), additional 500g increments, fuel surcharge, RTO shipping charges (often 100% of forward fee!), ODA (Out-of-Delivery Area) fees, wallet prepayment minimums. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **4** | **COD Availability & Remittance Cycle** | COD serviceability in Ballari & target cities, COD handling fee (% or flat min), **remittance cycle** (e.g., T+2 / T+7 / weekly after delivery), bank remittance UTR report format (critical for Phase 0.3 COD reconciliation!). | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **5** | **Reverse Logistics & QC Pickup** | Support for customer-to-seller reverse pickup API, doorstep quality-check (QC) options for fashion/electronics returns, reverse pickup SLA & cost. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **6** | **Shipment Tracking Granularity** | Standardized scan milestones (`Picked Up`, `In Transit`, `OFD`, `NDR / Failed Attempt`, `Delivered`, `RTO`), NDR (Non-Delivery Report) re-attempt API support, POD image availability. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **7** | **Insurance, Loss & Damage Handling** | Standard carrier liability cap per parcel (e.g., ₹2,000–₹5,000), optional shipment insurance rate for high-value electronics, claim filing window & proof requirements. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **8** | **Weight & Volumetric-Weight Rules** | Volumetric divisor (`L×W×H / 5000` vs `/ 4000`), dead vs volumetric billing rule (`max(dead, vol)`), weight discrepancy dispute workflow & evidence window. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **9** | **Delivery SLAs (Ballari → Karnataka / India)** | Verified average transit times for Local Ballari, Bengaluru/Hubballi/Hyderabad metros, and Pan-India; first-attempt delivery success rate & RTO % benchmarks. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |
| **10** | **Webhook Security & Reliability** | Presence of **HMAC signature header** (or static token), retry policy on 5xx, delivery latency, idempotent event IDs, and fallback polling rate limits. | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` | `NOT VERIFIED` |

---

## 3. Operational Readiness Guidance

- **Multi-Seller Pickup Registration Check (Critical Marketplace Gotcha):** Many direct Indian couriers require registering each seller's physical pickup address ("warehouse/pickup location ID") via API before booking an AWB from that seller! Confirm each candidate carrier's **programmatic pickup-location registration API** and maximum allowed pickup locations per merchant account so onboarding hundreds of DeliveryCaptain sellers stays automated.
- **Aggregator vs Direct Trade-off (To Evaluate With Quotes):**
  - *Aggregator (e.g., Shiprocket):* Faster multi-courier onboarding and single API integration across multiple PINs, at slightly higher per-shipment margin and potential webhook/support indirection.
  - *Direct Courier (e.g., Delhivery / Blue Dart):* Stronger direct SLAs, negotiated rates at volume, and direct escalation — often requires minimum monthly volume commitments.
- **Phase 1 Independence:** Phase 1–4 development can proceed cleanly using a deterministic `MockCarrierAdapter` behind `ICarrierAdapter` while commercial quotes and Ballari PIN-code serviceability are verified with real carrier sales/API teams.
