# Marketplace Database Design — `deliverycaptain` Schema

> **Phase:** Phase 0.2 — Unified Marketplace & Multi-Mode Logistics Schema Design (**NO Migrations Created or Executed**)  
> **Schema Boundary Rule:**
> - **`public` schema (Owned by Bellary Online):** Existing 20 Bellary Online tables remain **100% untouched** (zero resets, zero destructive edits).
> - **`deliverycaptain` schema (Owned by DeliveryCaptain):** Houses all multi-vendor, unified checkout, hub consolidation, carrier shipping, rider dispatch, double-entry financial ledger, and integration tables inside the same PostgreSQL 16+ (+ PostGIS) cluster.

---

## 1. Entity Relationship Blueprint (`deliverycaptain` Schema)

```mermaid
erDiagram
    CUSTOMER_ORDER_GROUPS ||--|{ SELLER_ORDERS : contains
    CUSTOMER_ORDER_GROUPS ||--|{ FULFILMENT_GROUPS : splits_into
    CUSTOMER_ORDER_GROUPS ||--o{ PAYMENT_TRANSACTIONS : paid_by
    PAYMENT_TRANSACTIONS ||--o{ REFUND_TRANSACTIONS : refunded_by

    FULFILMENT_GROUPS ||--|{ SELLER_ORDERS : groups
    SELLER_ORDERS ||--|{ SELLER_ORDER_ITEMS : has_items
    SELLER_ORDERS ||--o{ HUB_PARCELS : packed_into
    HUB_PARCELS ||--|{ PARCEL_ITEMS : contains

    FULFILMENT_HUBS ||--o{ HUB_PARCELS : receives
    FULFILMENT_HUBS ||--o{ SHIPMENTS : dispatches
    FULFILMENT_GROUPS ||--o{ SHIPMENTS : ships_as
    SHIPMENTS ||--o{ SHIPMENT_PARCELS : bundles
    HUB_PARCELS ||--o{ SHIPMENT_PARCELS : included_in

    SHIPMENTS ||--o{ DELIVERY_JOBS : last_mile_by
    FULFILMENT_GROUPS ||--o{ DELIVERY_JOBS : direct_jobs
    DELIVERY_JOBS ||--o{ DELIVERY_ASSIGNMENTS : offered_to
    RIDERS ||--o{ DELIVERY_ASSIGNMENTS : responds_to
    RIDERS ||--o{ DELIVERY_JOBS : executes

    CARRIERS ||--o{ CARRIER_SHIPMENTS : fulfills
    SHIPMENTS ||--o| CARRIER_SHIPMENTS : delegated_to
    CARRIER_SHIPMENTS ||--o{ CARRIER_TRACKING_EVENTS : tracks

    SELLER_ORDERS ||--o{ RETURN_REQUESTS : returns
    RETURN_REQUESTS ||--o| REVERSE_SHIPMENTS : picked_up_by
    LEDGER_TRANSACTIONS ||--|{ LEDGER_ENTRIES : balances
    LEDGER_ACCOUNTS ||--o{ LEDGER_ENTRIES : records
    SELLERS ||--o{ SELLER_SETTLEMENTS : settled_via
    RIDERS ||--o{ RIDER_SETTLEMENTS : settled_via
```

---

## 2. Core Data Model Specification (`deliverycaptain.*`)

All DeliveryCaptain monetary fields use **`BIGINT` integer minor units (paise)** with `currency_code CHAR(3) DEFAULT 'INR'`. All timestamps are `TIMESTAMPTZ` (UTC). IDs use `VARCHAR(36)` (UUIDv7) for consistent indexing and cross-reference safety.

### 2.1 Unified Checkout & Parent-Child Order Models

