# PHASE 7 — COURIER COD REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Strict Separation from Local Rider COD)

---

## 1. Strict Separation Between Local Rider COD and Courier COD

DeliveryCaptain enforces a hard architectural and accounting boundary between Mode A/B local rider cash collections and Mode D third-party courier COD:

| Aspect | Mode A & B Local Rider COD (Phase 6) | Mode D Third-Party Courier COD (Phase 7) |
|---|---|---|
| Collector | DeliveryCaptain local rider | External courier partner |
| Database Tables | `local_cod_collections`, `cash_handover_batches` | `courier_cod_accounts`, `courier_remittance_transactions` |
| Lifecycle Enum | `LocalCodStatus` (`COD_AMOUNT_DUE` -> `CASH_COLLECTED_BY_RIDER` -> `CASH_HANDED_OVER_PENDING_VERIFY` -> `CASH_VERIFIED_BY_OPS` -> `SELLER_PAYABLE_ELIGIBLE` -> `SELLER_SETTLED`) | `CourierCodStatus` (`COURIER_COD_EXPECTED` -> `COURIER_COD_REPORTED_COLLECTED` -> `COURIER_REMITTANCE_PENDING` -> `COURIER_PARTIALLY_REMITTED` -> `COURIER_REMITTED` -> `COURIER_REMITTANCE_DISPUTED` -> `COURIER_REMITTANCE_RECONCILED`) |
| Cash Verification | Physical cash handover verified by Ops Admin | Bank remittance UTR verified by Finance Admin with MFA |
| Multi-Tranche Support | Per-delivery collection batched into rider handover | **1:N** — ONE `CarrierShipment` / `CourierCodAccount` supports MULTIPLE partial `CourierRemittanceTransaction` tranches |

---

## 2. Two-Stage Courier COD Accounting Lifecycle

All amounts use **`BIGINT` paise** (`BigInt`) — zero floating-point math anywhere.

### Stage 1 — Courier Reports Delivery & COD Collection (Unverified)
- Triggered when courier webhook delivers `DELIVERY_UPDATE` (`DELIVERED`) on a COD `CarrierShipment`.
- Updates `CourierCodAccount`:
  - `reportedCollectedMinor` recorded (matching reported collection)
  - `status` transitions `COURIER_COD_EXPECTED` -> `COURIER_REMITTANCE_PENDING` (tracking Stage 1 unverified collection)
- **Strict Rule:** Delivery alone **NEVER** credits settled bank accounts and **NEVER** transitions `SellerPayable` to `ELIGIBLE` or `SETTLED`.

### Stage 2 — Remittance Reporting & Finance Admin MFA Verification
- Courier webhook (`COD_REMITTANCE_REPORT`) or Finance Admin entry records a `CourierRemittanceTransaction` in `remittanceStatus = REPORTED`.
- **Finance Admin (`FINANCE_COURIER_RECONCILE` + `@RequireAdminMfa()`)** verifies bank receipt with `bankUtr` (`POST /api/dc/v1/admin/couriers/cod/remittances/:remittanceId/verify`).
- Only upon Finance MFA verification does DeliveryCaptain:
  1. Transition the remittance tranche to `VERIFIED` (atomic optimistic lock + transaction).
  2. Post balanced Phase 6 double-entry ledger entries (`FinancialLedgerService`).
  3. Recompute `CourierCodAccount`: `totalRemittedGrossMinor`, `totalDeductionsMinor`, `totalBankCreditMinor`, `outstandingMinor`.
  4. Transition account status to `COURIER_PARTIALLY_REMITTED` while `outstandingMinor > 0`, and to `COURIER_REMITTANCE_RECONCILED` only when `outstandingMinor === 0` and no unresolved disputes remain.
  5. Record/update `SellerPayable` for the verified seller share (respecting Phase 6 payout eligibility & settlement controls).

---

## 3. Financial & Regulatory Assumptions Requiring Owner / CA Confirmation

- Tax/GST treatment on courier freight deductions and marketplace commissions must be confirmed by a qualified Chartered Accountant before production activation.
- Platform bank settlement flows are local ledger records only; DeliveryCaptain does **not** claim funds are held in a regulated bank escrow account.

---

## 4. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Tests 3 & 4):
  - Delivery webhook moves Shipment A COD account (₹2,000 = `200000` paise) to `COURIER_REMITTANCE_PENDING` without making funds eligible for seller payout.
  - Mode A/B local rider COD tests (`phase6.integration.spec.ts` 6/6) pass with zero regression.
