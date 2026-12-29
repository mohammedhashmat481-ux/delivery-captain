# API Design — Unified Bellary Online Ecosystem

> **Phase:** Phase 0 — Planning and Architecture (Contract Specification Only — No Production Endpoints Created)  
> **Dual-Track API Strategy:**
> - **`/api/v1/*` (Existing Express Backend — Preserved):** Continues serving existing Bellary Online storefront & existing 12 Super Admin screens without breaking changes.
> - **`/api/v2/*` & `/ws/*` (New NestJS Modular Platform API):** Serves Delivery Partner Android App, Restaurant/Seller Web Panel, Extended Super Admin modules, Customer live tracking/auth upgrades, and Future External Commerce Integrations.

---

## 1. Global `/api/v2` API Standards

- **Validation & Types:** Shared Zod schemas (`packages/validation`) + TypeScript interfaces (`packages/shared-types`).
- **Headers:** `Authorization: Bearer <access_token>`, `Idempotency-Key: <uuid-v4>` (mandatory on state mutations), `X-Request-Id: <uuid-v4>`, `X-Device-Id`, `X-App-Version`.
- **Pagination:** Cursor-based (`cursor`, `limit`, `nextCursor`, `hasMore`) on live feeds (orders, ledger, notifications, audit logs).
- **Money & Time:** Integer minor units (`amountMinor`, `currencyCode: "INR"`) and ISO-8601 UTC timestamps (`serverTime` echoed in response `meta` for mobile offer countdown sync).
- **Error Envelope:** Deterministic machine codes (`{ error: { code, message, details, requestId } }`).

---

## 2. Preserved `/api/v1/*` Surface (Existing Bellary Online)

All audited `/api/v1/*` routes remain live and backward-compatible (`/categories`, `/products`, `/home-ads`, `/services`, `/offers/public`, `/coupons/validate`, `/delivery/check`, `/delivery/quote`, `/orders`, `/orders/track`, `/bookings`, `/returns`, and existing `/admin/*` CRUD routes).  
Targeted Phase 1 hardening patches (additive, non-breaking):
- Wire real payment gateway intent + verification webhook on `/orders` (replacing unverified auto-`PAID` behavior).
- Emit an `outbox_events` row inside the existing `POST /api/v1/orders` transaction.
- Enforce valid `OrderStatus` transition rules and stricter role checks on `/admin/orders/:id` and `/admin/reports/profit-loss`.

---

## 3. New `/api/v2` REST API Modules

