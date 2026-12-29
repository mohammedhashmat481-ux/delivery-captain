# Database Design — Unified Bellary Online Ecosystem Schema

> **Phase:** Phase 0 — Planning and Architecture (**NO Schema Edits or Migrations Executed**)  
> **Engine:** Single PostgreSQL 16+ Database (Existing Bellary Online DB + **PostGIS** Extension) + Split Redis (`Redis-Live` & `Redis-Queue`)  
> **Migration Rule:** **100% Additive & Backward-Compatible.** All 20 existing Bellary Online models remain intact; new columns on existing tables are nullable or have safe defaults so live `/api/v1` queries never break.

---

## 1. Entity Relationship Overview (Existing + New Modules)

```mermaid
erDiagram
    CITIES ||--o{ SERVICE_ZONES : contains
    CITIES ||--o{ STORE_BRANCHES : locates
    CITIES ||--o{ RIDERS : operates_in

    USERS ||--o{ AUTH_SESSIONS : has
    USERS ||--o| SELLERS : owns
    USERS ||--o| RIDERS : profile

    SELLERS ||--|{ STORES : manages
    STORES ||--|{ STORE_BRANCHES : operates
    STORES ||--o{ PRODUCTS : lists
    STORE_BRANCHES ||--o{ BRANCH_INVENTORY : stocks
    PRODUCTS ||--o{ BRANCH_INVENTORY : tracked_in

    ORDERS ||--|{ ORDER_ITEMS : contains
    STORES ||--o{ ORDERS : fulfills
    STORE_BRANCHES ||--o{ ORDERS : prepares
    ORDERS ||--o| DELIVERIES : fulfilled_by
    DELIVERIES ||--|{ DELIVERY_STOPS : visits
    DELIVERIES ||--o{ DELIVERY_OFFERS : offers
    DELIVERIES ||--o{ DELIVERY_EVENTS : logs
    DELIVERIES ||--o{ DELIVERY_VERIFICATIONS : verifies
    RIDERS ||--o{ DELIVERIES : assigned_to
    RIDERS ||--o{ RIDER_VEHICLES : owns
    RIDERS ||--o{ RIDER_DOCUMENTS : uploads

    LEDGER_ACCOUNTS ||--o{ LEDGER_ENTRIES : records
    LEDGER_TRANSACTIONS ||--|{ LEDGER_ENTRIES : balances
    PAYOUT_BATCHES ||--o{ PAYOUTS : settles

    INTEGRATION_CHANNELS ||--o{ WEBHOOK_INBOX : receives
    INTEGRATION_CHANNELS ||--o{ EXTERNAL_ORDER_LINKS : maps
    ORDERS ||--o| EXTERNAL_ORDER_LINKS : linked
```

---

## 2. Backward-Compatible Additive Changes to Existing Bellary Online Tables

Before any Phase 1 migration runs, the existing live schema will be baselined as `0000_baseline` (without modifying existing data). Only strictly additive columns will then be introduced:

| Existing Table | Additive Columns (Nullable / Safe Defaults) | Backward Compatibility Guarantee |
| :--- | :--- | :--- |
| `User` | `email` made nullable (for phone-only riders/customers), `isActive (Boolean @default(true))`, `mfaEnabled (Boolean @default(false))`, `mfaSecretEnc (String?)`, `rbacRoleCode (String?)`, `cityScopeIds (String[])` | Existing `ADMIN`/`STAFF`/`CUSTOMER` rows continue working unchanged; `UserRole` enum preserved while granular permissions attach via `rbacRoleCode`. |
| `Address` | `lat (DoublePrecision?)`, `lng (DoublePrecision?)`, `landmark (String?)`, `cityId (String?)` | Legacy PIN-only addresses keep working; new checkouts capture GPS pin. |
| `Product` | `storeId (String? FK -> Store)`, `businessCategory (Enum @default(RETAIL))`, `foodMetaJson (Json?)` (veg/non-veg, prepMins, addons), `moderationStatus (Enum @default(APPROVED))` | Existing BellaryNow products backfill `storeId` to the default *BellaryNow Flagship Store*; existing `/api/v1/products` queries unaffected. |
| `Order` | `storeId (String? FK -> Store)`, `branchId (String? FK -> StoreBranch)`, `sourceType (Enum @default(BELLARY_ONLINE))`, `vertical (Enum @default(RETAIL))`, `sellerStatus (Enum?)`, `prepEtaMins (Int?)`, `commissionAmount (Decimal?)`, `netSellerPayable (Decimal?)`, `checkoutGroupId (String?)` | Existing `OrderStatus`, `grandTotal`, `gst` fields, and `/api/v1/orders` payloads remain 100% compatible. |
| `OrderItem` | `selectedAddonsJson (Json?)`, `specialInstructions (String?)` | Supports restaurant customizations without breaking retail items. |
| `AuditLog` | `ipAddress (String?)`, `userAgent (String?)`, `beforeJson (Json?)`, `afterJson (Json?)` | Enhances existing `AuditLog` table rather than creating a duplicate audit table. |

