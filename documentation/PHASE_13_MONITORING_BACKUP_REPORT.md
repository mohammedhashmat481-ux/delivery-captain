# PHASE 13 — MONITORING & BACKUP REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Configuration Status:** **PREPARED** | **Live Monitoring & Backup Drills:** **BLOCKED / NOT VERIFIED** (no production host yet)

---

## 1. Monitoring Architecture & Artifacts Prepared

| Component | Probe / Metric Source | Artifact / Endpoint |
|---|---|---|
| **API Uptime & Liveness** | HTTP `200 ALIVE` (`appEnv`, adapter modes, uptime) | `GET /api/dc/v1/health/live`, `infrastructure/monitoring/health-check.sh` |
| **API Startup State** | HTTP `200 STARTED` (`cookieSecure`, `trustProxy`, CORS count, buckets) | `GET /api/dc/v1/health/startup` |
| **PostgreSQL / Redis-Live / Redis-Queue / MinIO Readiness** | HTTP `200 READY` / `503 DEGRADED` with TCP fast-fail & queue counts | `GET /api/dc/v1/health/ready` *(restricted to loopback/monitoring subnet in Nginx)* |
| **Queue / Dead-Letter Monitoring** | `pending`, `processing`, `completed`, `failed`, `deadLettered` | Included in `/health/ready` payload + Prometheus alert `DeliveryCaptainQueueDeadLetterDetected` |
| **Error Rate / Latency** | Fastify HTTP 5xx ratio | `DeliveryCaptainHighErrorRate` (`> 2%` over 5m) |
| **DB Connection Pool** | `pg_stat_activity` count vs pool cap (`20`) | `DeliveryCaptainPostgresConnectionsHigh` (`> 16`) |
| **CPU, Memory & Disk** | Node exporter host metrics | `infrastructure/monitoring/prometheus-rules.yml.example` (`> 85%` thresholds) |
| **Centralized Structured Logs** | JSON Pino logs (`DC_LOG_LEVEL`), Docker `json-file` (`20m × 5`) | `apps/api/src/common/logger.ts` with expanded PII/secret redaction |

---

## 2. Sensitive Data Exclusion in Logs

Verified `REDACT_PATHS` in `apps/api/src/common/logger.ts` censor:
- Headers: `authorization`, `cookie`, `x-dc-signature`, `set-cookie`
- Credentials & tokens: `password`, `passwordHash`, `accessToken`, `refreshToken`, `refreshTokenHash`, `jwt`, `totpSecret`, `totpSecretEnc`, `totpCode`, `otp`, `apiKey`, `secret`, `webhookSecret`, `hmacSignature`
- PII & financial: `phone`, `phoneE164`, `email`, `bankAccount`, `ifsc`, `upiId`, `pan`, `panNumber`, `aadhaar`, `aadhaarNumber`, `addressLine1`

---

## 3. Backup & Restore Verification Strategy

- **Daily DB Backup:** `infrastructure/postgres/backup-production.sh` (cron/systemd timer on production host):
  - Targets `deliverycaptain_prod` (`schema=deliverycaptain`) strictly; refuses `bellaryonline`, `dev`, and `staging`.
  - Runs `pg_dump --format=custom --compress=9 --no-owner --no-privileges`.
  - Verifies archive readability with `pg_restore --list`.
  - Generates SHA-256 checksum (`.sha256`), enforces `chmod 600`, retains 30 days locally.
  - **Mandatory off-host copy:** Sync encrypted `.dump` + `.sha256` to separate encrypted object storage bucket.
- **MinIO Backups:** Enable scheduled mirroring of `dc-private-kyc` and `dc-public-media` to encrypted off-host storage (never expose KYC bucket publicly).
- **Restore Verification Drill (mandatory post-deployment & monthly):**
  1. Download archive + `.sha256` to an **isolated** test PostgreSQL instance (never overwrite production).
  2. Verify `sha256sum -c <file>.dump.sha256`.
  3. Restore with `pg_restore --schema=deliverycaptain --no-owner --no-privileges --dbname=dc_restore_verify <file>.dump`.
  4. Confirm table count (`83`), migration count (`10`), and zero errors.
  5. Drop the temporary verification database cleanly after sign-off.