| Model | Key Columns | Constraints & Indexes |
| :--- | :--- | :--- |
| **`customer_order_groups`** | `id`, `order_group_code (UNIQUE)`, `source_channel_id (FK NULL)`, `source_type (BELLARY_ONLINE / WOOCOMMERCE / PARTNER_API / MANUAL)`, `external_order_ref (NULL)`, `idempotency_key (UNIQUE)`, `customer_user_id (NULL)`, `customer_name`, `customer_phone_enc`, `shipping_address_enc`, `drop_location (PostGIS Point)`, `city_id`, `service_zone_id`, `status (ENUM)`, `payment_mode (PREPAID/COD)`, `items_subtotal_minor`, `delivery_fee_total_minor`, `hub_fee_total_minor`, `tax_total_minor`, `discount_total_minor`, `grand_total_minor`, `created_at` | `UNIQUE(source_channel_id, external_order_ref)` prevents duplicate external ingestion; index on `(city_id, status, created_at DESC)`. |
| **`fulfilment_groups`** | `id`, `order_group_id (FK)`, `group_code (UNIQUE)`, `fulfilment_mode (ENUM: INSTANT_DELIVERY / LOCAL_STORE_DELIVERY / HUB_CONSOLIDATED_SHIPMENT / THIRD_PARTY_SHIPPING)`, `assigned_hub_id (FK NULL)`, `status (ENUM)`, `promised_eta_start`, `promised_eta_end`, `consolidation_deadline_at (NULL)`, `delivery_fee_minor`, `hub_fee_minor`, `cod_amount_minor`, `tracking_token (UNIQUE)`, `created_at` | Index on `(order_group_id)`, `(assigned_hub_id, status, consolidation_deadline_at)` for hub cutoff sweeps. |
| **`seller_orders`** | `id`, `order_group_id (FK)`, `fulfilment_group_id (FK)`, `seller_order_code (UNIQUE)`, `seller_id (FK)`, `store_id (FK)`, `branch_id (FK)`, `business_category (FOOD/GROCERY/FASHION/ELECTRONICS/RETAIL)`, `status (ENUM)`, `acceptance_deadline_at`, `prep_eta_mins (NULL)`, `prep_ready_at (NULL)`, `items_subtotal_minor`, `seller_discount_minor`, `platform_discount_alloc_minor`, `tax_total_minor`, `cod_amount_minor`, `pickup_code_hash (NULL)`, `version (INT)`, `created_at` | Index on `(branch_id, status, created_at DESC)` for Seller Live Order Board; index on `(fulfilment_group_id)`. |
| **`seller_order_items`** | `id`, `seller_order_id (FK)`, `product_id`, `variant_id (NULL)`, `external_sku (NULL)`, `title`, `quantity (INT > 0)`, `unit_price_minor`, `addons_json (JSONB)`, `addons_total_minor`, `line_subtotal_minor`, `tax_rate_bps`, `tax_amount_minor`, `hsn_code`, `weight_grams`, `is_returnable`, `return_window_days` | Stores validated server-side item + relational add-on snapshots for accurate partial refunds & GST invoices. |

### 2.2 Sellers, Branches, Relational Add-Ons & Inventory

*(Retains `sellers`, `seller_documents`, `stores`, `store_branches`, `store_menu_sections` from Phase 0, with Phase 0.1 fixes applied:)*
- **`store_staff_branches` (Join Table):** Replaces array FK with `(staff_id FK, branch_id FK, PRIMARY KEY (staff_id, branch_id))`.
- **`branch_inventory`:** Uses `UNIQUE NULLS NOT DISTINCT (branch_id, product_id, variant_id)` (PostgreSQL 15+) preventing duplicate non-variant inventory rows.
- **`product_addon_groups` & `product_addon_options`:** Relational pricing for food/customizable items (`min_select`, `max_select`, `option_price_minor`, `is_available`) so checkout validates add-on pricing server-side without trusting JSON payloads.

### 2.3 Hubs, Consolidation Parcels & Shipments (`HubLogisticsModule`)

