# REDIS & BULLMQ VERIFICATION RUNBOOK

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Execution Status:** **PREPARED — NOT EXECUTED**

---

## 1. Current Implementation & Package Reality Check

| Capability | Current Code / Package Status | Verified Locally? | Gap Before Live Staging Sign-Off |
|---|---|---|---|
| **Redis Client** | `ioredis: 5.6.0` **installed** in `apps/api/package.json` | Ping probe written in `QueueLifecycleService.probeRedisQueue()` | Live Redis-Live & Redis-Queue ping unverified |
| **Redis-Live Config** | `infrastructure/redis/redis-live.conf` (`allkeys-lru`, `256mb`, no AOF) | Config file inspected | Live container check pending |
| **Redis-Queue Config** | `infrastructure/redis/redis-queue.conf` (`noeviction`, `256mb`, AOF `everysec`) | Config file inspected | Live container check pending |
| **BullMQ Package** | **`bullmq` NOT installed** in `apps/api/package.json` | **NO** | Install `bullmq` and wire `Queue` + `Worker` classes to Redis-Queue |
| **Queue Lifecycle Contract** | `QueueLifecycleService` (`apps/api/src/modules/queue/queue.module.ts`) | **YES (3/3 unit tests)** — dedupe, retry, timeout, DLQ, drain | Currently in-memory; swap backing queue to BullMQ for persistence across restarts |
| **Inventory Expiry Cron (`OPEN-006`)** | `InventoryReservationService.expireStaleReservations` exists | Unit/integration logic ready | Wire repeatable BullMQ job on `inventory-expire-reservations` queue |
| **JWT Revocation (`OPEN-004`)** | Refresh token rotation/family revocation in DB; `JwtAuthGuard` verifies HS256 statelessly | Refresh revocation verified | Add Redis-Live key (`dc:revoked:sid:<sessionId>` / `dc:revoked:usr:<userId>`, TTL 900s) checked in `JwtAuthGuard` |
| **Distributed Rate Limiting (`SEC-OPEN-2`)** | In-process bounded `Map` in `AuthService` & `CustomerAccountCartTrackingService` | Single-node verified | Move sliding-window counters to Redis-Live atomic Lua/INCR+EXPIRE before multi-replica scaling |

---

## 2. Live Redis-Live & Redis-Queue Verification Commands (Post-Approval)

```sh
# 1. Verify Redis-Live policy (must be allkeys-lru, AOF off)
docker compose -p deliverycaptain-staging exec -T redis-live \
  sh -c 'REDISCLI_AUTH="$DC_REDIS_LIVE_PASSWORD" redis-cli PING && REDISCLI_AUTH="$DC_REDIS_LIVE_PASSWORD" redis-cli CONFIG GET maxmemory-policy appendonly'

# 2. Verify Redis-Queue policy (must be noeviction, AOF yes)
docker compose -p deliverycaptain-staging exec -T redis-queue \
  sh -c 'REDISCLI_AUTH="$DC_REDIS_QUEUE_PASSWORD" redis-cli PING && REDISCLI_AUTH="$DC_REDIS_QUEUE_PASSWORD" redis-cli CONFIG GET maxmemory-policy appendonly'

# 3. Verify authentication enforcement (must return NOAUTH)
docker compose -p deliverycaptain-staging exec -T redis-live redis-cli PING || echo "OK: auth required"
docker compose -p deliverycaptain-staging exec -T redis-queue redis-cli PING || echo "OK: auth required"

# 4. Verify API readiness sees redisLive: UP and redisQueue: UP
curl -sS http://127.0.0.1:5100/api/dc/v1/health/ready | jq '.data.dependencies | {redisLive, redisQueue}'
```

---

## 3. BullMQ Live Verification Test Matrix (After Installing `bullmq`)

1. **Worker Startup & Clean Shutdown:** Start `dc-staging-worker`, send `SIGTERM`, confirm in-flight job completes before exit (zero corrupted jobs).
2. **Duplicate Job Prevention:** Enqueue two jobs with identical `jobId` / `dedupeKey`; verify handler executes **exactly once**.
3. **Retry & Backoff:** Force handler error on attempts 1–2, succeed on attempt 3; verify exponential backoff and final `completed` state.
4. **Dead-Letter Handling:** Exhaust `maxAttempts`; confirm job transitions to `failed` / DLQ alert without infinite loop.
5. **Inventory Reservation Expiry (`OPEN-006`):** Create expired `RESERVED` row, trigger repeatable `inventory-expire-reservations` job, confirm `availableQuantity` restored and `reservedQuantity` decremented idempotently.
6. **AOF Restart Durability:** Enqueue pending job, restart `dc-staging-redis-queue`, confirm job persists and processes.
7. **JWT Revocation (`OPEN-004`):** Log out user → replay access JWT within 900s → confirm `401 UNAUTHORIZED`.
8. **Distributed Rate Limit (`SEC-OPEN-2`):** Send 6 login requests split across 2 API replicas → confirm 6th returns `429 RATE_LIMITED`.
