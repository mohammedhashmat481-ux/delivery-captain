# HIGH-SEVERITY DEFECT RESOLUTION REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29

| Defect ID | Severity | Status | Root Cause | Fix Applied | Verification Evidence |
|---|---|---|---|---|---|
| **HIGH-1** | **HIGH** | **PASS (code) / NOT VERIFIED (live Redis)** | `RedisSecurityService.getRedisClient()` set `lazyConnect: true` + `enableOfflineQueue: false` without ever calling `client.connect()`. | Implemented single-flight `ensureConnected()`, full lifecycle listeners (`connecting`/`connect`/`ready`/`close`/`end`/`error`), bounded timeout/retries, safe `quit()`+`disconnect()`, preserved fail-closed `503`. | `redis-security.spec.ts` (**5/5 PASS**), incl. concurrent single-flight connect & reconnect recovery. |
| **HIGH-2** | **HIGH** | **PASS (code) / NOT VERIFIED (live MinIO)** | All 6 callers (10 call sites) of `OBJECT_STORAGE_ADAPTER` called sync `prepareUpload()` / `generatePrivateReadAccess()`, returning unsigned plain URLs on real MinIO adapter. | Made `createSignedUploadUrl()` / `createSignedPrivateReadUrl()` required async methods on `IObjectStorageAdapter`; migrated all 10 call sites; real adapter throws `503 SYNC_UNSIGNED_URL_FORBIDDEN` on legacy sync calls and wraps signing errors safely. | `minio-s3-adapter.spec.ts` (**4/4 PASS**); scan confirms **0** legacy sync calls in prod modules. |
| **HIGH-3** | **HIGH** | **PASS (code)** | In `checkout.service.ts`, `HUB_CONSOLIDATED_SHIPMENT` fell into the Mode D `else` branch and booked a `CarrierShipment` when `DC_ENABLE_MODE_C_CHECKOUT=true`. | Added explicit `else if (THIRD_PARTY_SHIPPING)` and explicit `else if (HUB_CONSOLIDATED_SHIPMENT)` throwing `400 MODE_C_CHECKOUT_NOT_WIRED` (plus `UNSUPPORTED_FULFILMENT_MODE` fallback). Also fixed Mode D `weightGrams` to sum quantities. | `mode-c-checkout.spec.ts` (**1/1 PASS** — verifies zero `CarrierShipment` booking); `open003-routing.spec.ts` (**3/3 PASS**); `phase4`/`phase7` green. |
