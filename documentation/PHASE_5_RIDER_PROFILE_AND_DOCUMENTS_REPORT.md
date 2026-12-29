# Phase 5 — Rider Profile & Private KYC Documents Report

> **Storage Abstraction:** `OBJECT_STORAGE_ADAPTER` (`MockMinioStorageAdapter`, bucket strictly `dc-private-kyc`)  
> **Database Models:** `RiderProfile` (extended), `RiderDocument` (`rider_documents`)

---

## 1. Profile Management & Field Protection

- `GET /api/dc/v1/rider/profile` returns sanitized rider profile, vehicle info, emergency contact, masked driving licence, service areas, and submitted document metadata (never internal admin notes).
- `PATCH /api/dc/v1/rider/profile` permits updating permitted personal/address/emergency fields while **blocking post-approval self-edits of `vehicleType`, `vehicleRegistration`, and `drivingLicenceNumberMasked`** (`403 VERIFIED_VEHICLE_FIELDS_LOCKED`).
- Required document checklists adapt cleanly by vehicle type (`BICYCLE` requires identity & address proof; motorized vehicles additionally require driving licence and vehicle registration).

---

## 2. Private KYC Document Protection

- `POST /api/dc/v1/rider/documents` routes uploads exclusively via `prepareUpload({ purpose: 'RIDER_KYC', ... })` into **`dc-private-kyc`** with `isPublic = false` (enforced by PostgreSQL CHECK constraint `is_public = false AND storage_bucket = 'dc-private-kyc'`).
- Controlled server-generated object keys prevent path traversal; MIME types restricted to PDF/JPEG/PNG/WEBP (max 5 MB).
- `GET /api/dc/v1/admin/riders/:riderId/documents/:docId/private-access` requires **`OPS_RIDERS_MANAGE` + `@RequireAdminMfa()`**, issues a short-lived signed mock read URL (120s), and writes an `AuditLog` entry (`RIDER_KYC_DOCUMENT_ACCESSED`). Sellers and other riders receive HTTP `403`.
