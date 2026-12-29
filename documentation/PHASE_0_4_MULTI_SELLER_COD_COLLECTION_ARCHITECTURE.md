# Phase 0.4 — Multi-Seller COD Collection Architecture

> **Status:** **`CONFIRMED`** Business & Financial Specification  
> **Core Principle:** **One Customer Checkout → Separate Delivery-Group COD Collections → Independent Collector Accountability → Physical Ops Verification → Auditable Seller Allocation.** Never assume a parent order has one physical delivery or one cash collector.

---

## 1. Multi-Seller COD Scenarios Validated

Consider one unified customer COD checkout (`COG-2026-000142`):
- **Restaurant A (Food — Mode A):** ₹250 + ₹30 delivery fee = **₹280 payable on Delivery #1** (Rider #1, ~35 mins)
- **Grocery Store B (Milk & Fruits — Mode B):** ₹180 + ₹20 delivery fee = **₹200 payable on Delivery #2** (Rider #2, ~55 mins)
- **Clothing Seller C (Shirt — Mode D Courier):** ₹700 + ₹40 shipping = **₹740 payable on Courier Shipment #3** (3PL Courier, 2–3 days)
- **Electronics Seller D (Earphones — Mode D Courier):** ₹900 + ₹40 shipping = **₹940 payable on Courier Shipment #4** (3PL Courier, 2–3 days)

### Mandatory Customer Checkout Transparency Rules
1. Before confirming checkout, the customer sees an explicit **"Separate Deliveries & Cash Payable"** breakdown:
   - *Delivery 1 (Today ~35 mins — Restaurant A): Pay **₹280** cash to Rider*
   - *Delivery 2 (Today ~55 mins — Grocery B): Pay **₹200** cash to Rider*
   - *Shipment 3 (2–3 Days — Clothing Seller C): Pay **₹740** cash to Courier*
   - *Shipment 4 (2–3 Days — Electronics Seller D): Pay **₹940** cash to Courier*
   - **Total Order Value Across 4 Deliveries: ₹2,160**
2. **Customer Protection:** The customer is **NEVER** asked to pay ₹2,160 to Rider #1 when only ₹280 of food has arrived.
3. **Rider Protection:** Rider #1 is accountable **strictly** for ₹280 (`DeliveryJob #1`); Rider #2 is accountable **strictly** for ₹200 (`DeliveryJob #2`); 3PL Couriers are tracked separately via `CourierRemittance` for ₹740 and ₹940.
4. **Future Mode C Hub Consolidation Scenario:** If Clothing C (₹700) + Electronics D (₹900) + ₹40 consolidated fee ship together in **one physical hub `Shipment #3`**, then **one `CODCollection` record for ₹1,640** is attached to `Shipment #3`. If Seller D is delayed and the hub splits the order into **Partial Shipment 3A (Clothing C)** and **Partial Shipment 3B (Electronics D)**, the system automatically creates two distinct `CODCollection` records (`₹740` on 3A, `₹900` on 3B) whose sum equals the exact outstanding COD balance — zero over-collection and zero duplicate collection!

---

## 2. Complete 12-Entity Financial & COD Data Model Relationship

