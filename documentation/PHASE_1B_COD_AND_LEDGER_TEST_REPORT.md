# Phase 1B — Multi-Seller COD, Courier Partial Remittance & Financial Ledger Test Report

> **Source Code Tested:** `apps/api/src/modules/financial-foundation/ledger.service.ts` & `cod-and-settlement.service.ts`  
> **Test Suite:** `apps/api/src/modules/financial-foundation/cod-and-ledger.spec.ts`  
> **Result:** **PASS** (8/8 test blocks covering **all 15 mandatory multi-seller COD scenarios** + double-entry ledger & Maker-Checker invariants, 0 skipped, 0 failed)

---

## 1. Financial Invariants Verified

| Invariant | Verified Behavior | Result |
| :--- | :--- | :---: |
| **Double-Entry Balance** | Unbalanced transaction (`DEBIT 10000 != CREDIT 9999`) rejected with `LEDGER_UNBALANCED_TRANSACTION`; global balance invariant `SUM(all accounts) === 0n` asserted after EVERY test scenario. | **PASS** |
| **Paise Integer Precision** | All calculations use `BigInt` paise; floating-point amounts rejected (`@dc/shared-types`). | **PASS** |
| **Duplicate Prevention & Immutability** | Duplicate `idempotencyKey` returns safe replay (`duplicatePrevented: true`); posted transactions reversed ONLY via explicit compensating reversal entries. | **PASS** |
| **Rider Delivery Tap != Business Cash Received** | After `recordRiderCodCollection`, `COMPANY_CASH_OR_BANK === 0n` and `SellerPayable.status === 'PENDING_VERIFICATION'`; premature settlement throws `PAYABLE_NOT_ELIGIBLE`. | **PASS** |
| **Multiple Partial Courier Remittances (₹1,200 + ₹800 = ₹2,000)** | Two distinct `CourierRemittanceTransaction` records (`CREM-REF-001` = ₹1,200 with ₹50 fee, `CREM-REF-002` = ₹800) post cleanly against the SAME `carrierShipmentId` (`cship-2000`), reducing `outstandingMinor` `200000n → 80000n → 0n` before unlocking `ELIGIBLE`. | **PASS** |
| **Maker-Checker & Payout Failure Safety** | Self-approval (`approvedByAdminId === createdByAdminId`) blocked with `MAKER_CHECKER_VIOLATION`; simulated bank failure (`forceMockFailure: true`) marks settlement `FAILED` (NOT `COMPLETED`) and releases payables cleanly. | **PASS** |

---

## 2. Mandatory 15 Multi-Seller COD Scenarios — Exact Coverage Matrix

| # | Mandatory Scenario | Verified Outcome | Status |
| :---: | :--- | :--- | :---: |
| 1 | One restaurant, one rider | Full 6-stage lifecycle (`DUE → COLLECTED → HANDOVER → OPS_VERIFIED → ELIGIBLE → SETTLED`), Maker-Checker enforced, `MOCK_UTR_*` recorded. | **PASS** |
| 2 | Two restaurants, two riders | Each rider collects strictly own job; Rider 1 blocked from collecting or handing over Rider 2's COD. | **PASS** |
| 3 | Restaurant + grocery with separate riders | Separate `RIDER_CASH_IN_HAND` balances (`28000n` vs `20000n`), zero cross-rider liability. | **PASS** |
| 4 | Grocery (local rider) + clothing (courier) | Local COD (`20000n`) strictly isolated from Courier COD (`74000n`); courier delivery webhook does NOT unlock settlement. | **PASS** |
| 5 | Three sellers, three delivery groups | Grocery (`20000n`) + Clothing (`74000n`) + Electronics (`94000n`) tracked independently; no customer overcharged. | **PASS** |
| 6 | Partial cancellation before dispatch | Cancelled group drops `expectedAmountMinor` to `0n` and marks its payable `REVERSED`. | **PASS** |
| 7 | Partial cancellation after one delivery | Delivery 1 (`28000n`) collects, verifies & settles cleanly while cancelled Delivery 2 charges customer `₹0`. | **PASS** |
| 8 | Rider cash shortage | Rider declares ₹500, Ops counts ₹400 → `SHORTAGE_DISPUTED`, `10000n` booked to `RIDER_CASH_SHORTAGE_RECEIVABLE`, `40000n` to `COMPANY_CASH_OR_BANK`. | **PASS** |
| 9 | Rider cash handover rejection | Rejected batch moves collections to `CASH_HANDOVER_REJECTED`, allowing valid resubmission. | **PASS** |
| 10 | Courier partial remittance | `cship-2000` (₹2,000) receives Remittance 1 (₹1,200 → `COURIER_PARTIALLY_REMITTED`, `80000n` outstanding) then Remittance 2 (₹800 → `COURIER_REMITTANCE_RECONCILED`). | **PASS** |
| 11 | Courier delayed remittance | Past-due `outstandingMinor > 0` transitions cleanly to `COURIER_REMITTANCE_DISPUTED`. | **PASS** |
| 12 | Duplicate courier webhook | Replayed `externalEventId` returns `duplicateIgnored: true` with zero duplicate ledger entries. | **PASS** |
| 13 | Duplicate collection request | Same `idempotencyKey` replays cleanly; second key on same `deliveryJobId` throws `DUPLICATE_COD_COLLECTION`. | **PASS** |
| 14 | Shipment split | Combined ₹1,640 shipment splits cleanly into Job 1 (`74000n`) + Job 2 (`90000n`) before collection; customer never charged for unshipped goods. | **PASS** |
| 15 | Refund after partial collection | Post-collection ₹200 partial refund debits `SELLER_PAYABLE`, credits `REFUND_CLEARING`, reduces `netPayableMinor` accurately (`43000n`), global ledger remains balanced (`0n` drift). | **PASS** |