---

## 3. New Database Schema Modules

### 3.1 Multi-City Geography & Geospatial Zones (`ZonesGeoModule`)

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `cities` | `id`, `name`, `state_code`, `country_code ('IN')`, `currency_code ('INR')`, `timezone ('Asia/Kolkata')`, `is_active` | Multi-city / multi-state partitioning key (e.g., Ballari, Hosapete, Hubballi, Bengaluru). |
| `service_zones` | `id`, `city_id (FK)`, `name`, `code (UNIQUE)`, `boundary (PostGIS GEOMETRY(Polygon, 4326))`, `default_geofence_radius_m`, `verticals_enabled (ENUM[])`, `is_active` | Geospatial service areas with GiST spatial index (coexists with legacy PIN-prefix `DeliveryZone` table for pan-India retail shipping). |

### 3.2 Unified Sessions & Granular RBAC (`IdentityAuthModule`)

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `auth_sessions` | `id`, `user_id (FK)`, `subject_type ('CUSTOMER'/'RIDER'/'SELLER'/'ADMIN')`, `device_id`, `refresh_token_hash (UNIQUE)`, `token_family_id`, `revoked_at`, `expires_at`, `created_ip` | Rotating opaque refresh tokens with reuse-detection revocation across all 4 apps. |
| `rbac_roles` & `rbac_permissions` | `code (PK)`, `name`, `permissions (TEXT[])` | Granular permissions (`SUPER_ADMIN`, `KYC_REVIEWER`, `DISPATCHER`, `FINANCE_ADMIN`, `SUPPORT_AGENT`, `CATALOG_STAFF`, `SELLER_OWNER`, `BRANCH_MANAGER`, `STORE_OPERATOR`). |

### 3.3 Restaurant & Seller Management (`SellersModule`, `CatalogExtensionModule`)

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `sellers` | `id`, `owner_user_id (FK UNIQUE)`, `legal_name`, `business_type (ENUM: FOOD/GROCERY/RETAIL/ECOMMERCE)`, `pan_enc`, `gstin`, `fssai_number`, `fssai_expires_at`, `kyc_status (ENUM)`, `account_status`, `default_commission_bps`, `created_at` | Legal seller entity, regulatory licenses, verification status, and default commission rate (in basis points, e.g. `1500` = 15.00%). |
| `seller_documents` | `id`, `seller_id (FK)`, `doc_type (PAN/GSTIN/FSSAI/TRADE_LICENSE/BANK_PROOF)`, `storage_key`, `mime_type`, `sha256`, `expires_at`, `status`, `rejection_reason` | Private S3/GCS document metadata for seller onboarding verification. |
| `stores` | `id`, `seller_id (FK)`, `slug (UNIQUE)`, `name`, `business_category`, `logo_url`, `banner_url`, `description`, `config_json (JSONB)`, `is_active` | Customer-facing restaurant/shop brand profile. |
| `store_branches` | `id`, `store_id (FK)`, `city_id (FK)`, `service_zone_id (FK)`, `name`, `phone`, `address_line`, `pin_code`, `location (PostGIS Point)`, `operating_hours_json`, `is_open_now`, `paused_until`, `avg_prep_mins`, `is_active` | Physical pickup outlets with pinned GPS coordinates, instant open/pause/close toggle, and branch schedules. |
| `store_staff` | `id`, `seller_id (FK)`, `user_id (FK)`, `branch_ids (String[])`, `role ('SELLER_OWNER'/'BRANCH_MANAGER'/'STORE_OPERATOR')`, `is_active` | Multi-branch seller team permissions. |
| `store_menu_sections` | `id`, `store_id (FK)`, `name`, `sort_order`, `available_from`, `available_to`, `is_active` | Restaurant menu sections (e.g., Breakfast, Starters, Biryani) without impacting retail categories. |
| `branch_inventory` | `id`, `branch_id (FK)`, `product_id (FK)`, `variant_id (NULL)`, `stock_qty`, `in_stock_toggle (BOOLEAN)`, `branch_price_override (Decimal?)`, `updated_at` | Independent per-branch stock quantity & instant out-of-stock toggle (`UNIQUE(branch_id, product_id, variant_id)`). |