### 3.1 Unified Authentication (`IdentityAuthModule`)
| Method | Endpoint | Audience | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v2/auth/otp/request` | Rider / Seller / Customer | Rate-limited SMS OTP dispatch (per-IP & per-phone caps). |
| `POST` | `/api/v2/auth/otp/verify` | Rider / Seller / Customer | Verify OTP, bind device, issue short-lived JWT + rotating refresh token. |
| `POST` | `/api/v2/auth/seller/login` | Seller Web | Email/phone + password/OTP login (`HttpOnly` refresh cookie). |
| `POST` | `/api/v2/auth/admin/login` & `/mfa/verify` | Super Admin | Upgraded Admin login with Argon2id/bcrypt + TOTP MFA + granular RBAC claims. |
| `POST` | `/api/v2/auth/refresh` | All | Rotate refresh token (revokes entire token family on reuse detection). |
| `POST` | `/api/v2/auth/logout` | All | Revoke active session, clear FCM token, auto-offline idle rider. |

### 3.2 Delivery Partner Android App (`/api/v2/rider/*`)
| Group | Endpoints | Notes |
| :--- | :--- | :--- |
| **Bootstrap & Duty** | `GET /rider/bootstrap`, `GET/PATCH /rider/profile`, `PUT /rider/device/push-token`, `POST /rider/duty/online`, `POST /rider/duty/offline` | `/bootstrap` returns authoritative state + server UTC time on launch/reconnect; `online` enforces `kycStatus === 'APPROVED'`. |
| **KYC & Vehicle** | `GET /rider/kyc/status`, `PUT /rider/kyc/vehicle`, `POST /rider/kyc/documents/upload-url`, `POST /rider/kyc/documents/confirm`, `POST /rider/kyc/submit` | Direct presigned PUT to private KMS-encrypted S3/GCS bucket. |
| **Location Fallback** | `POST /rider/location/batch` | Offline SQLite GPS buffer replay (max 100 points/batch); primary live GPS runs via WebSocket. |
| **Dispatch Offers** | `GET /rider/offers/active`, `POST /rider/offers/:offerId/accept` *(Idempotent)*, `POST /rider/offers/:offerId/reject` *(Idempotent)* | Atomic claim (`SELECT ... FOR UPDATE` + Redis lock); coarse area only pre-accept. |
| **Delivery Lifecycle** | `GET /rider/deliveries/active`, `GET /rider/deliveries/history`, `POST /rider/deliveries/:id/start-pickup`, `.../arrived-pickup`, `.../confirm-pickup`, `.../start-drop`, `.../arrived-drop`, `.../pod/upload-url`, `.../complete` (Delivery OTP + POD + COD confirmation), `.../report-failed`, `.../start-rto`, `.../complete-rto` (Seller RTO OTP) | Strict server state machine + geofence proximity checks + 5-attempt OTP cap + stage-gated customer PII. |
| **Earnings & Payouts** | `GET /rider/earnings/summary`, `GET /rider/earnings/ledger`, `GET /rider/incentives`, `GET/POST /rider/payout-accounts` (OTP re-auth), `GET /rider/payouts` | Displays earnings, incentives, COD cash-in-hand liability, and settlement history. |
| **Notifications & Support** | `GET /rider/notifications`, `PATCH /rider/notifications/:id/read`, `GET/POST /rider/support/tickets`, `POST /rider/support/tickets/:id/messages`, `POST /rider/support/sos` | Priority SOS flow linked to active delivery + live location. |

### 3.3 Restaurant & Seller Management Panel (`/api/v2/seller/*`)
| Group | Endpoints | Notes |
| :--- | :--- | :--- |
| **Onboarding & KYC** | `POST /seller/register`, `GET /seller/kyc/status`, `PUT /seller/kyc/business`, `POST /seller/kyc/documents/upload-url`, `POST /seller/kyc/documents/confirm`, `POST /seller/kyc/submit` | Supports `FOOD`, `GROCERY`, `RETAIL`, `ECOMMERCE` regulatory fields (FSSAI/GSTIN/PAN). |
| **Store & Multi-Branch** | `GET/PUT /seller/store`, `GET/POST/PUT /seller/branches`, `PATCH /seller/branches/:branchId/availability` (Open / Pause X mins / Close), `GET/POST/PATCH /seller/staff` | Each branch stores pinned GPS lat/lng, operating hours, and staff scoping. |
| **Catalog & Food Menu** | `GET/POST/PUT/DELETE /seller/menu-sections`, `GET/POST/PUT /seller/products`, `POST /seller/products/media-upload-url`, `PATCH /seller/branches/:branchId/inventory/:productId` (instant stock qty & Out-of-Stock toggle) | Writes cleanly into shared `Product`/`ProductVariant` + `BranchInventory`, logging `PriceHistory` automatically. |
| **Incoming Orders & Handover** | `GET /seller/branches/:branchId/orders/live`, `GET /seller/orders` (history), `GET /seller/orders/:orderId`, `POST /seller/orders/:orderId/accept` *(prepEtaMins)*, `POST /seller/orders/:orderId/reject` *(reasonCode)*, `POST /seller/orders/:orderId/status` (`PREPARING`/`PACKING`/`READY_FOR_PICKUP`), `POST /seller/orders/:orderId/rto-confirm` | Returns assigned rider details, live pickup ETA, and 4-digit Pickup Verification Code. |
| **Reports & Payouts** | `GET /seller/reports/sales`, `GET /seller/reports/commissions`, `GET /seller/ledger`, `GET/POST /seller/payout-accounts`, `GET /seller/payouts` | Full commission, GST, refund, and settlement batch transparency. |

### 3.4 Extended Super Admin Operations (`/api/v2/admin/*` — Granular RBAC + MFA)
| Group | Endpoints | Allowed Roles |
| :--- | :--- | :--- |
| **Rider Management & KYC** | `GET /admin/riders`, `GET /admin/riders/kyc-queue`, `GET /admin/riders/:id/documents/:docId/view-url` *(90s signed URL + audit log)*, `POST /admin/riders/:id/kyc-decision`, `PATCH /admin/riders/:id/status` (suspend/reactivate) | `KYC_REVIEWER`, `SUPER_ADMIN` |
| **Seller Management & KYC** | `GET /admin/sellers`, `GET /admin/sellers/kyc-queue`, `GET /admin/sellers/:id/documents/:docId/view-url`, `POST /admin/sellers/:id/kyc-decision`, `PATCH /admin/stores/:id/status`, `POST /admin/products/:id/moderate` | `KYC_REVIEWER`, `SUPER_ADMIN` |
| **Live Delivery & Dispatch** | `GET /admin/fleet/live`, `GET /admin/deliveries`, `POST /admin/deliveries/:id/assign`, `POST /admin/deliveries/:id/override` (audited OTP/geofence/RTO override), `CRUD /admin/cities`, `CRUD /admin/service-zones` | `DISPATCHER`, `SUPER_ADMIN` |
| **Pricing, Commissions & Payouts** | `CRUD /admin/rate-cards`, `CRUD /admin/commission-rules`, `CRUD /admin/incentives`, `POST /admin/payouts/batches`, `POST /admin/payouts/batches/:id/approve` *(Checker != Maker)*, `POST /admin/refunds/:id/execute` | `FINANCE_ADMIN`, `SUPER_ADMIN` |
| **Support, Analytics & Audit** | `GET/PATCH /admin/support/tickets`, `GET /admin/analytics/platform`, `GET /admin/audit-logs`, `CRUD /admin/roles` | Role-scoped (`SUPPORT_AGENT`, `FINANCE_ADMIN`, `SUPER_ADMIN`) |

### 3.5 External E-Commerce Integrations (Future Phase — `/api/v2/webhooks/*` & `/api/v2/partner/*`)
| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v2/webhooks/woocommerce/:channelId` | `X-WC-Webhook-Signature` (HMAC-SHA256) | Idempotent ingestion of WooCommerce orders into `webhook_inbox` → canonical delivery pipeline. |
| `POST` | `/api/v2/partner/deliveries/quote` | Partner API Key + HMAC | Distance/zone delivery fee & ETA quote for independent websites / external OMS. |
| `POST` | `/api/v2/partner/deliveries` | Partner API Key + HMAC + `Idempotency-Key` | Push external order directly into Bellary Online's rider dispatch fleet. |
| `GET` | `/api/v2/partner/deliveries/:externalOrderId` | Partner API Key + HMAC | Query live delivery status, rider ETA, and public tracking link. |
| `POST` | `/api/v2/partner/deliveries/:externalOrderId/cancel` | Partner API Key + HMAC | Pre-pickup cancellation sync. |
| `GET` | `/api/v2/admin/integrations/channels` & `/logs` & `/replay/:inboxId` | `SUPER_ADMIN` | Manage external store channels, inspect webhook/sync logs, replay DLQ events. |

---

## 4. WebSocket Real-Time Event Contract (`Socket.IO` over WSS)

All namespaces authenticate via JWT during handshake and scale horizontally across nodes via `Redis-Live` adapter.

| Namespace | Rooms | Key Server → Client Events | Key Client → Server Events |
| :--- | :--- | :--- | :--- |
| **`/ws/rider`** | `rider:{riderId}`, `delivery:{deliveryId}` | `offer.created` *(ack)*, `offer.cancelled`, `delivery.updated`, `delivery.cancelled` *(ack)*, `duty.forced_offline`, `session.revoked` | `location.ping` (throttled max 1/2s), `offer.seen` |
| **`/ws/seller`** | `branch:{branchId}` | `order.new` *(ack + audible alert)*, `order.cancelled`, `delivery.rider_assigned`, `delivery.rider_arrived_pickup`, `delivery.picked_up`, `delivery.rto_initiated` | `branch.subscribe`, `order.ack_seen` |
| **`/ws/admin`** | `city:{cityId}:ops` | `fleet.location_delta` (throttled 3–5s batches), `delivery.escalated`, `support.sos_alert`, `seller.sla_breach` | `city.subscribe` (RBAC city-scoped) |
| **`/ws/customer`** *(Future storefront live map)* | `order_track:{trackingToken}` | `order.status_changed`, `rider.location_update` (active drop leg only, scrubbed on delivery) | `track.subscribe` |

---

## 5. Layered Rate-Limiting Policy (Nginx Edge + Redis Sliding Window)

| Tier | Key | Target Policy (Config-Driven) |
| :--- | :--- | :--- |
| Auth OTP Request | IP + Phone | Max 3 OTPs / 10 min per phone; 20 req / 10 min per IP |
| OTP / Delivery OTP Verify | Phone / Delivery ID | Hard cap 5 failed attempts → temporary lock / Ops escalation |
| Rider & Seller General API | Authenticated User ID | 120–180 req / min burst |
| Rider GPS WebSocket / Batch | Rider ID | Max 1 WS ping / 2s; max 30 REST batches / min |
| Presigned Upload URLs | User ID | Max 20 URLs / 15 min |
| External Webhooks / Partner API | Channel ID + IP | Configurable per partner tier |
