# MINIO VERIFICATION RUNBOOK

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Execution Status:** **PREPARED — NOT EXECUTED**

---

## 1. Current Implementation Reality Check

| Area | Current Status | Evidence |
|---|---|---|
| **Docker & Init Script** | **READY** | `docker-compose.staging.yml` (`minio` + `minio-init`) + `infrastructure/minio/init-buckets.sh` |
| **Bucket Isolation Design** | **READY** | `dc-private-kyc` (`mc anonymous set none`), `dc-public-media` (`mc anonymous set download`) |
| **Least-Privilege IAM User** | **READY** | `dc-app-bucket-policy` scopes app credentials strictly to those two buckets |
| **Security Validation Logic** | **PASS (unit/integration)** | 5 MB cap, MIME allow-list, PDF blocked for images, path traversal `..` & leading `/` blocked |
| **Live S3 / MinIO SDK Wiring (`DEP-002`)** | **MISSING** | Neither `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` nor `minio` is installed in `apps/api/package.json`. `storage.module.ts` currently uses `MockMinioStorageAdapter` (returns mock HMAC URLs, NOT real S3v4 presigned URLs). |

---

## 2. Live MinIO Verification Commands (Post-Approval, Inside Staging Network)

```sh
# 1. Confirm minio-init completed with exit 0
docker compose -p deliverycaptain-staging ps minio minio-init

# 2. Verify buckets & anonymous policies
docker compose -p deliverycaptain-staging exec -T minio-init sh -c '
  mc alias set dcchk http://minio:9000 "$DC_MINIO_ROOT_USER" "$DC_MINIO_ROOT_PASSWORD" &&
  mc ls dcchk &&
  mc anonymous get dcchk/dc-private-kyc &&
  mc anonymous get dcchk/dc-public-media
'
# Expected: dc-private-kyc = none; dc-public-media = download

# 3. Verify unauthorized anonymous access to dc-private-kyc is BLOCKED (must return 403)
docker compose -p deliverycaptain-staging run --rm --entrypoint /bin/sh minio-init -c '
  echo "test" > /tmp/t.txt &&
  mc alias set dcchk http://minio:9000 "$DC_MINIO_ROOT_USER" "$DC_MINIO_ROOT_PASSWORD" &&
  mc cp /tmp/t.txt dcchk/dc-private-kyc/smoke/test.txt &&
  wget -S -O /dev/null http://minio:9000/dc-private-kyc/smoke/test.txt 2>&1 | grep -E "HTTP/|403|AccessDenied"
'

# 4. Verify non-root app user upload/download & zero root/other-bucket access
docker compose -p deliverycaptain-staging run --rm --entrypoint /bin/sh minio-init -c '
  mc alias set dcapp http://minio:9000 "$DC_MINIO_APP_ACCESS_KEY" "$DC_MINIO_APP_SECRET_KEY" &&
  echo "kyc-smoke" > /tmp/k.txt &&
  mc cp /tmp/k.txt dcapp/dc-private-kyc/smoke/app-test.txt &&
  mc cat dcapp/dc-private-kyc/smoke/app-test.txt &&
  mc rm dcapp/dc-private-kyc/smoke/app-test.txt
'

# 5. Clean up test object
docker compose -p deliverycaptain-staging exec -T minio-init sh -c '
  mc alias set dcchk http://minio:9000 "$DC_MINIO_ROOT_USER" "$DC_MINIO_ROOT_PASSWORD" &&
  mc rm dcchk/dc-private-kyc/smoke/test.txt
'
```

---

## 3. Backup, Restoration & SDK Wiring Checklist

- [ ] Install `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` (or `minio`), implement `RealMinioStorageAdapter` behind `OBJECT_STORAGE_ADAPTER`, and keep `MockMinioStorageAdapter` for local unit/integration tests.
- [ ] Verify real presigned PUT upload (≤ 5 MB) and expiring GET signed read URL (120s) for `dc-private-kyc` return `200` before expiry and `403` after expiry.
- [ ] Test backup via `mc mirror dcchk/dc-private-kyc /backup/dc-private-kyc` (encrypted off-host) and restore into an isolated verification bucket (`dc-private-kyc-restore-check`) verifying SHA-256 parity.
- [ ] Confirm MinIO ports `9000`/`9001` are **not** reachable from the public internet.
