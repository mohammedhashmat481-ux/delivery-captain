-- DeliveryCaptain Phase 5 Forward-Only Migration:
-- Local Delivery Operations, Rider Onboarding, Dispatch Engine, OTP Proof of Delivery & Returns
-- Strictly isolated to the `deliverycaptain` schema (zero Bellary Online `public` schema references).

-- 1. Extend existing enums (forward-only, idempotent)
ALTER TYPE "deliverycaptain"."RiderDutyStatus" ADD VALUE IF NOT EXISTS 'ONLINE';
ALTER TYPE "deliverycaptain"."RiderDutyStatus" ADD VALUE IF NOT EXISTS 'BUSY';
ALTER TYPE "deliverycaptain"."RiderDutyStatus" ADD VALUE IF NOT EXISTS 'PAUSED';

ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'CREATED';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'WAITING_FOR_ASSIGNMENT';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'ACCEPTED';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'PICKUP_CONFIRMED';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'IN_TRANSIT';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'ARRIVED_AT_CUSTOMER';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'DELIVERY_FAILED';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'RETURN_REQUIRED';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'RETURN_IN_PROGRESS';
ALTER TYPE "deliverycaptain"."DeliveryJobStatus" ADD VALUE IF NOT EXISTS 'RETURNED_TO_SELLER';

-- 2. New Phase 5 enums (Enums 36–41)
CREATE TYPE "deliverycaptain"."RiderOnboardingStatus" AS ENUM (
  'APPLICATION_DRAFT',
  'APPLICATION_SUBMITTED',
  'UNDER_REVIEW',
  'ADDITIONAL_INFORMATION_REQUIRED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
  'INACTIVE'
);

CREATE TYPE "deliverycaptain"."RiderDocumentType" AS ENUM (
  'IDENTITY_PROOF',
  'DRIVING_LICENCE',
  'VEHICLE_REGISTRATION',
  'ADDRESS_PROOF',
  'PROFILE_PHOTO'
);

CREATE TYPE "deliverycaptain"."RiderDocumentStatus" AS ENUM (
  'SUBMITTED',
  'VERIFIED',
  'REJECTED',
  'REQUIRES_REUPLOAD'
);

CREATE TYPE "deliverycaptain"."RiderAssignmentStatus" AS ENUM (
  'OFFERED',
  'ACCEPTED',
  'REJECTED',
  'TIMED_OUT',
  'REASSIGNED',
  'CANCELLED',
  'COMPLETED'
);

CREATE TYPE "deliverycaptain"."DeliveryFailureReason" AS ENUM (
  'CUSTOMER_UNAVAILABLE',
  'CUSTOMER_REFUSED',
  'INCORRECT_ADDRESS',
  'CUSTOMER_UNREACHABLE',
  'STORE_NOT_READY',
  'DAMAGED_PACKAGE',
  'OTHER'
);

CREATE TYPE "deliverycaptain"."DeliveryProofMethod" AS ENUM (
  'CUSTOMER_OTP',
  'PHOTO_AND_OTP',
  'SIGNATURE_NOTE'
);

-- 3. Extend existing rider_profiles & delivery_jobs tables
ALTER TABLE "deliverycaptain"."rider_profiles"
  ADD COLUMN IF NOT EXISTS "full_name" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "phone_e164" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "phone_verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "email" VARCHAR(160),
  ADD COLUMN IF NOT EXISTS "address_line_1" VARCHAR(255),
  ADD COLUMN IF NOT EXISTS "state_code" VARCHAR(40) DEFAULT 'KA',
  ADD COLUMN IF NOT EXISTS "pincode" VARCHAR(12),
  ADD COLUMN IF NOT EXISTS "emergency_contact_name" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "emergency_contact_phone_e164" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "driving_licence_number_masked" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "onboarding_status" "deliverycaptain"."RiderOnboardingStatus" NOT NULL DEFAULT 'APPLICATION_DRAFT',
  ADD COLUMN IF NOT EXISTS "max_concurrent_jobs" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "supported_fulfilment_modes" "deliverycaptain"."FulfilmentMode"[] NOT NULL DEFAULT ARRAY['INSTANT_DELIVERY'::"deliverycaptain"."FulfilmentMode", 'LOCAL_STORE_DELIVERY'::"deliverycaptain"."FulfilmentMode"],
  ADD COLUMN IF NOT EXISTS "rejection_reason" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "additional_info_required_note" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "internal_admin_notes" TEXT,
  ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "submitted_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "approved_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "suspended_at" TIMESTAMPTZ(6);

