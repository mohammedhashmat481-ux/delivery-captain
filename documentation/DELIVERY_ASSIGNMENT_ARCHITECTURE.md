# Intelligent Delivery Assignment & Rider Workload Protection Architecture

> **Product:** DeliveryCaptain  
> **Core Rule:** **Match the right job to the right rider at the right time — and NEVER overload a rider with incompatible jobs, unsafe weights, or unrelated restaurant chains.**

---

## 1. Supported Rider Job Types (`DeliveryJobType`)

The assignment engine orchestrates **6 distinct physical job types**, each with its own vehicle, SLA, and incompatibility rules:

| Job Type | Fulfilment Mode | Pickup → Drop | Key Characteristics |
| :--- | :--- | :--- | :--- |
| `INSTANT_FOOD` | Mode A | Restaurant → Customer | Strict time/temperature SLA; JIT dispatch synced to `prepEtaMins`; thermal bag required. |
| `LOCAL_STORE` | Mode B | Grocery/Retail Store → Customer | Moderate-to-heavy bag weight; optional cold/fragile flags; 1 store per job default. |
| `FIRST_MILE_HUB_COLLECTION` | Mode C | Seller Store(s) → Consolidation Hub | Scheduled pickup window; multi-parcel barcode scan; higher weight/volume capacity. |
| `HUB_LAST_MILE` | Mode C | Consolidation Hub → Customer(s) | Zone-grouped parcel route; OTP + mandatory POD photo for high-value items. |
| `REVERSE_RETURN_PICKUP` | Mode B/C | Customer → Store or Hub | Requires customer pickup OTP + QC photo checklist before pickup confirmation. |
| `RTO_RETURN_HANDOVER` | Mode B/C | Failed Drop → Store or Hub | Continuation of failed delivery requiring Store/Hub RTO handover OTP. |

---

## 2. Multi-Factor Matching & Scoring Pipeline

```mermaid
flowchart LR
    Job["Queued DeliveryJob\n(Category, Pickup, Drop,\nWeight, Volume, SLA, COD)"]
    Geo["1. Redis GEO Search\n(Progressive Radius:\n2km -> 4km -> 7km)"]
    Hard["2. Hard Eligibility &\nWorkload Protection Filters"]
    Score["3. Pluggable Scorer\n(IDispatchStrategy)\nETA + Prep Sync + Fairness"]
    Lock["4. Atomic Locking\nRedis SET NX PX +\nPG SELECT FOR UPDATE"]
    Offer["5. Offer Dispatch\n(WS + High-Priority FCM\n35s Countdown)"]
    Res{"Rider Response"}
    Done["ASSIGNED"]
    Next["Release Lock ->\nCascade Next Rider"]
    Ops["Max Retries ->\nESCALATED_OPS\n(Manual Admin Override)"]

    Job --> Geo --> Hard --> Score --> Lock --> Offer --> Res
    Res -- "Accept" --> Done
    Res -- "Reject / Timeout" --> Next --> Geo
    Next -- "Attempts Exhausted" --> Ops
```

### 2.1 Hard Eligibility Filters (Zero Exceptions Without Audited Ops Override)
A candidate rider is **excluded immediately** if ANY check fails:
1. **Verification & Status:** `kycStatus !== 'APPROVED'`, `accountStatus !== 'ACTIVE'`, or stale GPS heartbeat (> 90s old).
2. **Zone & Service Area:** Rider outside serviceable city/zone or pickup/drop distance exceeds mode cap.
3. **Vehicle Capability:** Package `weightGrams` > vehicle `maxWeightGrams`, or package dimensions exceed vehicle class (e.g., microwave/large carton excluded from `BICYCLE`/`TWO_WHEELER`; hot food requires `hasThermalBag = true` where enforced).
4. **COD Cash Cap Protection:** If `job.codAmountMinor > 0`, rider's `currentCodLiabilityMinor + job.codAmountMinor > rider.codCashLimitMinor` → excluded from COD offers until cash is deposited/settled.
5. **Prior Rejection Guard:** Rider already rejected or timed out an offer for this `deliveryJobId`.
6. **Active Offer Lock:** Redis `lock:rider:{riderId}` already held (prevents bombarding one rider with 2 simultaneous offer popups).

### 2.2 Rider Workload Protection & Job Compatibility Matrix

**A rider MUST NOT be assigned multiple incompatible jobs.**

