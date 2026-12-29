# PHASE 8 — PRE-IMPLEMENTATION AUDIT REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 8 — Customer Android App (`apps/customer-android`), Customer Website (`apps/customer-web`), Unified Order Experience, Live Tracking & Notifications  
**Audit Date:** 2026-12-28  
**Audit Status:** **CONDITIONAL PASS** (All Phases 1B–7 code, APIs, Prisma schema, and 99/99 automated tests verified; live PostgreSQL/Redis/MinIO/FCM/real payment gateways remain locally unavailable and honestly deferred).

---

## 1. Files & Modules Inspected (Read-Only Source Audit)

- Monorepo root: `package.json`, `pnpm-workspace.yaml`
- Shared packages: `packages/shared-types/src/enums.ts`, `packages/validation/src/index.ts`, `packages/ui-tokens`
- Backend API (`apps/api/src/`):
  - `app.module.ts` (22 Prisma repositories wired in `PrismaModule`, zero silent fallback)
  - `modules/auth/auth.module.ts` (`AuthService`, `AuthController`: login, refresh with token-family reuse detection, logout, `/auth/me`, admin MFA)
  - `modules/users/users.module.ts` (`UsersService`, `IUserRepository`)
  - `modules/permissions/permissions.module.ts` (`RoleCode.CUSTOMER` -> `CUSTOMER_CHECKOUT`, `CUSTOMER_ORDERS_READ`)
  - `modules/categories/categories.module.ts` (`GET /api/dc/v1/categories`, `GET /api/dc/v1/categories/:categoryId`)
  - `modules/catalogue/catalogue.module.ts` (seller/admin product CRUD; no customer storefront browse/search endpoint yet)
  - `modules/checkout-fulfilment/checkout-fulfilment.controllers.ts`, `checkout.service.ts`, `order-fulfilment.service.ts` (`POST /checkout/preview`, `POST /checkout`, `GET /orders`, `GET /orders/:id`, `GET /orders/:id/tracking`, `POST /orders/:id/cancel`)
  - `modules/local-delivery/delivery-execution.service.ts` (Phase 5 rider delivery state machine; status-based tracking verified, no live WebSocket GPS stream running)
  - `modules/finance-operations/` (Phase 6 COD lifecycle, refunds, settlements)
  - `modules/courier-logistics/courier-logistics.controllers.ts` (`GET /api/dc/v1/customer/orders/:orderGroupId/shipments` Phase 8 handoff verified)
  - `modules/adapters/adapters.module.ts` (`MockPaymentAdapter`, `MockSmsAdapter`, `MockNotificationAdapter`)
- Existing frontend & mobile apps:
  - `apps/seller-web/package.json`, `vite.config.ts` (React 19, Vite 6, Tailwind CSS v4, Vitest 3)
  - `apps/rider-android/package.json`, `app.config.ts`, `src/storage/secureTokens.ts`, `src/notifications/channels.ts` (React Native 0.76.7, Expo 52.0.37 CNG/Prebuild, `expo-secure-store`, `expo-notifications`, `expo-dev-client`, Vitest 3)
