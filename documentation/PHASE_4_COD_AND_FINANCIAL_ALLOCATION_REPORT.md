# Phase 4 — Multi-Seller Per-Delivery COD & Financial Allocation Report

> **Project:** DeliveryCaptain  
> **Financial Foundation Preserved:** Double-entry immutable ledger (`BigInt` paise ONLY), 6-stage local rider COD lifecycle + 7-state courier partial remittance lifecycle, maker-checker seller settlements.

---

## 1. Per-Delivery Multi-Seller COD Isolation

DeliveryCaptain strictly prohibits bundling multi-seller COD obligations onto a single rider or single ambiguous state:

| Fulfilment Mode | Physical Logistics Unit | Independent COD Record Created | Initial Status | Rider Assignment |
|---|---|---|---|---|
| **Mode A (`INSTANT_DELIVERY`)** | 1 `DeliveryJob` (`INSTANT_FOOD`) per restaurant branch | 1 `CodCollection` (`delivery_job_id` unique) | `COD_AMOUNT_DUE` | `riderId = null` (Phase 5 dispatch) |
| **Mode B (`LOCAL_STORE_DELIVERY`)** | 1 `DeliveryJob` (`LOCAL_STORE`) per seller branch | 1 `CodCollection` (`delivery_job_id` unique) | `COD_AMOUNT_DUE` | `riderId = null` (Phase 5 dispatch) |
| **Mode D (`THIRD_PARTY_SHIPPING`)** | 1 `CarrierShipment` (`isMockShipment = true`) per seller branch | 1 `CourierCodAccount` (`carrier_shipment_id` unique; 1:N `courier_remittance_transactions` preserved!) | `COURIER_COD_EXPECTED` | Third-party carrier (mock) |

- Every `CodCollection` enforces `expectedAmountMinor <= max_cod_per_delivery_minor` (from `RiskLimitsService`).
- Every `SellerOrder` creates a `SellerPayable` in `PENDING_VERIFICATION` status (`grossMinor`, `commissionMinor`, `netPayableMinor`) — **never automatically eligible or settled at checkout or delivery**.

---

## 2. Online Payment Mock Accounting & Ledger Integrity

- `PAYMENT_GATEWAY_STATUS = NOT_VERIFIED` — no real payment gateway is configured or called.
- For `PaymentMethodType.ONLINE`, `CheckoutService` invokes `MockPaymentAdapter.createPaymentIntent` (`providerCode = MOCK_PAYMENT_ADAPTER_LOCAL_ONLY`) and posts a balanced double-entry ledger transaction inside the same `Serializable` checkout transaction:
  - `DEBIT` `COMPANY_CASH_OR_BANK` = `grandTotalMinor`
  - `CREDIT` `PLATFORM_COLLECTION_CLEARING` = `grandTotalMinor`
- Global ledger net drift remains strictly **`0n` paise**.

---

## 3. Tax & Regulatory Compliance Boundary

- No GST, TCS, TDS, or SAC rates are invented in Phase 4 (`taxMinor = 0n`, explicit `taxNotice` returned in preview).
- Qualified CA / tax counsel confirmation remains required prior to enabling live production tax rules or settlements.