### 3.4 Delivery Partners & KYC (`RidersModule`)

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `riders` | `id`, `user_id (FK UNIQUE)`, `phone_e164 (UNIQUE)`, `full_name`, `city_id (FK)`, `home_zone_id (FK NULL)`, `preferred_lang ('en'/'kn'/'hi')`, `kyc_status (ENUM)`, `account_status (ENUM)`, `duty_status (ENUM: OFFLINE/ONLINE/ON_DELIVERY)`, `active_delivery_id (NULL)`, `cod_cash_limit_minor (BIGINT)`, `rating_avg`, `created_at` | Core rider identity & live availability (live GPS stored in Redis GEO, NOT here). |
| `rider_devices` | `id`, `rider_id (FK)`, `device_fingerprint`, `os_version`, `app_version`, `fcm_token`, `is_active`, `last_seen_at` | Active Android device binding and push notification token. |
| `rider_vehicles` | `id`, `rider_id (FK)`, `vehicle_type (BICYCLE/TWO_WHEELER/THREE_WHEELER/VAN)`, `registration_no`, `max_weight_kg`, `is_primary`, `verification_status` | Multi-vertical vehicle capacity matching. |
| `rider_documents` | `id`, `rider_id (FK)`, `doc_type (AADHAAR/PAN/DRIVING_LICENSE/VEHICLE_RC/INSURANCE/SELFIE/BANK_PROOF)`, `storage_key`, `doc_number_enc`, `expires_at`, `status`, `rejection_reason` | Private encrypted KYC document metadata. |
| `kyc_reviews` | `id`, `subject_type ('RIDER'/'SELLER')`, `subject_id`, `reviewer_admin_id (FK)`, `decision`, `checklist_json`, `notes`, `created_at` | Immutable KYC audit trail for both riders and sellers. |

### 3.5 Real-Time Deliveries, Dispatch, OTP, POD & RTO (`DeliveryLifecycleModule`, `DispatchModule`)

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `deliveries` | `id`, `delivery_code (UNIQUE)`, `order_id (FK UNIQUE NULL)`, `city_id (FK)`, `service_zone_id (FK)`, `vertical (FOOD/GROCERY/RETAIL/ECOMMERCE)`, `source_type`, `status (ENUM)`, `assigned_rider_id (FK NULL)`, `required_vehicle_types`, `package_weight_grams`, `cod_amount_minor (BIGINT)`, `cod_collected_minor (BIGINT)`, `estimated_distance_m`, `estimated_rider_payout_minor`, `dispatch_attempts`, `version (INT)`, `assigned_at`, `picked_up_at`, `delivered_at`, `rto_completed_at`, `created_at` | Canonical logistics aggregate decoupled from storefront checkout, supporting Bellary Online orders, manual Ops orders, and external WooCommerce orders equally. |
| `delivery_stops` | `id`, `delivery_id (FK)`, `sequence_no`, `stop_type (PICKUP/DROP/RTO_RETURN)`, `contact_name`, `contact_phone_enc`, `address_line_enc`, `coarse_area_label`, `location (PostGIS Point)`, `instructions`, `status`, `arrived_at`, `completed_at` | Multi-stop ready (`PICKUP → DROP`, plus `RTO_RETURN` when failed delivery returns to store). Stage-gated PII exposure. |
| `delivery_offers` | `id`, `delivery_id (FK)`, `rider_id (FK)`, `attempt_no`, `offered_payout_minor`, `status (PENDING/ACCEPTED/REJECTED/EXPIRED/CANCELLED)`, `rejection_reason`, `expires_at`, `responded_at` | Atomic dispatch offer log with partial unique index `WHERE status = 'PENDING'` per `delivery_id`. |
| `delivery_events` | `id`, `delivery_id (FK)`, `from_status`, `to_status`, `actor_type`, `actor_id`, `lat`, `lng`, `geofence_distance_m`, `metadata_json`, `occurred_at`, `recorded_at` | Append-only delivery transition & geofence verification history. |
| `delivery_verifications` | `id`, `delivery_id (FK)`, `stop_id (FK)`, `verification_type (PICKUP_CODE/DELIVERY_OTP/POD_PHOTO/RTO_OTP)`, `otp_hash`, `otp_salt`, `attempts_used`, `max_attempts (5)`, `pod_storage_key`, `verified_at`, `override_admin_id`, `override_reason` | Secure hashed OTPs (pickup, customer delivery, and RTO handover), POD photo keys, and audited Ops overrides. |
| `rider_location_history` | `id (BIGINT)`, `rider_id`, `delivery_id`, `city_id`, `lat`, `lng`, `accuracy_m`, `speed_mps`, `bearing_deg`, `battery_pct`, `is_mock`, `recorded_at` | **Declaratively range-partitioned by `recorded_at` (daily/weekly)**; bulk-inserted asynchronously via BullMQ; hot 30–90 days then archived to cold object storage. |

