# Integration Architecture — Existing Bellary Online & Future E-Commerce Channels

> **Phase:** Phase 0 — Planning and Architecture (No Integrations Implemented Yet)  
> **Scope:** (1) Internal integration between Existing Bellary Online (`frontend/` + Express `backend/`), New Seller Panel, New Rider Android App, and Extended Super Admin; and (2) Modular external integration architecture for **WooCommerce**, **Independent E-Commerce Websites**, and **External OMS** via REST APIs and Webhooks.

---

## 1. Internal Integration: Bridging Existing Bellary Online Without Breaking Production

### 1.1 Reverse Proxy Routing (Nginx Single Domain / Subdomain Strategy)
All four applications share clean origin routing via Nginx (changes applied only in Phase 1+ staging/production, NEVER in Phase 0):

| Route / Host | Target Service | Purpose |
| :--- | :--- | :--- |
| `https://bellaryonline.qelvora.in/` | Existing `frontend/dist` | Customer storefront (BellaryNow) |
| `https://bellaryonline.qelvora.in/admin/*` | Existing `frontend/dist` | Preserved Super Admin Panel (extended with new Ops/KYC/Payout tabs) |
| `https://bellaryonline.qelvora.in/api/v1/*` | Existing Express API (`:5000`) | Preserved customer catalog, checkout, bookings, returns, legacy admin routes |
| `https://bellaryonline.qelvora.in/api/v2/*` | New NestJS Platform API (`:5100`) | Rider, Seller, Dispatch, Delivery, Ledger, Payouts, Extended Admin & Webhooks |
| `https://bellaryonline.qelvora.in/ws/*` | New NestJS Socket.IO Gateway (`:5100`) | Real-time WebSockets (`/ws/rider`, `/ws/seller`, `/ws/admin`, `/ws/customer`) |
| `https://seller.bellaryonline.qelvora.in` (or `/seller/*`) | New `apps/seller-web` | Restaurant & Seller Management Panel |

### 1.2 Order Synchronization Between Existing Express API & New Delivery Platform
When a customer places an order on the existing Bellary Online website (`POST /api/v1/orders`):
1. **Minimal Additive Hook (Phase 1+):** Inside the existing `prisma.$transaction`, the order records its `storeId`/`branchId` (defaulting to the *BellaryNow Flagship Store* for legacy catalog items) and writes a single lightweight row into the shared PostgreSQL **`outbox_events`** table (`eventType: 'ORDER_PLACED'`, `aggregateId: order.id`).
2. **Zero Coupling / Zero Latency Added to Checkout:** The Express checkout API does **not** make synchronous HTTP calls to NestJS or BullMQ. Even if the delivery worker is restarting, the customer checkout succeeds atomically in PostgreSQL and the Outbox Relay picks up the event within ~1 second once workers resume.
3. **Bi-Directional Status Mapping:** Because Bellary Online's Customer Website (`TrackOrderPage.tsx`) and existing Super Admin (`AdminOrdersPage.tsx`) read `Order.status` (`OrderStatus` enum), the new `DeliveryLifecycleModule` automatically maps fine-grained seller & rider events back onto `Order.status` inside the same database transaction:

| Seller / Rider Granular Event | Synced `Order.status` (Customer-Visible) | Synced Customer Tracking Metadata |
| :--- | :--- | :--- |
| Order placed (COD) / Payment verified | `PLACED` / `PAYMENT_CONFIRMED` | Order confirmation + Delivery OTP generated |
| Seller accepts / starts preparing (`SELLER_ACCEPTED`, `PREPARING`) | `PROCESSING` | Prep ETA shown to customer |
| Seller marks `READY_FOR_PICKUP` / `PACKED` | `PACKED` | "Order ready — matching nearby delivery partner" |
| Rider accepts & starts pickup (`ASSIGNED`, `EN_ROUTE_TO_PICKUP`) | `PACKED` (or `SHIPPED` for retail) | Assigned rider name + ETA to store |
| Rider confirms pickup (`PICKED_UP`, `EN_ROUTE_TO_DROP`) | `OUT_FOR_DELIVERY` | Live rider location stream + Delivery OTP displayed |
| Rider verifies Delivery OTP (`DELIVERED`) | `DELIVERED` | Delivery timestamp + POD summary |
| Seller rejects / Customer cancels pre-pickup | `CANCELLED` | Stock restored + refund triggered if prepaid |
| Failed delivery / RTO | `CANCELLED` (or new `RETURNED` sub-status on `Delivery`) | Operations & Seller notified; RTO workflow tracked on `Delivery` |

