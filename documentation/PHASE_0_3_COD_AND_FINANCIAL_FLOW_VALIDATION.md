# Phase 0.3 — Multi-Seller COD & Financial Flow Validation

> **Confirmed Business Decision:** **COD MUST be supported for multi-seller orders.** The business owner collects the full combined COD amount (via riders / operations) and distributes the appropriate payable amounts separately to each seller, transparently visible in the Seller Panel.  
> **Critical Correction to Phase 0.2:**  
> 1. **Retracts premature "Escrow" wording:** Internal holding accounts are named **`PLATFORM_COLLECTION_CLEARING`** (internal accounting clearing only — NOT described as a legally regulated RBI nodal/escrow account without CA/legal/payment-aggregator verification).  
> 2. **Eliminates single-step COD settlement:** Marking a delivery completed by a rider **NEVER** marks cash as received by the business. Cash MUST move through **6 strict auditable states**.

---

## 1. Solving the Multi-Seller COD Physical Delivery Reality

A unified multi-seller COD checkout can result in two physical delivery patterns — our architecture handles **BOTH** without confusing separate deliveries for one physical transaction:

| Pattern | Example Scenario | How COD Is Collected & Reconciled |
| :--- | :--- | :--- |
| **Pattern 1: Multi-Seller Split Deliveries** *(Launch Default: Modes A, B, D)* | Customer orders Restaurant A (₹250 + ₹30 fee), Grocery B (₹180 + ₹20 fee), Clothing C (₹700 + ₹40 shipping) — **Parent COD Total = ₹1,220**. | Each physical delivery/shipment has its **own exact `cod_amount_due_minor`**: Rider #1 collects ₹280 (Restaurant A), Rider #2 collects ₹200 (Grocery B), 3PL Carrier collects ₹740 (Clothing C). Parent `CustomerOrderGroup` aggregates `SUM(shipment.cod_collected)` = ₹1,220 without ever asking Rider #1 to collect money for Clothing C arriving 2 days later! |
| **Pattern 2: Multi-Seller Consolidated Single Delivery** *(Future Mode C Hub Shipment or Guarded Combined Delivery)* | Clothing Seller C (₹700) + Electronics Seller D (₹900) + ₹40 fee ship together in **one physical Shipment #3** — **Shipment COD Total = ₹1,640**. | **One Rider collects the complete combined ₹1,640** from the customer → hands ₹1,640 to Operations → Operations physically verifies ₹1,640 → DeliveryCaptain splits the verified cash proportionally to Seller C (`₹700 − commission`) and Seller D (`₹900 − commission`) → Business owner settles Seller C and Seller D separately! |

In **both** patterns, every single rupee is traceable backward to: `CustomerOrderGroup` → `SellerOrder` → `FulfilmentGroup` / `Shipment` → `DeliveryJob` (or `CarrierShipment`) → `CodCollectionRecord` → `CodCashHandoverBatch` → `LedgerTransaction` → `SellerSettlement`.

---

## 2. Mandatory 6-Stage COD Cash Lifecycle (Strict Separation of States)

**NEVER mark cash as received merely because a rider taps "Delivered".**

```mermaid
stateDiagram-v2
    [*] --> COD_AMOUNT_DUE: Order/Shipment created (COD)
    COD_AMOUNT_DUE --> CASH_COLLECTED_BY_RIDER: Delivery OTP verified +\nRider confirms exact cash collected\n(Unique per DeliveryJob/Shipment)
    COD_AMOUNT_DUE --> COD_CANCELLED_OR_RTO: Order cancelled / Failed delivery RTO\n(₹0 collected)
    CASH_COLLECTED_BY_RIDER --> CASH_HANDED_OVER_PENDING_VERIFY: Rider submits Cash Handover\n(Physical hub deposit / Bank-UPI deposit proof)
    CASH_HANDED_OVER_PENDING_VERIFY --> CASH_VERIFIED_BY_OPS: Operations Admin physically counts\n& verifies cash (Maker-Checker / Receipt)
    CASH_HANDED_OVER_PENDING_VERIFY --> CASH_SHORTAGE_DISPUTE: Verified cash < Collected amount\n(Shortage booked to Rider Shortage Account)
    CASH_SHORTAGE_DISPUTE --> CASH_VERIFIED_BY_OPS: Shortage recovered / Ops resolution approved
    CASH_VERIFIED_BY_OPS --> SELLER_PAYABLE_ELIGIBLE: Ledger moves verified funds\nto Seller Payable (net of commission/fees)
    SELLER_PAYABLE_ELIGIBLE --> SELLER_SETTLED: Business Owner executes & records\nSeller Settlement (UTR / Bank Ref)
    COD_CANCELLED_OR_RTO --> [*]
    SELLER_SETTLED --> [*]
```

