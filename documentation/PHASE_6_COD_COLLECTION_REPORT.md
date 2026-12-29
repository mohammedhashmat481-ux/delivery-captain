# Phase 6 — COD Collection Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6 — COD Management, Cash Collection, Reconciliation & Seller Settlements  
**Status:** IMPLEMENTED & VERIFIED (Hermetic / Mock-Prisma; Live PostgreSQL BLOCKED on Windows without Docker)

## 1. Multi-Seller COD Allocation & Physical Delivery Isolation
- Unified multi-seller customer checkouts (e.g., Seller A ₹500 + Seller B ₹300 + Seller C ₹200 = ₹1,000 items subtotal) create one parent `CustomerOrderGroup`, three separate `SellerOrder` records, three separate `FulfilmentGroup` records, three separate `DeliveryJob` records, and three isolated `CodCollection` records linked 1:1 by `delivery_job_id` (`@unique`).
- Each assigned rider only views and collects the exact COD obligation for their own assigned `DeliveryJob`. One rider is never held responsible for cash belonging to another rider's delivery.
- Seller commission breakdown (`allocations`) is stripped from all `/api/dc/v1/rider/cod/*` API responses so riders cannot see seller/platform commercial splits.

## 2. Collection Rules & Exception Handling
Implemented in `apps/api/src/modules/finance-operations/cod-operations.service.ts` (`POST /api/dc/v1/rider/cod/collections/:deliveryJobId/collect`):
- **Ownership check:** Resolves the caller's `RiderProfile` from JWT (`principal.sub`) and verifies `DeliveryJob.riderProfileId === riderProfile.id` (cross-rider attempts return `403 RIDER_OWNERSHIP_MISMATCH`).
- **Delivery OTP gate:** Full and partial COD collections require `DeliveryJob.deliveryOtpVerifiedAt !== null` or `DeliveryJobStatus.DELIVERED` (`400 DELIVERY_OTP_REQUIRED` otherwise).
- **Delivery != Cash Verified:** Completing delivery in Phase 5 leaves `CodCollection.status = COD_AMOUNT_DUE` and `SellerPayable.status = PENDING_VERIFICATION`.
- **Exception types (`CodCollectionExceptionType`):**
  - `NONE`: Exact match against `expectedAmountMinor` (`BigInt` paise). Overpayment returns `400 COD_OVERPAYMENT_REJECTED`; mismatch returns `400 COD_AMOUNT_MISMATCH`.
  - `PARTIAL_COLLECTION`: Allowed only when `allowPartialByPolicy: true`, `0 < collected < expected`, and a mandatory `exceptionNote` (>= 5 chars) is provided; records `shortageAmountMinor = expected - collected`.
  - `CASH_NOT_COLLECTED`: Requires `collectedAmountMinor === 0` and mandatory reason; transitions to `CASH_NOT_HANDED_OVER` without posting cash-in-hand ledger entries.
  - `CUSTOMER_PAYMENT_DISPUTE`: Records shortage and transitions to `CASH_SHORTAGE_DISPUTE`.
- **Rider cash custody limit:** Enforces `max_outstanding_cod_per_rider_minor` (from `RiskLimitsService`, currently `LOCAL_DEV_TEST_ONLY`) against the rider's `RIDER_CASH_IN_HAND` ledger balance.
- **Idempotency & Concurrency:** Enforced via unique `idempotency_key` (offline retries return `duplicatePrevented: true`) and optimistic `version` lock (`409 CONCURRENT_COD_MODIFICATION`).
