# Phase 1B — Local Development Infrastructure Report

> **Phase:** Phase 1B — DeliveryCaptain Isolated Local Foundation  
> **Scope:** Isolated local-only Docker Compose stack (`docker-compose.yml` + `infrastructure/`)  
> **Live Container Execution Status:** **`BLOCKED` (Docker Desktop / Docker Engine is not installed on this development machine)** — All Compose, PostgreSQL+PostGIS, Split Redis, MinIO, and Dockerfile configurations were authored cleanly and isolated on `127.0.0.1`, ready for immediate startup once Docker Desktop is installed.

---

## 1. Isolated Container Topology (`docker-compose.yml`)

All services belong exclusively to Compose project `deliverycaptain`, dedicated bridge network `deliverycaptain_local_net`, and named volumes (`dc_local_*`), bound strictly to `127.0.0.1` so no database, Redis, or MinIO port is exposed publicly or collides with existing host ports (e.g., an unrelated service observed listening on `127.0.0.1:5433` was NOT touched).

| Service | Container Name | Image | Local Port (`127.0.0.1`) | Volume | Health Check |
| :--- | :--- | :--- | :---: | :--- | :--- |
| PostgreSQL 16 + PostGIS | `dc-local-postgres` | `postgis/postgis:16-3.4-alpine` | `55432` | `dc_local_pg_data` | `pg_isready` |
| Redis-Live | `dc-local-redis-live` | `redis:7.4-alpine` | `56379` | `dc_local_redis_live_data` | `redis-cli ping` |
| Redis-Queue | `dc-local-redis-queue` | `redis:7.4-alpine` | `56380` | `dc_local_redis_queue_data` | `redis-cli ping` |
| MinIO S3 Storage | `dc-local-minio` | `minio/minio:RELEASE.2025-02-28T09-55-16Z` | `59000` (API) / `59001` (Console) | `dc_local_minio_data` | `mc ready local` |
| MinIO Bucket Init | `dc-local-minio-init` | `minio/mc:RELEASE.2025-02-21T16-00-46Z` | None (one-shot) | None | Runs after `minio` healthy |

---

## 2. PostgreSQL 16 + PostGIS Least-Privilege Isolation (`infrastructure/postgres/01-init-deliverycaptain.sh`)

- Creates database `deliverycaptain_dev`.
- Enables `postgis` and `pgcrypto` extensions.
- Creates dedicated non-superuser app role `dc_app_local` owning ONLY the `deliverycaptain` schema.
- Explicitly executes `REVOKE CREATE ON SCHEMA public FROM PUBLIC;` and `REVOKE CREATE ON SCHEMA public FROM dc_app_local;` so DeliveryCaptain application code can **never** create objects inside `public`.

---

## 3. Split Redis Architecture & Failure Behavior (`infrastructure/redis/`)

| Instance | Config File | Persistence & Eviction | Workload | Behavior When Unavailable |
| :--- | :--- | :--- | :--- | :--- |
| **`Redis-Live`** | `redis-live.conf` | `appendonly no`, `maxmemory-policy allkeys-lru` | Rider GEO positions, presence TTLs, Socket.IO pub/sub, short-lived cache | `/api/dc/v1/health/ready` reports `503 DEGRADED` (`redisLive: DOWN`). Live rider map & WS fan-out degrade gracefully; clients fall back to REST `/bootstrap` & offline SQLite GPS buffering. **Authoritative PostgreSQL financial & order records remain unaffected.** |
| **`Redis-Queue`** | `redis-queue.conf` | **`appendonly yes` (`everysec`), `maxmemory-policy noeviction`** | BullMQ queues, distributed dispatch locks, queue rate limits, OTP hashes | `/api/dc/v1/health/ready` reports `503 DEGRADED` (`redisQueue: DOWN`). Background job dispatch pauses safely; PostgreSQL **Transactional Outbox (`outbox_events`)** retains all pending domain events until `Redis-Queue` recovers and replays them cleanly with zero lost orders or financial postings. |

**Rule:** Redis is **NEVER** treated as the authoritative financial database.

---

## 4. Local MinIO Object Storage & Future Production SSE-KMS (`infrastructure/minio/init-buckets.sh`)

- **`dc-private-kyc`:** Configured with `mc anonymous set none` (zero anonymous/public read access). Used for synthetic test Rider KYC, Seller KYC, POD photos, COD cash deposit receipts, and carrier label PDFs.
- **`dc-public-media`:** Configured with deliberate read-only `download` policy ONLY for non-sensitive public catalog images.
- **Dedicated Non-Root App User:** `init-buckets.sh` creates `dc-app-bucket-policy` scoped strictly to the two DeliveryCaptain buckets and attaches it to `DC_MINIO_APP_ACCESS_KEY`.
- **Upload Safety (`apps/api/src/common/crypto.ts`):** Enforces MIME allowlist (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`), max 5 MB size (`@dc/validation`), and server-generated UUID object keys — never trusting user-supplied filenames or paths.
- **Future Production Requirement:** Production cloud object storage (S3/GCS/R2) MUST enforce **Block Public Access**, **TLS-only bucket policies**, **SSE-KMS encryption at rest**, versioning, malware scanning hooks, and short-lived presigned URLs (≤ 5 min PUT / 60–120s audited GET).

---

## 5. Safe Scoped Lifecycle Commands

```powershell
# Start ONLY DeliveryCaptain containers (never touches unrelated Docker containers/volumes)
docker compose -p deliverycaptain -f docker-compose.yml up -d

# Inspect ONLY DeliveryCaptain containers
docker compose -p deliverycaptain -f docker-compose.yml ps

# Stop ONLY DeliveryCaptain containers
docker compose -p deliverycaptain -f docker-compose.yml down
```

### Host Blocker Recorded Honestly
- **Check performed:** `docker --version`, `podman --version`, `C:\Program Files\Docker\Docker\resources\bin\docker.exe`, and `wsl --list`.
- **Result:** No Docker Engine / Docker Desktop is installed on this Windows host (`BLOCKED` for live container startup). Once Docker Desktop is installed, the exact commands above will launch all 4 isolated containers immediately.