This preserves **100% backward compatibility** with existing `TrackOrderPage.tsx` and `AdminOrdersPage.tsx` while powering rich Swiggy/Zomato live tracking as the storefront upgrades!

### 1.3 Media Storage Unification
- Existing product/ad images in `backend/uploads/` continue to be served via `/uploads/*` without breaking existing URLs.
- All **new** media uses cloud/S3-compatible Object Storage:
  - **Public/CDN Bucket:** New seller product/menu images, store logos, and banners.
  - **Strictly Private Encrypted Bucket (SSE-KMS):** Rider KYC documents, Seller FSSAI/GST/PAN/Bank documents, and Proof-of-Delivery (POD) photos — accessed solely via short-lived presigned URLs.

---

## 2. External E-Commerce & OMS Integration Architecture (Future Phase)

To allow **WooCommerce stores**, **independent e-commerce websites** (Shopify, custom React/PHP/Node stores), and **external Order Management Systems (OMS)** to plug into Bellary Online's shared delivery fleet without touching core delivery code, all external channels connect through an **Anti-Corruption Integration Layer** (`ExternalIntegrationsModule`).

```mermaid
flowchart LR
    subgraph External["External Commerce Systems"]
        WC["WooCommerce Stores\n(Webhooks + WC REST API)"]
        Indep["Independent Websites\n(Signed Partner REST API)"]
        OMS["External ERP / OMS\n(API Key + Webhook Push)"]
    end

    subgraph Edge["Ingress & Security"]
        Verify["Raw-Body HMAC-SHA256 Verifier\n+ Replay Window Check\n+ Per-Channel Rate Limit"]
    end

    subgraph AntiCorruption["ExternalIntegrationsModule"]
        Inbox[("webhook_inbox\n(Idempotent Raw Log)")]
        Adapters["Channel Adapters\n(WooCommerceAdapter,\nGenericPartnerApiAdapter)"]
        Canonical["Canonical Delivery Command\n(Common Order + Delivery Pipeline)"]
        SyncWorker["Outbound Status Sync Worker\n(BullMQ + Exponential Backoff + DLQ)"]
    end

    subgraph Core["Core Delivery & Fleet Engine"]
        CoreDeliv["DeliveriesModule + DispatchModule\n(Same Rider Fleet & Tracking)"]
    end

    WC -- "POST /api/v2/webhooks/woocommerce/:channelId" --> Verify
    Indep -- "POST /api/v2/partner/deliveries" --> Verify
    OMS -- "POST /api/v2/partner/deliveries" --> Verify

    Verify --> Inbox --> Adapters --> Canonical --> CoreDeliv
    CoreDeliv -- "Outbox Domain Events\n(assigned, picked_up, delivered, failed, rto)" --> SyncWorker
    SyncWorker -- "WC REST API / Signed Partner Webhooks" --> External
```

---

## 3. External Integration Core Capabilities

### 3.1 Order Source Identification & External ID Mapping
- Every external integration tenant is registered in `integration_channels` with: `id`, `channelType` (`WOOCOMMERCE`, `PARTNER_REST_API`, `EXTERNAL_OMS`), `linkedStoreId`, `linkedBranchId`, `cityId`, encrypted webhook signing secret (`webhookSecretEnc`), encrypted outbound API credentials (`apiCredentialsEnc`), and `isActive`.
- Every ingested order is tagged with:
  - `Order.sourceType` (`BELLARY_ONLINE`, `WOOCOMMERCE`, `PARTNER_API`, `MANUAL_ADMIN`)
  - `ExternalOrderLink` mapping `(channelId, externalOrderId) ↔ (orderId, deliveryId)` with a **unique database constraint on `(channelId, externalOrderId)`** preventing duplicate deliveries across webhook retries.

