# STORAGE CALLER MIGRATION REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29

All **6 production callers (10 call sites)** were migrated from synchronous `prepareUpload()` / `generatePrivateReadAccess()` to asynchronous `createSignedUploadUrl()` / `createSignedPrivateReadUrl()`:

| # | File | Line | Old Call | New Async Call | Purpose / Bucket |
| :-: | :--- | ---: | :--- | :--- | :--- |
| 1 | `apps/api/src/modules/catalogue/catalogue.module.ts` | 504 | `prepareUpload` | `await createSignedUploadUrl` | `PRODUCT_IMAGE` (`dc-public-media`) |
| 2 | `apps/api/src/modules/courier-logistics/courier-shipment-pickup.service.ts` | 778 | `prepareUpload` | `await createSignedUploadUrl` | `CARRIER_LABEL` (`dc-private-kyc`) |
| 3 | `apps/api/src/modules/courier-logistics/courier-shipment-pickup.service.ts` | 792 | `generatePrivateReadAccess` | `await createSignedPrivateReadUrl` | `CARRIER_LABEL` (`dc-private-kyc`) |
| 4 | `apps/api/src/modules/finance-operations/cod-operations.service.ts` | 602 | `prepareUpload` | `await createSignedUploadUrl` | `COD_RECEIPT` (`dc-private-kyc`) |
| 5 | `apps/api/src/modules/local-delivery/delivery-execution.service.ts` | 871 | `prepareUpload` | `await createSignedUploadUrl` | `POD_PHOTO` (`dc-private-kyc`) |
| 6 | `apps/api/src/modules/local-delivery/delivery-execution.service.ts` | 1050 | `generatePrivateReadAccess` | `await createSignedPrivateReadUrl` | `POD_PHOTO` (`dc-private-kyc`) |
| 7 | `apps/api/src/modules/local-delivery/rider-management.service.ts` | 503 | `prepareUpload` | `await createSignedUploadUrl` | `RIDER_KYC` (`dc-private-kyc`) |
| 8 | `apps/api/src/modules/local-delivery/rider-management.service.ts` | 735 | `generatePrivateReadAccess` | `await createSignedPrivateReadUrl` | `RIDER_KYC` (`dc-private-kyc`) |
| 9 | `apps/api/src/modules/seller-onboarding/seller-onboarding.module.ts` | 501 | `prepareUpload` | `await createSignedUploadUrl` | `SELLER_DOCUMENT` (`dc-private-kyc`) |
| 10 | `apps/api/src/modules/seller-onboarding/seller-onboarding.module.ts` | 681 | `generatePrivateReadAccess` | `await createSignedPrivateReadUrl` | `SELLER_DOCUMENT` (`dc-private-kyc`) |

- **Legacy Sync Calls Remaining in Production Modules:** **`0`** (verified via repository scan).
- **Real Adapter Guard:** `RealMinioS3StorageAdapter.prepareUpload()` and `.generatePrivateReadAccess()` throw `503 SYNC_UNSIGNED_URL_FORBIDDEN`.
- **Mock Compatibility:** `MockMinioStorageAdapter` implements both async methods cleanly for local/test usage.
