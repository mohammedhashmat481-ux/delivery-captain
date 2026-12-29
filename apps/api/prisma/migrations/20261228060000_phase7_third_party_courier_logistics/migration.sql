-- Phase 7: Third-Party Courier Integration, Shipment Management, Tracking, Webhooks & COD Remittance
-- Strictly isolated inside `deliverycaptain` schema. ZERO references to `public` schema.
-- Forward-only additive migration.

CREATE TYPE "deliverycaptain"."CourierNormalizedStatus" AS ENUM (
  'SHIPMENT_DRAFT',
  'SHIPMENT_BOOKED',
  'PICKUP_PENDING',
  'PICKUP_SCHEDULED',
  'PICKED_UP',
  'IN_TRANSIT',
  'REACHED_ORIGIN_HUB',
  'REACHED_DESTINATION_HUB',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'DELIVERY_ATTEMPT_FAILED',
  'DELIVERY_EXCEPTION',
  'RTO_INITIATED',
  'RTO_IN_TRANSIT',
  'RETURNED_TO_SELLER',
  'CANCELLED',
  'LOST',
  'DAMAGED'
);

CREATE TYPE "deliverycaptain"."CourierPickupStatus" AS ENUM (
  'PICKUP_REQUESTED',
  'PICKUP_SCHEDULED',
  'PICKUP_CONFIRMED',
  'PICKUP_FAILED',
  'PICKUP_RESCHEDULED',
  'PICKUP_CANCELLED'
);

CREATE TYPE "deliverycaptain"."CourierWebhookStatus" AS ENUM (
  'RECEIVED',
  'PROCESSED',
  'DUPLICATE',
  'FAILED',
  'DEAD_LETTERED'
);

CREATE TYPE "deliverycaptain"."CourierExceptionType" AS ENUM (
  'DELIVERY_ATTEMPT_FAILED',
  'INCORRECT_ADDRESS',
  'CUSTOMER_UNAVAILABLE',
  'CUSTOMER_REFUSED',
  'PARCEL_DAMAGED',
  'PARCEL_LOST',
  'SHIPMENT_DELAYED',
  'PICKUP_FAILED',
  'RTO_EXCEPTION'
);

CREATE TYPE "deliverycaptain"."CourierExceptionResolutionStatus" AS ENUM (
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'ESCALATED'
);

CREATE TYPE "deliverycaptain"."CourierRemittanceVerificationStatus" AS ENUM (
  'REPORTED',
  'VERIFIED',
  'DISPUTED',
  'REVERSED'
);

