# Phase 5 — Delivery Job Generation Report

> **Service:** `DispatchEngineService.generateDeliveryJobFromFulfilmentGroup` (`POST /api/dc/v1/admin/dispatch/generate-job`)  
> **Integration:** Consumes Phase 4 `CustomerOrderGroup`, `SellerOrder`, and `FulfilmentGroup` records.

---

## 1. Job Generation Rules & Safety Invariants

1. **Modes A & B Only:** Strictly accepts `INSTANT_DELIVERY` (Mode A -> `DeliveryJobType.INSTANT_FOOD`) and `LOCAL_STORE_DELIVERY` (Mode B -> `DeliveryJobType.LOCAL_STORE`). Rejects Mode C and Mode D (`400 NON_LOCAL_FULFILMENT_MODE`).
2. **Duplicate Prevention:** Enforces unique `idempotency_key = fg-job-${fulfilmentGroupId}` plus `findJobByFulfilmentGroupId` inside a `Serializable` transaction (`duplicatePrevented: true` on replay).
3. **Zero Unrelated Seller Merging:** Every seller-branch `FulfilmentGroup` generates its own physical `DeliveryJob` preserving `orderGroupId`, `sellerOrderId`, `sellerId`, `branchId`, and `fulfilmentGroupId`.
4. **Ineligible / Cancelled Guard:** Rejects cancelled or rejected seller orders / fulfilment groups (`400 FULFILMENT_GROUP_CANCELLED_OR_INELIGIBLE`).
5. **Payment & Inventory Preservation:** Preserves Phase 4 `codAmountDueMinor`, `deliveryFeeMinor`, and inventory reservation state intact without assuming payment success or altering financial ledgers.
6. **Auditability:** Appends initial `DeliveryStatusHistory` and `AuditLog` (`DELIVERY_JOB_GENERATED`).
