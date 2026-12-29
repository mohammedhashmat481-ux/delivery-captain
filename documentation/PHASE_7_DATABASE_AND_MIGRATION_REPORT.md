# PHASE 7 — DATABASE AND MIGRATION REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Schema Validated, Prisma Client Generated & SQL Parity 100% Verified (Live PostgreSQL Migration Execution BLOCKED — No Docker on Windows)

---

## 1. Schema Isolation & SQL Parity Summary

- **Schema Ownership:** 100% of DeliveryCaptain tables and enums reside exclusively inside PostgreSQL schema **`deliverycaptain`**.
- **Bellary Online `public` Schema:** **ZERO** references (`PublicRefs=0`), completely untouched.
- **Verified Static Parity Metrics:**
  - Prisma Models: **`66`** | Migration `CREATE TABLE "deliverycaptain".*`: **`66`**
  - Prisma Enums: **`49`** | Migration `CREATE TYPE "deliverycaptain".*`: **`49`**
  - Cross-schema `public` references: **`0`**
- **Prisma Commands Verified:**
  - `pnpm --filter @dc/api prisma:validate` — **PASSED** (`The schema at prisma\schema.prisma is valid`)
  - `pnpm --filter @dc/api prisma:generate` — **PASSED** (Prisma Client v6.4.1 generated cleanly)

---

## 2. Migration 7 Details

**File:** `apps/api/prisma/migrations/20261228060000_phase7_third_party_courier_logistics/migration.sql`  
**Style:** Forward-only, additive DDL (`ALTER TABLE` + `CREATE TYPE` + `CREATE TABLE` + `CREATE INDEX`). Zero destructive drops or resets.

### 6 New Enums Added (`deliverycaptain` schema)
1. `CourierNormalizedStatus` (18 states)
2. `CourierPickupStatus` (`SCHEDULED`, `PICKUP_FAILED`, `PICKED_UP`, `CANCELLED`)
3. `CourierWebhookStatus` (`RECEIVED`, `PROCESSED`, `DUPLICATE`, `FAILED`, `DEAD_LETTERED`)
4. `CourierExceptionType` (9 types including `RTO_TRIGGERED`, `PARCEL_LOST`, `PARCEL_DAMAGED`)
5. `CourierExceptionResolutionStatus` (`OPEN`, `UNDER_INVESTIGATION`, `RESOLVED`, `ESCALATED`, `CLOSED`)
6. `CourierRemittanceVerificationStatus` (`REPORTED`, `VERIFIED`, `DISPUTED`, `REVERSED`)

### 2 Existing Tables Extended (Additive Columns Only)
1. **`deliverycaptain.carrier_shipments`** — Added `provider_id`, `service_code`, `quote_id`, `provider_shipment_ref`, `booking_state`, `normalized_status`, `label_bucket`, `label_object_key`, `label_format`, `label_generated_at`, `estimated_delivery_at`, `rto_initiated_at`, `returned_to_seller_at`, `cancelled_at`, `cancellation_reason`, `last_webhook_event_at`, `version` (optimistic lock).
2. **`deliverycaptain.courier_remittance_transactions`** — Preserved 1:N multi-remittance support per `carrier_shipment_id`; added `idempotency_key` (`UNIQUE`), `remittance_status`, `evidence_ref`, `ledger_transaction_id`, `reverses_remittance_id`, `is_reversal`, `dispute_note`, `verified_by_admin_id`, `verified_at`, `version` (optimistic lock).

### 8 New Tables Created (`deliverycaptain` schema)
1. `deliverycaptain.courier_providers`
2. `deliverycaptain.courier_rate_quotes`
3. `deliverycaptain.courier_parcels`
4. `deliverycaptain.courier_pickups`
5. `deliverycaptain.courier_tracking_events`
6. `deliverycaptain.courier_webhook_events` (with `UNIQUE(provider_code, provider_event_id)`)
7. `deliverycaptain.courier_shipment_exceptions`
8. `deliverycaptain.courier_integration_logs`

---

## 3. Repository Layer (Repository #22 of 22)

- **Interface:** `PHASE7_COURIER_REPOSITORY` / `IPhase7CourierRepository` (`apps/api/src/persistence/repositories/phase7.interfaces.ts`)
- **Production Implementation:** `PrismaPhase7CourierRepository` (`apps/api/src/persistence/repositories/prisma/prisma-phase7-courier.repository.ts`) registered & exported in `PrismaModule` (`apps/api/src/persistence/prisma/prisma.module.ts`) alongside all 21 prior repositories (**22 total Prisma repositories, zero silent fallback**).
- **Optimistic Concurrency Control:** `updateShipmentOptimistic`, `updateParcelOptimistic`, `updatePickupOptimistic`, and `updateRemittanceOptimistic` all use `updateMany({ where: { id, version } })` and throw `409 ConflictException` on stale version writes (verified via Mock-Prisma unit tests).
- **Test-Only Adapter:** `InMemoryPhase7CourierRepository` resides strictly in `apps/api/src/persistence/testing/phase7-in-memory-repositories.ts` and is never imported by `AppModule` or `PrismaModule`.

---

## 4. Live PostgreSQL Execution Status

- **BLOCKED / NOT VERIFIED:** Running `prisma migrate deploy` and `pnpm test:pg` against a live PostgreSQL 16 + PostGIS database could not be executed locally because Docker is intentionally not installed on the Windows development machine and remote/VPS database access is strictly prohibited. All 7 SQL migrations remain ready for staging/local PostgreSQL execution once a local Postgres instance is available.
