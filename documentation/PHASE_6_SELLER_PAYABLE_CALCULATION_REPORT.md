# Phase 6 — Seller Payable Calculation Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** IMPLEMENTED & VERIFIED (Hermetic / Mock-Prisma)

## 1. Seller Payable Lifecycle
Each `SellerOrder` maps 1:1 to a `SellerPayable` (`seller_order_id @unique`), preventing duplicate payable creation:
1. `PENDING_VERIFICATION` — Created at checkout (`grossMinor - commissionMinor`). Delivery completion alone does NOT advance this state.
2. `ON_HOLD_RESERVE` — Entered only after Operations verifies exact physical COD cash handover (zero shortage) and posts `LOCAL_COD_SELLER_ALLOCATION` to the double-entry ledger.
3. `ELIGIBLE` — Entered when the reserve hold is cleared (`POST /api/dc/v1/admin/finance/payables/:sellerOrderId/release-reserve`, MFA-protected) or immediately upon verified handover if `releaseReserveImmediately: true`.
4. `SETTLED` — Entered only after a Maker-Checker settlement batch completes payment confirmation with an authorized UTR/bank reference.
5. `REVERSED` — Entered if the underlying COD obligation is cancelled prior to collection.

## 2. Payable Breakdown & Formula
All values stored as `BIGINT` paise:
- `grossMinor` = seller item subtotal
- `commissionMinor` = platform commission (calculated server-side from `SellerTenant.commissionBps`)
- `deductionsMinor` = authorized `DEBIT` adjustments (`SellerFinancialAdjustment`)
- `refundsDeductedMinor` = completed refunds linked to the `SellerOrder`
- `netPayableMinor` = `grossMinor - commissionMinor - deductionsMinor - refundsDeductedMinor + creditAdjustments`

## 3. Financial Guardrails
- `DEBIT` adjustments and refunds cannot drive `netPayableMinor` below `0` (`400 ADJUSTMENT_EXCEEDS_NET_PAYABLE` / `400 REFUND_EXCEEDS_NET_PAYABLE`).
- `SETTLED` payables are immutable (`409 PAYABLE_IMMUTABLE` / `409 PAYABLE_ALREADY_SETTLED`).
- Tax/GST/TCS/TDS withholding rules are intentionally NOT invented and require qualified CA/legal sign-off prior to production.