### What Each of the 6 States Means Operationally & Financially

| Stage | State Name | What Happened | Double-Entry Ledger Posting |
| :---: | :--- | :--- | :--- |
| **1** | `COD_AMOUNT_DUE` | COD order/shipment active; customer has not paid yet. | Memo / receivable commitment (`cod_amount_due_minor`); **zero cash recognized**. |
| **2** | `CASH_COLLECTED_BY_RIDER` | Rider verifies Delivery OTP and confirms cash collected (`cod_collections` row created with `UNIQUE(delivery_job_id)`). | `DEBIT RIDER_CASH_IN_HAND:{riderId}` / `CREDIT COD_UNVERIFIED_CLEARING` *(Cash is NOT yet with the business!)* |
| **3** | `CASH_HANDED_OVER_PENDING_VERIFY` | Rider initiates physical handover to Bellary Online / Ops counter (or deposits to company bank/UPI with receipt ref) via `cod_handover_batches`. | Status transition on `cod_handover_batches` (`SUBMITTED`); awaiting physical Ops count. |
| **4** | `CASH_VERIFIED_BY_OPS` | Operations Admin physically counts cash / checks bank credit and approves handover (with immutable `dc_audit_logs` entry + receipt number). | `DEBIT COMPANY_CASH_OR_BANK` + `DEBIT COD_UNVERIFIED_CLEARING` / `CREDIT RIDER_CASH_IN_HAND:{riderId}` + `CREDIT PLATFORM_COLLECTION_CLEARING` *(Cash officially received!)* |
| **5** | `SELLER_PAYABLE_ELIGIBLE` | Verified cash is allocated across the linked `SellerOrder`(s) (after return/dispute hold window if applicable). | `DEBIT PLATFORM_COLLECTION_CLEARING` / `CREDIT SELLER_PAYABLE:{sellerId}` + `CREDIT PLATFORM_COMMISSION_REV` + `CREDIT PLATFORM_DELIVERY_FEE_REV` |
| **6** | `SELLER_SETTLED` | Business owner pays each seller separately (IMPS/NEFT/UPI) via approved `SellerSettlement` batch and records UTR/reference. | `DEBIT SELLER_PAYABLE:{sellerId}` / `CREDIT PAYOUT_DISBURSEMENT_CLEARING` *(Visible in Seller Panel with breakdown & UTR!)* |

*(Note: For Mode D 3PL COD shipments, Stage 2–4 corresponds to Carrier COD collection → Carrier Remittance Advice → Ops Bank Verification, after which Stages 5–6 proceed identically!)*

---

## 3. Built-In COD Fraud & Operational Safeguards

1. **Rider Cash Collection Limits (`cod_cash_limit_minor`):** Every rider has a configurable maximum unverified cash ceiling (e.g., ₹2,000–₹5,000). The Dispatch Engine checks `current_rider_cash_in_hand + job.cod_amount_due <= rider.cod_cash_limit_minor` before offering any COD job — automatically pausing COD offers until the rider hands over cash and Ops verifies it.
2. **Duplicate Cash Collection Prevention:** Enforce `UNIQUE(delivery_job_id)` (and `UNIQUE(shipment_id)` for active COD collection) + mandatory `Idempotency-Key` on the collection endpoint so mobile retries can never record cash twice.
3. **Missing or Short Cash Handling (`CASH_SHORTAGE_DISPUTE`):**
   - Example: Rider collected ₹1,640 across 2 orders, but physically hands over only ₹1,500 at Ops counter.
   - Operations Admin records `declared_amount = 164000`, `verified_amount = 150000`, `shortage_amount = 14000`, `reason = 'RIDER_SHORT_CASH'`.
   - Ledger books:
     - `DEBIT COMPANY_CASH_OR_BANK` = `150000`
     - `DEBIT RIDER_CASH_SHORTAGE_RECEIVABLE:{riderId}` = `14000` (blocks further COD offers / flagged for recovery or audited payout deduction per rider contract)
     - `CREDIT RIDER_CASH_IN_HAND:{riderId}` = `164000`
   - **Seller Protection Rule:** Seller payable calculation is NOT silently corrupted — the business decides per policy whether to fund the ₹140 shortfall from platform reserve while recovering from the rider so honest sellers get paid accurately.
