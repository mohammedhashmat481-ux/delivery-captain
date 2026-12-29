# Phase 3 — Storage Integration Report (MinIO Abstraction)

> **Module:** `apps/api/src/modules/storage/storage.module.ts`  
> **Object Key Generator:** `apps/api/src/common/crypto.ts` (`generateControlledObjectKey`)  
> **Unit & Mock Adapter Status:** **PASS**  
> **Live MinIO Binary Upload Verification:** **`BLOCKED — LIVE MINIO CONTAINER NOT AVAILABLE`** (Docker is not installed on the Windows development host; real binary upload is NOT claimed verified)

## 1. Purpose-Based Bucket Separation

| Asset Purpose | Target Bucket | Public Access Allowed? | MIME Allowlist | Max File Size |
| :--- | :--- | :---: | :--- | :---: |
| `SELLER_DOCUMENT` / `SELLER_VERIFICATION` / `SELLER_KYC` / `RIDER_KYC` | `dc-private-kyc` | **NEVER (`isPublic = false`)** | `application/pdf`, `image/jpeg`, `image/png`, `image/webp` | 5 MB |
| `PRODUCT_IMAGE` / `BRANCH_IMAGE` / `CATALOG_MEDIA` | `dc-public-media` | **ONLY when `isApprovedPublic = true`** | `image/jpeg`, `image/png`, `image/webp` (PDF rejected) | 5 MB |

## 2. Security Controls Verified by Unit & Integration Tests

- Never trusts user-supplied filenames; generates UUID-based sanitized keys (`<purpose>/<sanitizedOwnerId>/<uuid>.<ext>`).
- Blocks path traversal (`..` / leading `/`), oversized files (`> 5 MB`), unsafe MIME types (`text/html`, PDF on product image), and public URL requests for `dc-private-kyc` or unapproved product images (`403 ASSET_NOT_PUBLIC`).
- Private seller documents are accessed by authorised Operations Admins exclusively via audited short-lived signed read tokens (`GET /api/dc/v1/admin/sellers/:sellerId/documents/:documentId/access`).
- Large binary files are never stored in PostgreSQL; only metadata and controlled object keys are persisted.
