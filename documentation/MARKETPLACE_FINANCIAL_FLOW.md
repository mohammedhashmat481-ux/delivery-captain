# Marketplace Financial, Settlement & Refund Architecture

> **Product:** DeliveryCaptain  
> **Core Accounting Principle:** **Every rupee/paise movement is recorded in an immutable, balanced Double-Entry Financial Ledger (`BIGINT` paise) with unique idempotency keys.** Balances are never arbitrarily overwritten, and partial deliveries, partial cancellations, COD cash-in-hand, and refunds remain 100% reconcilable at every moment.

---

## 1. Parent-Child Financial Flow Overview

```mermaid
flowchart LR
    CustPay["1 Customer Checkout Payment\n(PaymentTransaction: ₹2,120)\n(Items ₹2,030 + Fees ₹90)"]
    Escrow["PLATFORM_CUSTOMER_CLEARING\n(Escrow Holding Account)"]

    SO1["SellerOrder #1: Restaurant A\nItem ₹250 | Mode A Fee ₹30"]
    SO2["SellerOrder #2: Grocery B\nItem ₹180 | Mode B Fee ₹20"]
    SO3["SellerOrder #3: Clothing C\nItem ₹700 | Mode C Share"]
    SO4["SellerOrder #4: Electronics D\nItem ₹900 | Mode C Share\n(Mode C Fee ₹40)"]

    Ref["Partial Refund\n(If Seller A Rejects:\n₹250 + ₹30 Fee -> Customer)"]
    Led["Immutable Double-Entry Ledger\n- SELLER_PAYABLE (net of commission & fees)\n- RIDER_WALLET (per completed DeliveryJob)\n- RIDER_COD_LIABILITY (if COD collected)\n- PLATFORM_COMMISSION & HUB_FEE_REV\n- CARRIER_PAYABLE (3PL charges)"]
    Settle["Maker-Checker Settlement Batches\n- SellerSettlement (Bank NEFT/IMPS)\n- RiderSettlement (Bank/UPI)\n- Carrier Invoice Reconciliation"]

    CustPay --> Escrow
    Escrow --> SO1
    Escrow --> SO2
    Escrow --> SO3
    Escrow --> SO4
    SO1 -. "On Rejection / Cancel" .-> Ref
    SO2 --> Led
    SO3 --> Led
    SO4 --> Led
    Led --> Settle
```

---

## 2. Worked Numerical Walkthrough (Reference ₹2,030 Cart + Partial Refund)

*Note: Figures below use illustrative fee/commission rates solely to demonstrate ledger mechanics — actual commercial rates and Indian GST/TCS tax splits must be configured after CA/tax counsel sign-off (see Section 6).*

### Checkout Summary (One Parent `PaymentTransaction`)
- **Restaurant A (Food, Mode A):** Item ₹250 + Food Delivery Fee ₹30 = **₹280**
- **Grocery Store B (Grocery, Mode B):** Item ₹180 + Local Delivery Fee ₹20 = **₹200**
- **Clothing Seller C (Fashion, Mode C):** Item ₹700
- **Electronics Seller D (Electronics, Mode C):** Item ₹900
- **Mode C Consolidated Retail Delivery & Hub Fee:** ₹40 (allocated/tracked at `FulfilmentGroup #3` level)
- **Single Customer Checkout Paid (Prepaid Gateway):** `₹250 + ₹180 + ₹700 + ₹900 + ₹30 + ₹20 + ₹40` = **₹2,120** (`212000` paise)

### Scenario: Restaurant A Rejects; Grocery B & Clothing C Deliver; Electronics D Fails/RTOs!
Watch how the parent-child financial model handles partial outcomes cleanly without breaking accounting:

1. **At Payment Capture (`idempotency_key = 'pay_cap:{paymentTxId}'`):**
   - `DEBIT` `GATEWAY_RECEIVABLE` = `212000` paise
   - `CREDIT` `PLATFORM_CUSTOMER_CLEARING` = `212000` paise
