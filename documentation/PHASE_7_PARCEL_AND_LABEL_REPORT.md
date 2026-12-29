# PHASE 7 — PARCEL AND LABEL REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Mock Private Object Storage; Live MinIO Not Running on Windows)

---

## 1. Parcel Preparation (`CourierParcel`)

Before or alongside courier booking, sellers (or Ops Admin) record exact parcel dimensions and package metadata in `deliverycaptain.courier_parcels`:

- **Fields:** `sellerOrderId`, `sellerId`, `branchId`, `carrierShipmentId`, `parcelCode`, `weightGrams`, `lengthCm`, `widthCm`, `heightCm`, `volumetricWeightGrams` (auto-calculated as `ceil((L * W * H) / 5)` grams), `packageCount`, `declaredValueMinor` (`BIGINT` paise), `itemDescription`, `shipmentCategory`, `isFragile`, `packingStatus` (`DRAFT` -> `READY_TO_BOOK` -> `LABELLED`), optimistic lock `version`.
- **Validation:** Strict Zod schema (`courierParcelUpsertSchema`) enforcing positive weight/dimensions, non-negative `declaredValueMinor`, and non-empty item description.
- **Tenant Isolation:** `POST /api/dc/v1/seller/shipping/parcels` and `GET /api/dc/v1/seller/shipping/parcels` strictly enforce seller ownership via `SellerAccessService`. Seller B attempting to create or modify a parcel for Seller A's order receives `HTTP 403 Forbidden`.

---

## 2. Private Shipping Label Architecture (`CARRIER_LABEL`)

Shipping labels contain sensitive customer names, phone numbers, and delivery addresses. Therefore, labels **must never** be placed in public product image buckets.

### Controlled Private Storage Routing
- `apps/api/src/common/crypto.ts` extends `ControlledObjectPurpose` with `'CARRIER_LABEL'`.
- `resolveControlledBucket('CARRIER_LABEL')` routes strictly to the private bucket **`dc-private-kyc`** (never the public product media bucket).
- Object keys follow strict tenant-scoped paths: `carrier-labels/<sellerId>/<shipmentId>/<awbNumber>.pdf`.

### Label Generation & Signed Download Endpoints
- `GET /api/dc/v1/seller/shipping/shipments/:shipmentId/label` (Seller, owner-verified)
- `GET /api/dc/v1/admin/couriers/shipments/:shipmentId/label` (Operations Admin, `OPS_ORDERS_READ`)

Behavior:
1. If a label has not yet been generated for the shipment, calls `adapter.getLabel(...)`, uploads the mock PDF bytes via `StorageAdapter` into `dc-private-kyc`, persists `labelBucket`, `labelObjectKey`, `labelFormat`, and `labelGeneratedAt` on `CarrierShipment`, and updates the linked `CourierParcel` to `LABELLED`.
2. Returns a **short-lived signed download URL** (`expiresInSeconds`, strictly scoped to private storage) plus `isMockLabel: true` — never exposing raw bucket credentials or public URLs.
3. Cross-seller label download attempts (Seller B requesting Seller A's shipment label) are strictly blocked with **`HTTP 403 Forbidden`**.

---

## 3. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Test 2):
  - Seller A creates parcel (`201`) with automatic volumetric weight calculation.
  - Seller B attempting to create parcel on Seller A's order blocked (`403`).
  - Seller A generates/downloads shipping label -> bucket confirmed `dc-private-kyc`, signed URL returned, `isMockLabel: true`.
  - Seller B attempting to fetch Seller A's label blocked (`403`).
- **NOT VERIFIED / BLOCKED:** Live MinIO bucket upload/presigned download (Docker/MinIO unavailable on Windows host).
