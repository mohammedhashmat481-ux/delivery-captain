# MINIO / S3 ADAPTER REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Issue Addressed:** `DEP-002` (including full 6-caller / 10-site async migration)  
**Code Status:** **PASS (Local Automated Verification)**  
**Live MinIO Verification:** **NOT VERIFIED** (no MinIO container running locally; never connected to production storage)

---

## 1. Implementation Summary

- **Packages:** `@aws-sdk/client-s3@^3.1198.0`, `@aws-sdk/s3-request-presigner@^3.1198.0`.
- **Module:** `apps/api/src/modules/storage/storage.module.ts`.
  - `IObjectStorageAdapter` now requires async `createSignedUploadUrl()` and `createSignedPrivateReadUrl()` on **both** `MockMinioStorageAdapter` and `RealMinioS3StorageAdapter`.
  - `RealMinioS3StorageAdapter.prepareUpload()` and `.generatePrivateReadAccess()` now throw **`503 SYNC_UNSIGNED_URL_FORBIDDEN`** — the real adapter can **never** silently emit an unsigned URL.
  - Presigner failures are wrapped cleanly as **`503 STORAGE_SIGNING_FAILED`** (no SDK stack/credential leak).
  - Enforces `forcePathStyle: true`, bucket allow-list, 5 MB cap, MIME allow-list (blocking PDF on images), path traversal guards (`..`, leading `/`), and credential presence check.
- **All 6 Callers (10 Call Sites) Migrated:** Zero remaining legacy synchronous `.prepareUpload(` or `.generatePrivateReadAccess(` calls in production modules. See `STORAGE_CALLER_MIGRATION_REPORT.md`.
- **Production Config Guard:** `apps/api/src/config/env.ts` refuses `DC_STORAGE_DRIVER=mock` when `DC_APP_ENV=production`.

## 2. Verification Results

- `apps/api/src/modules/storage/minio-s3-adapter.spec.ts`: **4 / 4 PASS** (unsigned refusal, mock async parity, upload/download/delete/signed URLs, signing failure & missing credential guard, bucket/MIME/size/traversal rejections).
- Repository-wide scan: **0** remaining legacy sync storage calls outside `storage.module.ts` and tests.
- Staging/live MinIO S3 verification remains **`NOT VERIFIED`**.