2. **Restaurant A Rejects (`SellerOrder #1` → `REJECTED_BY_SELLER`):**
   - Creates `RefundTransaction #1` for `28000` paise (₹250 item + ₹30 Mode A delivery fee, because `FulfilmentGroup #1` had no other items).
   - `DEBIT` `PLATFORM_CUSTOMER_CLEARING` `28000` / `CREDIT` `REFUND_CLEARING` `28000` → Gateway refunds ₹280 to customer.
   - Restaurant A receives ₹0; remaining 3 seller orders continue undisturbed!
3. **Grocery Store B Delivered (`SellerOrder #2` + `DeliveryJob #2` Completed):**
   - Suppose Seller B commission = 10% (₹18 = `1800` paise) and Rider #2 payout = ₹35 (`3500` paise).
   - **Order Settlement Entry (`idempotency_key = 'settle:so:{so2}'`):**
     - `DEBIT` `PLATFORM_CUSTOMER_CLEARING` = `20000` (₹180 item + ₹20 customer fee)
     - `CREDIT` `SELLER_PAYABLE:B` = `16200` (₹162 net payable to Grocery B)
     - `CREDIT` `PLATFORM_COMMISSION_REV` = `1800` (₹18 commission)
     - `CREDIT` `PLATFORM_DELIVERY_FEE_REV` = `2000` (₹20 delivery fee collected)
   - **Rider Earning Entry (`idempotency_key = 'earn:job:{job2}'`):**
     - `DEBIT` `PLATFORM_DELIVERY_EXPENSE` = `3500`
     - `CREDIT` `RIDER_WALLET:{rider2}` = `3500` (₹35 earned by Rider #2)
4. **Hub Consolidation Split — Clothing C Delivered (Shipment 1), Electronics D Failed/RTO (Shipment 2):**
   - **Clothing C Delivered:** Settles ₹700 from `PLATFORM_CUSTOMER_CLEARING` → `SELLER_PAYABLE:C` (minus commission + any seller-side hub handling fee) + `PLATFORM_HUB_FEE_REV` (customer Mode C fee ₹40 recognized once first shipment delivers; non-refundable on remaining partial RTO unless full group fails) + Rider/Carrier payout expense.
   - **Electronics D RTO Returned to Seller D:**
     - Automatic `RefundTransaction #2` for ₹900 (`90000` paise) back to customer from `PLATFORM_CUSTOMER_CLEARING`.
     - Seller D receives ₹0 item payout; if policy charges RTO/3PL courier fee (or platform absorbs it), a separate explicit `RTO_SHIPPING_FEE` ledger entry records the courier charge cleanly (`CARRIER_PAYABLE` vs `PLATFORM_LOGISTICS_EXPENSE` or `SELLER_PAYABLE:D`).
5. **End-State Proof:** `PLATFORM_CUSTOMER_CLEARING` balance for `COG-2026-000142` returns to **exactly ₹0.00 (`0` paise)** — every single paise is accounted for across refunds, seller payables, commissions, delivery/hub fees, and carrier/rider costs!

---

## 3. Handling Discounts, Fees & Third-Party Carrier Charges

| Financial Component | Accounting Rule |
| :--- | :--- |
| **Platform-Funded Promo / Coupon** | Allocated proportionally across eligible `SellerOrders` at checkout (`platform_discount_alloc_minor`). Seller is paid on full item value; `PLATFORM_MARKETING_EXPENSE` absorbs the discount so partial refunds refund ONLY the customer's actual net paid amount for the cancelled item! |
| **Seller-Funded Discount** | Reduces `seller_order.items_subtotal_minor` directly before commission calculation. |
| **Category-Specific Delivery Fees** | Tracked at `FulfilmentGroup` level. Refunded automatically ONLY if the entire `FulfilmentGroup` is cancelled/undelivered before dispatch (or per platform fault policy). |
| **Hub Handling & Consolidation Charges** | Configurable per-parcel or per-shipment fee (`hub_handling_fee_minor`) credited to `PLATFORM_HUB_FEE_REV` upon hub outbound dispatch. |
| **Third-Party Courier Charges (Mode D)** | Recorded per `CarrierShipment` (`shipping_charge_minor`) crediting `CARRIER_PAYABLE:{carrierId}` (reconciled monthly against courier invoices & weight-dispute adjustments). |

---

## 4. Cash-on-Delivery (COD) Accounting & Fraud Controls

When an eligible `FulfilmentGroup` or `SellerOrder` is COD (e.g., Grocery B ₹200 COD collected by Rider #2):
1. At Delivery OTP completion, Rider #2 confirms `cod_collected_minor = 20000`:
   - `DEBIT` `RIDER_COD_LIABILITY:{rider2}` = `20000` (rider now owes platform ₹200 cash)
   - `CREDIT` `PLATFORM_CUSTOMER_CLEARING` = `20000` (funds the order settlement identical to prepaid!)
2. Seller B is settled normally (`SELLER_PAYABLE:B` credited ₹162); Rider #2's `RIDER_WALLET` is credited ₹35 earnings.
3. Rider #2 clears `RIDER_COD_LIABILITY` via either:
   - **UPI/Bank Cash Deposit (`cod_settlements`):** `DEBIT` `BANK_RECEIVABLE` / `CREDIT` `RIDER_COD_LIABILITY`, OR
   - **Payout Offset (configurable):** Deducting pending COD liability from Rider #2's weekly payout before bank disbursement.
4. **Hard Cash Cap:** If `RIDER_COD_LIABILITY` hits `rider.cod_cash_limit_minor` (e.g., ₹2,000), dispatch automatically stops offering COD jobs to that rider until settled.

---

## 5. Seller & Rider Payout Settlement Controls

- **Holding / Return Window (Sellers):** Retail/Electronics seller proceeds may sit in `UNSETTLED` until the return window clears (or configurable T+3 / T+7 days) to avoid negative seller balances from post-payout refunds, while Food/Grocery settles faster (e.g., T+1 / twice weekly).
- **Maker-Checker Settlement Batches:** Finance Admin A generates `SellerSettlement` or `RiderSettlement` batch → Finance Admin B / Super Admin approves → Pluggable `PayoutProvider` executes IMPS/NEFT/UPI with strict `idempotency_key` → webhook reconciles UTR (`COMPLETED` / `FAILED` with automatic ledger reversal on bank failure).
- **Daily Automated Reconciliation:** Cron asserts `SUM(DEBIT) == SUM(CREDIT)` globally, `cached_balance_minor == SUM(entries)` per account, and zero orphaned `PLATFORM_CUSTOMER_CLEARING` balances past SLA — paging P0 alert on any mismatch.

---

## 6. Indian Tax & Regulatory Review Checklist (DO NOT INVENT — Requires Qualified CA / Tax Counsel)

DeliveryCaptain's ledger architecture includes structured tax fields (`tax_rate_bps`, `tax_amount_minor`, `hsn_code`, `sac_code`, `gst_on_commission`, `tcs_amount_minor`), **but we intentionally do NOT fabricate legal GST rules.** Before Phase 5 financial go-live, a qualified Indian Chartered Accountant / tax advisor must confirm:

1. **Section 9(5) of CGST Act (Restaurant Food Delivery):** Confirm whether DeliveryCaptain / Bellary Online is liable to collect and remit 5% GST directly on restaurant food supplies as an E-Commerce Operator (ECO), and how restaurant invoices vs platform tax invoices must be formatted.
2. **GST TCS (Tax Collected at Source — Section 52):** Confirm applicable TCS rate (e.g., 0.5% CGST+SGST / 1% IGST or current notified rate) deducted on net taxable supplies for registered GST sellers across Food, Grocery, Fashion, and Electronics, and GSTR-8 filing export formats.
3. **Income Tax TDS (Section 194-O):** Confirm threshold and rate for TDS deduction on e-commerce seller settlements and rider payouts (if applicable).
4. **GST on Platform Services:** Confirm SAC codes and GST treatment (typically 18%) on Platform Commission, Customer Delivery Fees, Hub Handling/Consolidation Fees, and Third-Party Courier pass-through charges.
5. **Multi-State Place of Supply (CGST/SGST vs IGST):** Confirm invoice tax split logic when Seller is in State A (e.g., Karnataka), Consolidation Hub is in State A/B, and Customer is in State B (replacing existing Bellary Online's hardcoded `isIntraStateKarnataka`).
6. **Unregistered / Composition Sellers:** Confirm eligibility rules for local micro-sellers without GSTIN (intra-state supply limits under current Indian GST notifications).
