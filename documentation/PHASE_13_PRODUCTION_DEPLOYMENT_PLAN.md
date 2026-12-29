# PHASE 13 — PRODUCTION DEPLOYMENT PLAN

**Project:** DeliveryCaptain (Bellary Online)  
**Target Environment:** Dedicated Isolated Production Server (**NOT YET IDENTIFIED / NOT AUTHORIZED**)  
**Execution Status:** **PREPARED — NOT EXECUTED**

> [!CAUTION]
> **DO NOT** run any command in this document on Bellary Online production infrastructure, local developer machines, or any server without **explicit written owner approval** and completed live staging sign-off (Phase 12 live execution).

---

## 1. Pre-Deployment Server Inspection Checklist (Before Touching Any Server)

1. Identify exact target server hostname/IP and SSH owner credentials (separate from Bellary Online).
2. Inventory existing applications, running services, and systemd units.
3. Verify available CPU (min 6 vCPU recommended), RAM (min 8 GB recommended for compose limits totaling ~6.5 GB), and SSD disk (min 80 GB + backup space).
4. Verify open/occupied ports (`ss -tulpn`): confirm `127.0.0.1:5100` is unused and firewall exposes only `80`/`443` (and restricted SSH).
5. Confirm authorized production domains & DNS records (e.g., `api.<domain>`, `shop.<domain>`, `seller.<domain>`, `ops.<domain>`).
6. Inspect existing Docker containers, networks, and volumes (`docker ps -a`, `docker network ls`, `docker volume ls`).
7. Confirm existing PostgreSQL/Redis/MinIO instances (must NOT be shared with DeliveryCaptain).
8. Document isolation plan proving zero conflict with any existing app, Nginx server block, DB, or volume.
9. Verify rollback target and off-host backup destination before starting.

---

## 2. Architecture Layout (`docker-compose.production.yml`)

| Service | Network(s) | Host Port | Resource Limit | Security Posture |
|---|---|---|---|---|
| `postgres` (`postgis/postgis:16-3.4-alpine`) | `dc_prod_internal` (`internal: true`) | **NONE** | `2.0 CPU / 2g` | `no-new-privileges`, least-privilege app role |
| `redis-live` (`redis:7.4-alpine`) | `dc_prod_internal` | **NONE** | `0.5 CPU / 512m` | `requirepass`, `allkeys-lru`, dangerous cmds renamed |
| `redis-queue` (`redis:7.4-alpine`) | `dc_prod_internal` | **NONE** | `0.5 CPU / 768m` | `requirepass`, `noeviction`, AOF `everysec` |
| `minio` (`minio/minio:RELEASE.2025-02-28T09-55-16Z`) | `dc_prod_internal` | **NONE** | `1.0 CPU / 1g` | Private `dc-private-kyc`, app-scoped IAM user |
| `minio-init` (one-shot) | `dc_prod_internal` | **NONE** | default | Creates isolated buckets & non-root policy |
| `api` (`DC_RUNTIME_ROLE=api`) | `dc_prod_internal`, `dc_prod_edge` | `127.0.0.1:5100` | `1.5 CPU / 1g` | `dcuser`, `read_only`, `/tmp` tmpfs, `no-new-privileges` |
| `worker` (`DC_RUNTIME_ROLE=worker`) | `dc_prod_internal` | **NONE** | `1.0 CPU / 768m` | `dcuser`, `read_only`, `/tmp` tmpfs, graceful SIGTERM |
| `ws` (`DC_RUNTIME_ROLE=ws`) | `dc_prod_internal`, `dc_prod_edge` | **NONE** | `0.5 CPU / 512m` | `dcuser`, `read_only`, `/tmp` tmpfs |

---

## 3. Step-by-Step Deployment Sequence (Post-Authorization Only)

1. **Secrets Provisioning:** Copy `.env.production.example` → `.env.production` (`chmod 600`), populate unique secrets generated via `openssl rand -hex 32` (never reuse dev or staging secrets). Keep all 5 provider adapters set to `mock` until separately approved.
2. **Initialize Git & Release Tag:** Initialize repository versioning (currently `.git` does not exist) and tag release (e.g., `v1.0.0-pilot.1`) matching image tag `deliverycaptain/api:1.3.0-pilot`.
3. **Start Infrastructure & App Stack:**
   ```sh
   docker compose -p deliverycaptain-prod --env-file .env.production -f docker-compose.production.yml up -d --build
   ```
4. **Verify Healthy Containers:**
   ```sh
   docker compose -p deliverycaptain-prod -f docker-compose.production.yml ps
   ```
5. **Run Non-Destructive Database Migration & Reference Seed:**
   ```sh
   docker compose -p deliverycaptain-prod --env-file .env.production -f docker-compose.production.yml exec -T api pnpm exec prisma migrate deploy
   docker compose -p deliverycaptain-prod --env-file .env.production -f docker-compose.production.yml exec -T api pnpm exec prisma migrate status
   docker compose -p deliverycaptain-prod --env-file .env.production -f docker-compose.production.yml exec -T api npx tsx prisma/seed-production.ts
   ```
6. **Verify Database Isolation & Parity:** Run `sh infrastructure/postgres/verify-production-db.sh`.
7. **Publish Static Web Builds:** Build `customer-web`, `seller-web`, and `operations-admin` with each app's `.env.production` (`VITE_DC_API_URL=https://api.<domain>/api/dc/v1`) and deploy `dist/` under `/var/www/deliverycaptain/<app>/dist`.
8. **Configure Isolated Nginx & TLS:** Adapt `infrastructure/nginx/deliverycaptain-production.conf.example`, obtain TLS certificates, run `nginx -t`, and reload without touching unrelated configs.
9. **Run Post-Deploy Smoke Checks:** Execute `sh infrastructure/monitoring/health-check.sh` and verify anonymous `GET` on `dc-private-kyc` returns `403`.
10. **Enable Backups & Monitoring:** Schedule `backup-production.sh` (cron/systemd) with encrypted off-host sync and load Prometheus alert rules.

---

## 4. Release Versioning

- Current monorepo workspace `package.json`: `0.1.0`
- Production container image default: `deliverycaptain/api:1.3.0-pilot`
- Android release configs: `version: 1.0.0`, `versionCode: 1`
- Release recommendation: Align all packages/image tags to `v1.0.0-pilot.1` once Git is initialized and live staging passes.
