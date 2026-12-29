# PHASE 7 — SELLER SHIPPING PORTAL REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (`@dc/seller-web` Built, Typechecked, Linted & Unit-Tested)

---

## 1. Seller Third-Party Shipping Workspace (`SellerShippingPanel`)

Implemented in `apps/seller-web/src/components/SellerShippingPanel.tsx`, backed by 9 tenant-scoped API methods in `apps/seller-web/src/api/sellerApi.ts` and mounted under the **"Third-Party Shipping"** tab in `apps/seller-web/src/App.tsx`.

### Seller Operational Capabilities (Strictly Tenant-Scoped)
1. **Parcel Preparation:** Create and manage `CourierParcel` records (`weightGrams`, `L × W × H`, package count, declared value in paise, fragile flag, category) with automatic volumetric weight display.
2. **Serviceability & Mock Rate Quotes:** Check pincode serviceability and compare active mock courier rate quotes (clearly badged `MOCK QUOTE — Local Development Only`).
3. **Mode D Shipments & Private Labels:** View seller's own third-party shipments, book eligible orders, inspect full 18-state tracking timelines, and download private shipping labels via short-lived signed URLs (`dc-private-kyc`).
4. **Pickup Scheduling & Cancellation:** Schedule courier pickup slots, view failed pickup reasons, reschedule, or cancel pre-handover pickups.
5. **Exceptions & RTO Visibility:** Read-only monitoring of delivery exceptions, damaged/lost parcel statuses, and return-to-origin progress.
6. **Read-Only Courier COD Status:** Transparent view of expected COD, reported collected amount, verified bank remittance progress, deductions, and outstanding balance — with **zero ability** to approve, verify, dispute, or mutate courier COD remittances or seller settlements.

---

## 2. Seller Security Boundaries

- Every `/api/dc/v1/seller/shipping/*` endpoint derives `sellerId` strictly from the authenticated JWT principal and enforces `SellerTenantGuard` + `SellerAccessService`.
- Sellers **cannot**:
  - View or configure courier provider credentials, webhook secrets, or health checks.
  - Access another seller's parcels, shipments, labels, pickups, exceptions, or courier COD accounts (`HTTP 403`).
  - Trigger webhook replays, resolve Ops-level RTO exceptions, or verify/reverse courier COD remittances (`HTTP 403`).

---

## 3. Verification Summary

- `apps/seller-web` production Vite build (`tsc -b && vite build`): **PASSED** (39 modules, 261.03 kB JS bundle).
- `apps/seller-web` typecheck & ESLint: **PASSED** (0 errors).
- `apps/seller-web/src/seller-web.spec.tsx`: **8/8 tests PASSED** (confirming `SellerShippingPanel` renders parcels, mock quotes, shipments, private label download trigger, pickups, exceptions, and read-only courier COD view without exposing admin/financial mutation controls).
