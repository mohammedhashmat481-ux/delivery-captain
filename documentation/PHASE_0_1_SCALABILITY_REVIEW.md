# Phase 0.1 — Scalability Review

> **Review Type:** Read-Only Scalability & Capacity Architecture Review  
> **Inspected Sources:** `SYSTEM_ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `SCALABILITY_PLAN.md`, `EXISTING_BACKEND_ANALYSIS.md`  
> **Capacity Integrity Rule:** **Zero throughput, user-count, or latency guarantees are claimed without empirical load-testing evidence.** Every scaling threshold below is a testable architectural trigger, not a promise.

---

## 1. Verified Scaling Constraints vs Assumptions

### Verified Facts (Confirmed in Audited Code)
- Bellary Online's current Express backend has **four verified scaling bottlenecks**:
  1. `GET /api/v1/admin/products` fetches all matching products into Node.js RAM before filtering/slicing pagination.
  2. `GET /api/v1/admin/reports/profit-loss` loads full period orders and order items into Node.js RAM.
  3. `express-rate-limit` runs in single-process memory and `multer` writes uploads to local disk (`backend/uploads/`), both blocking horizontal multi-instance scaling.
  4. Direct Prisma connections without `PgBouncer` will saturate PostgreSQL `max_connections` as API and worker processes multiply.
- Phase 0's `DATABASE_DESIGN.md` and `SYSTEM_ARCHITECTURE.md` correctly avoided the #1 delivery-platform scaling mistake (writing 5-second GPS pings directly to the OLTP `riders` table) by proposing Redis GEO hot storage + BullMQ batched writes into time-partitioned `rider_location_history`.

### Assumptions Requiring Empirical Validation
- **A-SCAL-01:** Initial Ballari pilot workload will run comfortably on a single managed PostgreSQL + PostGIS instance and a split Redis setup before Read Replicas or regional sharding are needed *(must be verified via `k6` staging tests)*.
- **A-SCAL-02:** Rider GPS sampling intervals (5–8s active, 15–30s idle) balance live customer map smoothness against Android battery life and Redis/PG write volume *(must be verified via physical Android shift soak tests + `LT-01`)*.

---

## 2. Critical Review of Scalability Across 8 Growth Dimensions

| Dimension | Phase 0 Assessment | Refined Phase 0.1 Recommendations |
| :--- | :--- | :--- |
| **1. Large Registered Customer Base** | Storefront catalog queries hit PostgreSQL directly on every cache miss (30–60s HTTP cache headers). | Put **Cloudflare/Nginx edge caching** in front of public catalog/menu GETs + **Redis read-through cache** for hot restaurant menus & categories (invalidated immediately when a seller toggles an item Out-of-Stock). |
| **2. Large Seller & Delivery Partner Counts** | Good city-keyed Redis GEO (`geo:riders:online:{cityId}`) prevents global scans. | Add **composite indexes** on `(city_id, is_open_now, business_category)` for store discovery and `(branch_id, status, created_at)` for seller order boards; keep seller menu browsing served from Read Replicas/Redis so meal-peak browsing never competes with checkout writes. |
| **3. Concurrent Active Orders** | Conditional atomic stock decrement (`updateMany`) on Bellary Online works well at low/medium contention; hot flash-sale SKUs could contend on one DB row. | Keep PostgreSQL row locks for normal food/grocery/retail orders; monitor PostgreSQL lock wait times (`pg_stat_activity`) during `LT-02`; add Redis pre-check / short stock reservation only if high-volume flash-sale contention is empirically observed. |
| **4. High-Volume GPS Updates** | Strong dual-path design (Redis GEO + Redis Stream → BullMQ batch insert to partitioned PG table). | **Refinement:** Ensure `location:history:stream` enforces `MAXLEN ~` cap (e.g., 500k entries) so a temporary PostgreSQL hiccup never OOMs `Redis-Live`; use PostgreSQL `COPY` or multi-row parameterized `INSERT` (500–2,000 rows/batch) inside `location-flush` workers; automate daily/weekly partition pre-creation and 30–90 day partition detachment/archival (`pg_partman` or cron). |
| **5. WebSocket Connections** | Stateless Socket.IO + Redis Streams adapter across `/ws/rider`, `/ws/seller`, `/ws/admin`, `/ws/customer`. | **Refinement:** Isolate WebSocket nodes (`MODE=ws`) from REST API nodes (`MODE=api`) as soon as concurrent sockets grow beyond early pilot levels — WS workloads are memory/file-descriptor bound while REST is CPU/JSON bound. Enforce **exponential backoff + full jitter** on every client reconnect to prevent thundering-herd `/bootstrap` storms. Tune OS `ulimit -n`, kernel TCP backlog, and Nginx `worker_connections`. |
| **6. Order Assignment Throughput** | Single-order sequential offer loop (35s TTL per candidate) works cleanly at pilot scale, but could add latency if 3 consecutive riders reject during heavy rain/dinner peak. | **Refinement:** Design `IDispatchStrategy` to support **configurable city/vertical strategies**: sequential targeted offers (default, cleaner UX) AND optional **bounded micro-broadcast** (e.g., offer to top 2–3 riders simultaneously with atomic first-accept wins) ONLY if pilot metrics show unacceptable assignment wait times. |
| **7. Queue Processing (BullMQ)** | Correctly separated `Redis-Queue` (`noeviction` + AOF) from `Redis-Live`. | **Refinement:** Run separate BullMQ worker concurrency pools so a slow external webhook retry storm (`integrations-out`) or heavy PDF/report job can **NEVER starve** time-critical `dispatch` or `notifications` queues. Add strict job TTLs (skip sending FCM for an offer that already expired in queue!). |
| **8. Database Connection Management** | PgBouncer listed for Stage 2. | **Refinement:** Introduce **PgBouncer (transaction pooling)** early (Stage 1/2 transition) because running Express (`/api/v1`) + NestJS API (`/api/dc/v1`) + NestJS Workers + Socket.IO nodes simultaneously multiplies Prisma connection pools quickly. Remember to use a direct (non-pooled) connection string ONLY for `prisma migrate deploy`. |

---

## 3. Incremental Growth Architecture (No Unnecessary Microservices)

We explicitly **reject premature microservices** in Phases 1–5. Instead, follow an **evidence-gated 4-stage ladder** using the same DeliveryCaptain modular monolith codebase:

```mermaid
flowchart LR
    T1["Tier 1: Pilot (1-3 Cities)\nSingle PG+PostGIS (public + deliverycaptain schemas)\nSplit Redis (Live + Queue)\nExpress v1 + NestJS DC (API+WS) + Worker\nPrivate/Public S3 + Nginx"]
    -->|"Trigger: DB conn > 60% or API pods > 4"| T2["Tier 2: Multi-City Growth\n+ PgBouncer + PG Read Replica\n+ Split NestJS modes (api / ws / worker)\n+ Automated PG Telemetry Partitions\n+ Edge/Redis Menu Caching"]
    -->|"Trigger: Profiling proves GPS or Dispatch saturation"| T3["Tier 3: Multi-State High Concurrency\n+ Extract Location Ingestion Service\n  and/or City-Sharded Dispatch Workers\n+ City-Sharded Redis GEO Clusters\n+ Move deliverycaptain schema to own PG Cluster"]
    -->|"Trigger: Multi-State / Millions Scale"| T4["Tier 4: Regional Cellular Scale\n+ Regional/State OLTP DB Cells\n+ Dedicated Telemetry/Analytics Store\n  (TimescaleDB / ClickHouse / Parquet)"]