```mermaid
erDiagram
    CUSTOMER_ORDER_GROUP ||--|{ SELLER_ORDER : contains
    CUSTOMER_ORDER_GROUP ||--|{ FULFILMENT_GROUP : splits_into
    FULFILMENT_GROUP ||--|{ SELLER_ORDER : groups
    FULFILMENT_GROUP ||--o{ SHIPMENT : dispatches
    SHIPMENT ||--o{ DELIVERY_JOB : executed_by_rider
    FULFILMENT_GROUP ||--o{ DELIVERY_JOB : direct_local_job

    DELIVERY_JOB ||--o| COD_COLLECTION : collects_local_cash
    SHIPMENT ||--o| COD_COLLECTION : collects_shipment_cash
    CASH_HANDOVER_BATCH ||--|{ COD_COLLECTION : aggregates_rider_handover
    SHIPMENT ||--o| COURIER_REMITTANCE : tracks_3pl_cod

    SELLER_ORDER ||--o{ SELLER_PAYABLE : generates_payable
    COD_COLLECTION ||--o{ SELLER_PAYABLE : funds_after_ops_verify
    COURIER_REMITTANCE ||--o{ SELLER_PAYABLE : funds_after_reconcile
    SELLER_SETTLEMENT ||--|{ SELLER_PAYABLE : settles_batch

    CUSTOMER_ORDER_GROUP ||--o{ REFUND : partial_or_full_refund
    SELLER_ORDER ||--o{ REFUND : item_level_refund
    LEDGER_ENTRY }o--|| SELLER_PAYABLE : audits
    LEDGER_ENTRY }o--|| COD_COLLECTION : audits
    LEDGER_ENTRY }o--|| COURIER_REMITTANCE : audits
    LEDGER_ENTRY }o--|| SELLER_SETTLEMENT : audits
    LEDGER_ENTRY }o--|| REFUND : audits
```

### Uniqueness & Duplicate-Collection Database Guardrails
- `cod_collections` enforces:
  - **`UNIQUE(delivery_job_id) WHERE delivery_job_id IS NOT NULL AND status != 'CANCELLED'`** — mathematically impossible to record two COD collections for the same local rider delivery job!
  - **`UNIQUE(shipment_id) WHERE shipment_id IS NOT NULL AND status != 'CANCELLED'`** — prevents duplicate COD collection on a consolidated Mode C shipment!
  - **`CHECK ((delivery_job_id IS NOT NULL)::int + (shipment_id IS NOT NULL)::int >= 1)`** — every COD collection MUST bind to a real physical delivery or shipment, never loosely to a parent order!
  - **`idempotency_key VARCHAR(128) UNIQUE`** — protects against flaky mobile 4G retry requests!
- `cod_collection_allocations (cod_collection_id, seller_order_id, allocated_amount_minor)` maps every multi-seller shipment collection cleanly down to exact per-seller shares (`SUM(allocated_amount_minor) + delivery_fee_minor == cod_amount_due_minor`).

---

## 3. Local Rider 6-Stage COD Cash Lifecycle + 5 Exception States

```mermaid
stateDiagram-v2
    [*] --> COD_AMOUNT_DUE: Local DeliveryJob created (Mode A/B/C)
    COD_AMOUNT_DUE --> CASH_COLLECTED_BY_RIDER: Delivery OTP verified +\nRider confirms cash collected
    COD_AMOUNT_DUE --> CASH_NOT_HANDED_OVER: (Exception: delivery failed/cancelled -> ₹0 due -> CLOSED)
    CASH_COLLECTED_BY_RIDER --> CASH_HANDED_OVER_PENDING_VERIFY: Rider submits CashHandoverBatch\n(Counter drop / Bank-UPI ref)
    CASH_COLLECTED_BY_RIDER --> CASH_NOT_HANDED_OVER: Handover SLA breached (> max delay)\n(Auto-block COD jobs + P1 Ops alert)
    CASH_NOT_HANDED_OVER --> CASH_HANDED_OVER_PENDING_VERIFY: Rider submits overdue batch
    CASH_HANDED_OVER_PENDING_VERIFY --> CASH_VERIFIED_BY_OPS: Ops physically counts cash\n& approves batch (Receipt #)
    CASH_HANDED_OVER_PENDING_VERIFY --> CASH_HANDOVER_REJECTED: Wrong UTR / unreceived transfer\n(Returned to rider for resubmission)
    CASH_HANDOVER_REJECTED --> CASH_HANDED_OVER_PENDING_VERIFY: Rider resubmits valid proof
    CASH_HANDED_OVER_PENDING_VERIFY --> CASH_SHORTAGE_DISPUTE: Verified amount < Expected amount\n(Shortage booked to Rider Shortage A/C)
    CASH_SHORTAGE_DISPUTE --> CASH_VERIFIED_BY_OPS: Shortage recovered / Finance resolved
    CASH_VERIFIED_BY_OPS --> SELLER_PAYABLE_ELIGIBLE: Verified cash allocated to SellerPayable\n(Subject to return-window / refund reserve)
    SELLER_PAYABLE_ELIGIBLE --> SELLER_SETTLED: Maker-Checker SellerSettlement paid (UTR)
    SELLER_PAYABLE_ELIGIBLE --> REFUND_PENDING: Customer COD return/refund approved
    SELLER_SETTLED --> REFUND_PENDING: Post-settlement return clawback
    REFUND_PENDING --> REFUND_COMPLETED: Verified Bank/UPI refund settled
```

