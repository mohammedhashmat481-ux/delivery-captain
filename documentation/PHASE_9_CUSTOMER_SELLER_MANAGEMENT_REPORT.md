# PHASE 9 — CUSTOMER & SELLER MANAGEMENT REPORT

**Project:** DeliveryCaptain  
**Status:** Verified Locally (Reuses Phase 3 Seller Management + New Phase 9 Customer Governance)

---

## 1. Customer Management (NEW in Phase 9)

Implemented in `AdminPlatformGovernanceService` (`apps/api/src/modules/admin-platform/admin-platform-governance.service.ts`) and `AdminCustomersPanel` (`apps/operations-admin/src/components/AdminGovernanceWorkspaces.tsx`).

### Endpoints (`/api/dc/v1/admin/platform/customers`)
| Endpoint | Permission | MFA | Purpose |
|---|---|---|---|
| `GET /customers?search=&status=` | `ADMIN_USERS_READ` | No | Paginated customer directory (strictly excludes `passwordHash`, tokens, OTPs) |
| `GET /customers/:customerUserId` | `ADMIN_USERS_READ` | No | Customer profile, order/payment/cancellation summary, linked support cases; saved addresses returned **only** when caller holds `ADMIN_USERS_WRITE` or `SUPPORT_TICKETS_READ` |
| `POST /customers/:customerUserId/status` | `ADMIN_USERS_WRITE` | **Yes** (`@RequireAdminMfa()`) | Suspend, deactivate, or reactivate account with mandatory audit reason (`5+` chars) and `AuditLog` record (`ADMIN_CUSTOMER_STATUS_UPDATED`) |

---

## 2. Seller, Branch, Category & Product Oversight (Reused from Phase 3)

Existing Phase 3 components remain intact inside the expanded Operations Admin sidebar without duplication:
- **Sellers & Branches (`AdminSellersPanel`):** Application review, approve/reject/request-info/suspend/reactivate, private KYC document boundaries, branch & staff status.
- **Global Categories (`AdminCategoriesPanel`):** Category/vertical hierarchy management.
- **Product Oversight (`AdminProductsReviewPanel`):** Product review, approval, rejection, and suspension respecting seller ownership and audit trails.

---

## 3. Support & Dispute Case Management (NEW in Phase 9)

Added `SupportCase` & `SupportCaseNote` models via Migration 9 (`deliverycaptain.support_cases`, `deliverycaptain.support_case_notes`) and Repository #24 (`PrismaPhase9AdminPlatformRepository`).

- Categories: `CUSTOMER_COMPLAINT`, `ORDER_ISSUE`, `DELIVERY_COMPLAINT`, `SELLER_COMPLAINT`, `RIDER_COMPLAINT`, `COURIER_SHIPMENT_ISSUE`, `COD_DISPUTE`, `REFUND_DISPUTE`.
- Statuses: `OPEN`, `IN_PROGRESS`, `ESCALATED`, `RESOLVED`, `CLOSED`.
- Endpoints: `GET /support-cases`, `POST /support-cases`, `GET /support-cases/:caseId`, `PATCH /support-cases/:caseId`, `POST /support-cases/:caseId/notes` (gated by `SUPPORT_TICKETS_READ` / `SUPPORT_TICKETS_RESOLVE`).
- Note: Dedicated external live communication channels (live chat/email/SMS ticketing) are not fabricated.

---

## 4. Verification Summary

- Verified in `phase9.integration.spec.ts` (Tests 2 & 3):
  - Customer directory omits `passwordHash`.
  - `COMPLIANCE_AUDIT_VIEWER` receives `addressesAuthorized: false` and `403` on account suspension.
  - `SUPER_ADMIN` without MFA blocked (`403`); with MFA suspends & reactivates cleanly with audit trail.
  - Support Admin opens case, adds internal note, resolves case; `DISPATCH_ADMIN` blocked (`403`).