- Bellary Online isolation check: `D:\qelvora.in\bellaryonline\` clean at HEAD `36b0e95`, zero modifications.

---

## 2. Verified Prerequisites (Reusable As-Is — Do NOT Duplicate)

| # | Prerequisite | Verification Status | Existing Implementation / Endpoint |
|---|---|---|---|
| 1 | Authentication, JWT, Refresh Rotation & Rate Limit | **VERIFIED** | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` |
| 2 | Global Categories & Verticals | **VERIFIED** | `GET /categories`, `GET /categories/:id` (all 8 `BusinessCategory` verticals) |
| 3 | Unified Multi-Seller Checkout Preview & Execution | **VERIFIED** | `POST /checkout/preview`, `POST /checkout` (Modes A/B/D routing, stock reservation, idempotency, per-delivery COD) |
| 4 | Customer Order History, Detail, Tracking & Cancel | **VERIFIED** | `GET /orders`, `GET /orders/:id`, `GET /orders/:id/tracking`, `POST /orders/:id/cancel` (IDOR-protected, customer-sanitized) |
| 5 | Third-Party Courier Customer Shipments (Phase 7) | **VERIFIED** | `GET /customer/orders/:orderGroupId/shipments` (IDOR-protected Mode D timelines) |
| 6 | Local Rider Delivery State Machine (Phase 5) | **VERIFIED** | `DeliveryJobStatus` transitions, OTP POD, failed delivery & return states |
| 7 | COD & Refund Integrity (Phase 6) | **VERIFIED** | `LocalCodStatus`, `CourierCodStatus`, `Refund` records, zero auto-refund on RTO |
| 8 | Provider-Independent Mock Notification & SMS Adapters | **VERIFIED** | `MockNotificationAdapter`, `MockSmsAdapter`, `MockPaymentAdapter` in `AdaptersModule` |
| 9 | DeliveryCaptain Design System Tokens | **VERIFIED** | `@dc/ui-tokens` (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`) |
| 10 | Existing Regression Baseline | **VERIFIED** | 99/99 automated tests passed across 20 test files; 8/8 builds/typechecks; 0 lint errors |

---

## 3. Genuinely Missing Prerequisites to Implement in Phase 8 (Additive Only)

No duplicate order, payment, COD, inventory, or shipment systems will be created. Only the following genuinely missing customer-facing foundations will be added cleanly inside `deliverycaptain` schema and `CustomerExperienceModule`:

1. **Customer Self-Registration, Profile & Password-Reset Request:**
   - `POST /api/dc/v1/customer/auth/register` (strictly assigns `RoleCode.CUSTOMER`, rate-limited, returns standard `AuthService` token bundle).
   - `POST /api/dc/v1/customer/auth/password-reset/request` (uses `MockSmsAdapter`, anti-enumeration generic response, never exposes plaintext OTP).
   - `GET / PATCH /api/dc/v1/customer/profile` (`CustomerProfile` preferences: default city/pincode, notification opt-ins, display name).
2. **Customer Saved Addresses (`deliverycaptain.customer_addresses`):**
   - `GET / POST / PATCH / DELETE /api/dc/v1/customer/addresses` and `POST .../default` (strict `customerUserId === principal.sub` IDOR protection; clear manual address entry without fake maps).
3. **Customer Public/Authenticated Storefront & Product Discovery (Read-Only over Existing Phase 3 Tables):**
   - `GET /api/dc/v1/storefront/home`, `GET /api/dc/v1/storefront/sellers`, `GET /api/dc/v1/storefront/sellers/:sellerId`, `GET /api/dc/v1/storefront/products`, `GET /api/dc/v1/storefront/products/:productId`.
   - Reuses existing `ISellerOnboardingRepository`, `IBranchRepository`, `ICategoryRepository`, `ICatalogueRepository`, `IInventoryRepository`, and `FulfilmentRoutingService`. Only exposes APPROVED/ACTIVE sellers, open branches, and APPROVED/ACTIVE products with real backend availability and prices. Zero hardcoded products, offers, or stock.
4. **Persistent Unified Multi-Seller Customer Cart (`deliverycaptain.customer_cart_items`):**
   - `GET /api/dc/v1/customer/cart`, `POST /api/dc/v1/customer/cart/items`, `PATCH /api/dc/v1/customer/cart/items/:cartItemId`, `DELETE /api/dc/v1/customer/cart/items/:cartItemId`, `DELETE /api/dc/v1/customer/cart`.
   - Server always recomputes live prices, stock availability, unavailable/changed item warnings, seller groupings, and fulfilment mode tags before handoff to existing `POST /api/dc/v1/checkout/preview` and `POST /api/dc/v1/checkout`.
5. **Unified Multi-Delivery Tracking Aggregator:**
   - `GET /api/dc/v1/customer/orders/:orderGroupId/unified-tracking` — cleanly aggregates Phase 4 parent/seller orders, Phase 5 local delivery job status (explicitly noting `liveLocationAvailable: false` / status-based tracking because live GPS streaming is not running), Phase 6 COD & refund status, and Phase 7 Mode D courier shipments into one honest, IDOR-protected payload.
6. **Customer In-App Notifications & Push Token Registration (`deliverycaptain.customer_notifications`, `deliverycaptain.customer_device_tokens`):**
   - `GET /api/dc/v1/customer/notifications` (paginated + `unreadCount`), `POST /api/dc/v1/customer/notifications/:id/read`, `POST /api/dc/v1/customer/notifications/read-all`.
   - `POST /api/dc/v1/customer/devices/push-token`, `DELETE /api/dc/v1/customer/devices/push-token/:deviceId` (provider-independent interface + `MockNotificationAdapter`; never claims real FCM push).
   - Automatic order-confirmation and cancellation notification emission hooked cleanly into checkout/order flows.
7. **New Customer Applications:**
   - `apps/customer-web` (React 19 + Vite 6 + TypeScript + Tailwind CSS v4, port `5176`)
   - `apps/customer-android` (React Native 0.76.7 + Expo 52.0.37 CNG/Prebuild + TypeScript, package `in.qelvora.deliverycaptain.customer`, completely separate from `apps/rider-android`)

---

## 4. Integration Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Customer accidentally accessing seller, rider, or admin APIs | Strict `RoleCode.CUSTOMER` permissions (`CUSTOMER_CHECKOUT`, `CUSTOMER_ORDERS_READ`); tested adversarially against seller/rider/admin routes (`403`). |
| Cross-customer IDOR on addresses, cart, orders, tracking, or notifications | Every customer endpoint enforces `ownerUserId === req.principal.sub` server-side; never trusts frontend-supplied `customerId`. |
| Fake live rider GPS or fake online payment success | Explicitly set `liveLocationAvailable: false` (status-based tracking with honest UI banner) and label online payment `LOCAL_DEV_MOCK_ONLY` without marking orders paid from frontend responses. |
| Breaking Phases 1B–7 regression tests or Prisma parity | Additive Migration 8 strictly inside `deliverycaptain` schema (`PublicRefs=0`), Repository #23 in `PrismaModule` with zero silent fallback, full 99+ existing test suite re-run. |
| Touching Bellary Online or existing apps | `D:\qelvora.in\bellaryonline\`, `apps/rider-android`, `apps/seller-web`, and `apps/operations-admin` remain untouched. |

---

## 5. Recommended Implementation Sequence

1. Shared enums & Zod validation schemas (`packages/shared-types`, `packages/validation`).
2. Prisma schema extension (4 additive models + 2 enums in `deliverycaptain`), forward-only Migration 8, Prisma Client regeneration & SQL parity check.
3. Repository #23 (`PHASE8_CUSTOMER_REPOSITORY` → `PrismaPhase8CustomerRepository` in `PrismaModule` + test-only `InMemoryPhase8CustomerRepository`).
4. `CustomerExperienceModule` backend services & controllers + clean notification hooks.
5. `apps/customer-web` responsive storefront, cart, checkout, tracking, notifications, account & Vitest/RTL suite.
6. `apps/customer-android` Expo CNG app, secure token storage, notification channels/permissions, offline handling & Vitest suite.
7. Backend Phase 8 integration + IDOR + security test suite (`phase8.integration.spec.ts` & `phase8-prisma-repositories.spec.ts`).
8. Full workspace build, typecheck, lint, unit, integration, SQL parity, Bellary Online isolation, Git status check & 8 Phase 8 documentation reports.
