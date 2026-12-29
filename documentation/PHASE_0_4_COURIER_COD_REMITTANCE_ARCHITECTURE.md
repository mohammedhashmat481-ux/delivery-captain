# Phase 0.4 — Third-Party Courier COD Remittance Architecture (`MODE D`)

> **Status:** **`CONFIRMED`** Financial & Logistics Specification  
> **Core Principle:** **NEVER merge Third-Party Courier COD into Local Rider Cash states, and NEVER mark Courier COD as received by Bellary Online merely because a courier webhook reports `DELIVERED`.** Courier COD becomes eligible for seller settlement ONLY after bank remittance is verified and reconciled (`COURIER_REMITTANCE_RECONCILED`).

---

## 1. Why Courier COD Must Be Tracked Separately From Rider COD

In Mode D (`THIRD_PARTY_SHIPPING` — Clothing, Electronics, General Retail, External E-Commerce), an external courier company (e.g., Shiprocket partner / Delhivery / Blue Dart — exact provider `NOT VERIFIED`) collects cash from the customer and remits funds to the business owner's bank account days later (typically T+2 to T+7 or weekly), often **deducting forward shipping charges, COD handling fees, or weight-dispute adjustments** from the remittance batch.

Treating courier delivery confirmation as "cash received" would cause the business owner to pay sellers out of pocket before the courier actually remits cash — creating severe working-capital drain and undetected courier deduction losses!

---

## 2. Dedicated 7-State Courier COD Lifecycle

```mermaid
stateDiagram-v2
    [*] --> COURIER_COD_EXPECTED: Mode D COD CarrierShipment created (AWB issued)
    COURIER_COD_EXPECTED --> COURIER_COD_REPORTED_COLLECTED: Carrier webhook/poll reports DELIVERED\n(Cash is with Courier — NOT with Bellary Online!)
    COURIER_COD_REPORTED_COLLECTED --> COURIER_REMITTANCE_PENDING: Shipment added to expected courier payout cycle
    COURIER_REMITTANCE_PENDING --> COURIER_PARTIALLY_REMITTED: Courier remits partial amount or deducts fees
    COURIER_REMITTANCE_PENDING --> COURIER_REMITTED: Courier remittance advice + bank UTR received
    COURIER_PARTIALLY_REMITTED --> COURIER_REMITTED: Balance remitted by courier
    COURIER_PARTIALLY_REMITTED --> COURIER_REMITTANCE_DISPUTED: Unexplained shortfall / weight dispute raised
    COURIER_REMITTANCE_PENDING --> COURIER_REMITTANCE_DISPUTED: Remittance overdue past carrier SLA
    COURIER_REMITTANCE_DISPUTED --> COURIER_REMITTED: Dispute resolved & credit received
    COURIER_REMITTED --> COURIER_REMITTANCE_RECONCILED: Finance Admin reconciles Bank UTR +\nAWB-level deductions -> Funds eligible for SellerPayable!
    COURIER_COD_EXPECTED --> [*]: Cancelled / RTO (₹0 COD collected)
    COURIER_REMITTANCE_RECONCILED --> [*]
```

---

## 3. Courier Remittance Data Model (`deliverycaptain` Schema)

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| **`courier_remittance_batches`** | `id`, `carrier_id (FK)`, `remittance_batch_ref (UNIQUE)`, `bank_utr (UNIQUE NULL)`, `remittance_date`, `expected_total_minor`, `actual_bank_credit_minor`, `total_deductions_minor`, `outstanding_total_minor`, `status (PENDING / PARTIAL / DISPUTED / RECONCILED)`, `statement_storage_key (private S3 CSV/PDF)`, `reconciled_by_admin_id`, `reconciled_at` | Represents one real bank transfer / remittance statement received from a 3PL courier provider. |
| **`courier_remittances`** *(Per-AWB Line)* | `id`, `carrier_shipment_id (FK UNIQUE)`, `shipment_id (FK)`, `seller_order_id (FK)`, `carrier_id (FK)`, `batch_id (FK NULL)`, `awb_number`, `expected_cod_minor`, `reported_collected_minor`, `remitted_gross_minor`, `courier_deductions_minor`, `net_remitted_minor`, `outstanding_minor`, `status (7-state ENUM)`, `dispute_reason`, `expected_remittance_due_at`, `reconciled_at` | Enforces `UNIQUE(carrier_shipment_id)` (no duplicate AWB COD tracking) and tracks exact expected vs actual vs deducted vs outstanding amounts per parcel! |

