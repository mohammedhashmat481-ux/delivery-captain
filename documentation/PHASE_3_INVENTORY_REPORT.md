# Phase 3 — Inventory Foundation Report

> **Module:** `apps/api/src/modules/inventory/inventory.module.ts`  
> **Repository:** `INVENTORY_REPOSITORY` (`PrismaInventoryRepository`)  
> **Models:** `BranchInventory`, `InventoryMovement`  
> **Status:** **PASS**

## 1. Exact Fractional Quantity Representation (Zero Float Drift)

- Database columns (`available_quantity`, `reserved_quantity`, `low_stock_threshold`, `quantity_delta`, `quantity_before`, `quantity_after`) use PostgreSQL `DECIMAL(14, 3)` supporting whole counts (`PIECE`, `PACKET`, `SET`) and fractional units (`KILOGRAM`, `GRAM`, `LITRE`, `MILLILITRE` — e.g., `1.5` kg, `0.75` L).
- Application arithmetic converts validated decimal strings to exact `BigInt` milli-units (`parseDecimalToMilliUnits` / `formatMilliUnitsToDecimal`, scale 1000) so `1.5 - 0.75 === 0.75` and `0.1 + 0.2 === 0.3` with zero floating-point error.

## 2. Concurrency, Negative-Stock Protection & Audit Trail

- **Optimistic Concurrency:** `BranchInventory.version` increments atomically via `updateMany({ where: { id, sellerId, version: expectedVersion }, data: { ..., version: { increment: 1 } } })`. Stale concurrent updates fail cleanly with HTTP `409 INVENTORY_CONCURRENCY_CONFLICT`.
- **Negative-Stock Guard:** Disallowed by default (`allowNegativeStock = false`, enforced in both service logic and PostgreSQL `CHECK (available_quantity >= 0 OR allow_negative_stock = true)`), returning `400 NEGATIVE_INVENTORY_FORBIDDEN`.
- **Stock State Classification:** Computes `OUT_OF_STOCK` (`<= 0`), `LOW_STOCK` (`<= lowStockThreshold`), and `IN_STOCK` deterministically.
- **Checkout Reservation Foundation:** `reservedQuantity` column and `RESERVATION_HOLD` / `RESERVATION_RELEASE` movement types are ready for Phase 4 unified checkout without implementing checkout reservation flows prematurely.
- **Auditability & Idempotency:** Every adjustment atomically commits `BranchInventory` + immutable `InventoryMovement` (with unique `idempotencyKey`) + `AuditLog` inside a `Serializable` transaction.
- **Endpoints:** `GET /api/dc/v1/seller/inventory`, `GET /api/dc/v1/seller/inventory/:variantId`, `POST /api/dc/v1/seller/inventory/adjustments`, `GET /api/dc/v1/seller/inventory/movements`.