### Strict Accounting Separation Rules
1. **Stage 2 (`CASH_COLLECTED_BY_RIDER`) is NOT Business Revenue Yet:**
   - Ledger records `DEBIT RIDER_CASH_IN_HAND:{riderId}` / `CREDIT COD_UNVERIFIED_CLEARING`.
   - Seller Panel displays status clearly as **"COD Collected by Rider (Pending Ops Verification)"** — NOT withdrawable yet!
2. **Stage 4 (`CASH_VERIFIED_BY_OPS`) Unlocks Verified Funds:**
   - Operations Admin physically counts cash at Bellary Online ops counter (or verifies bank/UPI credit) inside `CashHandoverBatch`, triggering `DEBIT COMPANY_CASH_OR_BANK` + `DEBIT COD_UNVERIFIED_CLEARING` / `CREDIT RIDER_CASH_IN_HAND:{riderId}` + `CREDIT PLATFORM_COLLECTION_CLEARING`.
3. **Exception — Short Cash (`CASH_SHORTAGE_DISPUTE`):**
   - If Rider collected ₹480 across 2 deliveries (`#1` ₹280 + `#2` ₹200) but hands over only ₹400:
   - Ops enters `verifiedAmount = 40000` paise → system computes `shortage = 8000` paise, books `DEBIT RIDER_CASH_SHORTAGE_RECEIVABLE:{riderId}` `8000`, suspends rider's COD eligibility immediately, and creates an audited dispute ticket.
4. **Exception — Unhanded Cash (`CASH_NOT_HANDED_OVER`):**
   - Scheduled BullMQ sweep checks `collected_at + max_handover_delay_hours < NOW()`. Automatically flags overdue collections, blocks new COD offers for that rider, and pages Operations Admin.

---

## 4. Configurable COD Risk Limits (Zero Hardcoding)

All operational risk limits live in an audited configuration table (`dc_risk_limits_config`, with every edit written to `dc_audit_logs` + before/after diffs):

| Configurable Limit Key | Scope | Purpose | Production Value Status |
| :--- | :--- | :--- | :---: |
| `max_cod_per_delivery_minor` | Per City / Category | Maximum COD cash permitted on a single local delivery job or shipment. | **Owner Approval Required** *(Phase 1 uses clearly tagged `DEV_ONLY_TEST_LIMITS`)* |
| `max_outstanding_cod_per_rider_minor` | Per City / Rider Tier | Ceiling on unverified `RIDER_CASH_IN_HAND`; dispatch blocks new COD jobs if exceeded. | **Owner Approval Required** |
| `max_cod_handover_delay_hours` | Per City | Hours after collection before `CASH_NOT_HANDED_OVER` escalation triggers. | **Owner Approval Required** |
| `max_courier_cod_outstanding_minor` | Per Carrier | Alert/throttle ceiling if a 3PL courier's unremitted COD balance grows too high. | **Owner Approval Required** |
| `seller_payout_hold_days_by_category` | Per Category | Return/dispute reserve window before verified funds become `SELLER_PAYABLE_ELIGIBLE`. | **Owner Approval Required** |
| `max_unfunded_refund_exposure_minor` | Per Seller | Reserve threshold protecting platform against negative seller balances after post-payout returns. | **Owner Approval Required** |

> **Local Dev Guardrail:** Local seed scripts MUST prefix/flag test limits with `environment = 'LOCAL_DEV_TEST_ONLY'` and `approved_for_production = false`, and production boot checks MUST refuse to start if `approved_for_production !== true`!
