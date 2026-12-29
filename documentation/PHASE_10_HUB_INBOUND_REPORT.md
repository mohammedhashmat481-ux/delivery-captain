# PHASE 10 — HUB INBOUND CONSIGNMENTS REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-28  
**Controller Endpoints:** `POST /api/dc/v1/hubs/consignments`, `GET /api/dc/v1/hubs/consignments`, `POST /api/dc/v1/hubs/consignments/:consignmentId/transition`, `GET /api/dc/v1/seller/hub-consignments`, `POST /api/dc/v1/seller/hub-consignments/:consignmentId/ready`

---

## 1. Consignment Creation Rules

- Each inbound consignment maps one-to-one with a `sellerOrderId` inside a `CustomerOrderGroup` (`CONSIGNMENT_ALREADY_EXISTS` conflict if duplicated).
- Generated consignment codes follow `HUB-IN-<6 hex chars>`.
- Eligibility is checked before creation via `HubOperationsService.checkEligibility(...)`.
- Initial status is `CREATED`; initial custody state is `SELLER_OWNED_AT_SELLER` (ownership remains strictly with the seller).
- Every creation records a `HubCustodyAuditLog` entry inside the same transaction.

> **Known Implementation Assumption:** In `createInboundConsignment`, the eligibility check currently uses `hub.servicePincodes[0] ?? '000000'` as the `dropPincode` placeholder when the admin creates an inbound consignment directly. Before production rollout, pass the actual `CustomerOrderGroup` delivery address pincode into this check so out-of-area admin overrides are validated explicitly.

---

## 2. Inbound State Machine

Allowed state transitions enforced by `ALLOWED_INBOUND_TRANSITIONS`:

| Current Status | Allowed Next Statuses |
|---|---|
| `CREATED` | `AWAITING_SELLER_PREPARATION`, `READY_FOR_PICKUP`, `EXCEPTION` |
| `AWAITING_SELLER_PREPARATION` | `READY_FOR_PICKUP`, `EXCEPTION` |
| `READY_FOR_PICKUP` | `PICKUP_ASSIGNED`, `PICKED_UP`, `EXCEPTION` |
| `PICKUP_ASSIGNED` | `PICKED_UP`, `EXCEPTION` |
| `PICKED_UP` | `IN_TRANSIT_TO_HUB`, `ARRIVED_AT_HUB`, `EXCEPTION` |
| `IN_TRANSIT_TO_HUB` | `ARRIVED_AT_HUB`, `EXCEPTION` |
| `ARRIVED_AT_HUB` | `RECEIVING_IN_PROGRESS`, `EXCEPTION` |
| `RECEIVING_IN_PROGRESS` | `RECEIVED`, `PARTIALLY_RECEIVED`, `REJECTED`, `EXCEPTION` |
| `RECEIVED` | Terminal (none) |
| `PARTIALLY_RECEIVED` | `EXCEPTION` |
| `REJECTED` | `EXCEPTION` |
| `EXCEPTION` | `READY_FOR_PICKUP`, `ARRIVED_AT_HUB`, `REJECTED` |

- Transitioning to `PICKED_UP` or `IN_TRANSIT_TO_HUB` updates custody state to `IN_TRANSIT_TO_HUB`.
- Transitioning to `ARRIVED_AT_HUB` stamps `arrivedAt`.
- Direct transitions to `RECEIVED` or `PARTIALLY_RECEIVED` via the transition endpoint are **strictly blocked** (`400 USE_RECEIVING_QC_ENDPOINT`).

---

## 3. Seller Tenant Isolation

- Sellers access only their own consignments via `GET /api/dc/v1/seller/hub-consignments`.
- On `POST /api/dc/v1/seller/hub-consignments/:consignmentId/ready`:
  - Cross-seller access returns `403 SELLER_TENANT_MISMATCH`.
  - Sellers may only set `AWAITING_SELLER_PREPARATION` or `READY_FOR_PICKUP` (`403 SELLER_STATUS_TRANSITION_FORBIDDEN` for any hub-side transition).
- Hub staff transitions require `HUB_RECEIVE` and active assignment to the consignment's hub.

---

## 4. Verification Status

- Covered by `apps/api/src/modules/phase10.integration.spec.ts` (cross-seller `403` check, seller ready transition, arrival progression, direct-received `400` block).
- Live pickup dispatch hardware, barcode scanning, and live PostgreSQL persistence remain **BLOCKED / NOT VERIFIED**.
