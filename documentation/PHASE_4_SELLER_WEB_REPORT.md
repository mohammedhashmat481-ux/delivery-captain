# Phase 4 — Seller Web Panel Order Management Report

> **Application:** `apps/seller-web` (React 19, Vite 6, Tailwind CSS 4, `@dc/ui-tokens`)  
> **Brand Palette:** Deep Navy `#173B57`, Coral Orange `#FF7043`, White `#FFFFFF`, Soft Grey `#F5F7FA`, Success Green `#249B65` (independent DeliveryCaptain identity).

---

## 1. Implemented Seller Web Extensions

- **API Client (`apps/seller-web/src/api/sellerApi.ts`):**
  - Added `SellerOrderRecord` types and live `/api/dc/v1/seller/orders/*` methods: `listOrders`, `getOrderDetail`, `acceptOrder`, `rejectOrder`, `markOrderPreparing`, `markOrderPacked`, `markOrderReady`, `updatePrepEstimate`, and `cancelOrder`.
- **Orders & Fulfilment Workspace (`apps/seller-web/src/components/OrdersPanel.tsx`):**
  - **KPI Strip:** Live counts of New Orders, In Fulfilment, Delivered, and Rejected/Cancelled orders (zero fabricated metrics).
  - **Filter Tabs:** `All`, `New`, `Preparing / Ready`, `Completed`, and `Cancelled / Rejected`.
  - **Order Detail & Workflow Controls:**
    - Displays line items, server-calculated item subtotal, platform commission, expected net payout, fulfilment mode badge (`Mode A`, `Mode B`, `Mode D`), local delivery job status/COD due, or mock carrier AWB status.
    - Supports `Accept Order` (with prep estimate minutes), `Start Preparing`, `Update Prep Time`, `Mark Packed`, `Ready for Pickup`, `Reject Order` (mandatory reason), and `Cancel Order` (mandatory reason).
- **Navigation Integration (`apps/seller-web/src/App.tsx`):**
  - Added `Orders & Fulfilment` as the top operational section right below `Dashboard`, automatically loaded alongside branches, catalogue, and inventory.
