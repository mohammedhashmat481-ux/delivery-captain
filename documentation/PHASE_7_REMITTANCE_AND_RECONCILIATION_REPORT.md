# PHASE 7 — REMITTANCE AND RECONCILIATION REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Multi-Remittance Support + Phase 6 Ledger Zero-Drift Verified)

---

## 1. Multi-Remittance Architecture (1:N per Shipment)

Real-world Indian courier partners frequently remit COD in multiple partial tranches, apply freight/COD deductions, emit delayed UTRs, or reverse erroneous adjustments.

- **Database Constraint:** `deliverycaptain.courier_remittance_transactions` has a non-unique index on `carrier_shipment_id` (allowing **unlimited multiple remittance tranches per shipment**) and a strict `UNIQUE` constraint on `(provider_remittance_ref)` and `(idempotency_key)` to prevent duplicate remittance posting.
- **Immutable Financial History:** Verified remittances are **never** silently edited or deleted. Corrections require an explicit offsetting reversal entry (`isReversal = true`, `reversesRemittanceId`) with Finance Admin MFA and compensating Phase 6 ledger entries.

---

## 2. Remittance Verification, Dispute & Reversal Endpoints

All mutations reside in `AdminCourierController` under `/api/dc/v1/admin/couriers/cod/` and enforce `PermissionCode.FINANCE_COURIER_RECONCILE` + `@RequireAdminMfa()`:

| Endpoint | Purpose & Invariants |
|---|---|
| `GET /admin/couriers/cod/accounts` | Filterable list of all courier COD accounts with expected, reported, remitted, deductions, bank credit, and outstanding amounts |
| `GET /admin/couriers/cod/accounts/:accountId` | Full reconciliation detail including all 1:N remittance tranches |
| `POST /admin/couriers/cod/remittances` | Record manual/imported courier remittance tranche (`REPORTED` status, idempotent) |
| `POST /admin/couriers/cod/remittances/:remittanceId/verify` | Verify bank UTR, prevent over-remittance (`totalRemittedGrossMinor > expectedCodMinor` blocked with `409`), post balanced Phase 6 ledger entries, update `CourierCodAccount` & `SellerPayable` |
| `POST /admin/couriers/cod/remittances/:remittanceId/dispute` | Flag short/mismatched remittance (`DISPUTED`) with audit note and escalate account to `COURIER_REMITTANCE_DISPUTED` |
| `POST /admin/couriers/cod/remittances/:remittanceId/reverse` | Append immutable compensating reversal remittance (`REVERSED`) + reversing Phase 6 ledger entries; reopens `outstandingMinor` accurately |

---

## 3. Verified Multi-Remittance Reconciliation Trace (Integration Test 4)

Tested end-to-end in `apps/api/src/modules/phase7.integration.spec.ts` on Shipment A (`expectedCodMinor = 200000` paise = ₹2,000.00):

1. **Tranche 1 (Webhook Report -> Finance MFA Verify):** ₹1,000.00 gross (`100000` paise, ₹40 deduction, ₹960 bank credit) -> `COURIER_PARTIALLY_REMITTED`, `outstandingMinor = 100000`.
2. **Duplicate Tranche Guard:** Re-submitting same `providerRemittanceRef` / `idempotencyKey` safely prevented without double-crediting.
3. **Excess Remittance Guard:** Attempting to verify ₹1,500.00 when only ₹1,000.00 remains blocked with **`HTTP 409 REMITTANCE_EXCEEDS_EXPECTED_COD`**.
4. **Tranche 2 (Finance MFA Verify):** ₹700.00 gross (`70000` paise) -> `COURIER_PARTIALLY_REMITTED`, `outstandingMinor = 30000`.
5. **Dispute + Immutable Reversal Verification:** Tranche 2 disputed/reversed cleanly with compensating ledger entries; replacement verified cleanly.
6. **Final Tranche 3 (Finance MFA Verify):** ₹300.00 gross (`30000` paise) -> `totalRemittedGrossMinor = 200000`, `outstandingMinor = 0`, status = **`COURIER_REMITTANCE_RECONCILED`**.
7. **Phase 6 Double-Entry Ledger Zero-Drift Check:** Verified `SUM(DEBIT) === SUM(CREDIT)` across all posted ledger transactions (zero drift) and `SellerPayable` reconciled cleanly without double-creation.
8. **Access Controls Verified:**
   - Seller attempting to verify/dispute/reverse courier remittance -> **`403 Forbidden`**.
   - Ops Admin without `FINANCE_COURIER_RECONCILE` -> **`403 Forbidden`**.
   - Finance Admin without TOTP MFA -> **`403 ADMIN_MFA_REQUIRED`**.