| Model | Key Columns | Constraints & Indexes |
| :--- | :--- | :--- |
| **`fulfilment_hubs`** | `id`, `hub_code (UNIQUE)`, `name`, `ownership_type (OWNED/PARTNER)`, `city_id (FK)`, `address`, `location (PostGIS Point)`, `max_daily_parcels`, `is_active` | Spatial GiST index on `location`; `hub_service_zones (hub_id, service_zone_id, hub_consolidation_enabled, max_wait_hours)` join table. |
| **`hub_parcels`** | `id`, `parcel_code (UNIQUE barcode)`, `seller_order_id (FK)`, `fulfilment_group_id (FK)`, `origin_hub_id (FK NULL)`, `current_hub_id (FK NULL)`, `destination_hub_id (FK NULL)`, `bin_code (NULL)`, `weight_grams`, `length_cm`, `width_cm`, `height_cm`, `status (ENUM)`, `condition_flag (GOOD/DAMAGED/MISMATCH)`, `scanned_in_at`, `created_at` | Unique `parcel_code` for instant barcode scanning; index on `(fulfilment_group_id, status)` for completeness checks. |
| **`parcel_items`** | `id`, `parcel_id (FK)`, `seller_order_item_id (FK)`, `quantity (INT > 0)` | Supports multi-parcel seller orders (e.g., 1 seller packing 2 boxes) and exact parcel-level return/refund tracking. |
| **`hub_manifests`** | `id`, `manifest_code (UNIQUE)`, `hub_id (FK)`, `manifest_type (FIRST_MILE / LINEHAUL / LAST_MILE / CARRIER_HANDOVER)`, `target_hub_id (NULL)`, `carrier_id (NULL)`, `rider_id (NULL)`, `parcel_count`, `sealed_at`, `handed_over_at` | Tracks custody chain across first-mile, hub-to-hub transfers, and outbound handover. |
| **`shipments`** | `id`, `shipment_code (UNIQUE)`, `fulfilment_group_id (FK)`, `order_group_id (FK)`, `shipment_type (DIRECT_RIDER / HUB_LAST_MILE / THIRD_PARTY_CARRIER)`, `origin_hub_id (FK NULL)`, `status (ENUM)`, `is_partial_shipment (BOOLEAN)`, `cod_amount_minor`, `tracking_token (UNIQUE)`, `dispatched_at`, `delivered_at`, `created_at` | 1:N under `fulfilment_group_id` so delayed parcels can split into Partial Shipment 1 + Partial Shipment 2 cleanly. |
| **`shipment_parcels`** | `shipment_id (FK)`, `parcel_id (FK)`, `PRIMARY KEY (shipment_id, parcel_id)` | Many-to-many join linking consolidated parcels into outbound shipments (`UNIQUE(parcel_id)` for active forward shipment). |

### 2.4 Rider Fleet, Delivery Jobs & Atomic Assignments

*(Retains `riders`, `rider_devices`, `rider_vehicles`, `rider_documents`, `rider_duty_sessions`, and time-partitioned `rider_location_history`.)*

| Model | Key Columns | Constraints & Indexes |
| :--- | :--- | :--- |
| **`delivery_jobs`** | `id`, `job_code (UNIQUE)`, `job_type (INSTANT_FOOD / LOCAL_STORE / FIRST_MILE_HUB_COLLECTION / HUB_LAST_MILE / REVERSE_RETURN_PICKUP)`, `fulfilment_group_id (FK NULL)`, `shipment_id (FK NULL)`, `reverse_shipment_id (FK NULL)`, `city_id (FK)`, `service_zone_id (FK)`, `assigned_rider_id (FK NULL)`, `status (ENUM)`, `required_vehicle_types (ENUM[])`, `requires_thermal_bag (BOOLEAN)`, `total_weight_grams`, `cod_amount_minor`, `cod_collected_minor`, `estimated_distance_m`, `estimated_rider_payout_minor`, `promised_by_at`, `dispatch_attempts`, `version (INT)`, `created_at` | Supports **1:N** jobs per order/group (forward, first-mile, last-mile, return pickup, re-attempt); partial index on `(assigned_rider_id) WHERE status NOT IN ('COMPLETED','RTO_COMPLETED','CANCELLED')`. |
| **`delivery_stops`** | `id`, `delivery_job_id (FK)`, `sequence_no`, `stop_type (PICKUP/HUB_DROP/CUSTOMER_DROP/RTO_RETURN)`, `contact_name`, `contact_phone_enc`, `address_enc`, `coarse_area_label`, `location (PostGIS Point)`, `status`, `arrived_at`, `completed_at` | Supports single-stop and multi-stop hub runs with stage-gated PII. |
| **`delivery_assignments`** | `id`, `delivery_job_id (FK)`, `rider_id (FK)`, `attempt_no`, `offered_payout_minor`, `status (OFFERED/ACCEPTED/REJECTED/EXPIRED/CANCELLED)`, `rejection_reason`, `assigned_by_admin_id (NULL)`, `expires_at`, `responded_at` | **Partial unique indexes:** `UNIQUE(delivery_job_id) WHERE status = 'OFFERED'` and `UNIQUE(delivery_job_id) WHERE status = 'ACCEPTED'` guarantee zero double-assignments. |
| **`delivery_verifications`** | `id`, `delivery_job_id (FK)`, `stop_id (FK)`, `verification_type (PICKUP_CODE / DELIVERY_OTP / POD_PHOTO / RTO_OTP / RETURN_QC)`, `otp_hash`, `otp_salt`, `attempts_used`, `max_attempts (5)`, `media_storage_keys (JSONB)`, `verified_at`, `override_admin_id`, `override_reason` | Secure hashed OTPs, attempt caps, and POD/QC proof storage keys. |

