# WEBSOCKET RUNTIME FIX REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Issue Addressed:** `dc-staging-ws` / `dc-prod-ws` restart loop caused by immediate exit (`return;`)

---

## 1. Root Cause

In `apps/api/src/main.ts`, the `DC_RUNTIME_ROLE === RuntimeRole.WS` branch previously logged a ready message and executed `return;`, causing the Node.js process to exit cleanly (`exit 0`). Under Docker's `restart: unless-stopped`, the `ws` container would restart continuously in a loop.

---

## 2. Fix Implemented

- **New Lifecycle Server:** `apps/api/src/modules/ws/ws-runtime.ts` (`createWsRuntimeServer`).
  - Lightweight Fastify server listening on `DC_API_HOST:DC_WS_PORT` (default `5101`).
  - `GET /ws/health/live` → `200 ALIVE` (`service: deliverycaptain-ws`, `gatewayMode: LIFECYCLE_READY_SOCKET_IO_PENDING`, uptime).
  - `GET /ws/health/ready` → probes Redis-Live via `ioredis` ping (`200 READY` when `UP`, `503 DEGRADED` when `DOWN`).
  - Graceful `SIGINT` / `SIGTERM` shutdown closing server cleanly without restart loops.
- **Updated:** `apps/api/src/main.ts` wires `createWsRuntimeServer` cleanly.
- **Updated:** `docker-compose.staging.yml` and `docker-compose.production.yml` set `DC_API_HOST: 0.0.0.0`, `DC_WS_PORT: 5101`, and explicit Docker `healthcheck` probing `http://127.0.0.1:5101/ws/health/live`.

*(No scaling-to-zero workaround was used; full Socket.IO event gateway can attach directly to this lifecycle server when real-time tracking events activate.)*

---

## 3. Verification Results

- `apps/api/src/modules/ws/ws-runtime.spec.ts`: **1 / 1 PASS**
  - Verified `/ws/health/live` returns `200 ALIVE`.
  - Verified `/ws/health/ready` returns `200 READY` when Redis-Live is `UP` and `503 DEGRADED` when `DOWN`.
  - Verified clean `close()` shutdown.