### 3.2 Inbound Ingestion Patterns
1. **WooCommerce Webhooks (`POST /api/v2/webhooks/woocommerce/:channelId`):**
   - Preserves raw HTTP body bytes before JSON parsing.
   - Verifies `X-WC-Webhook-Signature` (`Base64(HMAC-SHA256(rawBody, channelSecret))`) using constant-time comparison (`crypto.timingSafeEqual`).
   - Checks `X-WC-Webhook-Delivery-ID` and `X-WC-Webhook-Topic` (`order.created`, `order.updated`, `order.cancelled`).
   - Persists raw payload immediately into `webhook_inbox` (unique on `channelId + externalDeliveryId`) and returns `200 OK` fast (< 100ms) so WooCommerce never times out or disables the webhook.
   - BullMQ `integrations-inbound` worker asynchronously maps WooCommerce shipping address, items, payment mode (prepaid vs COD), and coordinates (geocoding via cached Maps adapter if missing) into a canonical `Delivery` entering the common dispatch queue.
2. **Independent Websites & External OMS (`POST /api/v2/partner/deliveries`):**
   - Authenticated via scoped API Key + HMAC request signature (`X-Partner-Key`, `X-Partner-Timestamp`, `X-Partner-Signature`) + mandatory `Idempotency-Key` header.
   - Supports quoting (`POST /api/v2/partner/deliveries/quote`), creating delivery orders, cancelling pre-pickup, and querying live status + tracking link (`GET /api/v2/partner/deliveries/:externalOrderId`).

### 3.3 Outbound Status & Tracking Synchronization
- Whenever a linked delivery changes state (`ASSIGNED`, `ARRIVED_AT_PICKUP`, `PICKED_UP`, `OUT_FOR_DELIVERY`, `DELIVERED`, `FAILED_DELIVERY`, `RTO_COMPLETED`, `CANCELLED`):
  1. Core `DeliveryLifecycleModule` writes an outbox event (knowing nothing about WooCommerce or partner formats).
  2. `integrations-outbound` BullMQ worker formats the status update:
     - **For WooCommerce:** Calls WooCommerce REST API (`PUT /wp-json/wc/v3/orders/{id}` + order note with tracking URL, rider status, and POD/OTP confirmation timestamp).
     - **For Independent Websites / OMS:** Sends a signed HTTPS webhook (`X-Bellary-Signature: sha256=...`, `X-Bellary-Event-Id`, `X-Bellary-Timestamp`) to the partner's callback URL, including live tracking URL and status timeline.
  3. **Live Tracking Embed Link:** Partners receive a tokenized public tracking URL (`https://bellaryonline.qelvora.in/track/live/{trackingToken}`) allowing their customers to view live rider progress without exposing Bellary Online's internal APIs.

### 3.4 Retry Handling, Dead-Letter Queues & Integration Logs
- **Inbound Retries:** Transient mapping/geocoding failures retry 5 times with exponential backoff (`5s, 20s, 60s, 300s, 900s`). Permanent schema/address errors move to `webhook_inbox.status = 'DEAD_LETTER'` and alert Operations Admin for one-click replay after fixing mapping/address.
- **Outbound Retries:** External store downtime retries up to 8 times across ~6 hours with jittered exponential backoff; all attempts (HTTP status, latency, redacted response snippet, error code) are recorded in `integration_delivery_logs` visible in Super Admin.
- **Circuit Breaker:** If an external partner endpoint fails continuously (e.g., > 20 consecutive 5xx/timeouts), outbound calls trip a per-channel circuit breaker so slow third-party servers never block BullMQ workers serving healthy stores.
