# Phase 5 — Local Delivery State Machine Report

> **Service:** `DeliveryExecutionService` (`DELIVERY_JOB_TRANSITIONS`)  
> **Audit Table:** `delivery_status_history` (`DeliveryStatusHistory`)

---

## 1. Enforced Transition Matrix

```mermaid
stateDiagram-v2
  [*] --> WAITING_FOR_ASSIGNMENT
  WAITING_FOR_ASSIGNMENT --> ASSIGNED : Admin Manual / Auto Dispatch
  ASSIGNED --> ACCEPTED : Rider Accept (Idempotent)
  ASSIGNED --> WAITING_FOR_ASSIGNMENT : Rider Reject / Offer Timeout
  ACCEPTED --> ARRIVED_AT_PICKUP
  ACCEPTED --> PICKUP_CONFIRMED : Rider Confirms Pickup (Generates Hashed OTP)
  ARRIVED_AT_PICKUP --> PICKUP_CONFIRMED
  PICKUP_CONFIRMED --> IN_TRANSIT
  PICKUP_CONFIRMED --> ARRIVED_AT_CUSTOMER
  IN_TRANSIT --> ARRIVED_AT_CUSTOMER
  ARRIVED_AT_CUSTOMER --> DELIVERED : Verified OTP + POD
  PICKUP_CONFIRMED --> DELIVERY_FAILED : Mandatory Failure Reason
  IN_TRANSIT --> DELIVERY_FAILED
  ARRIVED_AT_CUSTOMER --> DELIVERY_FAILED
  DELIVERY_FAILED --> RETURN_REQUIRED : Initiate Return
  RETURN_REQUIRED --> RETURN_IN_PROGRESS : Start Return
  RETURN_IN_PROGRESS --> RETURNED_TO_SELLER : Confirm Handover
  WAITING_FOR_ASSIGNMENT --> CANCELLED
  ASSIGNED --> CANCELLED
  ACCEPTED --> CANCELLED
```

---

## 2. Hard Invariants Enforced

1. **No Arbitrary Frontend Transitions:** Every mutation goes through explicit typed action endpoints validated against `DELIVERY_JOB_TRANSITIONS` (`409 INVALID_DELIVERY_JOB_TRANSITION`).
2. **Mandatory Acceptance Before Pickup:** `ASSIGNED -> PICKUP_CONFIRMED` is rejected.
3. **Mandatory Pickup Before Arrival or Delivery:** `ACCEPTED -> ARRIVED_AT_CUSTOMER` and `ACCEPTED -> DELIVERED` are rejected.
4. **Terminal States Immutable:** `DELIVERED`, `RETURNED_TO_SELLER`, and `CANCELLED` have zero outgoing transitions — cancelled jobs can never be assigned, verified, or delivered.
5. **Phase 4 Order State Sync:** Pickup transitions `SellerOrder -> DISPATCHED` & `FulfilmentGroup -> IN_TRANSIT`; completion transitions `SellerOrder -> DELIVERED`, `FulfilmentGroup -> DELIVERED`, and rolls up `CustomerOrderGroup.status` honestly without overwriting delivery-specific states onto orders.
