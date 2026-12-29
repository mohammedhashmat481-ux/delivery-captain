# Backend Architecture — NestJS Modular Monolith

> **App Path:** `apps/api/`  
> **Core Stack:** Node.js (LTS) + NestJS + TypeScript + Fastify Adapter + Prisma ORM + PostgreSQL (PostGIS) + Redis + BullMQ + Socket.IO

---

## 1. Architectural Pattern: Modular Monolith with Dual Runtime Roles

The backend is built as a **single NestJS codebase** organized into strictly encapsulated business modules, deployed as two horizontally scalable runtime roles from the same container image:

1. **API & WebSocket Nodes (`MODE=api`):** Serve HTTPS REST endpoints (`/v1/*`) and Socket.IO WebSocket connections (`/ws`). Stateless across replicas.
2. **Background Worker Nodes (`MODE=worker`):** Run BullMQ queue consumers, scheduled cron jobs (outbox publisher, stale rider cleanup, payout batching, GPS history flush), and external webhook/notification retries. Isolates CPU/IO bursts from live rider API latency.

### Module Boundary Rules
- Each business module owns its own service layer, domain logic, and Prisma tables (conceptually).
- Cross-module reads/writes MUST go through exported **Module Facade Services** or **Internal Domain Events / Outbox**, never by directly mutating another module's core tables.
- Shared DTO contracts and Zod validators live in `packages/shared-types` and `packages/validation`.

---

## 2. Backend Module Map

```mermaid
flowchart LR
    subgraph Core["Shared Kernel (src/common)"]
        AuthG["Guards & RBAC"]
        Idem["Idempotency Interceptor"]
        Outbox["Transactional Outbox"]
        Audit["Audit Logger"]
        Storage["Object Storage Adapter"]
        Metrics["OTel + Pino + Health"]
    end

    subgraph Identity["Identity & Fleet"]
        AuthM["AuthModule"]
        RidersM["RidersModule"]
        KycM["KycModule"]
        ZonesM["ZonesModule"]
    end

    subgraph RealtimeOps["Dispatch & Delivery Execution"]
        LocM["LocationModule"]
        DispatchM["DispatchModule"]
        DelivM["DeliveriesModule"]
        WsM["RealtimeGatewayModule"]
        NotifM["NotificationsModule"]
    end

    subgraph FinanceAndOps["Finance, Support & External"]
        EarnM["EarningsModule"]
        PayoutM["PayoutsModule"]
        SuppM["SupportModule"]
        AdminM["AdminModule"]
        IntegM["IntegrationsModule\n(Future WooCommerce)"]
    end

    AuthM --> RidersM
    KycM --> RidersM
    LocM --> DispatchM
    ZonesM --> DispatchM
    DispatchM --> DelivM
    DelivM --> EarnM
    EarnM --> PayoutM
    DelivM --> WsM
    DelivM --> NotifM
    IntegM --> DelivM
    AdminM --> KycM
    AdminM --> DispatchM
    AdminM --> PayoutM
    AdminM --> SuppM
```

### Module Responsibilities

