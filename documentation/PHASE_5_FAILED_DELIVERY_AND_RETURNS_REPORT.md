# Phase 5 — Failed Delivery & Return-to-Seller Workflow Report

> **Endpoints:** `POST /api/dc/v1/rider/delivery-jobs/:jobId/fail`, `POST /api/dc/v1/rider/delivery-jobs/:jobId/return`, `GET /api/dc/v1/admin/deliveries/{failed,returns}`  
> **Phase 6 Financial Boundary:** Zero automatic refunds and zero financial ledger mutations are performed on failed deliveries or returns in Phase 5.

---

## 1. Failed Delivery Recording

- Supported `DeliveryFailureReason` enum: `CUSTOMER_UNAVAILABLE`, `CUSTOMER_REFUSED`, `INCORRECT_ADDRESS`, `CUSTOMER_UNREACHABLE`, `STORE_NOT_READY`, `DAMAGED_PACKAGE`, `OTHER`.
- Requires a valid enum reason AND descriptive `note` (min 5 chars) validated by `deliveryFailSchema`.
- Creates an immutable `DeliveryAttempt` (`attemptNumber`, `outcome = FAILED`, `failureReason`, `failureNote`, `reattemptEligible`).
- Transitions `DeliveryJob -> DELIVERY_FAILED`, appends `DeliveryTrackingEvent` + `DeliveryStatusHistory` + `AuditLog`, and dispatches a mock seller notification via `MockNotificationAdapter`.

---

## 2. Explicit Return-to-Seller State Progression

1. `INITIATE_RETURN`: `DELIVERY_FAILED -> RETURN_REQUIRED` (records `returnInitiatedAt`).
2. `START_RETURN`: `RETURN_REQUIRED -> RETURN_IN_PROGRESS`.
3. `CONFIRM_RETURNED_TO_SELLER`: `RETURN_IN_PROGRESS -> RETURNED_TO_SELLER` (records `returnedToSellerAt`, marks active `RiderAssignment` `COMPLETED` + `isActive = false`, restores rider availability if below capacity, updates `SellerOrder -> RETURNED`, `FulfilmentGroup -> RTO_INITIATED`, and sends mock seller return confirmation).
- All return steps are idempotent on retry and fully audited.
