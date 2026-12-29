# Order, Parcel, Shipment & Payment State Machines

> **Product:** DeliveryCaptain  
> **Core Rule:** **NEVER overload one universal `Order.status` column for every marketplace workflow.** Each operational entity owns a strict, server-enforced finite state machine; parent states are derived deterministically from child states inside database transactions.

---

## 1. Parent Customer Order (`CustomerOrderGroup`)

Represents the unified customer checkout across 1 or more sellers and fulfilment groups.

```mermaid
stateDiagram-v2
    [*] --> AWAITING_PAYMENT: Prepaid checkout created
    [*] --> CONFIRMED: Eligible COD checkout created
    AWAITING_PAYMENT --> CONFIRMED: Payment CAPTURED
    AWAITING_PAYMENT --> PAYMENT_FAILED: Payment failed / TTL expired
    CONFIRMED --> IN_PROGRESS: >=1 FulfilmentGroup active
    IN_PROGRESS --> PARTIALLY_DELIVERED: Some groups DELIVERED, others active
    IN_PROGRESS --> DELIVERED: All active groups DELIVERED
    PARTIALLY_DELIVERED --> DELIVERED: Remaining active groups DELIVERED
    CONFIRMED --> PARTIALLY_CANCELLED: Some SellerOrders cancelled, others active
    IN_PROGRESS --> PARTIALLY_CANCELLED: Partial cancel/reject
    PARTIALLY_CANCELLED --> PARTIALLY_DELIVERED: Some remaining delivered
    PARTIALLY_CANCELLED --> DELIVERED: All non-cancelled delivered
    CONFIRMED --> CANCELLED: All SellerOrders cancelled
    IN_PROGRESS --> CANCELLED: All SellerOrders cancelled/failed
    DELIVERED --> PARTIALLY_RETURNED: Partial Return completed
    DELIVERED --> RETURNED: All items returned
    PAYMENT_FAILED --> [*]
    CANCELLED --> [*]
    RETURNED --> [*]
```

**Derivation Rule:** `CustomerOrderGroup.status` is **never manually edited** — it is recomputed atomically whenever any child `FulfilmentGroup` or `SellerOrder` changes state. **It NEVER becomes `DELIVERED` while any non-cancelled child parcel/group is still in transit.**

---

## 2. Seller Order (`SellerOrder`)

Represents one seller branch's commercial and operational obligation within a `CustomerOrderGroup`.

```mermaid
stateDiagram-v2
    [*] --> PENDING_ACCEPTANCE: Checkout confirmed
    PENDING_ACCEPTANCE --> ACCEPTED: Seller accepts (sets prepEta / pack SLA)
    PENDING_ACCEPTANCE --> REJECTED_BY_SELLER: Seller rejects (reason code)
    PENDING_ACCEPTANCE --> AUTO_CANCELLED: Acceptance SLA expired
    ACCEPTED --> PREPARING_OR_PACKING: Kitchen cooking / warehouse packing
    PREPARING_OR_PACKING --> READY_FOR_HANDOVER: Food ready / Parcel packed & labeled
    READY_FOR_HANDOVER --> HANDED_OVER: Rider pickup code / Hub scan / Carrier scan
    HANDED_OVER --> COMPLETED: Linked shipment(s) DELIVERED
    HANDED_OVER --> RTO_IN_PROGRESS: Failed delivery returning to seller
    RTO_IN_PROGRESS --> RTO_RECEIVED: Seller confirms RTO OTP/scan
    ACCEPTED --> CANCELLED: Customer/Ops cancel before handover
    PREPARING_OR_PACKING --> CANCELLED: Ops cancel (cancellation fee policy)
    REJECTED_BY_SELLER --> [*]
    AUTO_CANCELLED --> [*]
    CANCELLED --> [*]
    COMPLETED --> [*]
    RTO_RECEIVED --> [*]
```

---

## 3. Fulfilment Group (`FulfilmentGroup`)

Represents a category-specific logistics unit (`INSTANT_DELIVERY`, `LOCAL_STORE_DELIVERY`, `HUB_CONSOLIDATED_SHIPMENT`, or `THIRD_PARTY_SHIPPING`) with its own customer ETA promise.