-- 1. CourierProvider Directory & Configuration (never stores plaintext secrets)
CREATE TABLE "deliverycaptain"."courier_providers" (
  "id" VARCHAR(36) NOT NULL,
  "code" VARCHAR(64) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "adapter_type" VARCHAR(64) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "is_mock_provider" BOOLEAN NOT NULL DEFAULT true,
  "supported_services_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "supported_regions_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "supports_cod" BOOLEAN NOT NULL DEFAULT true,
  "supports_prepaid" BOOLEAN NOT NULL DEFAULT true,
  "supports_reverse_pickup" BOOLEAN NOT NULL DEFAULT false,
  "supports_tracking" BOOLEAN NOT NULL DEFAULT true,
  "max_weight_grams" INTEGER NOT NULL DEFAULT 15000,
  "max_length_cm" DECIMAL(8,2) NOT NULL DEFAULT 100,
  "max_width_cm" DECIMAL(8,2) NOT NULL DEFAULT 100,
  "max_height_cm" DECIMAL(8,2) NOT NULL DEFAULT 100,
  "config_version" INTEGER NOT NULL DEFAULT 1,
  "credential_ref" VARCHAR(128) NOT NULL,
  "webhook_secret_ref" VARCHAR(128) NOT NULL,
  "timeout_ms" INTEGER NOT NULL DEFAULT 5000,
  "max_retries" INTEGER NOT NULL DEFAULT 2,
  "rate_limit_per_minute" INTEGER NOT NULL DEFAULT 120,
  "circuit_state" VARCHAR(24) NOT NULL DEFAULT 'CLOSED',
  "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
  "last_health_check_at" TIMESTAMPTZ(6),
  "last_health_status" VARCHAR(32),
  "last_error_message" VARCHAR(400),
  "last_error_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "courier_providers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "courier_providers_code_key" ON "deliverycaptain"."courier_providers"("code");
CREATE INDEX "courier_providers_is_active_adapter_type_idx" ON "deliverycaptain"."courier_providers"("is_active", "adapter_type");

-- 2. Extend CarrierShipment additively
ALTER TABLE "deliverycaptain"."carrier_shipments"
  ADD COLUMN "provider_id" VARCHAR(36),
  ADD COLUMN "service_code" VARCHAR(64) NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN "quote_id" VARCHAR(36),
  ADD COLUMN "provider_shipment_ref" VARCHAR(128),
  ADD COLUMN "booking_state" VARCHAR(40) NOT NULL DEFAULT 'BOOKED',
  ADD COLUMN "normalized_status" "deliverycaptain"."CourierNormalizedStatus" NOT NULL DEFAULT 'SHIPMENT_BOOKED',
  ADD COLUMN "label_bucket" VARCHAR(64),
  ADD COLUMN "label_object_key" VARCHAR(255),
  ADD COLUMN "label_format" VARCHAR(24),
  ADD COLUMN "label_generated_at" TIMESTAMPTZ(6),
  ADD COLUMN "estimated_delivery_at" TIMESTAMPTZ(6),
  ADD COLUMN "rto_initiated_at" TIMESTAMPTZ(6),
  ADD COLUMN "returned_to_seller_at" TIMESTAMPTZ(6),
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(6),
  ADD COLUMN "cancellation_reason" VARCHAR(300),
  ADD COLUMN "last_webhook_event_at" TIMESTAMPTZ(6),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX "carrier_shipments_label_object_key_key" ON "deliverycaptain"."carrier_shipments"("label_object_key");
CREATE INDEX "carrier_shipments_seller_id_normalized_status_idx" ON "deliverycaptain"."carrier_shipments"("seller_id", "normalized_status");
ALTER TABLE "deliverycaptain"."carrier_shipments"
  ADD CONSTRAINT "carrier_shipments_provider_id_fkey"
  FOREIGN KEY ("provider_id") REFERENCES "deliverycaptain"."courier_providers"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Extend CourierRemittanceTransaction additively (preserves 1:N partial remittances per shipment!)
ALTER TABLE "deliverycaptain"."courier_remittance_transactions"
  ALTER COLUMN "dispute_note" TYPE VARCHAR(400),
  ADD COLUMN "remittance_status" "deliverycaptain"."CourierRemittanceVerificationStatus" NOT NULL DEFAULT 'VERIFIED',
  ADD COLUMN "evidence_ref" VARCHAR(255),
  ADD COLUMN "ledger_transaction_id" VARCHAR(36),
  ADD COLUMN "reverses_remittance_id" VARCHAR(36),
  ADD COLUMN "verified_by_admin_id" VARCHAR(36),
  ADD COLUMN "remitted_at" TIMESTAMPTZ(6),
  ADD COLUMN "verified_at" TIMESTAMPTZ(6),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX "courier_remittance_transactions_ledger_transaction_id_key" ON "deliverycaptain"."courier_remittance_transactions"("ledger_transaction_id");
CREATE UNIQUE INDEX "courier_remittance_transactions_reverses_remittance_id_key" ON "deliverycaptain"."courier_remittance_transactions"("reverses_remittance_id");
CREATE INDEX "courier_remittance_transactions_carrier_shipment_id_remittance_status_idx" ON "deliverycaptain"."courier_remittance_transactions"("carrier_shipment_id", "remittance_status");

-- 4. CourierRateQuote
CREATE TABLE "deliverycaptain"."courier_rate_quotes" (
  "id" VARCHAR(36) NOT NULL,
  "quote_code" VARCHAR(64) NOT NULL,
  "provider_code" VARCHAR(64) NOT NULL,
  "service_code" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64),
  "branch_id" VARCHAR(36),
  "pickup_pincode" VARCHAR(12) NOT NULL,
  "drop_pincode" VARCHAR(12) NOT NULL,
  "weight_grams" INTEGER NOT NULL,
  "length_cm" DECIMAL(8,2) NOT NULL,
  "width_cm" DECIMAL(8,2) NOT NULL,
  "height_cm" DECIMAL(8,2) NOT NULL,
  "declared_value_minor" BIGINT NOT NULL,
  "is_cod" BOOLEAN NOT NULL DEFAULT false,
  "cod_amount_minor" BIGINT NOT NULL DEFAULT 0,
  "serviceable" BOOLEAN NOT NULL DEFAULT false,
  "cod_available" BOOLEAN NOT NULL DEFAULT false,
  "estimated_charge_minor" BIGINT NOT NULL DEFAULT 0,
  "estimated_days_min" INTEGER,
  "estimated_days_max" INTEGER,
  "failure_reason" VARCHAR(300),
  "is_mock_quote" BOOLEAN NOT NULL DEFAULT true,
  "provider_quote_ref" VARCHAR(128),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "consumed_by_shipment_id" VARCHAR(64),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "courier_rate_quotes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "courier_rate_quotes_quote_code_key" ON "deliverycaptain"."courier_rate_quotes"("quote_code");
CREATE INDEX "courier_rate_quotes_provider_code_pickup_pincode_drop_pincode_idx" ON "deliverycaptain"."courier_rate_quotes"("provider_code", "pickup_pincode", "drop_pincode");
CREATE INDEX "courier_rate_quotes_seller_id_created_at_idx" ON "deliverycaptain"."courier_rate_quotes"("seller_id", "created_at" DESC);

-- 5. CourierParcel
CREATE TABLE "deliverycaptain"."courier_parcels" (
  "id" VARCHAR(36) NOT NULL,
  "parcel_reference" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "carrier_shipment_id" VARCHAR(64),
  "seller_id" VARCHAR(64) NOT NULL,
  "branch_id" VARCHAR(36),
  "weight_grams" INTEGER NOT NULL,
  "length_cm" DECIMAL(8,2) NOT NULL,
  "width_cm" DECIMAL(8,2) NOT NULL,
  "height_cm" DECIMAL(8,2) NOT NULL,
  "package_count" INTEGER NOT NULL DEFAULT 1,
  "declared_value_minor" BIGINT NOT NULL,
  "item_description" VARCHAR(250) NOT NULL,
  "shipment_category" VARCHAR(64) NOT NULL,
  "handling_instructions" VARCHAR(300),
  "is_packed_confirmed" BOOLEAN NOT NULL DEFAULT false,
  "packed_at" TIMESTAMPTZ(6),
  "packed_by_user_id" VARCHAR(36),
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "courier_parcels_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "courier_parcels_parcel_reference_key" ON "deliverycaptain"."courier_parcels"("parcel_reference");
CREATE INDEX "courier_parcels_seller_id_seller_order_id_idx" ON "deliverycaptain"."courier_parcels"("seller_id", "seller_order_id");
CREATE INDEX "courier_parcels_carrier_shipment_id_idx" ON "deliverycaptain"."courier_parcels"("carrier_shipment_id");
ALTER TABLE "deliverycaptain"."courier_parcels"
  ADD CONSTRAINT "courier_parcels_carrier_shipment_id_fkey"
  FOREIGN KEY ("carrier_shipment_id") REFERENCES "deliverycaptain"."carrier_shipments"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- 6. CourierPickup
CREATE TABLE "deliverycaptain"."courier_pickups" (
  "id" VARCHAR(36) NOT NULL,
  "carrier_shipment_id" VARCHAR(64) NOT NULL,
  "provider_code" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "branch_id" VARCHAR(36),
  "idempotency_key" VARCHAR(128) NOT NULL,
  "provider_pickup_ref" VARCHAR(128),
  "scheduled_window_start" TIMESTAMPTZ(6) NOT NULL,
  "scheduled_window_end" TIMESTAMPTZ(6) NOT NULL,
  "status" "deliverycaptain"."CourierPickupStatus" NOT NULL DEFAULT 'PICKUP_REQUESTED',
  "failure_reason" VARCHAR(300),
  "picked_up_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "provider_response_json" JSONB,
  "is_mock_pickup" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "courier_pickups_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "courier_pickups_idempotency_key_key" ON "deliverycaptain"."courier_pickups"("idempotency_key");
CREATE INDEX "courier_pickups_carrier_shipment_id_status_idx" ON "deliverycaptain"."courier_pickups"("carrier_shipment_id", "status");
CREATE INDEX "courier_pickups_seller_id_status_idx" ON "deliverycaptain"."courier_pickups"("seller_id", "status");
ALTER TABLE "deliverycaptain"."courier_pickups"
  ADD CONSTRAINT "courier_pickups_carrier_shipment_id_fkey"
  FOREIGN KEY ("carrier_shipment_id") REFERENCES "deliverycaptain"."carrier_shipments"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- 7. CourierTrackingEvent
CREATE TABLE "deliverycaptain"."courier_tracking_events" (
  "id" VARCHAR(36) NOT NULL,
  "carrier_shipment_id" VARCHAR(64) NOT NULL,
  "provider_code" VARCHAR(64) NOT NULL,
  "provider_event_ref" VARCHAR(128) NOT NULL,
  "original_provider_status" VARCHAR(80) NOT NULL,
  "normalized_status" "deliverycaptain"."CourierNormalizedStatus" NOT NULL,
  "event_timestamp" TIMESTAMPTZ(6) NOT NULL,
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "location_text" VARCHAR(160),
  "event_description" VARCHAR(400),
  "source" VARCHAR(32) NOT NULL,
  "processing_outcome" VARCHAR(40) NOT NULL,
  CONSTRAINT "courier_tracking_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "courier_tracking_events_carrier_shipment_id_provider_event_ref_key" ON "deliverycaptain"."courier_tracking_events"("carrier_shipment_id", "provider_event_ref");
CREATE INDEX "courier_tracking_events_carrier_shipment_id_event_timestamp_idx" ON "deliverycaptain"."courier_tracking_events"("carrier_shipment_id", "event_timestamp" DESC);
ALTER TABLE "deliverycaptain"."courier_tracking_events"
  ADD CONSTRAINT "courier_tracking_events_carrier_shipment_id_fkey"
  FOREIGN KEY ("carrier_shipment_id") REFERENCES "deliverycaptain"."carrier_shipments"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- 8. CourierWebhookEvent
CREATE TABLE "deliverycaptain"."courier_webhook_events" (
  "id" VARCHAR(36) NOT NULL,
  "provider_code" VARCHAR(64) NOT NULL,
  "provider_event_id" VARCHAR(128) NOT NULL,
  "carrier_shipment_id" VARCHAR(64),
  "awb_number" VARCHAR(100),
  "event_type" VARCHAR(48) NOT NULL,
  "signature_verified" BOOLEAN NOT NULL DEFAULT false,
  "timestamp_valid" BOOLEAN NOT NULL DEFAULT false,
  "payload_hash" VARCHAR(64) NOT NULL,
  "payload_summary_json" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "status" "deliverycaptain"."CourierWebhookStatus" NOT NULL DEFAULT 'RECEIVED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 3,
  "last_error" VARCHAR(400),
  "correlation_id" VARCHAR(64) NOT NULL,
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at" TIMESTAMPTZ(6),
  CONSTRAINT "courier_webhook_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "courier_webhook_events_provider_code_provider_event_id_key" ON "deliverycaptain"."courier_webhook_events"("provider_code", "provider_event_id");
CREATE INDEX "courier_webhook_events_provider_code_status_received_at_idx" ON "deliverycaptain"."courier_webhook_events"("provider_code", "status", "received_at" DESC);
CREATE INDEX "courier_webhook_events_awb_number_idx" ON "deliverycaptain"."courier_webhook_events"("awb_number");

-- 9. CourierShipmentException
CREATE TABLE "deliverycaptain"."courier_shipment_exceptions" (
  "id" VARCHAR(36) NOT NULL,
  "carrier_shipment_id" VARCHAR(64) NOT NULL,
  "seller_order_id" VARCHAR(64) NOT NULL,
  "seller_id" VARCHAR(64) NOT NULL,
  "provider_code" VARCHAR(64) NOT NULL,
  "exception_type" "deliverycaptain"."CourierExceptionType" NOT NULL,
  "reason" VARCHAR(400) NOT NULL,
  "provider_reference" VARCHAR(128),
  "resolution_status" "deliverycaptain"."CourierExceptionResolutionStatus" NOT NULL DEFAULT 'OPEN',
  "resolution_note" VARCHAR(400),
  "seller_notified" BOOLEAN NOT NULL DEFAULT false,
  "resolved_by_admin_id" VARCHAR(36),
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMPTZ(6),
  CONSTRAINT "courier_shipment_exceptions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "courier_shipment_exceptions_carrier_shipment_id_resolution_status_idx" ON "deliverycaptain"."courier_shipment_exceptions"("carrier_shipment_id", "resolution_status");
CREATE INDEX "courier_shipment_exceptions_seller_id_resolution_status_idx" ON "deliverycaptain"."courier_shipment_exceptions"("seller_id", "resolution_status");
ALTER TABLE "deliverycaptain"."courier_shipment_exceptions"
  ADD CONSTRAINT "courier_shipment_exceptions_carrier_shipment_id_fkey"
  FOREIGN KEY ("carrier_shipment_id") REFERENCES "deliverycaptain"."carrier_shipments"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- 10. CourierIntegrationLog
CREATE TABLE "deliverycaptain"."courier_integration_logs" (
  "id" VARCHAR(36) NOT NULL,
  "provider_code" VARCHAR(64) NOT NULL,
  "operation" VARCHAR(64) NOT NULL,
  "correlation_id" VARCHAR(64) NOT NULL,
  "carrier_shipment_id" VARCHAR(64),
  "success" BOOLEAN NOT NULL DEFAULT true,
  "http_status" INTEGER,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "error_code" VARCHAR(64),
  "error_message" VARCHAR(400),
  "is_mock" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "courier_integration_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "courier_integration_logs_provider_code_created_at_idx" ON "deliverycaptain"."courier_integration_logs"("provider_code", "created_at" DESC);
CREATE INDEX "courier_integration_logs_correlation_id_idx" ON "deliverycaptain"."courier_integration_logs"("correlation_id");