```

Notice the major advantage of our Phase 0.1 **PostgreSQL `deliverycaptain` schema isolation**: at Tier 3, moving DeliveryCaptain onto its own dedicated PostgreSQL cluster requires **zero application schema redesign** — just migrating the `deliverycaptain` schema to its own DB host and switching Bellary Online's connector from local outbox to signed HTTPS webhooks!

---

## 4. Mandatory Capacity Validation Gate (Load Testing Before Scaling Claims)

No concurrency or throughput number may be claimed until the following staging load tests (`tests/load/` using `k6`) are executed and documented with real hardware specs:
1. **GPS Ingestion Storm (`LT-01`):** Sustained WS + REST batch GPS pings for 60 min → establish max pings/sec per WS node before Node.js event-loop lag exceeds 50ms or `location-flush` backlog grows.
2. **Peak Order + Seller + Dispatch Burst (`LT-02`):** Concurrent checkout → Seller accept → Dispatch matching (with 30% reject / 15% timeout cascades) → verify zero double-assignments and measure p95 assignment latency.
3. **Completion + Double-Entry Ledger Spike (`LT-03`):** Concurrent Delivery OTP verification + ledger posting + payout batch generation → verify zero ledger variance and measure `ledger_accounts` lock wait times.
4. **Reconnect Thundering Herd & 8-Hour Shift Soak (`LT-04` / `LT-05`):** Drop 100% of WS connections simultaneously and run 8h steady load → verify memory stability, zero orphaned Redis locks, and clean `/bootstrap` recovery.
5. **Failover & Slow-Dependency Chaos (`LT-06`):** Kill an API pod, kill a Worker pod, throttle FCM/SMS/WooCommerce endpoints → verify zero lost orders and unaffected Bellary Online `/api/v1` storefront availability.

---

## 5. Unresolved Scalability Questions

1. **Initial Pilot Target Hardware:** Will Stage 1 staging and pilot run on the existing VPS or a dedicated cloud server/managed PostgreSQL+Redis instance?
2. **Expected Pilot Volume (For Staging Sizing Only):** Approximate initial city count, active sellers, active riders, and peak daily orders expected during the Ballari pilot so `k6` staging scripts test realistic 2× peak multipliers.