```mermaid
stateDiagram-v2
    [*] --> PLANNED: Created at checkout decomposition
    PLANNED --> AWAITING_SELLERS: Waiting on seller acceptance/packing
    AWAITING_SELLERS --> CONSOLIDATING_AT_HUB: Mode C — First parcel received at hub
    AWAITING_SELLERS --> READY_FOR_DISPATCH: Mode A/B/D — Ready for rider or carrier
    CONSOLIDATING_AT_HUB --> READY_FOR_DISPATCH: All parcels arrived OR cutoff partial split
    READY_FOR_DISPATCH --> IN_TRANSIT: Shipment / DeliveryJob picked up
    IN_TRANSIT --> PARTIALLY_DELIVERED: Mode C split shipment — 1st shipment delivered
    IN_TRANSIT --> DELIVERED: All non-cancelled shipments delivered
    PARTIALLY_DELIVERED --> DELIVERED: Remaining shipments delivered
    IN_TRANSIT --> FAILED_OR_RTO: All shipments failed/returned
    PLANNED --> CANCELLED: All child SellerOrders cancelled
    AWAITING_SELLERS --> CANCELLED: All child SellerOrders cancelled
    DELIVERED --> [*]
    FAILED_OR_RTO --> [*]
    CANCELLED --> [*]
```

---

## 4. Hub Parcel (`HubParcel` — Used in Mode C & Multi-Parcel Retail)

Tracks every physical scannable package leaving a seller branch.

```mermaid
stateDiagram-v2
    [*] --> CREATED: Seller generates parcel barcode/label
    CREATED --> PICKED_UP_FIRST_MILE: First-mile rider scans / Seller drops at hub
    PICKED_UP_FIRST_MILE --> RECEIVED_AT_ORIGIN_HUB: Hub inbound barcode scan
    RECEIVED_AT_ORIGIN_HUB --> SORTED_FOR_CONSOLIDATION: Placed in order consolidation bin
    RECEIVED_AT_ORIGIN_HUB --> IN_HUB_TRANSFER: Linehaul manifest to destination hub
    IN_HUB_TRANSFER --> RECEIVED_AT_DEST_HUB: Destination hub inbound scan
    RECEIVED_AT_DEST_HUB --> SORTED_FOR_CONSOLIDATION: Placed in bin
    SORTED_FOR_CONSOLIDATION --> CONSOLIDATED_IN_SHIPMENT: Linked to outbound Shipment
    CONSOLIDATED_IN_SHIPMENT --> DISPATCHED_OUTBOUND: Outbound manifest scan
    DISPATCHED_OUTBOUND --> DELIVERED: Parent Shipment delivered
    DISPATCHED_OUTBOUND --> RTO_AT_HUB: Failed delivery returned to hub
    RTO_AT_HUB --> RETURNED_TO_SELLER: Seller RTO confirmation
    CREATED --> CANCELLED: Cancelled pre-pickup
    RECEIVED_AT_ORIGIN_HUB --> DAMAGED_OR_LOST: Hub exception logged (Ops + Refund)
    DELIVERED --> [*]
    RETURNED_TO_SELLER --> [*]
    DAMAGED_OR_LOST --> [*]
    CANCELLED --> [*]
```

---

## 5. Outbound Shipment (`Shipment`)

Represents one physical outbound transport unit delivered to the customer (either via DeliveryCaptain Last-Mile `DeliveryJob` or via `CarrierShipment` 3PL courier).

```mermaid
stateDiagram-v2
    [*] --> CREATED: Ready for outbound dispatch
    CREATED --> LABEL_GENERATED: Carrier AWB / DeliveryCaptain manifest ready
    LABEL_GENERATED --> PICKED_UP_OR_DISPATCHED: Handed to Rider or 3PL Carrier
    PICKED_UP_OR_DISPATCHED --> IN_TRANSIT: Moving through network / en route
    IN_TRANSIT --> OUT_FOR_DELIVERY: Last-mile rider or carrier out for drop
    OUT_FOR_DELIVERY --> DELIVERED: Delivery OTP / Carrier POD verified
    OUT_FOR_DELIVERY --> DELIVERY_ATTEMPT_FAILED: Customer unreachable / refused
    DELIVERY_ATTEMPT_FAILED --> OUT_FOR_DELIVERY: Re-attempt scheduled (Mode C/D)
    DELIVERY_ATTEMPT_FAILED --> RTO_INITIATED: Max attempts reached / refused
    RTO_INITIATED --> RTO_DELIVERED: Returned to hub/seller
    CREATED --> CANCELLED: Cancelled pre-dispatch
    LABEL_GENERATED --> CANCELLED: Cancelled pre-pickup
    DELIVERED --> [*]
    RTO_DELIVERED --> [*]
    CANCELLED --> [*]
```

---

## 6. Rider Delivery Job (`DeliveryJob`)

