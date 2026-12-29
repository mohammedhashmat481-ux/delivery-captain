# Phase 4 — Seller Order Fulfilment Workflow Report

> **Service:** `OrderFulfilmentService` (`apps/api/src/modules/checkout-fulfilment/order-fulfilment.service.ts`)  
> **Controller:** `SellerOrderFulfilmentController` (`/api/dc/v1/seller/orders/*`)

---

## 1. Seller Order State Machine

Implemented centrally in `SELLER_ORDER_TRANSITIONS`:

| Current State | Allowed Next States |
|---|---|
| `PENDING_ACCEPTANCE` | `ACCEPTED`, `REJECTED`, `CANCELLED` |
| `ACCEPTED` | `PREPARING`, `PACKED`, `READY_FOR_PICKUP`, `CANCELLED` |
| `PREPARING` | `PACKED`, `READY_FOR_PICKUP`, `CANCELLED` |
| `PACKED` | `READY_FOR_PICKUP`, `DISPATCHED`, `CANCELLED` |
| `READY_FOR_PICKUP` | `DISPATCHED`, `CANCELLED` |
| `DISPATCHED` | `DELIVERED`, `RETURNED` |
| `DELIVERED` | `RETURNED` (never reverts to `PREPARING`/`ACCEPTED`) |
| `REJECTED`, `CANCELLED`, `RETURNED` | Terminal — zero outgoing transitions allowed |

Invalid transitions (e.g., `REJECTED -> READY_FOR_PICKUP`) fail deterministically with HTTP `409 INVALID_SELLER_ORDER_TRANSITION`. Retrying an identical state (e.g., calling `accept` on an already-`ACCEPTED` order) returns `{ idempotentReplay: true }` safely without double-mutating stock or audit history.

---

## 2. Implemented Seller API Endpoints

- `GET /api/dc/v1/seller/orders` — Server-scoped paginated order list (filters: `status`, `branchId`, `fulfilmentMode`; Branch Managers automatically restricted to `allowedBranchIds`).
- `GET /api/dc/v1/seller/orders/:sellerOrderId` — Order detail including line items, server-calculated net payout, local delivery job or mock carrier shipment info. Never exposes sibling sellers' orders.
- `POST /api/dc/v1/seller/orders/:sellerOrderId/accept` — Confirms inventory reservations, sets `acceptedAt` & optional `prepEstimateMinutes`, updates `FulfilmentGroup` -> `CONFIRMED`, rolls up parent order status.
- `POST /api/dc/v1/seller/orders/:sellerOrderId/reject` — Requires `reason` (min 3 chars), releases inventory reservations, cancels local job / mock carrier shipment & COD obligation for this seller order only, creates `RefundRecord` (`REQUESTED`) if online-paid.
- `POST /api/dc/v1/seller/orders/:sellerOrderId/preparing` — Sets `preparingAt` and optional `prepEstimateMinutes` (locks Mode A customer self-cancellation).
- `POST /api/dc/v1/seller/orders/:sellerOrderId/packed` — Sets `packedAt` and appends tracking event.
- `POST /api/dc/v1/seller/orders/:sellerOrderId/ready` — Sets `readyAt`, transitions `FulfilmentGroup` -> `READY_FOR_DISPATCH`, updates Mode D mock shipment to `LABEL_GENERATED`, enqueues `SELLER_ORDER_READY_FOR_PICKUP` outbox event for Phase 5 Rider Dispatch.
- `PATCH /api/dc/v1/seller/orders/:sellerOrderId/prep-estimate` — Updates prep time while `ACCEPTED` or `PREPARING`.
- `POST /api/dc/v1/seller/orders/:sellerOrderId/cancel` — Seller-initiated pre-dispatch cancellation with mandatory reason, reservation restoration, and refund-pending handling.
