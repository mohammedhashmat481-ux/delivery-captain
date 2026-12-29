# Phase 4 — API Security, RBAC & Tenant Isolation Report

> **Audit Scope:** All Phase 4 endpoints (`/api/dc/v1/checkout/*`, `/api/dc/v1/orders/*`, `/api/dc/v1/seller/orders/*`, `/api/dc/v1/admin/orders/*`) and 15 adversarial security test scenarios.

---

## 1. Role & Permission Model Extensions

- Added `RoleCode.CUSTOMER` with strictly scoped permissions:
  - `PermissionCode.CUSTOMER_CHECKOUT`
  - `PermissionCode.CUSTOMER_ORDERS_READ`
- Extended `SellerAccessService` (`apps/api/src/modules/seller-onboarding/seller-access.service.ts`) with granular `ORDERS_READ` and `ORDERS_WRITE` capabilities:
  - `SELLER_OWNER` / `SELLER_MANAGER`: `ORDERS_READ` + `ORDERS_WRITE` (all seller branches).
  - `BRANCH_MANAGER`: `ORDERS_READ` + `ORDERS_WRITE` **strictly restricted to assigned `allowedBranchIds`**.
  - `INVENTORY_MANAGER` / `READ_ONLY_STAFF`: `ORDERS_READ` only (blocked from accepting/rejecting/cancelling orders).
  - `CATALOGUE_MANAGER`: No order capabilities.

---

## 2. 15-Scenario Adversarial Security Matrix

| # | Attack / Abuse Scenario | Defense Control | Expected Status |
|---|---|---|---|
| 1 | Client tampers with `unitPriceMinor`, `grandTotalMinor`, or `deliveryFeeMinor` | Server-only `BigInt` paise calculation from DB `ProductVariant` | Tampered fields ignored (`200`/`201` with DB price) |
| 2 | Negative, zero, or malformed decimal quantity | Zod schema + `parseDecimalToMilliUnits` strict positive check | `400 Bad Request` |
| 3 | Checkout with `DRAFT` / unapproved / `SUSPENDED` seller | `CheckoutService` checks `isActive && onboardingStatus === APPROVED` | `400 SELLER_NOT_ELIGIBLE_FOR_CHECKOUT` |
| 4 | Checkout with inactive / closed branch | `CheckoutService` & `FulfilmentRoutingService` check `isActive && isOpen` | `400 BRANCH_INACTIVE_OR_CLOSED` |
| 5 | Checkout with `DRAFT` / unapproved product | Checks `product.status === APPROVED && product.isAvailable` | `400 PRODUCT_NOT_AVAILABLE` |
| 6 | Checkout with inactive / unavailable variant | Checks `variant.isActive && variant.isAvailable` | `400 VARIANT_UNAVAILABLE` |
| 7 | Multi-seller cart where 2nd item lacks stock | Pre-validation + atomic `Serializable` tx rollback/compensation | `400 INSUFFICIENT_BRANCH_INVENTORY` (zero partial writes) |
| 8 | Duplicate checkout replay (`idempotencyKey`) | Unique `idempotency_key` lookup inside `Serializable` tx | `201` (`duplicatePrevented: true`, zero double deduction) |
| 9 | Cross-customer `idempotencyKey` reuse / snooping | `existing.customerRefId !== principal.sub` check | `403 IDEMPOTENCY_KEY_OWNERSHIP_MISMATCH` |
| 10 | Customer B tries to view, track, or cancel Customer A's order | Strict `group.customerRefId === principal.sub` check | `403 ORDER_OWNERSHIP_DENIED` |
| 11 | Seller B tries to view or mutate Seller A's order | Repository-level `{ id, sellerId: access.sellerId }` filter | `404 SELLER_ORDER_NOT_FOUND` |
| 12 | Branch Manager (Branch 1) tries to view/accept Branch 2 order | `SellerAccessService` checks `allowedBranchIds` | `403 BRANCH_ACCESS_DENIED` |
| 13 | Read-Only seller staff tries to cancel/accept order | `STAFF_ROLE_CAPABILITIES` denies `ORDERS_WRITE` | `403 SELLER_ROLE_FORBIDDEN` |
| 14 | Customer calls `/admin/orders` or Seller calls mock carrier simulate | `PermissionsGuard` (`OPS_ORDERS_READ` / `OPS_ORDERS_OVERRIDE`) | `403 Forbidden` |
| 15 | Customer order response inspection for internal financial data | `serializeForCustomer` strips `commissionMinor`, `sellerNetExpectedMinor`, internal notes | Zero sensitive fields leaked |
