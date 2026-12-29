# Phase 2 — DeliveryCaptain Database Architecture Report

> **Schema File:** `apps/api/prisma/schema.prisma`  
> **Target Database:** PostgreSQL 16 + PostGIS (`deliverycaptain_dev`, schema `deliverycaptain`)  
> **Verified Model / Enum Parity:** **30 Prisma Models = 30 SQL Tables** | **26 Prisma Enums = 26 SQL Types**  
> **Bellary Online `public` Schema Isolation:** **VERIFIED (`publicSchemaRef=False` in all migrations; `PrismaService` refuses `bellaryonline` and `schema=public`)**

---

## 1. Phase 1B Audit Correction (Source-Verified)

Direct source inspection of Phase 1B `schema.prisma` prior to Phase 2 changes revealed:
1. Phase 1B actually contained **20 models** and **12 enums** (not 18 models as noted in `PHASE_1B_DATABASE_AND_PRISMA_REPORT.md`).
2. Four schema-to-service alignment gaps existed between Phase 1B services and `schema.prisma`:
   - `AuthSession` lacked `mfa_verified`.
   - `CodCollection.idempotency_key` was `NOT NULL` even though COD due is registered before rider collection (`collectIdempotencyKey` is assigned on collection), and lacked `delivery_fee_minor`, `allocations_json`, and `cancelled`.
   - `CourierCodAccount` lacked `seller_id`, `shipping_fee_minor`, `commission_minor`, and `processed_webhook_event_ids`.
   - `SellerPayable` lacked `refunds_deducted_minor` and `reserve_cleared`.

All four gaps were cleanly resolved in the forward-only Phase 2 migration (`20261228010000_phase2_core_domain_persistence`).

---

## 2. Complete 30-Model Domain Architecture (`deliverycaptain` Schema)

| Domain Group | Models (30 Total) | Key Constraints & Relationships |
| :--- | :--- | :--- |
| **Identity, RBAC & MFA (7)** | `User`, `Role`, `Permission`, `UserRole`, `RolePermission`, `AuthSession`, `AdminMfa` | `users.seller_id -> seller_tenants.id (ON DELETE SET NULL)`; `auth_sessions.refresh_token_hash UNIQUE`; `mfa_verified` persisted; `users_contact_required_chk`. |
| **Governance & Reliability (4)** | `AuditLog`, `IdempotencyRecord`, `OutboxEvent`, `RiskLimitConfig` | Transactional outbox indexed `(status, created_at)`; `risk_limit_configs` defaults to `LOCAL_DEV_TEST_ONLY` + `approved_for_production = false`. |
| **Sellers & Riders (3)** | `SellerTenant`, `SellerBranch`, `RiderProfile` | `SellerBranch` & `RiderProfile` include decimal lat/lng (`DECIMAL(9,6)`) + PostGIS `geometry(Point, 4326)` with `GIST` spatial indexes; `commission_bps` constrained `0..10000`. |
| **Multi-Seller Orders & Fulfilment (5)** | `CustomerOrderGroup`, `SellerOrder`, `FulfilmentGroup`, `DeliveryJob`, `CarrierShipment` | Parent `CustomerOrderGroup` (`idempotency_key UNIQUE`, `grand_total_minor = items + delivery + tax` DB CHECK) → 1:N `SellerOrder` (`seller_id` indexed) → 1:N `FulfilmentGroup` (Modes A/B/C/D) → `DeliveryJob` (optimistic `version`) or `CarrierShipment` (`awb_number UNIQUE`). |
| **Payments & Refunds (2)** | `PaymentRecord`, `RefundRecord` | Vendor-agnostic `provider_code` (`MOCK_UNVERIFIED`, `PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`); `RefundRecord` enforces PostgreSQL Maker-Checker `CHECK (approved_by_admin_id IS NULL OR approved_by_admin_id <> requested_by_actor_id)`. |
| **Double-Entry Financial Ledger (3)** | `LedgerAccount`, `LedgerTransaction`, `LedgerEntry` | All money `BIGINT` paise; `LedgerEntry.amount_minor > 0` DB CHECK; `ON DELETE RESTRICT`; `idempotency_key UNIQUE`; `reverses_transaction_id UNIQUE`; optimistic `LedgerAccount.version`. |
| **Local Rider COD (2)** | `CodCollection`, `CashHandoverBatch` | 1:1 `delivery_job_id UNIQUE`; nullable `idempotency_key UNIQUE` populated on collection; `ON DELETE SET NULL` to handover batch; non-negative `BIGINT` CHECK constraints. |
| **Courier Multi-Remittance COD (2)** | `CourierCodAccount`, `CourierRemittanceTransaction` | 1:N relationship (**NO unique constraint on `carrier_shipment_id`** in `courier_remittance_transactions` so multiple legitimate partial remittances such as ₹1,200 + ₹800 = ₹2,000 persist cleanly); `provider_remittance_ref UNIQUE` and `idempotency_key UNIQUE`. |
| **Seller Payables & Settlements (2)** | `SellerPayable`, `SellerSettlement` | `seller_order_id UNIQUE`; PostgreSQL Maker-Checker `CHECK (approved_by_admin_id IS NULL OR approved_by_admin_id <> created_by_admin_id)`; `payout_provider_ref UNIQUE`; `ledger_transaction_id UNIQUE`. |

---

## 3. Financial Integrity Rules Enforced in Database Design

1. **Integer Paise Precision Only:** Zero `FLOAT`, `DOUBLE`, or `REAL` money columns anywhere in `schema.prisma` or SQL migrations (`BIGINT` minor units exclusively).
2. **Double-Entry Immutability:** `LedgerEntry` has `ON DELETE RESTRICT` and `CHECK (amount_minor > 0)`. Posted transactions are never edited; corrections post explicit reversal rows linked via `reverses_transaction_id UNIQUE`.
3. **Separate Rider COD vs. Courier COD Lifecycles:** `CodCollection` (`LocalCodStatus`: 6 stages + 5 exceptions) and `CourierCodAccount`/`CourierRemittanceTransaction` (`CourierCodStatus`: 7 states) remain completely independent tables and enums.
4. **Delivery != Verified Cash:** `SellerPayable` defaults to `PENDING_VERIFICATION` and `reserve_cleared = false`; settlement eligibility requires Ops cash verification or full courier bank remittance reconciliation plus reserve clearance.