| Module | Primary Responsibility |
| :--- | :--- |
| `AuthModule` | Rider phone+OTP auth, admin email+password+MFA auth, JWT issuance, opaque refresh token rotation, device session binding & revocation. |
| `RidersModule` | Rider profile, vehicle details, operating city/zone, duty status (`OFFLINE` / `ONLINE` / `ON_DELIVERY`), rider bootstrap snapshot. |
| `KycModule` | Document presigned upload URLs, document metadata confirmation, expiry tracking, KYC state workflow, admin review actions. |
| `ZonesModule` | Operating cities, PostGIS delivery zone polygons, geofence checks, serviceable area lookups. |
| `LocationModule` | High-throughput GPS ingestion (WS + REST batch), anti-spoof sanity checks, Redis GEO hot updates, buffered batch flush to partitioned history table. |
| `DispatchModule` | Candidate matching, multi-vertical eligibility filtering, scoring, distributed locking, offer creation/timeout/cascade, escalation to Ops Admin. |
| `DeliveriesModule` | Canonical order/delivery aggregate, stops, server-enforced delivery state machine, geofence arrival checks, delivery OTP generation/verification, POD confirmation. |
| `RealtimeGatewayModule` | Stateless Socket.IO gateways (`/ws/rider`, `/ws/admin`), JWT handshake auth, Redis Streams/Pub-Sub adapter, room membership, heartbeats. |
| `NotificationsModule` | FCM push adapter, pluggable SMS provider adapter, notification templates, delivery tracking, idempotent deduplication. |
| `EarningsModule` | Versioned rate cards per city/vertical, surge/incentive rules, delivery earning calculator, immutable double-entry ledger engine. |
| `PayoutsModule` | Rider bank/UPI account registry, payout batch scheduling, Finance Admin approval workflow, pluggable `PayoutProvider` adapter, settlement webhook reconciliation. |
| `SupportModule` | In-delivery SOS/issue reporting, general support tickets, attachment links, Ops agent assignment & resolution notes. |
| `AdminModule` | Operations Admin facade endpoints (RBAC-protected), live fleet queries, audited manual dispatch/override/cancellation actions, audit log viewer. |
| `IntegrationsModule` | Future external commerce adapters (starting with WooCommerce webhook verification, inbox idempotency, canonical mapping, outbound REST status sync). |

---

## 3. Delivery Lifecycle State Machine (`DeliveriesModule`)

The delivery state machine is strictly enforced on the server. Invalid transitions return `409 Conflict` with the current authoritative state so the mobile app can resynchronize.

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> SEARCHING_RIDER: Dispatch queued
    SEARCHING_RIDER --> OFFERED: Offer sent to candidate
    OFFERED --> SEARCHING_RIDER: Rejected / Expired
    OFFERED --> ASSIGNED: Rider accepted (atomic)
    SEARCHING_RIDER --> ESCALATED_OPS: Max attempts exceeded
    ESCALATED_OPS --> ASSIGNED: Manual Ops assignment

    ASSIGNED --> EN_ROUTE_TO_PICKUP: Rider starts pickup leg
    EN_ROUTE_TO_PICKUP --> ARRIVED_AT_PICKUP: Geofence validated arrival
    ARRIVED_AT_PICKUP --> PICKED_UP: Pickup confirmed

    PICKED_UP --> EN_ROUTE_TO_DROP: Rider starts drop leg
    EN_ROUTE_TO_DROP --> ARRIVED_AT_DROP: Geofence validated arrival
    ARRIVED_AT_DROP --> DELIVERED: Delivery OTP (+ POD if req) verified

    ARRIVED_AT_DROP --> FAILED_DELIVERY: Customer unreachable (Ops/Policy)
    FAILED_DELIVERY --> RETURN_TO_ORIGIN: RTO initiated
    RETURN_TO_ORIGIN --> RTO_COMPLETED: Returned to pickup/hub

    CREATED --> CANCELLED: Cancelled pre-pickup
    SEARCHING_RIDER --> CANCELLED: Cancelled
    OFFERED --> CANCELLED: Cancelled
    ASSIGNED --> CANCELLED: Cancelled pre-pickup
    EN_ROUTE_TO_PICKUP --> CANCELLED: Cancelled pre-pickup
    ARRIVED_AT_PICKUP --> CANCELLED: Cancelled pre-pickup

    DELIVERED --> [*]
    RTO_COMPLETED --> [*]
    CANCELLED --> [*]
