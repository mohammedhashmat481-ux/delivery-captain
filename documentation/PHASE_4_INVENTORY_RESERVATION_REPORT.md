# Phase 4 — Transaction-Safe Inventory Reservation Report

> **Service:** `InventoryReservationService` (`apps/api/src/modules/checkout-fulfilment/inventory-reservation.service.ts`)  
> **Repository:** `PrismaInventoryReservationRepository` (`inventory_reservations` table)

---

## 1. Reservation Lifecycle State Machine

```mermaid
stateDiagram-v2
  [*] --> RESERVED : Checkout hold (available -= qty, reserved += qty)
  RESERVED --> CONFIRMED : Seller accepts order (reserved -= qty; zero double-deduct)
  RESERVED --> RELEASED : Seller rejects / tx abort (available += qty, reserved -= qty)
  RESERVED --> CANCELLED : Customer/Seller cancels (available += qty, reserved -= qty)
  RESERVED --> EXPIRED : TTL sweeper expires hold (available += qty, reserved -= qty)
  CONFIRMED --> CANCELLED : Pre-dispatch cancellation (available += qty via RETURN_RESTOCK)
```

---

## 2. Precision, Concurrency & Safety Invariants

| Requirement | Implementation |
|---|---|
| **Fractional Quantity Precision** | All calculations use `BigInt` milli-units (`parseDecimalToMilliUnits` / `formatMilliUnitsToDecimal`) backed by PostgreSQL `DECIMAL(14,3)` — zero IEEE-754 floating-point drift. |
| **No Negative Stock** | Rejects checkout when `availableMilli < requestedMilli` (`400 INSUFFICIENT_BRANCH_INVENTORY`) plus PostgreSQL `CHECK` constraints (`available_quantity >= 0`, `reserved_quantity >= 0`, `quantity > 0`). |
| **Optimistic Concurrency Control** | Every stock hold, confirmation, release, and expiration calls `IInventoryRepository.updateInventoryOptimistic({ expectedVersion })`. Concurrent last-unit races fail cleanly with `409 INVENTORY_RESERVATION_CONFLICT` / `400 INSUFFICIENT_BRANCH_INVENTORY` and zero oversell. |
| **No Double Deduction** | Checkout moves quantity from `availableQuantity` -> `reservedQuantity`. Seller acceptance (`confirmForSellerOrderInTx`) decrements ONLY `reservedQuantity` so `availableQuantity` is never deducted twice. |
| **No Double Restoration** | `releaseForSellerOrderInTx` and `expireStaleReservations` skip reservations already in `RELEASED`, `CANCELLED`, or `EXPIRED`. |
| **Auditability** | Every hold emits an immutable `InventoryMovement` (`RESERVATION_HOLD`), and every release/restock emits `RESERVATION_RELEASE` or `RETURN_RESTOCK` with unique idempotency keys. |
| **Automatic Expiration Sweeper** | `expireStaleReservations(now)` sweeps `PENDING`/`RESERVED` rows where `expiresAt <= now` transaction-safely. |
