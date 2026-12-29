# PHASE 9 — REPORTING & ANALYTICS REPORT

**Project:** DeliveryCaptain  
**API Prefix:** `/api/dc/v1/admin/platform/reports/`  
**Status:** Verified Locally (Real Repository Aggregations + RBAC-Guarded CSV Exports)

---

## 1. Report Endpoints Implemented

Implemented in `AdminPlatformDashboardReportsService` (`apps/api/src/modules/admin-platform/admin-platform-dashboard-reports.service.ts`) and rendered via `AdminReportsAnalyticsWorkspace` (`apps/operations-admin/src/components/AdminSuperDashboardAndReports.tsx`):

| Endpoint | Permission | Real Data Returned |
|---|---|---|
| `GET /reports/business?from=&to=&sellerId=` | `OPS_ORDERS_READ` | Total/completed/cancelled orders, `ordersByDate`, `ordersBySeller`, `ordersByCategory`, `ordersByFulfilmentMode` (gross values in `BIGINT` paise) |
| `GET /reports/delivery?from=&to=` | `OPS_ORDERS_READ` | Local delivery total/delivered/failed, calculated success rate (`null` when 0 completed/failed), `failedDeliveryReasons`, `riderPerformance`, and third-party courier delivered & RTO counts |
| `GET /reports/financial?from=&to=` | `FINANCE_LEDGER_READ` | Local COD reconciliation summary (`expected`, `collected`, `submitted`, `verified`, `shortage`, `eligiblePayables`, `settledPayables`, `refundsCompleted`), record counts, and courier COD expected/remitted/outstanding totals |
| `GET /reports/export.csv?type=business\|delivery\|financial` | `OPS_ORDERS_READ` (`financial` also requires `FINANCE_LEDGER_READ`) | Streams RFC-4180 escaped `text/csv; charset=utf-8` capped at `1,000` rows, excluding secrets and sensitive personal data, logging `ADMIN_REPORT_CSV_EXPORTED` to `AuditLog` |

---

## 2. Integrity Guarantees

- Zero fabricated charts, zero mock revenue figures, zero placeholder orders.
- All monetary aggregates use `BigInt` paise addition serialized as decimal strings.
- Date-range filters (`from` / `to`) apply cleanly server-side.
- CSV export uses Fastify raw reply (`@Res() reply: FastifyReply`) so `text/csv` streams cleanly without JSON envelope corruption.
- Verified in `phase9.integration.spec.ts` (Test 4) and `operations-admin.spec.tsx` (Test 8).