CREATE INDEX IF NOT EXISTS "rider_profiles_onboarding_status_created_at_idx"
  ON "deliverycaptain"."rider_profiles"("onboarding_status", "created_at" DESC);

ALTER TABLE "deliverycaptain"."delivery_jobs"
  ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "priority" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "otp_required" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "delivery_otp_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "delivery_otp_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "delivery_otp_verified_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "delivery_otp_consumed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "failure_reason" "deliverycaptain"."DeliveryFailureReason",
  ADD COLUMN IF NOT EXISTS "failure_note" VARCHAR(400),
  ADD COLUMN IF NOT EXISTS "return_initiated_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "returned_to_seller_at" TIMESTAMPTZ(6);

CREATE UNIQUE INDEX IF NOT EXISTS "delivery_jobs_idempotency_key_key"
  ON "deliverycaptain"."delivery_jobs"("idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "delivery_jobs_seller_id_status_idx"
  ON "deliverycaptain"."delivery_jobs"("seller_id", "status");

-- 4. Model 50: rider_documents (private KYC only)
CREATE TABLE "deliverycaptain"."rider_documents" (
  "id" VARCHAR(36) NOT NULL,
  "rider_profile_id" VARCHAR(36) NOT NULL,
  "document_type" "deliverycaptain"."RiderDocumentType" NOT NULL,
  "document_number_masked" VARCHAR(64),
  "storage_bucket" VARCHAR(64) NOT NULL DEFAULT 'dc-private-kyc',
  "object_key" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(80) NOT NULL,
  "file_size_bytes" INTEGER NOT NULL,
  "is_public" BOOLEAN NOT NULL DEFAULT false,
  "status" "deliverycaptain"."RiderDocumentStatus" NOT NULL DEFAULT 'SUBMITTED',
  "review_note" VARCHAR(400),
  "uploaded_by_user_id" VARCHAR(36),
  "reviewed_by_admin_id" VARCHAR(36),
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "rider_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rider_documents_object_key_key" UNIQUE ("object_key"),
  CONSTRAINT "rider_documents_private_only_chk" CHECK ("is_public" = false AND "storage_bucket" = 'dc-private-kyc'),
  CONSTRAINT "rider_documents_rider_profile_id_fkey"
    FOREIGN KEY ("rider_profile_id") REFERENCES "deliverycaptain"."rider_profiles"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "rider_documents_rider_profile_id_document_type_idx"
  ON "deliverycaptain"."rider_documents"("rider_profile_id", "document_type");
CREATE INDEX "rider_documents_rider_profile_id_status_idx"
  ON "deliverycaptain"."rider_documents"("rider_profile_id", "status");

-- 5. Model 51: rider_onboarding_reviews
CREATE TABLE "deliverycaptain"."rider_onboarding_reviews" (
  "id" VARCHAR(36) NOT NULL,
  "rider_profile_id" VARCHAR(36) NOT NULL,
  "from_status" "deliverycaptain"."RiderOnboardingStatus" NOT NULL,
  "to_status" "deliverycaptain"."RiderOnboardingStatus" NOT NULL,
  "decision" VARCHAR(64) NOT NULL,
  "rider_visible_feedback" VARCHAR(500),
  "internal_note" TEXT,
  "reviewed_by_admin_id" VARCHAR(36) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "rider_onboarding_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rider_onboarding_reviews_rider_profile_id_fkey"
    FOREIGN KEY ("rider_profile_id") REFERENCES "deliverycaptain"."rider_profiles"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "rider_onboarding_reviews_rider_profile_id_created_at_idx"
  ON "deliverycaptain"."rider_onboarding_reviews"("rider_profile_id", "created_at" DESC);

-- 6. Model 52: rider_service_areas
CREATE TABLE "deliverycaptain"."rider_service_areas" (
  "id" VARCHAR(36) NOT NULL,
  "rider_profile_id" VARCHAR(36) NOT NULL,
  "city" VARCHAR(80) NOT NULL,
  "pincodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "branch_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "service_radius_meters" INTEGER NOT NULL DEFAULT 8000,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "rider_service_areas_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rider_service_areas_rider_profile_id_fkey"
    FOREIGN KEY ("rider_profile_id") REFERENCES "deliverycaptain"."rider_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "rider_service_areas_rider_profile_id_is_active_idx"
  ON "deliverycaptain"."rider_service_areas"("rider_profile_id", "is_active");
CREATE INDEX "rider_service_areas_city_is_active_idx"
  ON "deliverycaptain"."rider_service_areas"("city", "is_active");

-- 7. Model 53: rider_assignments (DB-level single active assignment per delivery_job_id!)
CREATE TABLE "deliverycaptain"."rider_assignments" (
  "id" VARCHAR(36) NOT NULL,
  "delivery_job_id" VARCHAR(64) NOT NULL,
  "rider_profile_id" VARCHAR(36) NOT NULL,
  "assignment_type" VARCHAR(24) NOT NULL DEFAULT 'MANUAL',
  "status" "deliverycaptain"."RiderAssignmentStatus" NOT NULL DEFAULT 'OFFERED',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "assigned_by_actor_id" VARCHAR(36),
  "selection_reason" VARCHAR(300),
  "scoring_breakdown_json" JSONB,
  "rejection_reason" VARCHAR(300),
  "offer_expires_at" TIMESTAMPTZ(6) NOT NULL,
  "responded_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "rider_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rider_assignments_idempotency_key_key" UNIQUE ("idempotency_key"),
  CONSTRAINT "rider_assignments_delivery_job_id_fkey"
    FOREIGN KEY ("delivery_job_id") REFERENCES "deliverycaptain"."delivery_jobs"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "rider_assignments_rider_profile_id_fkey"
    FOREIGN KEY ("rider_profile_id") REFERENCES "deliverycaptain"."rider_profiles"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Critical concurrency guard: guarantees at PostgreSQL level that at most ONE active assignment exists per DeliveryJob
CREATE UNIQUE INDEX "rider_assignments_single_active_per_job_idx"
  ON "deliverycaptain"."rider_assignments"("delivery_job_id")
  WHERE "is_active" = true;

CREATE INDEX "rider_assignments_delivery_job_id_is_active_idx"
  ON "deliverycaptain"."rider_assignments"("delivery_job_id", "is_active");
CREATE INDEX "rider_assignments_rider_profile_id_status_is_active_idx"
  ON "deliverycaptain"."rider_assignments"("rider_profile_id", "status", "is_active");
CREATE INDEX "rider_assignments_status_offer_expires_at_idx"
  ON "deliverycaptain"."rider_assignments"("status", "offer_expires_at");

-- 8. Model 54: delivery_attempts
CREATE TABLE "deliverycaptain"."delivery_attempts" (
  "id" VARCHAR(36) NOT NULL,
  "delivery_job_id" VARCHAR(64) NOT NULL,
  "rider_profile_id" VARCHAR(36) NOT NULL,
  "attempt_number" INTEGER NOT NULL,
  "outcome" VARCHAR(32) NOT NULL,
  "failure_reason" "deliverycaptain"."DeliveryFailureReason",
  "failure_note" VARCHAR(400),
  "reattempt_eligible" BOOLEAN NOT NULL DEFAULT true,
  "attempted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "delivery_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_attempts_delivery_job_id_attempt_number_key" UNIQUE ("delivery_job_id", "attempt_number"),
  CONSTRAINT "delivery_attempts_delivery_job_id_fkey"
    FOREIGN KEY ("delivery_job_id") REFERENCES "deliverycaptain"."delivery_jobs"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "delivery_attempts_delivery_job_id_attempted_at_idx"
  ON "deliverycaptain"."delivery_attempts"("delivery_job_id", "attempted_at" DESC);

-- 9. Model 55: delivery_proofs (private photo storage only)
CREATE TABLE "deliverycaptain"."delivery_proofs" (
  "id" VARCHAR(36) NOT NULL,
  "delivery_job_id" VARCHAR(64) NOT NULL,
  "rider_profile_id" VARCHAR(36) NOT NULL,
  "proof_method" "deliverycaptain"."DeliveryProofMethod" NOT NULL,
  "otp_verified" BOOLEAN NOT NULL DEFAULT false,
  "recipient_name" VARCHAR(120) NOT NULL,
  "photo_storage_bucket" VARCHAR(64),
  "photo_object_key" VARCHAR(255),
  "photo_mime_type" VARCHAR(80),
  "photo_file_size_bytes" INTEGER,
  "delivery_notes" VARCHAR(400),
  "latitude" DECIMAL(9, 6),
  "longitude" DECIMAL(9, 6),
  "delivered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "delivery_proofs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_proofs_delivery_job_id_key" UNIQUE ("delivery_job_id"),
  CONSTRAINT "delivery_proofs_photo_object_key_key" UNIQUE ("photo_object_key"),
  CONSTRAINT "delivery_proofs_private_photo_chk" CHECK ("photo_storage_bucket" IS NULL OR "photo_storage_bucket" = 'dc-private-kyc'),
  CONSTRAINT "delivery_proofs_delivery_job_id_fkey"
    FOREIGN KEY ("delivery_job_id") REFERENCES "deliverycaptain"."delivery_jobs"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "delivery_proofs_rider_profile_id_delivered_at_idx"
  ON "deliverycaptain"."delivery_proofs"("rider_profile_id", "delivered_at" DESC);

-- 10. Model 56: delivery_status_history
CREATE TABLE "deliverycaptain"."delivery_status_history" (
  "id" VARCHAR(36) NOT NULL,
  "delivery_job_id" VARCHAR(64) NOT NULL,
  "from_status" VARCHAR(64),
  "to_status" VARCHAR(64) NOT NULL,
  "reason" VARCHAR(400),
  "actor_user_id" VARCHAR(36),
  "actor_role" VARCHAR(40),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "delivery_status_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "delivery_status_history_delivery_job_id_fkey"
    FOREIGN KEY ("delivery_job_id") REFERENCES "deliverycaptain"."delivery_jobs"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "delivery_status_history_delivery_job_id_created_at_idx"
  ON "deliverycaptain"."delivery_status_history"("delivery_job_id", "created_at" DESC);

-- 11. Model 57: rider_notifications
CREATE TABLE "deliverycaptain"."rider_notifications" (
  "id" VARCHAR(36) NOT NULL,
  "rider_profile_id" VARCHAR(36) NOT NULL,
  "channel" VARCHAR(64) NOT NULL,
  "event_type" VARCHAR(64) NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "body" VARCHAR(400) NOT NULL,
  "reference_id" VARCHAR(64),
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "is_mock_push" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "rider_notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rider_notifications_rider_profile_id_fkey"
    FOREIGN KEY ("rider_profile_id") REFERENCES "deliverycaptain"."rider_profiles"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "rider_notifications_rider_profile_id_created_at_idx"
  ON "deliverycaptain"."rider_notifications"("rider_profile_id", "created_at" DESC);
