# PHASE 7 — WEBHOOK SECURITY AND PROCESSING REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Hardened Local HMAC-SHA256 Pipeline; No Live Carrier Endpoints)

---

## 1. Hardened Webhook Ingestion Pipeline

Endpoint: `POST /api/dc/v1/webhooks/couriers/:providerCode` (`CourierWebhookController`).

Every incoming courier webhook passes through a strict 6-stage defense-in-depth pipeline (`CourierTrackingWebhookCodService.ingestProviderWebhook`):

1. **Provider Lookup:** Unknown `providerCode` rejected (`HTTP 404 COURIER_PROVIDER_NOT_FOUND`).
2. **Timestamp Replay Protection FIRST:** Requires `x-dc-timestamp` header (Unix epoch seconds). Missing, non-numeric, or stale timestamps outside `±300 seconds` are immediately rejected with **`HTTP 401 WEBHOOK_TIMESTAMP_EXPIRED`** before any payload parsing.
3. **Cryptographic HMAC-SHA256 Signature Verification FIRST:** Computes `HMAC-SHA256(secret, "${timestamp}.${rawBody}")` and compares against `x-dc-signature` using constant-time `crypto.timingSafeEqual`. Verification is **never disabled** and runs **before** Zod payload schema parsing so forged requests always receive **`HTTP 401 INVALID_WEBHOOK_SIGNATURE`** and cannot probe payload validation rules.
4. **Payload Validation:** Validated strictly via `courierWebhookPayloadSchema`.
5. **Durable Deduplication:** Checks unique constraint `(providerCode, providerEventId)` on `deliverycaptain.courier_webhook_events`. Replayed valid events return `200` with `{ status: 'DUPLICATE', duplicateIgnored: true }` without double-applying tracking updates or duplicate COD records.
6. **PII-Scrubbed Durable Storage & Processing:** Persists `CourierWebhookEvent` (`payloadHash`, scrubbed `payloadSummaryJson`, `correlationId`, `attempts`, `maxAttempts = 3`) **before** executing domain state updates.

---

## 2. Failure Handling, Dead-Lettering & Admin Retry

- If domain processing fails (e.g., transient dependency failure, simulated in tests via `forceProcessingFailure: true`), the webhook event transitions to **`FAILED`** (or **`DEAD_LETTERED`** once `attempts >= maxAttempts`) with `lastError` captured — the event is never silently dropped.
- Operations Admin (`OPS_CARRIERS_MANAGE` + `@RequireAdminMfa()`) inspects failed/dead-lettered webhooks via `GET /api/dc/v1/admin/couriers/webhooks` and triggers replay via `POST /api/dc/v1/admin/couriers/webhooks/:webhookEventId/retry`.
- Every retry is recorded in `AuditLog` (`COURIER_WEBHOOK_RETRIED`).

---

## 3. Financial Guardrails on Webhooks

- A `DELIVERY_UPDATE` (`DELIVERED`) webhook on a COD shipment **ONLY** marks `CourierCodAccount` as Stage 1 unverified (`COURIER_COD_REPORTED_COLLECTED` -> `COURIER_REMITTANCE_PENDING`). It **never** posts settled bank receipt or makes `SellerPayable` eligible for payout.
- A `COD_REMITTANCE_REPORT` webhook **ONLY** creates a `CourierRemittanceTransaction` in `remittanceStatus = REPORTED` (unverified). It **never** marks the remittance `VERIFIED`, never posts settled bank ledger credits, and never releases seller payout funds without Finance Admin MFA bank-UTR reconciliation.

---

## 4. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Tests 3 & 4):
  - Forged HMAC signature -> `401 INVALID_WEBHOOK_SIGNATURE`.
  - Expired timestamp (>300s old) -> `401 WEBHOOK_TIMESTAMP_EXPIRED`.
  - Duplicate `(providerCode, eventId)` replay -> `200` `DUPLICATE` (`duplicateIgnored: true`), zero duplicate tracking events.
  - Processing failure -> stored as `FAILED` -> Ops Admin with MFA retries (`POST .../retry`) -> transitions cleanly to `PROCESSED`.
  - Ops Admin without MFA blocked (`403`) on webhook retry.