4. **Partial Cancellation & Refund Accounting on COD Orders:**
   - **Pre-Delivery Cancellation of 1 Seller (e.g., Restaurant A rejects ₹280):** Parent `CustomerOrderGroup.cod_amount_due` drops automatically from ₹1,220 to ₹940; Restaurant A's `SellerOrder` has `₹0` COD due; other sellers unaffected.
   - **Post-Delivery Return/Refund of a COD Item (e.g., Customer returns ₹700 Shirt):** Since customer paid cash (no online gateway refund possible), `RefundTransaction` routes via **verified Bank/UPI refund or Store Credit** (with Ops/Finance Maker-Checker approval), debiting `SELLER_PAYABLE:C` (or `SELLER_ADJUSTMENT_RECEIVABLE` if Seller C was already settled) and crediting `REFUND_CLEARING`.
5. **Settlement Reversals & Adjustments:** Every post-settlement correction (bank payout failure, chargeback, post-payout return clawback, damage penalty) creates a **new immutable compensating `LedgerTransaction`** (`tx_type = 'SETTLEMENT_REVERSAL'` or `'ADJUSTMENT'`) with mandatory Finance Admin Maker-Checker approval — existing ledger entries are **never** deleted or edited.
6. **Daily Cash Reconciliation Report (Ops Console):** Automated end-of-day job compares:
   - Total `COD_AMOUNT_DUE` for day's delivered orders
   - Total `CASH_COLLECTED_BY_RIDER` (unhanded cash still on road)
   - Total `CASH_HANDED_OVER_PENDING_VERIFY`
   - Total `CASH_VERIFIED_BY_OPS` (must match physical cash box + bank deposits)
   - Total `RIDER_CASH_SHORTAGE_RECEIVABLE` (open discrepancies)
   - Raises automatic **P1 discrepancy alert** if any rider holds unverified cash beyond configurable SLA (e.g., > 24 hours).

---

## 4. Is a Double-Entry Ledger Appropriate?

**Verdict: YES — Mandatory.**  
With multi-seller COD, rider cash-in-hand, short-cash disputes, partial refunds, platform commissions, delivery fees, 3PL carrier charges, and separate seller/rider settlements, a simple mutable `wallet_balance` column will inevitably drift under retries, reversals, or partial cancellations. A PostgreSQL **append-only double-entry ledger** (`ledger_accounts`, `ledger_transactions`, `ledger_entries` with `BIGINT` paise and `SUM(DEBIT) == SUM(CREDIT)`) guarantees mathematical balance, complete traceability, and auditability at minimal engineering cost.

---

## 5. Financial, Tax & Regulatory Decisions Requiring Qualified CA & Payment Provider Review

**We intentionally do NOT invent GST, TCS, TDS, or SAC rules.** Before Phase 5 financial go-live, confirm with a qualified Indian Chartered Accountant (CA) and your payment provider:

1. **GST Section 9(5) (Restaurant Supplies):** Confirm whether Bellary Online / DeliveryCaptain must collect and remit 5% GST on restaurant orders as an E-Commerce Operator (ECO) and exact invoice issuance rules.
2. **GST TCS (Section 52):** Confirm applicable TCS rate and GSTR-8 filing rules for multi-seller taxable supplies (both Online and COD orders).
3. **Income Tax TDS (Section 194-O):** Confirm seller gross-sales threshold and TDS deduction mechanics on Seller Settlements (including COD orders facilitated by the platform).
4. **GST & SAC Codes on Platform Fees:** Confirm GST treatment on Platform Commissions, Customer Delivery Fees, Hub Handling Charges, and Carrier Pass-Through Charges.
5. **Multi-State Place of Supply:** Confirm CGST/SGST vs IGST invoice logic when sellers and customers are in different states.
6. **Cash Handling & RBI / Payment Aggregator Compliance:** Confirm regulatory treatment of collecting customer funds (COD and Online) and disbursing net payables to third-party sellers — do **NOT** represent internal collection accounts as legally approved RBI escrow/nodal accounts without formal payment-aggregator and legal confirmation.
7. **Rider Cash Shortage Deduction Legality:** Confirm legally compliant wording in rider onboarding contracts for recovering verified COD cash shortages.