| Current Active Job on Rider | Can Accept Additional `INSTANT_FOOD`? | Can Accept `LOCAL_STORE`? | Can Accept `FIRST_MILE` / `HUB_LAST_MILE`? | Can Accept `REVERSE_RETURN`? |
| :--- | :---: | :---: | :---: | :---: |
| **Idle (`ONLINE`)** | Yes | Yes | Yes | Yes |
| **`INSTANT_FOOD`** | **No by default** *(Future opt-in ONLY if same plaza ≤ 300m, same corridor, prep delta ≤ 5m, SLA safe)* | **NEVER** (food temperature & SLA risk) | **NEVER** | **NEVER** |
| **`LOCAL_STORE`** | **NEVER** | **No by default** (1 store/job default) | **NEVER** | **NEVER** |
| **`FIRST_MILE_HUB_COLLECTION`** | **NEVER** | **NEVER** | Yes — additional seller pickups bound for the **same Hub** within weight/volume cap | Yes — hub-bound returns within capacity |
| **`HUB_LAST_MILE`** | **NEVER** | **NEVER** | Route manifest assigned up to vehicle parcel/weight cap | Yes — same zone route within cap |
| **`REVERSE_RETURN_PICKUP`** | **NEVER** | **NEVER** | Hub-bound only | Same-zone reverse run within cap |

---

## 3. Scoring Factors (`IDispatchStrategy`)

Among all riders who pass hard eligibility and workload protection, the pluggable scorer ranks candidates using configurable weights per city & fulfilment mode:
- **Pickup Travel Time / Distance** (weighted highest for `INSTANT_FOOD` & `LOCAL_STORE`).
- **Food Prep Time Alignment (JIT):** For `INSTANT_FOOD`, prefers a rider whose estimated arrival time at the restaurant closely matches `sellerOrder.prepReadyAt` (avoiding both 15-minute unpaid rider waits and cold food sitting on counters).
- **Fairness / Idle Time:** Slight boost to eligible riders waiting longest without an order to prevent starvation.
- **Reliability Score:** Recent acceptance & on-time completion ratio (soft factor, not punitive lockout).
- **Hub / Route Affinity:** For `FIRST_MILE` and `HUB_LAST_MILE`, prefers riders already near the assigned `FulfilmentHub` or carrying parcels in the same zone cluster.

---

## 4. Concurrency, Failures, Cancellations & Manual Ops Overrides

### 4.1 Duplicate Assignment Prevention (3-Layer Atomicity)
1. **Redis Distributed Lock:** `SET lock:delivery_job:{jobId} {workerId} NX PX 45000` and `SET lock:rider:{riderId} {jobId} NX PX 45000`.
2. **PostgreSQL Row Lock:** On `POST /api/dc/v1/rider/offers/:offerId/accept`, backend executes `SELECT ... FOR UPDATE` on both `delivery_jobs` and `delivery_assignments`, verifying `status = 'OFFERED'`, `expires_at > NOW()`, and rider capacity.
3. **Database Unique Constraint:** Partial unique index on `delivery_assignments (delivery_job_id) WHERE status = 'OFFERED'` and `WHERE status = 'ACCEPTED'` makes double assignment mathematically impossible even under race conditions.

### 4.2 Offer Rejection, Timeout & Reassignment
- Rejection immediately releases `lock:rider:{riderId}`, marks `delivery_assignments.status = 'REJECTED'` (with reason code), and enqueues the next candidate in BullMQ.
- Delayed BullMQ timeout job (`offerTtlSeconds + 1s`) catches silent/offline devices, expires the offer, and cascades cleanly.
- After configurable `maxAttempts` (e.g., 5 offers or 5 minutes without acceptance), job transitions to `ESCALATED_OPS` and fires a real-time Coral alert on the DeliveryCaptain Operations Console.

### 4.3 Manual Operations Admin Override
- Dispatchers with `DISPATCHER` or `SUPER_ADMIN` role can manually assign or reassign an `ESCALATED_OPS` or stuck job to a specific online rider.
- The system still runs vehicle/capacity sanity warnings, requires a mandatory reason code, writes an immutable `dc_audit_logs` record, and pushes the assignment immediately via WebSocket + FCM.

### 4.4 Cancellation, Failed Delivery & Return-to-Origin (RTO)
- **Pre-Pickup Cancellation:** Releases rider immediately back to `ONLINE`, notifies rider via WS + FCM (`delivery.cancelled`), and optionally posts a small travel-compensation ledger entry if the rider already arrived at the store.
- **Failed Delivery at Drop:** Rider submits structured reason (`CUSTOMER_UNREACHABLE`, `WRONG_ADDRESS`, `CUSTOMER_REFUSED`) + call/photo evidence → Ops/policy confirms → transitions to `FAILED` → `RTO_EN_ROUTE` (for returnable retail/grocery) → Seller/Hub verifies **RTO Handover OTP** → `RTO_COMPLETED` (rider paid RTO return fee via ledger).