### 3.6 Financial Ledger, Commissions, Rate Cards & Payouts (`FinanceLedgerModule`)

All ledger amounts are stored in **integer minor units (`BIGINT` paise)** to prevent floating-point drift.

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `delivery_rate_cards` | `id`, `city_id`, `vertical`, `version`, `customer_base_fee_minor`, `customer_per_km_minor`, `rider_base_pay_minor`, `rider_per_km_minor`, `rider_wait_per_min_minor`, `surge_multiplier_bps`, `effective_from`, `effective_to` | Versioned dual-sided pricing (customer delivery charge + rider earnings formula). |
| `commission_rules` | `id`, `seller_id (NULL)`, `category_id (NULL)`, `business_type`, `commission_bps`, `fixed_fee_minor`, `gst_on_commission_bps (1800)`, `effective_from`, `effective_to` | Flexible seller/category platform commission schedule. |
| `incentive_campaigns` | `id`, `city_id`, `vertical`, `title`, `rule_json`, `starts_at`, `ends_at`, `budget_cap_minor`, `is_active` | Rider streak/target incentive definitions. |
| `ledger_accounts` | `id`, `owner_type (RIDER_WALLET / RIDER_COD_LIABILITY / SELLER_PAYABLE / PLATFORM_COMMISSION / PLATFORM_DELIVERY_REV / PAYOUT_CLEARING / REFUND_CLEARING)`, `owner_id`, `currency_code ('INR')`, `cached_balance_minor (BIGINT)`, `version (INT)` | Unified double-entry chart of accounts covering riders, COD cash-in-hand, sellers, commissions, and refunds. |
| `ledger_transactions` & `ledger_entries` | `id`, `idempotency_key (UNIQUE)`, `tx_type`, `reference_type`, `reference_id`, `created_at` + `entries(account_id, direction DEBIT/CREDIT, amount_minor > 0)` | Immutable balanced financial journal (`SUM(DEBIT) == SUM(CREDIT)` enforced per transaction). |
| `payout_accounts` | `id`, `owner_type ('RIDER'/'SELLER')`, `owner_id`, `account_type ('BANK'/'UPI')`, `holder_name`, `account_no_enc`, `ifsc_code`, `verification_status`, `is_primary`, `cooling_until` | Encrypted bank/UPI details with OTP-verified change cooling period. |
| `payout_batches` & `payouts` | `batch_code`, `beneficiary_type ('RIDER'/'SELLER')`, `status`, `created_by_admin_id`, `approved_by_admin_id` + per-beneficiary `payouts(amount_minor, provider_ref, status, ledger_tx_id)` | Maker-checker settlement batches for both Rider and Seller payouts. |

### 3.7 Support, Reliability & External Integrations

| Table | Key Columns | Purpose |
| :--- | :--- | :--- |
| `support_tickets` & `support_messages` | `requester_type ('RIDER'/'SELLER'/'CUSTOMER')`, `requester_id`, `order_id`, `delivery_id`, `category`, `priority`, `status`, `assigned_admin_id` | Unified support & SOS ticketing system. |
| `outbox_events` | `id (BIGINT)`, `aggregate_type`, `aggregate_id`, `event_type`, `payload_json`, `status`, `attempts`, `created_at`, `published_at` | Transactional Outbox shared between Express (`/api/v1`) and NestJS (`/api/v2`) guaranteeing zero lost async events. |
| `idempotency_keys` | `key (PK)`, `actor_id`, `endpoint`, `request_hash`, `response_status`, `response_body_json`, `expires_at` | Duplicate-request protection across mobile/seller/partner APIs. |
| `integration_channels`, `webhook_inbox`, `external_order_links`, `integration_delivery_logs` | Channel credentials (encrypted), raw webhook audit log (`UNIQUE(channel_id, external_delivery_id)`), external-to-internal order map, outbound sync attempt history | Modular foundation for WooCommerce, independent stores, and external OMS. |

---

## 4. Redis Keyspace Separation

| Redis Role | Persistence / Eviction | Key Patterns |
| :--- | :--- | :--- |
| **`Redis-Live`** | Volatile / `allkeys-lru` | `geo:riders:online:{cityId}`, `rider:loc:{riderId}` (TTL 120s), `delivery:live:{deliveryId}`, `location:history:stream`, Socket.IO pub/sub channels, cached Google Maps routes. |
| **`Redis-Queue`** | **AOF + `noeviction`** | BullMQ queues (`dispatch`, `notifications`, `location-flush`, `finance-ledger`, `payouts`, `integrations-in`, `integrations-out`), `lock:order:{id}`, `lock:rider:{id}`, `otp:*`, sliding-window `ratelimit:*`, `revoked:user:{id}`. |
