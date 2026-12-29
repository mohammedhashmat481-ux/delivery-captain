# Scalability & Capacity Validation Plan

> **Phase:** Phase 0 — Planning and Architecture  
> **Engineering Honesty Policy:** This plan makes **zero unverified claims of zero errors or guaranteed RPS/concurrency**. Actual throughput and concurrency limits MUST be measured empirically via staged load and chaos testing against real infrastructure before launching each growth tier.

---

## 1. Multi-City / Multi-State Growth Profile

Bellary Online is transitioning from a single-city retail storefront (Ballari `583*`) to a multi-vertical ecosystem (Food, Grocery, Retail, E-Commerce) spanning multiple cities and states with:
- Millions of registered customers over time.
- Large active fleets of Delivery Partners and hundreds/thousands of Restaurants & Sellers.
- Sharp meal-time and festival bursts (high concurrent order creation, seller acceptance alerts, dispatch matching, and 5-second GPS updates).

---

## 2. Explicit Workload Modeling Equations

Capacity sizing for any target city or state rollout MUST be computed from real traffic forecasts using these formulas:

| Workload | Formula | Bottleneck Subsystems |
| :--- | :--- | :--- |
| **GPS Ingestion Rate** | $\text{GPS/sec} = \frac{N_{\text{idle}}}{T_{\text{idle}}} + \frac{N_{\text{active}}}{T_{\text{active}}}$ | Socket.IO nodes, `Redis-Live` CPU/bandwidth, `location-flush` workers |
| **GPS History Growth** | $\text{Rows/day} = \text{GPS/sec}_{\text{avg}} \times 86{,}400$ | PostgreSQL WAL, disk IOPS, partition storage |
| **Peak Order Intake** | $\text{Orders/sec} = \frac{\text{Peak Orders/min}}{60}$ | PostgreSQL TX/sec (stock locks + order + outbox), Payment webhooks |
| **Dispatch Evaluations** | $\text{Jobs/sec} = \text{Orders/sec} \times (1 + R_{\text{reject\_cascade}})$ | `Redis-Live` GEO, `Redis-Queue` locks & BullMQ, PG `delivery_offers` |
| **WebSocket Connections** | $\text{Sockets} = N_{\text{riders}} + N_{\text{seller\_branches}} + N_{\text{admins}} + N_{\text{live\_track\_customers}}$ | Nginx TCP/FD limits, Node.js RAM, Redis Pub/Sub fan-out |
| **External API Load** | $\text{Maps/day} = \text{Orders/day} \times K_{\text{calls}} \times (1 - C_{\text{cache}})$ | Google Maps quota & variable billing; FCM/SMS burst limits |

---

## 3. Existing Bellary Online Bottlenecks Identified in Audit

Before scaling, four verified bottlenecks in the existing Bellary Online backend (`d:\qelvora.in\bellaryonline\backend`) must be addressed:
1. **In-Memory Product Listing & P&L Aggregation:** `GET /api/v1/admin/products` fetches all matching rows into RAM before filtering/slicing, and `GET /api/v1/admin/reports/profit-loss` loads all period orders/items into RAM. Both need SQL-level pagination/aggregation and read-replica routing as order volume grows.
2. **Local Disk Uploads (`backend/uploads/`):** Prevents running multiple backend instances behind Nginx; new uploads must go directly to S3/GCS + CDN.
3. **In-Memory Rate Limiter (`express-rate-limit`):** Must move to Redis-backed store for multi-instance consistency.
4. **No Connection Pooling (`PgBouncer`) or Redis Caching:** Direct Prisma connections per Node.js process will exhaust PostgreSQL `max_connections` once API + Worker + Legacy Express pods scale horizontally.

---

## 4. Phased Scaling Architecture (Modular First, No Premature Microservices)

```mermaid
flowchart LR
    S1["Stage 1: Ballari Pilot\n(1-3 Cities)\nNginx + Express API (v1)\n+ 2x NestJS API/WS (v2)\n+ Worker Pod + Managed PG+PostGIS\n+ Split Redis + S3/CDN"]
    --> S2["Stage 2: Regional Expansion\n(Multi-City Karnataka)\nPgBouncer + PG Read Replicas\n+ Separate API vs WS vs Worker Pools\n+ Automated PG Partitioning\n+ CDN Catalog Caching"]
    --> S3["Stage 3: Multi-State Scale\n(High Concurrency)\nExtract Location Ingestion &\nDispatch Engine ONLY if metrics prove\n+ City-Sharded Redis GEO\n+ Pre-Aggregated Analytics"]
    --> S4["Stage 4: National / Millions\nCellular Regional Sharding\n(State/Region DB Cells)\n+ Dedicated Telemetry Store\n(TimescaleDB / ClickHouse)"]
```

