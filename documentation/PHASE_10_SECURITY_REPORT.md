# PHASE 10 — SECURITY & RBAC VERIFICATION REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-28

---

## 1. Hub Roles, Permissions & MFA Controls

| Role | Assigned Scope | Privileged Action Guards |
|---|---|---|
| `SUPER_ADMIN` | Global across all hubs | Requires `@RequireAdminMfa()` on `POST /hubs`, `PATCH /hubs/:hubId/status`, `POST /hubs/:hubId/staff` |
| `HUB_MANAGER` | Assigned hub(s) only | Enforced via `assertHubAccess(principal, hubId)` |
| `HUB_RECEIVING_STAFF` | Assigned hub(s) only | `HUB_RECEIVE` + hub-scoped check |
| `HUB_SORTING_STAFF` | Assigned hub(s) only | `HUB_SORT` + hub-scoped check |
| `HUB_PACKING_STAFF` | Assigned hub(s) only | `HUB_PACK` + hub-scoped check |
| `HUB_DISPATCH_STAFF` | Assigned hub(s) only | `HUB_DISPATCH` + hub-scoped check |
| `HUB_AUDITOR` | Assigned hub(s) only | `HUB_AUDIT_READ` + hub-scoped check |
| `COMPLIANCE_AUDIT_VIEWER` | Audit logs | Granted `HUB_AUDIT_READ` |

---

## 2. Cross-Hub Isolation Hardening Applied During Phase 10 Verification

During final source review of `hub-operations.service.ts`, a potential scoping gap was identified: non-admin hub staff calling `GET /hubs/dashboard`, `/hubs/consignments`, `/hubs/packages`, `/hubs/exceptions`, or `/hubs/audit-logs` without a `?hubId=` query parameter could bypass `assertHubAccess`.

**Remediation Applied:**
- Updated `assertHubAccess(principal, hubId?: string)` to require an explicit `hubId` for all non-admin callers (`403 HUB_SCOPE_REQUIRED` when omitted) and verify an active `HubStaffAssignment` (`403 CROSS_HUB_ACCESS_DENIED` when assigned to a different hub).
- Enforced `await this.assertHubAccess(principal, hubId)` unconditionally in `getHubDashboard`, `listConsignmentsForHub`, `listPackagesForHub`, `listExceptionsForHub`, and `listCustodyAuditForHub`.
- Added an explicit regression test in `phase10.integration.spec.ts` verifying `GET /api/dc/v1/hubs/consignments` without `hubId` returns `403` for `HUB_MANAGER`.

> **Remaining Low-Risk Note:** `GET /api/dc/v1/hubs` (hub directory listing) returns non-sensitive metadata (`hubCode`, `name`, `city`, `pincode`, `status`, capacity flags) to callers with `HUB_OPERATIONS_READ`. Consider filtering directory responses to assigned hubs for non-admin staff in a future hardening pass if hub locations become commercially sensitive.

---

## 3. Verified Security Controls Matrix

| # | Threat / Attack Vector | Guard / Control | Verified Result |
|---|---|---|---|
| 1 | Hub creation without Admin MFA | `@RequireAdminMfa()` | `403` blocked |
| 2 | Hub 2 Manager reading Hub 1 dashboard | `assertHubAccess` (`CROSS_HUB_ACCESS_DENIED`) | `403` blocked |
| 3 | Non-admin Hub Manager omitting `?hubId=` | `assertHubAccess` (`HUB_SCOPE_REQUIRED`) | `403` blocked |
| 4 | Seller B updating Seller A inbound consignment | `SELLER_TENANT_MISMATCH` | `403` blocked |
| 5 | Seller attempting hub-side inbound status transition | `SELLER_STATUS_TRANSITION_FORBIDDEN` | `403` blocked |
| 6 | Bypassing receiving QC via `/transition` to `RECEIVED` | `USE_RECEIVING_QC_ENDPOINT` | `400` blocked |
| 7 | Duplicate receiving QC submission (different key) | `CONSIGNMENT_ALREADY_RECEIVED` | `409` blocked |
| 8 | Cross-order item consolidation mixing | `CROSS_ORDER_CONSOLIDATION_BLOCKED` | `400` blocked |
| 9 | Dispatching without explicit handover confirmation | `HANDOVER_CONFIRMATION_REQUIRED` | `400` blocked |
| 10 | Duplicate outbound dispatch (different key) | `PACKAGE_ALREADY_DISPATCHED` | `409` blocked |
| 11 | Customer 2 viewing Customer 1 hub tracking (IDOR) | `ORDER_OWNERSHIP_DENIED` | `403` blocked |
| 12 | Customer hub tracking leaking internal staff IDs | Sanitized projection | Zero internal staff IDs in response body |
| 13 | Silent in-memory fallback in production `AppModule` | `PrismaModule` binds `PHASE10_HUB_REPOSITORY` to `PrismaPhase10HubRepository` | Verified in integration test |

---

## 4. Database & External System Isolation

- **Bellary Online:** `d:\qelvora.in\bellaryonline\` verified clean at HEAD `36b0e95` (`status -s` empty).
- **PostgreSQL Schema:** Zero `public.` references across all 10 migrations (`PublicRefs=0`).
- **Financial Separation:** Mode C hub receiving, consolidation, and dispatch **never** trigger seller ownership transfers, ledger postings, or payouts.
- **External Credentials / Real Providers:** Zero real payment gateways, courier credentials, SMS/push services, or VPS/remote database connections used.