Represents one concrete physical task assigned to a DeliveryCaptain Rider (`INSTANT_FOOD`, `LOCAL_STORE`, `FIRST_MILE_HUB_COLLECTION`, `HUB_LAST_MILE`, or `REVERSE_RETURN_PICKUP`).

```mermaid
stateDiagram-v2
    [*] --> QUEUED: Eligible for dispatch
    QUEUED --> OFFERED: Atomic lock + offer sent (35s TTL)
    OFFERED --> QUEUED: Rejected / Expired (cascade)
    OFFERED --> ASSIGNED: Rider accepts atomically
    QUEUED --> ESCALATED_OPS: Max attempts exhausted
    ESCALATED_OPS --> ASSIGNED: Manual Ops Admin assignment
    ASSIGNED --> EN_ROUTE_TO_PICKUP: Rider starts leg
    EN_ROUTE_TO_PICKUP --> ARRIVED_AT_PICKUP: Geofence validated
    ARRIVED_AT_PICKUP --> PICKED_UP: Pickup code / Parcel barcode scan
    PICKED_UP --> EN_ROUTE_TO_DROP: Rider en route to drop/hub
    EN_ROUTE_TO_DROP --> ARRIVED_AT_DROP: Geofence validated
    ARRIVED_AT_DROP --> COMPLETED: Delivery OTP / Hub inbound scan / POD (+ COD)
    ARRIVED_AT_DROP --> FAILED: Customer unreachable/refused (Ops/Policy)
    FAILED --> RTO_EN_ROUTE: Returning item to store/hub
    RTO_EN_ROUTE --> RTO_COMPLETED: Store/Hub RTO OTP verified
    QUEUED --> CANCELLED: Pre-pickup cancellation
    OFFERED --> CANCELLED: Pre-pickup cancellation
    ASSIGNED --> CANCELLED: Pre-pickup cancellation
    EN_ROUTE_TO_PICKUP --> CANCELLED: Pre-pickup cancellation
    ARRIVED_AT_PICKUP --> CANCELLED: Pre-pickup cancellation
    COMPLETED --> [*]
    RTO_COMPLETED --> [*]
    CANCELLED --> [*]
```

---

## 7. Payment (`PaymentTransaction`) & Refund (`RefundTransaction`)

```mermaid
stateDiagram-v2
    state "PaymentTransaction" as P {
        [*] --> INITIATED: Gateway order created
        INITIATED --> AUTHORIZED: Bank auth received
        AUTHORIZED --> CAPTURED: Verified HMAC webhook
        INITIATED --> CAPTURED: Direct capture webhook
        INITIATED --> FAILED: Declined / Timeout
        CAPTURED --> PARTIALLY_REFUNDED: Sum(refunds) < captured
        PARTIALLY_REFUNDED --> REFUNDED: Sum(refunds) == captured
        CAPTURED --> REFUNDED: Full refund settled
        FAILED --> [*]
        REFUNDED --> [*]
    }
    state "RefundTransaction" as R {
        [*] --> REQUESTED: Auto-reject / Cancel / Return approved
        REQUESTED --> PROCESSING: Submitted to Gateway (Idempotency Key)
        PROCESSING --> SUCCEEDED: Gateway refund webhook confirmed
        PROCESSING --> FAILED: Gateway error (Retry / Finance Escalation)
        FAILED --> PROCESSING: Manual Finance retry
        SUCCEEDED --> [*]
    }
```

---

## 8. Cross-Entity Invariants & Bellary Online Sync Rules

1. **Bellary Online Compatibility Mapping:** Whenever Bellary Online's `public."Order"` is linked to DeliveryCaptain, DeliveryCaptain projects an honest summary back to Bellary Online (`PLACED`, `PAYMENT_CONFIRMED`, `PROCESSING`, `PACKED`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`) while Bellary Online's upgraded tracking UI reads per-group progress directly from `GET /api/dc/v1/tracking/{trackingToken}`.
2. **Idempotent Transition Audit:** Every state change on all 8 entities appends an immutable event row (`*_events` / `dc_audit_logs`) with `actorType`, `actorId`, `fromState`, `toState`, `reasonCode`, and UTC timestamp inside the same DB transaction.
3. **No Invalid Backward Jumps:** Terminal states (`DELIVERED`, `COMPLETED`, `RTO_COMPLETED`, `CANCELLED`, `REFUNDED`, `SUCCEEDED`) can never transition backward; financial corrections after completion happen strictly via new `ReturnRequest` + `RefundTransaction` + compensating `LedgerTransaction` entries.