### Key Scaling Pillars
- **Horizontal Stateless Compute & Load Balancing:** Nginx (or Cloud ALB) load-balances across stateless Express (`/api/v1`), NestJS REST (`/api/v2`), and sticky-handshake Socket.IO (`/ws`) replicas; BullMQ workers autoscale independently on queue depth.
- **Database Optimization & Connection Pooling:** **PgBouncer** (transaction pooling mode) fronts PostgreSQL; Read Replicas serve P&L reports, seller sales reports, catalog search, and order history while OLTP writes (checkout stock locks, dispatch locks, ledger postings) hit Primary.
- **Caching Strategy:** Redis caches public storefront categories/settings/popular menus (short TTL + invalidation on seller update) and geohash-rounded Google Maps route/distance calculations to slash DB reads and Maps billing.
- **Location-Ingestion Separation:** Live GPS updates NEVER touch the OLTP `riders` table — they write to `Redis-Live` GEO + Stream and bulk-flush every 10–30s into declaratively range-partitioned `rider_location_history` tables (dropped/archived cleanly after 30–90 days without `VACUUM` storms).
- **WebSocket Scaling:** Socket.IO uses `@socket.io/redis-streams-adapter` backed by `Redis-Live` with city-scoped rooms (`city:{cityId}:ops`, `branch:{branchId}`, `rider:{riderId}`). Reconnecting clients apply **exponential backoff with full jitter** to prevent thundering herds after carrier outages.
- **Monitoring, Automated Backups & Disaster Recovery:**
  - *Monitoring:* OpenTelemetry tracing, Pino structured JSON logs, Prometheus + Grafana dashboards (event-loop lag, p95/p99 latency, PG connections/IOPS/locks, Redis memory, BullMQ depth/DLQ, ledger balance checks), Sentry crash/error tracking.
  - *Backups & DR:* Automated daily full PostgreSQL snapshots + continuous WAL archiving (Point-in-Time Recovery / PITR) stored in a separate region/bucket, plus quarterly restore drills measuring actual **RPO** (Recovery Point Objective) and **RTO** (Recovery Time Objective).

---

## 5. Mandatory Load & Chaos Testing Plan (Capacity Validation Gate)

All tests live in `tests/load/` (`k6` / Artillery) and run against a production-mirror staging stack before onboarding each city tier:

| Test Suite | Workload Simulated | Metrics & Pass Criteria to Establish |
| :--- | :--- | :--- |
| **LT-01: GPS Ingestion Storm** | $N$ online/active riders sending `location.ping` (WS + REST batch) for 60 min | Max pings/sec per WS pod; Node event-loop lag; Redis-Live CPU; PG partition insert throughput & IOPS |
| **LT-02: Meal-Peak Order + Dispatch Burst** | Concurrent Storefront checkouts → Seller accepts → Dispatch GEO matching (30% rejects / 15% timeouts) | Checkout latency; zero overselling; zero double-assigned deliveries; offer delivery latency; BullMQ recovery time |
| **LT-03: Delivery OTP + Ledger + Settlement Spike** | Concurrent `complete` (OTP verify + ledger double-entry + COD + commission posting) + Payout batch run | PG lock waits on `ledger_accounts`; 100% zero-variance ledger reconciliation; idempotency duplicate-retry safety |
| **LT-04: Seller Panel Live Board Fan-Out** | Hundreds of active branches receiving simultaneous orders & rider ETA updates | `/ws/seller` broadcast latency; zero missed order alerts under reconnect |
| **LT-05: Reconnect Thundering Herd & 8h Soak** | Force-drop 100% of WS connections + run 8-hour continuous shift workload | Time to 99% reconnect; zero Node.js memory leak slope; zero orphaned Redis locks; PG autovacuum health |
| **LT-06: Failure & Chaos Drills** | Kill API pod, kill Worker pod, drop Redis connection, inject slow FCM/SMS/Payment gateway timeouts | Verify Outbox replays cleanly, checkout never blocks on notification failure, and existing `/api/v1` stays healthy if `/api/v2` worker restarts |

A target capacity claim is approved **only after** LT-01 through LT-06 pass at **1.5×–2.0× target peak load** with verified DB/Redis/CPU headroom.
