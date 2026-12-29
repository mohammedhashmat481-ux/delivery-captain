# Phase 0.4 — DeliveryCaptain Seller Settlement Policy

> **Status:** **`CONFIRMED`** Governance & Financial Architecture  
> **Ownership:** **The business owner controls all seller payouts.** DeliveryCaptain computes exact auditable balances, enforces verification & maker-checker controls, and records payout proof transparently for every seller.  
> **Compliance Note:** DeliveryCaptain does **NOT** implement or represent its collection accounts as a legally approved RBI escrow/nodal arrangement without formal payment-aggregator and legal verification. All tax treatments require qualified CA/tax counsel sign-off.

---

## 1. Fundamental Seller Settlement Rules

1. **No Automatic Payout on Mere Delivery:** Marking an order `DELIVERED` (by a rider or courier) **NEVER** triggers automatic seller disbursement.
2. **Verified Collection Prerequisite:** Funds for a `SellerOrder` become `SELLER_PAYABLE_ELIGIBLE` **ONLY** when ALL three conditions pass:
   - **Condition 1 (Delivery Completed):** `SellerOrder` is `COMPLETED` (non-cancelled, non-RTO).
   - **Condition 2 (Money Physically/Formally Verified):**
     - *Local COD (Mode A/B/C):* `CODCollection.status === 'CASH_VERIFIED_BY_OPS'`
     - *Courier COD (Mode D):* `CourierRemittance.status === 'COURIER_REMITTANCE_RECONCILED'`
     - *Online Prepaid (Future Verified Gateway):* `PaymentTransaction.status === 'CAPTURED'` (verified via raw-body HMAC webhook)
   - **Condition 3 (Return / Refund Reserve Cleared):** Configurable `seller_payout_hold_days_by_category` elapsed with no open return/dispute (`open_return_qty === 0`).
3. **Authorized Deductions Only:** Every deduction from a seller's gross item sales MUST map to a documented, versioned rule (`commission_rules` or approved `ledger_adjustments`):
   - Platform Commission (configured % or flat fee per seller/category)
   - Seller-Funded Discounts (if any)
   - Approved Customer Refunds / Return Clawbacks
   - Authorized Packaging / Hub / Courier Charges (only if contractually borne by seller)
   - Applicable Statutory Tax Deductions (configured **only after CA sign-off**)
4. **Immutable Ledger & Duplicate Settlement Prevention:**
   - Every `SellerPayable` row links 1:1 to its `SellerOrder` (`UNIQUE(seller_order_id)` for primary order payable) and can belong to **at most one non-failed `SellerSettlement` batch** (`settlement_id` locked `FOR UPDATE` during batch creation).
   - Failed bank transfers or post-payout return clawbacks create **new compensating `LedgerEntry` rows** (`SETTLEMENT_REVERSAL` / `RETURN_CLAWBACK_DEBIT`) — past entries are never mutated or deleted.

---

## 2. Seller Settlement State Machine & Maker-Checker Workflow

```mermaid
flowchart LR
    V["Verified Collection\n(Ops Cash Verified OR\nCourier Remittance Reconciled OR\nOnline Payment Captured)"]
    --> Hold{"Return Window /\nDispute Hold\nCleared?"}
    Hold -- No --> Pending["SellerPayable:\nON_HOLD_RESERVE\n(Visible in Seller Panel)"]
    Hold -- Yes --> Elig["SellerPayable:\nSELLER_PAYABLE_ELIGIBLE"]
    Elig --> Maker["1. MAKER (Finance Admin A)\nGenerates SellerSettlement Batch\n(Locks Eligible Payables + Deductions)"]
    Maker --> Checker["2. CHECKER (Owner / Admin B != Maker)\nReviews Per-Seller Breakdown &\nApproves Settlement Batch"]
    Checker --> Pay["3. DISBURSEMENT\nOwner Executes IMPS/NEFT/UPI\n(Manual Bank Transfer w/ UTR\nor Future Payout Adapter)"]
    Pay --> Done["4. SELLER_SETTLED\nLedger Debited + UTR Recorded\n+ Statement Visible in Seller Panel"]
    Pay -. "Bank Rejects Transfer" .-> Fail["SETTLEMENT_FAILED\nCompensating Reversal Entry +\nPayables Released for Retry"]
```

### Mandatory Maker-Checker Controls
- **Dual Control:** Database constraint / service guard enforces `approved_by_admin_id != created_by_admin_id` for all production settlement batches (with an explicit audited solo-owner override mode configurable ONLY if a single super-owner operates during early small-team pilot, still requiring TOTP MFA re-verification on every approval!).
- **Bank Account Change Cooling Period:** Any Seller bank account or UPI edit requires SMS/Email OTP re-verification + mandatory Ops KYC bank-proof check + configurable cooling period before settlements route to the new account.
- **Negative Balance & Refund Reserve Handling:** If a customer returns a ₹700 item *after* Seller C was already settled, a compensating `RETURN_CLAWBACK_DEBIT` posts against `SELLER_PAYABLE:C`, automatically netting against Seller C's next settlement (or flagging Finance Admin if `max_unfunded_refund_exposure_minor` is exceeded).

---

## 3. Visibility in Seller Panel & Operations Console

### Seller Panel (`apps/seller-web`)
- **Earnings Summary Cards:** `Pending Verification (COD on Road / With Courier)`, `On Hold (Return Window)`, `Eligible for Next Payout`, `Total Settled to Date`.
- **Payment Mode Breakdown:** Clear side-by-side split of **COD Orders** vs **Online Prepaid Orders** with order-level status badges.
- **Settlement History:** Batch code, payout date, gross sales, itemized deductions, net paid (`tabular-nums`), Bank UTR / Reference Number, status, and downloadable CSV/PDF statement.

### Operations Console (`apps/operations-admin`)
- **Daily Cash & Remittance Reconciliation Report:** Matches Rider Cash Handovers + Courier Remittance Bank UTRs + Verified Online Captures against Seller Payables and Platform Revenue.
- **Settlement Approval Queue:** Inspect per-seller ledger lines, approve batches, upload/record bank UTRs, manage reversals/adjustments, and audit every action in `dc_audit_logs`.

---

## 4. External Tax & Regulatory Confirmation Gate (Mandatory Before Phase 5 Go-Live)

**Zero Indian tax rules are invented in this specification.** Before enabling live commercial seller settlements, a qualified **Indian Chartered Accountant (CA)** and your **payment provider** must confirm in writing:
1. **GST Section 9(5)** applicability for restaurant food orders.
2. **GST Section 52 TCS** rates, taxable base, and GSTR-8 reporting across COD & online sales.
3. **Income Tax Section 194-O TDS** thresholds and deduction rules on seller gross sales.
4. **SAC codes & GST rates** on DeliveryCaptain commissions, delivery fees, hub charges, and carrier fees.
5. **Multi-state Place of Supply** (CGST/SGST vs IGST) invoice requirements.
6. **Regulatory / RBI compliance** for collecting customer cash/online funds and settling net payables to third-party sellers (confirming whether standard merchant collection + owner payout suffices or if a licensed Payment Aggregator nodal arrangement is legally required at your operating model/volume).
