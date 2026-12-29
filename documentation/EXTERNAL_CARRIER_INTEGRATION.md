# External Carrier & Third-Party E-Commerce Integration Architecture (`MODE D`)

> **Product:** DeliveryCaptain  
> **Core Rule:** **NEVER hardcode a single courier provider or a single e-commerce platform.** Both outbound shipping carriers (Shiprocket, Delhivery, BlueDart, Shadowfax, Porter, local couriers) and inbound commerce channels (Bellary Online, WooCommerce, independent websites, external OMS) connect through pluggable, contract-enforced adapter interfaces.

---

## 1. Dual-Direction Integration Architecture

```mermaid
flowchart LR
    subgraph Inbound["Inbound Commerce Channels"]
        BO["Bellary Online\n(Outbox Connector)"]
        WC["WooCommerce Stores\n(Signed Webhooks + WC REST)"]
        Indep["Independent Websites / OMS\n(Signed Partner REST API)"]
    end

    subgraph Core["DeliveryCaptain Core Platform"]
        InGate["HMAC Verifier +\nwebhook_inbox (Idempotent)"]
        OrderOrch["Canonical Order &\nFulfilment Engine"]
        CarrierSel["Carrier Selection Engine\n(Cost, SLA, PIN Serviceability,\nCOD, Weight, Reliability)"]
        OutSync["Outbound Status Sync Worker\n(BullMQ + Backoff + DLQ)"]
    end

    subgraph Carriers["Outbound Pluggable Carrier Adapters (ICarrierAdapter)"]
        C1["Adapter: Shiprocket"]
        C2["Adapter: Delhivery"]
        C3["Adapter: BlueDart / Xpressbees"]
        C4["Adapter: Local / Custom 3PL"]
    end

    BO --> OrderOrch
    WC --> InGate --> OrderOrch
    Indep --> InGate
    OrderOrch --> CarrierSel
    CarrierSel --> C1
    CarrierSel --> C2
    CarrierSel --> C3
    CarrierSel --> C4

    C1 -. "Carrier Webhooks / Poll" .-> InGate
    C2 -. "Carrier Webhooks / Poll" .-> InGate
    OrderOrch -- "Outbox Events" --> OutSync
    OutSync -- "WC REST / Partner Webhooks" --> Inbound
```

---

## 2. Pluggable Outbound Carrier Adapter Interface (`ICarrierAdapter`)

Every third-party courier integration implements a single TypeScript interface inside `apps/api/src/modules/carriers/`:

```text
ICarrierAdapter:
  - checkServiceability(pickupPin, dropPin, weightGrams, dimensions, codAmountMinor)
      -> { serviceable, estimatedDaysMin, estimatedDaysMax, estimatedChargeMinor, codSupported }
  - createShipment(shipmentPayload, idempotencyKey)
      -> { carrierOrderId, awbNumber, labelPdfBytesOrUrl, manifestId, chargeMinor }
  - cancelShipment(awbNumber, reason)
      -> { cancelled, message }
  - createReversePickup(returnPayload, idempotencyKey)
      -> { reverseAwbNumber, labelPdfBytesOrUrl, scheduledPickupAt }
  - verifyWebhookSignature(rawBodyBytes, headers, webhookSecret)
      -> boolean
  - parseTrackingWebhook(rawPayload)
      -> NormalizedCarrierEvent[]
  - fetchTrackingStatus(awbNumber)   // Fallback polling when carrier webhooks drop
      -> NormalizedCarrierEvent[]
```

### Carrier Status Normalization
Every courier uses different proprietary status names (e.g., *"Manifested"*, *"Bagged"*, *"In-Transit"*, *"OFD"*, *"UD-Customer Not Available"*, *"RTO-Delivered"*). Each adapter maps proprietary strings into DeliveryCaptain's canonical `ShipmentStatus`:
- `LABEL_GENERATED` → `PICKED_UP_OR_DISPATCHED` → `IN_TRANSIT` → `OUT_FOR_DELIVERY` → `DELIVERED` / `DELIVERY_ATTEMPT_FAILED` / `RTO_INITIATED` / `RTO_DELIVERED`.
- Both `raw_status` and `normalized_status` are persisted in `carrier_tracking_events` with `UNIQUE(carrier_shipment_id, external_event_id)` for strict idempotency and auditability.

---

## 3. Outbound Shipment & Label Lifecycle (Mode D)

