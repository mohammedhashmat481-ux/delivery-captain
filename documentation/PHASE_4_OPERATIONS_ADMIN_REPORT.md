# Phase 4 — Operations Admin Global Orders & Fulfilment Report

> **Application:** `apps/operations-admin` (React 19, Vite 6, Tailwind CSS 4, `@dc/ui-tokens`)  
> **Isolation:** Completely independent DeliveryCaptain Operations Console; Bellary Online Super Admin remains untouched.

---

## 1. Implemented Operations Admin Extensions

- **API Client (`apps/operations-admin/src/api/opsApi.ts`):**
  - Added `AdminOrderGroupItem`, `AdminOrderCodObligation`, `listOrders` (`GET /api/dc/v1/admin/orders`), and `simulateCarrierEvent` (`POST /api/dc/v1/admin/orders/:orderGroupId/carrier-shipments/:shipmentId/simulate-event`).
- **Global Orders Monitor (`apps/operations-admin/src/components/AdminOrdersPanel.tsx`):**
  - Search and filter controls by Order Group Code / City / PIN, `OrderGroupStatus`, and `PaymentMethodType`.
  - Parent `CustomerOrderGroup` inspector displaying:
    - All child `SellerOrder` splits by seller, branch, category, and fulfilment mode.
    - Local `DeliveryJob` cards explicitly showing `Unassigned (Phase 5)` until Phase 5 Rider Dispatch is implemented.
    - Mock `CarrierShipment` cards showing AWB number, mock carrier badge, and local dev `Mock PICKED_UP` / `Mock IN_TRANSIT` / `Mock DELIVERED` simulation controls (explicitly noting that delivery does not auto-reconcile courier COD).
    - Independent Per-Delivery COD Obligations panel separating `LOCAL_RIDER_COD` (`COD_AMOUNT_DUE`) from `COURIER_COD` (`COURIER_COD_EXPECTED` / `COURIER_COD_REPORTED_COLLECTED`).
- **RBAC-Gated Navigation (`apps/operations-admin/src/App.tsx`):**
  - Added `Orders & Fulfilment` tab gated strictly by `PermissionCode.OPS_ORDERS_READ`.