### 2.5 External Carriers, Returns, Payments, Ledger & Settlements

| Model | Key Columns & Purpose |
| :--- | :--- |
| **`carriers`** | `id`, `code (UNIQUE)`, `name`, `adapter_key` (e.g., `shiprocket`, `delhivery`, `bluedart`, `generic_webhook`), `credentials_enc`, `webhook_secret_enc`, `supports_cod`, `supports_reverse_pickup`, `is_active`. |
| **`carrier_shipments`** | `id`, `shipment_id (FK UNIQUE NULL)`, `reverse_shipment_id (FK UNIQUE NULL)`, `carrier_id (FK)`, `awb_number (UNIQUE)`, `carrier_order_id`, `label_storage_key`, `manifest_url`, `shipping_charge_minor`, `carrier_status`, `last_synced_at`. |
| **`carrier_tracking_events`** | `id`, `carrier_shipment_id (FK)`, `external_event_id`, `raw_status`, `normalized_status`, `location_text`, `occurred_at`, `raw_payload_json` — `UNIQUE(carrier_shipment_id, external_event_id)` for idempotent webhook ingestion. |
| **`return_requests` & `reverse_shipments`** | Item/parcel-level returns (`seller_order_item_id`, `parcel_id`, `qty`, `reason`, `qc_status`, `status`) linked to `reverse_shipments` (`DIRECT_RIDER` or `CARRIER`, `rto_otp_hash`, destination store/hub). |
| **`payment_transactions` & `refund_transactions`** | Parent payment capture (`gateway_name`, `gateway_order_id`, `gateway_payment_id UNIQUE`, `amount_minor`, `status`, `webhook_event_id UNIQUE`) and partial/full refunds (`payment_tx_id FK`, `seller_order_id NULL`, `return_request_id NULL`, `idempotency_key UNIQUE`, `amount_minor`, `gateway_refund_id UNIQUE`, `status`). |
| **`ledger_accounts`, `ledger_transactions`, `ledger_entries`** | Immutable double-entry financial journal (`SUM(DEBIT) == SUM(CREDIT)`, `amount_minor > 0`, unique `idempotency_key`) covering Customer Clearing, Seller Payable, Rider Wallet, Rider COD Liability, Platform Commission, Hub Handling Revenue, Carrier Payable, and Refund Clearing. |
| **`seller_settlements`, `rider_settlements`, `cod_settlements`** | Maker-checker payout batches for Sellers & Riders (`payout_account_id` with typed nullable FK + `CHECK` constraint, `ledger_tx_id`, `provider_ref`, `status`) plus audited Rider COD cash deposit records (`cod_settlements`). |
| **`integration_channels`, `webhook_inbox`, `outbox_events`, `idempotency_keys`, `dc_audit_logs`** | Reliable transactional outbox, WooCommerce/external HMAC webhook inbox (`UNIQUE(channel_id, external_delivery_id)`), API idempotency store, and immutable security/ops audit trail. |

---

## 3. Transaction Boundaries & Idempotency Rules

1. **Checkout Transaction:** Locks inventory (`ORDER BY id`) + creates `CustomerOrderGroup` + `FulfilmentGroups` + `SellerOrders` + `SellerOrderItems` + `PaymentTransaction` (or `OutboxEvent` for COD) atomically.
2. **Offer Acceptance Transaction:** Locks `delivery_jobs` (`FOR UPDATE`) + `delivery_assignments` + updates rider duty state + writes `OutboxEvent` atomically.
3. **Completion & Settlement Posting Transaction:** Verifies Delivery OTP + updates `DeliveryJob`, `Shipment`, `FulfilmentGroup`, `SellerOrder`, and recomputed `CustomerOrderGroup` status + writes balanced `LedgerTransaction` (with unique `idempotency_key = 'settle:so:{sellerOrderId}'` and `'earn:job:{jobId}'`) + writes `OutboxEvent` to sync Bellary Online/WooCommerce — all in one ACID transaction.
4. **Zero Impact on Bellary Online `public` Schema:** No migrations were generated or executed in Phase 0.2; Bellary Online's `public` tables remain completely untouched.
