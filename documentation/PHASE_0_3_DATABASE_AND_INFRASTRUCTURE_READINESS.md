# Phase 0.3 — Database & Infrastructure Readiness Review

> **Phase:** Phase 0.3 — Read-Only Infrastructure & Database Audit  
> **Database Commands Executed:** **ZERO** (No schema changes, no migrations, no write queries)  
> **Strict Honesty Rule:** Every infrastructure attribute not verifiable from the local repository is explicitly marked **`NOT VERIFIED`**.

---

## 1. Architecture Readiness Assessment

| Architectural Component | Design Validation Status | Key Readiness Notes |
| :--- | :---: | :--- |
| **Dual Logical Schema (`public` vs `deliverycaptain`)** | **Validated** | Preserves Bellary Online's 20 existing `public` tables untouched while isolating all DeliveryCaptain marketplace, COD, hub, carrier, and ledger tables inside `deliverycaptain` on one PostgreSQL cluster. |
| **PostgreSQL + PostGIS** | **Validated (Runtime `NOT VERIFIED`)** | Required for `service_zones` polygons, branch/hub points, and pickup/drop geofence verification (`ST_DWithin` / `ST_Contains`). |
| **Split Redis (`Redis-Live` + `Redis-Queue`)** | **Validated (Infra `NOT VERIFIED`)** | `Redis-Live` handles GEO rider positions, presence TTLs, Socket.IO pub/sub, and route/menu caches; `Redis-Queue` requires **AOF persistence + `noeviction`** so BullMQ dispatch/notification/sync jobs and distributed locks are never evicted under memory pressure. |
| **Private Object Storage (S3/GCS/R2/Spaces)** | **Validated (Vendor `NOT VERIFIED`)** | Mandatory for Rider/Seller KYC documents, Proof-of-Delivery photos, COD cash deposit receipts, and 3PL shipping label PDFs (SSE-KMS + Block Public Access + presigned URLs). Replaces insecure local disk `backend/uploads/` for all DeliveryCaptain media. |
| **Transactional Outbox & Webhook Inbox** | **Validated** | `outbox_events` guarantees reliable PostgreSQL → BullMQ publishing; `webhook_inbox` with `UNIQUE(channel_id, external_delivery_id)` guarantees idempotent carrier, payment, and WooCommerce ingestion. |
| **Idempotency & Audit Logs** | **Validated** | `idempotency_keys` (24h TTL + payload hash check) prevents duplicate checkouts, offers, COD collections, and payouts; `dc_audit_logs` captures actor, role, IP, before/after state (PII-redacted), and mandatory KYC document view trails. |
| **COD & Financial Schema Additions (Phase 0.3)** | **Validated (Must Add in Phase 1B Schema)** | Ensure `deliverycaptain` schema includes dedicated `cod_collections` (`UNIQUE(delivery_job_id)`), `cod_handover_batches`, `cod_handover_items`, and `cod_shortage_disputes` tables to enforce the 6-stage COD lifecycle cleanly alongside `ledger_accounts/transactions/entries`. |

---

## 2. Pre-Implementation Infrastructure Verification Checklist

Every item below MUST be checked and documented before touching staging or production infrastructure:

| # | Infrastructure Item | Current Evidence Status | Why Verification Is Required Before Staging/Prod |
| :---: | :--- | :---: | :--- |
| **1** | **Actual Live PostgreSQL Version** | **`NOT VERIFIED`** | Confirm PostgreSQL 15+ / 16+ (required for `UNIQUE NULLS NOT DISTINCT`, modern declarative partitioning for `rider_location_history`, and Prisma 6 optimal compatibility). |
| **2** | **PostGIS Extension Availability** | **`NOT VERIFIED`** | Confirm `postgis` package is installed/allowed on the PostgreSQL host (`CREATE EXTENSION IF NOT EXISTS postgis;`). |
| **3** | **Existing Database Migration Baseline** | **Verified Missing (`backend/prisma/migrations/` does not exist)** | Running `prisma migrate dev` without first executing our 7-step zero-reset baselining procedure risks destructive DB reset. |
| **4** | **Live Schema Drift vs `schema.prisma`** | **`NOT VERIFIED`** | Must run read-only `pg_dump --schema-only` → restore to staging → `prisma db pull` diff to confirm no manual hotfix columns exist on live VPS. |
| **5** | **Automated Backup & Restore Drill** | **`NOT VERIFIED`** | No backup script or PITR configuration exists in the audited repo. Must verify encrypted off-host daily snapshots + WAL PITR and complete a staging restore drill before any production change. |
| **6** | **Isolated Staging Environment** | **`NOT VERIFIED`** | Mandatory separate staging DB, Redis, object storage, and subdomain so Bellary Online production is never exposed to unverified Phase 1–6 builds. |
| **7** | **Connection Pooling (`PgBouncer`)** | **`NOT VERIFIED`** | Existing Bellary Online Express + new DeliveryCaptain API + Socket.IO + BullMQ Workers multiply Prisma pools; verify `max_connections` and plan PgBouncer (transaction mode) before multi-pod scaling. |
| **8** | **Redis Capacity & Persistence** | **`NOT VERIFIED`** | Confirm whether Redis is installed on VPS or provisioned as managed cloud Redis, with sufficient RAM and AOF + `noeviction` configured for `Redis-Queue`. |
| **9** | **Object Storage Provider & IAM/KMS** | **`NOT VERIFIED`** | Confirm S3-compatible provider (AWS S3 / Cloudflare R2 / GCS / DigitalOcean Spaces), private bucket Block Public Access policy, KMS encryption, and CORS rules for direct browser/mobile presigned uploads. |
| **10** | **Live VPS Compute, Nginx & Process Manager** | **`NOT VERIFIED`** | Confirm CPU/RAM/disk headroom, existing Nginx site config for `bellaryonline.qelvora.in` (including WSS upgrade readiness), and current process manager (PM2/systemd/Docker). |

---

## 3. Zero-Risk Local Dev vs Staging Readiness Separation

- **Local Development (`infrastructure/docker-compose.yml` in Phase 1B):** Can start **100% independently** with zero VPS risk using containerized PostgreSQL 16 + PostGIS, Redis-Live, Redis-Queue, and MinIO (S3-compatible) inside `d:\qelvora.in\delivery captain`.
- **Staging & Production Integration:** Strictly gated until items #1–#10 above are verified and signed off in [PHASE_0_3_PHASE_1_PRECONDITIONS.md](file:///d:/qelvora.in/delivery%20captain/documentation/PHASE_0_3_PHASE_1_PRECONDITIONS.md).
