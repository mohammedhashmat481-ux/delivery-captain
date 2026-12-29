# Phase 5 — Database Schema, Prisma Models & Migration Report

> **ORM:** Prisma 6.4.1  
> **Target Schema:** `deliverycaptain` ONLY (Bellary Online `public` schema references = **0**)  
> **Live PostgreSQL Verification Status:** **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`** (Docker Desktop intentionally not installed on Windows; VPS/remote DB access prohibited).

---

## 1. Schema Parity & Isolation Audit

| Metric | Phase 4 Baseline | Phase 5 Total | Verified Parity |
|---|---|---|---|
| Prisma Models (`schema.prisma`) | 49 | **57** (+8) | `57 Models = 57 SQL CREATE TABLE` statements |
| Prisma Enums (`schema.prisma`) | 35 | **41** (+6 new, +2 extended) | `41 Enums = 41 SQL CREATE TYPE` statements |
| Bellary Online `public` Schema Refs | 0 | **0** | Verified across all 5 migrations |
| Prisma Repositories in `PrismaModule` | 18 | **20** (+2) | Zero silent in-memory fallback |

---

## 2. Forward-Only Migration 5 Summary

**File:** `apps/api/prisma/migrations/20261228040000_phase5_rider_dispatch_pod_returns/migration.sql`

- **Enum Extensions:** Extended `RiderDutyStatus` (`ONLINE`, `BUSY`, `PAUSED`) and `DeliveryJobStatus` (full 14-state local delivery lifecycle); added 6 new enums (`RiderOnboardingStatus`, `RiderDocumentType`, `RiderDocumentStatus`, `RiderAssignmentStatus`, `DeliveryFailureReason`, `DeliveryProofMethod`).
- **Additive Extensions on Existing Tables:** Extended `rider_profiles` (onboarding status, phone verification, emergency contact, capacity, review notes, supported modes) and `delivery_jobs` (idempotency key, hashed OTP expiry/attempts/consumed flags, failure reason/note, return timestamps, priority).
- **8 New Phase 5 Tables (All in `deliverycaptain` schema):**
  1. `rider_documents` (CHECK constraint: `is_public = false AND storage_bucket = 'dc-private-kyc'`)
  2. `rider_onboarding_reviews`
  3. `rider_service_areas`
  4. `rider_assignments` (**partial unique index** `rider_assignments_single_active_per_job_idx` on `delivery_job_id WHERE is_active = true`)
  5. `delivery_attempts` (`UNIQUE (delivery_job_id, attempt_number)`)
  6. `delivery_proofs` (`UNIQUE (delivery_job_id)`, CHECK private bucket `dc-private-kyc`)
  7. `delivery_status_history`
  8. `rider_notifications`
- **Offline Prisma Checks:** `prisma validate` **PASSED**, `prisma generate` **PASSED**. Live `prisma migrate deploy` & `pnpm test:pg`: **`BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`**.