```

### Guardrails on Transitions
- **Atomic Acceptance (`OFFERED → ASSIGNED`):** Executed inside a PostgreSQL transaction locking the `delivery` row (`SELECT ... FOR UPDATE`), verifying offer status is `PENDING` and `expires_at > NOW()`, verifying rider is `ONLINE` and has available capacity, transitioning delivery to `ASSIGNED`, updating rider to `ON_DELIVERY`, and emitting an outbox event.
- **Geofence Validation (`ARRIVED_AT_PICKUP`, `ARRIVED_AT_DROP`):** Checks haversine/PostGIS distance against configurable radius (e.g., 150m default, configurable per city/vertical). If outside radius, rejects with `GEOFENCE_MISMATCH` unless an audited override or support flag is authorized.
- **OTP Verification (`ARRIVED_AT_DROP → DELIVERED`):** Compares submitted OTP against salted hash using constant-time comparison; increments attempt counter; locks after 5 failed attempts and requires Ops/Support intervention.

---

## 4. Order Assignment (Dispatch) Engine Architecture

### 4.1 Candidate Selection & Progressive Radius Expansion
1. **Trigger:** Order enters `SEARCHING_RIDER` → transactional outbox enqueues `dispatch.assign` in BullMQ.
2. **Query Redis GEO:** Search `geo:riders:online:{cityId}` starting at initial radius (e.g., `2 km`), expanding in configured steps (`2 km → 4 km → 7 km`) if insufficient candidates exist.
3. **Hard Eligibility Filters:**
   - Rider `kyc_status = 'APPROVED'` and account active (not suspended).
   - Rider heartbeat fresh (last location ping within e.g. 60 seconds).
   - Vehicle type satisfies order's `vertical`, `weight_kg`, and `volume_class`.
   - Rider has not already rejected/expired an offer for this `delivery_id`.
   - Rider is not currently locked by another active pending offer (`lock:rider:{riderId}`).
4. **Deterministic Scoring Strategy (Pluggable Interface `IDispatchScorer`):**
   - Initial weighted score: proximity to pickup (primary), time idle since last delivery (fairness), recent acceptance reliability.
   - Isolated behind an interface so city-specific tuning or future ML ETA scoring can replace the scorer without touching dispatch orchestration.
5. **Distributed Locking & Timeout Cascade:**
   - Acquire Redis short-TTL lock on `lock:order:{deliveryId}` and `lock:rider:{riderId}` (TTL = offer timeout + 5s buffer).
   - Persist `delivery_offers` record in PostgreSQL, push real-time WS + FCM notification, and schedule a BullMQ delayed job `dispatch.offer_timeout` for `offerTtlSeconds + 1s`.
   - If not accepted when the delayed job fires, atomically mark offer `EXPIRED`, release rider lock, and re-enqueue `dispatch.assign` until max attempts are exhausted (then transition to `ESCALATED_OPS` and alert Dispatchers on Operations Admin).

---

## 5. GPS Ingestion & Real-Time Pipeline

```mermaid
flowchart LR
    Rider["Rider App\n(WS or REST Batch)"] --> Val["Location Validation\n(Bounds, Accuracy, Speed/Spoof Check)"]
    Val --> RedisGeo["Redis GEO + Hash\n(Live Position, TTL 90s)"]
    Val --> Stream["Redis Stream / Buffer\n(location:history:stream)"]
    Val --> ActivePub["Redis Pub/Sub\n(Active Order Tracking Room)"]
    Stream --> FlushWorker["BullMQ Batch Flusher\n(Every 10-30s, 500-2000 rows)"]
    FlushWorker --> PGPart[("PostgreSQL Partitioned\nrider_location_history")]