---

## 4. End-to-End Courier COD Reconciliation & Ledger Workflow

1. **AWB Created (`COURIER_COD_EXPECTED`):**
   - `courier_remittances` row created with `expected_cod_minor = 74000` (₹740 for Clothing Seller C). Zero cash recognized.
2. **Carrier Webhook Reports `DELIVERED` (`COURIER_COD_REPORTED_COLLECTED` → `COURIER_REMITTANCE_PENDING`):**
   - Ledger books: `DEBIT COURIER_COD_RECEIVABLE:{carrierId}` `74000` / `CREDIT COD_UNVERIFIED_CLEARING` `74000`.
   - Sets `expected_remittance_due_at = deliveredAt + carrier.remittanceCycleDays`.
   - **Seller Panel shows:** *"Delivered by Courier — Awaiting Courier COD Remittance"* (NOT withdrawable yet).
3. **Courier Remittance Received & Uploaded/Synced (`COURIER_REMITTED` / `COURIER_PARTIALLY_REMITTED`):**
   - Suppose courier transfers ₹690 to the business bank account (`bank_utr = 'UTR998877'`), deducting ₹50 for forward shipping + COD fee.
   - Operations/Finance imports the courier remittance CSV (or API sync) into `courier_remittance_batches` matching each `awb_number`.
   - **If `actual + authorized_courier_fees < expected`:** Line automatically flags `COURIER_REMITTANCE_DISPUTED` with exact `outstanding_minor` surfaced in the Operations Console!
4. **Finance Admin Verifies Bank Credit (`COURIER_REMITTANCE_RECONCILED`):**
   - Finance Admin verifies bank UTR matches `actual_bank_credit_minor` and approves reconciliation (`dc_audit_logs` recorded).
   - Balanced Ledger Entry (`idempotency_key = 'crem_rec:{courierRemittanceId}'`):
     - `DEBIT COMPANY_BANK` = `69000` (net bank cash received)
     - `DEBIT PLATFORM_CARRIER_EXPENSE` = `5000` (verified courier shipping/COD charge)
     - `DEBIT COD_UNVERIFIED_CLEARING` = `74000`
     - `CREDIT COURIER_COD_RECEIVABLE:{carrierId}` = `74000`
     - `CREDIT PLATFORM_COLLECTION_CLEARING` = `74000`
   - Now — and ONLY now — Clothing Seller C's `SellerPayable` transitions to **`SELLER_PAYABLE_ELIGIBLE`** (subject to any configured fashion return-window hold)!

---

## 5. Automated Courier COD Risk Controls

- **Overdue Remittance Aging Watchdog:** Daily BullMQ job flags any `courier_remittances` past `expected_remittance_due_at` and escalates to Finance Admin.
- **Carrier Exposure Ceiling (`max_courier_cod_outstanding_minor`):** Tracks `SUM(outstanding_minor)` per `carrier_id` in real time; alerts Ops if a courier's unremitted COD balance exceeds the owner-configured threshold so Ops can pause routing new COD shipments to a delinquent carrier!
- **RTO Shipping Charge Reconciliation:** When a Mode D COD parcel fails delivery and returns (`RTO_DELIVERED`), `expected_cod_minor` updates to `0`, and any courier forward/RTO billing fee is recorded cleanly on `CARRIER_PAYABLE:{carrierId}` for monthly invoice reconciliation without distorting COD cash balances.
