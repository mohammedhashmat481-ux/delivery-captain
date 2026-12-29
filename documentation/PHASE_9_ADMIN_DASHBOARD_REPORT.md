# PHASE 9 — ADMIN DASHBOARD REPORT

**Project:** DeliveryCaptain  
**Application:** `apps/operations-admin` (`@dc/operations-admin`)  
**API Endpoint:** `GET /api/dc/v1/admin/platform/dashboard`  
**Status:** Verified Locally (Real Backend Aggregation; Zero Hardcoded or Fake Metrics)

---

## 1. Central Super Admin Dashboard Architecture

Implemented in:
- Backend service: `apps/api/src/modules/admin-platform/admin-platform-dashboard-reports.service.ts` (`AdminPlatformDashboardReportsService.getDashboardOverview`)
- Controller route: `apps/api/src/modules/admin-platform/admin-platform.controller.ts` (`GET /api/dc/v1/admin/platform/dashboard`, gated by `PermissionCode.OPS_ORDERS_READ`)
- Frontend panel: `apps/operations-admin/src/components/AdminSuperDashboardAndReports.tsx` (`AdminSuperDashboardPanel`)
- Navigation shell: `apps/operations-admin/src/App.tsx` (15-tab permission-aware sidebar using safe `activeTab` fallback so admins always land on their first permitted tab)

---

## 2. Live Metric Groups Displayed

All metrics are calculated dynamically from DeliveryCaptain's existing backend repositories with optional `from` / `to` date filters:

1. **Platform Overview:**
   - `totalCustomers`, `activeCustomers`
   - `totalSellers`, `activeSellers`, `pendingSellerApprovals`
   - `totalBranches`, `totalProducts`
   - `activeRiders`, `availableRiders`
   - `totalOrders`, `ordersAwaitingProcessing` (`CONFIRMED`, `CREATED`, `PAYMENT_PENDING`), `ordersBeingFulfilled`, `completedOrders`, `cancelledOrders`
2. **Delivery & Courier Overview:**
   - `activeLocalDeliveries`, `ridersOnDelivery`, `unassignedDeliveryJobs`, `failedDeliveryAttempts`
   - `activeCourierShipments`, `courierExceptions`, `rtoShipments`
3. **Financial Oversight Overview (Role-Gated):**
   - Returned **only** when the caller holds `PermissionCode.FINANCE_LEDGER_READ` or `PermissionCode.OPS_COD_VERIFY` (returns `null` for non-finance roles such as `DISPATCH_ADMIN`).
   - All monetary values formatted from `BIGINT` paise (`*Minor` strings): `codAwaitingHandoverMinor`, `codAwaitingVerificationMinor`, `verifiedCodMinor`, `sellerPayableBalanceMinor`, `eligibleSellerPayableMinor`, `settlementsPendingCount`, `settlementsPendingMinor`, `refundsPendingCount`, `refundsPendingMinor`, `reconciliationExceptionsCount`.

---

## 3. UI/UX & Verification

- Preserves DeliveryCaptain's light brand palette (`#173B57` Deep Navy, `#FF7043` Coral Orange, `#FFFFFF` White, `#F5F7FA` Soft Grey, `#249B65` Success Green).
- Verified in `apps/api/src/modules/phase9.integration.spec.ts` (Test 1) and `apps/operations-admin/src/operations-admin.spec.tsx` (Test 8).
- Production Vite bundle: `dist/assets/index-BFs9JrPB.js` (306.29 kB, 41 modules).