1. **Serviceability & Selection:** At checkout quote (and confirmed at packing), `CarrierSelectionService` queries active `Carriers` for the route (cached by `(originPin, destPin, weightSlab, cod)` in `Redis-Live` to reduce external API calls) and selects the best carrier by Seller preference, cost, SLA, or fallback priority.
2. **Shipment Creation (Idempotent):** When Seller marks `SellerOrder` packed, BullMQ `carrier-dispatch` worker invokes `adapter.createShipment(..., idempotencyKey = 'ship:{shipmentId}')`:
   - Stores `awb_number` (unique), `carrier_order_id`, and `shipping_charge_minor` in `carrier_shipments`.
   - Downloads the shipping label PDF and saves it into DeliveryCaptain's **private S3/GCS bucket** (`label_storage_key`) so Sellers can reprint labels via short-lived presigned URLs even if the courier's temporary URL expires!
3. **Webhook + Polling Hybrid Tracking:**
   - Primary updates arrive via `POST /api/dc/v1/webhooks/carriers/:carrierCode` (verified with raw-body constant-time HMAC signature, persisted in `webhook_inbox`, processed asynchronously via BullMQ).
   - A safety-net BullMQ poller checks any active `carrier_shipments` whose `last_synced_at` is stale (> 4–6 hours) so dropped carrier webhooks never leave orders stuck.
4. **Cancellation & Return Synchronization:**
   - Pre-pickup customer cancellation invokes `adapter.cancelShipment(awbNumber)` and voids the AWB before refunding.
   - Approved item returns in Mode D zones invoke `adapter.createReversePickup(...)`, linking the reverse AWB to `reverse_shipments` and tracking until the seller receives the returned parcel.

---

## 4. Inbound External Commerce Integrations (WooCommerce & Independent Websites)

### 4.1 WooCommerce Integration Adapter
- **Onboarding:** Ops Admin registers a WooCommerce store in `integration_channels` (Store URL, encrypted WooCommerce REST Consumer Key/Secret, Webhook Secret, default `FulfilmentMode` preference, linked `store_branch_id`, and service city).
- **Inbound Order Webhook (`POST /api/dc/v1/webhooks/woocommerce/:channelId`):**
  1. Preserves raw request bytes before JSON parsing.
  2. Verifies `X-WC-Webhook-Signature` (`Base64(HMAC-SHA256(rawBody, secret))`) using `crypto.timingSafeEqual`.
  3. Persists raw payload in `webhook_inbox` (`UNIQUE(channel_id, external_delivery_id)`) and responds `200 OK` immediately.
  4. BullMQ `integrations-inbound` worker translates WooCommerce order into a canonical `CustomerOrderGroup` + `SellerOrder` + `FulfilmentGroup` (`source_type = 'WOOCOMMERCE'`, `UNIQUE(source_channel_id, external_order_ref)`), geocoding the drop address via cached Maps adapter if lat/lng are absent.
  5. Order enters DeliveryCaptain's normal Mode A/B local fleet OR Mode D 3PL carrier workflow seamlessly!
- **Outbound Status Sync:** DeliveryCaptain outbox events (`ASSIGNED`, `PICKED_UP`, `OUT_FOR_DELIVERY`, `DELIVERED`, `RTO_DELIVERED`, `CANCELLED`) trigger BullMQ `integrations-outbound` jobs calling WooCommerce REST API (`PUT /wp-json/wc/v3/orders/{id}` + order note with tracking link & AWB/OTP confirmation).

### 4.2 Independent Websites & External OMS (`Partner REST API`)
- Authenticated via `X-Partner-Key` + `X-Partner-Timestamp` (±5 min replay guard) + `X-Partner-Signature` (`HMAC-SHA256`) + mandatory `Idempotency-Key`.
- Exposes: `POST /api/dc/v1/partner/quote`, `POST /api/dc/v1/partner/orders`, `GET /api/dc/v1/partner/orders/:externalRef`, `POST /api/dc/v1/partner/orders/:externalRef/cancel`, plus signed outbound tracking webhooks to the partner's callback URL.

---

## 5. Reliability, Retries, Circuit Breakers & Dead-Letter Queues

- **Exponential Backoff with Jitter:** Outbound carrier and WooCommerce sync calls retry up to 8 times across 6 hours on HTTP 429 / 5xx / network timeouts.
- **Per-Channel & Per-Carrier Circuit Breaker:** Trips after consecutive failures so a downed courier API or slow WooCommerce site never blocks BullMQ workers handling healthy orders.
- **Dead-Letter Queue & Ops Replay:** Permanently failed inbound webhooks or outbound sync jobs land in `DEAD_LETTER` inside `webhook_inbox` / `integration_delivery_logs`, surfaced in DeliveryCaptain Operations Console with one-click inspect & replay.