```

- **Why dual-path:** Updating the main `riders` table on every 5-second ping creates severe PostgreSQL write amplification, dead tuples, and lock contention at scale. Keeping live coordinates in Redis GEO (O(log N) geospatial indexing, in-memory) and bulk-inserting historical telemetry asynchronously protects transactional OLTP latency.
- **Anti-Spoofing Signals:** Record `is_mock_location` flag from Android, detect impossible jump velocities (e.g., > 160 km/h sustained ground speed), and log anomalies for Ops review without silently corrupting dispatch.

---

## 6. Transactional Outbox & BullMQ Queue Topology

### 6.1 Transactional Outbox Pattern
Whenever a critical PostgreSQL state change must trigger async side effects (dispatch, push notification, ledger posting, future WooCommerce webhook sync), the backend inserts a row into `outbox_events` **inside the same database transaction**. A lightweight polling/relay worker marks events processed and enqueues them into BullMQ. This guarantees **at-least-once event delivery** even if Redis or the Node.js process crashes immediately after a DB commit.

### 6.2 BullMQ Queues (`Redis-Queue` with `noeviction` + AOF)

| Queue Name | Purpose | Retry Policy | DLQ Behavior |
| :--- | :--- | :--- | :--- |
| `dispatch` | Order matching, offer creation, offer timeout cascades | 3 attempts, 1s fixed | Escalate delivery to `ESCALATED_OPS` + Ops alert |
| `notifications` | High-priority FCM offers, operational pushes, SMS OTPs | 3 attempts, exponential (2s, 6s, 18s) | Log failure; skip expired offers (`ttl` check before send) |
| `location-flush` | Micro-batch writes from Redis buffer to PG partitions | 5 attempts, exponential | Alert Ops; retain in Redis stream up to max cap |
| `earnings-ledger` | Async incentive recalculation & payout batch preparation | 5 attempts, exponential | Hold batch & alert Finance Admin |
| `payout-execution` | External payout provider API calls & status polling | 3 attempts (strict idempotency key) | Mark `MANUAL_RECONCILIATION_REQUIRED` |
| `integrations-inbound` | Future WooCommerce webhook ingestion | 5 attempts, exponential | Store in `webhook_inbox` as `DEAD_LETTER` for replay |
| `integrations-outbound` | Future WooCommerce REST status updates | 8 attempts, exponential | Mark failed in outbox & surface in Admin |

---

## 7. WebSocket Gateway Architecture (`RealtimeGatewayModule`)

- **Engine:** Socket.IO over NestJS WebSocket gateway with `@socket.io/redis-streams-adapter` (or `@socket.io/redis-adapter`) backed by `Redis-Live`.
- **Namespaces & Rooms:**
  - `/ws/rider`: Authenticated via rider JWT on handshake. Joins `rider:{riderId}` and (when active) `delivery:{deliveryId}`.
  - `/ws/admin`: Authenticated via admin JWT + RBAC role check. Joins `city:{cityId}:ops` for live fleet/order alerts.
- **Heartbeat & Stale Detection:** Ping interval 15s, timeout 10s. Disconnection does **not** immediately set a rider `OFFLINE` (riders pass through tunnels/elevators); instead, a background sweep marks idle riders `OFFLINE` only if both WebSocket heartbeat AND HTTP location pings are absent beyond the configured grace period (e.g., 120–180 seconds).
- **Nginx Configuration Requirements:** Enable HTTP/1.1 upgrade headers (`Upgrade`, `Connection "upgrade"`), long proxy read timeouts (`proxy_read_timeout 3600s`), and sticky session routing for Socket.IO handshakes.

---

## 8. Cross-Cutting Engineering Standards

- **Idempotency Middleware:** All mutating endpoints (`POST /offers/:id/accept`, `POST /deliveries/:id/events`, `POST /payouts/batches`, etc.) accept an `Idempotency-Key` header stored in Redis/PostgreSQL (24h window) returning the cached response on retries and `409 Conflict` if the same key is reused with a different payload.
- **Validation:** Global Zod validation pipe powered by `packages/validation`. Unknown/extra fields are stripped by default (`strict` or `strip` policy per endpoint).
- **Logging & Tracing:** Pino structured JSON logs with `requestId` / `correlationId`, `actorId`, `actorRole`, and automatic redaction of `authorization`, `otp`, `password`, `phone`, `address`, and `bankAccount` fields.
- **Health Checks:** `/health/live` (process up) and `/health/ready` (PostgreSQL, Redis-Live, Redis-Queue connectivity) for Docker/Kubernetes/Nginx readiness probes.
