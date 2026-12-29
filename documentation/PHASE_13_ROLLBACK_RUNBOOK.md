# PHASE 13 — ROLLBACK & INCIDENT RESPONSE RUNBOOK

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Execution Status:** **DOCUMENTED — NOT LIVE-TESTED** (no production host yet)

---

## 1. Rollback Decision Triggers

Trigger rollback immediately if any of the following occur post-deployment:
- `/api/dc/v1/health/live` or `/health/ready` fails for > 3 consecutive minutes.
- API 5xx error rate exceeds 2% for > 5 minutes.
- Authentication/MFA outage or unintended access bypass detected.
- Financial/COD ledger drift detected (`netDriftMinor !== 0n`) or duplicate charge/settlement observed.
- Data corruption or unintended schema error affecting `deliverycaptain`.

---

## 2. Application Rollback (Zero Data Loss)

1. Identify the last known-good immutable image tag (e.g., `deliverycaptain/api:<prev-tag>`).
2. Update `DC_API_IMAGE` (or check out previous release tag) and recreate **only** DeliveryCaptain app containers:
   ```sh
   DC_API_IMAGE=deliverycaptain/api:<prev-tag> \
     docker compose -p deliverycaptain-prod --env-file .env.production -f docker-compose.production.yml up -d api worker ws
   ```
3. Verify `sh infrastructure/monitoring/health-check.sh` returns `200` on `live`, `startup`, and `ready`.
4. For static web apps (`customer-web`, `seller-web`, `operations-admin`), switch symlink back to previous immutable `dist/` release folder (keep last 3 builds).
5. **Android apps:** Cannot be force-downgraded on devices; halt rollout in Play Console and ship forward-fix build (or disable affected endpoint via backend feature flag/maintenance guard).

> [!WARNING]
> NEVER stop, restart, or prune unrelated Docker containers, networks, volumes, or Bellary Online Nginx configs.

---

## 3. Database Migration Recovery Strategy

- All 10 existing Prisma migrations are **forward-only** and additive within `schema=deliverycaptain`.
- **Golden Rule:** Prefer backward-compatible migrations (expand → migrate → contract) and **never** run `prisma migrate reset` or destructive `DROP`/`TRUNCATE` against production.
- **If a bad migration breaks production:**
  1. Put DeliveryCaptain Nginx vhosts into maintenance mode (`503`) to halt writes cleanly.
  2. Roll back `api`/`worker`/`ws` to previous image tag if schema changes are backward-compatible.
  3. If restoration is required: restore the pre-migration verified backup (`deliverycaptain_prod_<STAMP>.dump`) **first** into a fresh database (`deliverycaptain_prod_recovered`), verify `verify-production-db.sh` and table counts (`83` tables), validate app smoke tests, then swap `DATABASE_URL` atomically during approved maintenance window. Keep the damaged DB untouched offline for forensic review.

---

## 4. Incident Response Checklist

1. **Detect & Triage:** Confirm alert scope (`live`, `ready`, logs via `docker compose -p deliverycaptain-prod logs --tail=200 api`).
2. **Contain:** Isolate failing service or enable read-only/maintenance mode on DeliveryCaptain vhost only.
3. **Notify:** Inform platform owner immediately with UTC timestamp, affected app(s), user impact, and financial/data impact (do **not** send real customer notifications without owner approval).
4. **Recover:** Execute application rollback or DB recovery per Sections 2–3.
5. **Verify:** Run smoke checks + ledger invariant check (`netDriftMinor === 0n`).
6. **Post-Incident Review:** Record root cause, timeline, permanent fix, and regression test before next release.

---

## 5. Release Notes Template (`v1.0.0-pilot.1`)

- **Scope:** DeliveryCaptain isolated pilot release candidate covering Customer Web/Android, Seller Web, Rider Android, Super Admin / Operations Web, and NestJS + Fastify API (`/api/dc/v1/`).
- **Hardening Added in Phase 13:** Case-insensitive prod placeholder guards, HTTPS/non-local CORS enforcement, `DC_COOKIE_SECURE` & `DC_TRUST_PROXY` prod enforcement, dev/staging DB & MinIO reuse blocks, expanded Pino PII/secret redaction, `DC_LOG_LEVEL` wiring, isolated `docker-compose.production.yml`, Nginx TLS/CSP template, Redis prod hardening configs, `seed-production.ts`, prod backup/verify scripts, Prometheus alert rules, and Android production HTTPS build guards.
- **Adapters:** All 5 external integrations remain in `mock` mode pending explicit owner approval and live credentials.
