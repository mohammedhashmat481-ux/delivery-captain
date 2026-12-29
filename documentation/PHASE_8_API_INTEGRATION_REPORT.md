# PHASE 8 — API INTEGRATION REPORT

**Project:** DeliveryCaptain  
**API Prefix:** `/api/dc/v1/`  
**Status:** Verified Locally (Hermetic Fastify HTTP Integration Suite + Production DI Wiring)

---

## 1. Existing Endpoints Reused (Zero Duplication)

| Endpoint | Phase Origin | Reused By |
|---|---|---|
| `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | Phase 1B/2 | Customer Web & Customer Android session auth & token rotation |
| `GET /categories`, `GET /categories/:categoryId` | Phase 3 | Backend-driven category browsing |
| `POST /checkout/preview` | Phase 4 | Authoritative server-side multi-seller pricing, Modes A/B/D routing, per-delivery COD & ETAs |
| `POST /checkout` (delegated internally by `/customer/checkout`) | Phase 4 | Atomic multi-seller `CustomerOrderGroup`, `SellerOrder`, `FulfilmentGroup` & stock reservation |
| `GET /orders`, `GET /orders/:orderGroupId`, `GET /orders/:orderGroupId/tracking` | Phase 4 | Customer order history & base order tracking |
| `GET /customer/orders/:orderGroupId/shipments` | Phase 7 | Mode D third-party courier tracking timelines |

---

## 2. New Phase 8 Endpoints Created (`CustomerExperienceModule`)

### Public Storefront & Discovery (`/api/dc/v1/storefront`)
- `GET /storefront/home?city=&pincode=` — Categories, approved active sellers, popular purchasable products, and vertical sections (`FOOD`, `GROCERY`, `VEGETABLES_FRUITS`, `MILK_ESSENTIALS`, `FASHION`, `ELECTRONICS`, `GENERAL_RETAIL`). Zero hardcoded fake products or fake offers.
- `GET /storefront/sellers` & `GET /storefront/sellers/:sellerId` — Approved active sellers, open branches, and available products.
- `GET /storefront/products?search=&categoryId=&vertical=&sellerId=&sortBy=&sortOrder=&inStockOnly=` — Live search/filter/sort backed by real `InventoryRepository` stock & `FulfilmentRoutingService`.
- `GET /storefront/products/:productId` — Product detail, approved images, variants, live stock, seller branches, and backend-derived fulfilment mode.

### Customer Self-Service Auth & Profile (`/api/dc/v1/customer`)
- `POST /customer/auth/register` — Strictly assigns `RoleCode.CUSTOMER` (never accepts role from client), rate-limited, creates `CustomerProfile`, emits welcome notification, and returns `AuthService` token bundle.
- `POST /customer/auth/password-reset/request` — Rate-limited, anti-enumeration generic response via `MockSmsAdapter` (never exposes plaintext OTP).
- `GET /customer/profile` & `PATCH /customer/profile` — Own customer profile & notification preferences.

### Saved Addresses (`/api/dc/v1/customer/addresses`)
- `GET /customer/addresses`, `POST /customer/addresses`, `PATCH /customer/addresses/:addressId`, `POST /customer/addresses/:addressId/default`, `DELETE /customer/addresses/:addressId` — Strict `customerUserId === principal.sub` IDOR enforcement.

### Persistent Multi-Seller Cart (`/api/dc/v1/customer/cart`)
- `GET /customer/cart`, `POST /customer/cart/items`, `PATCH /customer/cart/items/:cartItemId`, `DELETE /customer/cart/items/:cartItemId`, `DELETE /customer/cart` — Authoritative server-side price and stock rehydration; flags unavailable or out-of-stock items; groups by seller/branch.

### Customer Checkout, Cancellation & Unified Tracking (`/api/dc/v1/customer`)
- `POST /customer/checkout` — Delegates 100% to `CheckoutService.executeCheckout`, clears persistent cart upon confirmation, and emits `ORDER_CONFIRMATION` notification.
- `POST /customer/orders/:orderGroupId/cancel` — Delegates 100% to `OrderFulfilmentService.cancelCustomerOrder` and emits `CANCELLATION` notification.
- `GET /customer/orders/:orderGroupId/unified-tracking` — Aggregates Phase 4 orders + Phase 5 local delivery job status (honestly sets `liveLocationSupported: false` with status-based tracking & 15s polling guidance) + Phase 6 refunds + Phase 7 Mode D courier shipments into one IDOR-protected multi-delivery payload.

### In-App Notifications & Device Push Tokens (`/api/dc/v1/customer`)
- `GET /customer/notifications`, `POST /customer/notifications/:notificationId/read`, `POST /customer/notifications/read-all`
- `POST /customer/devices/push-token`, `DELETE /customer/devices/push-token/:deviceId` (provider-independent mock adapter; clearly tagged `MOCK_LOCAL_ADAPTER_ONLY`).

---

## 3. Database Changes (Migration 8)

- Added 5 tables (`customer_profiles`, `customer_addresses`, `customer_cart_items`, `customer_notifications`, `customer_device_tokens`) and 2 enums (`CustomerNotificationCategory`, `CustomerDevicePlatform`) strictly inside `deliverycaptain` schema.
- Verified static SQL parity: **`Models=71 Tables=71 Enums=51 Types=51 PublicRefs=0`**.
- Live PostgreSQL migration execution (`prisma migrate deploy`) remains **`BLOCKED / NOT VERIFIED`** locally (no Docker on Windows).
