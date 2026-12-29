# PHASE 7 — SECURITY AND TENANT ISOLATION REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (Adversarial Security & Tenant-Isolation Matrix Passed)

---

## 1. Threat Model & Enforced Controls

| Security Control | Implementation & Verification |
|---|---|
| **Webhook Cryptographic Authentication** | Mandatory HMAC-SHA256 verification (`crypto.timingSafeEqual`) over `"${timestamp}.${rawBody}"` executed **before** payload schema parsing. Forged signatures always rejected (`401 INVALID_WEBHOOK_SIGNATURE`). Never disabled. |
| **Webhook Replay Window** | Mandatory `x-dc-timestamp` header checked against `±300 seconds` skew window. Missing or stale timestamps rejected (`401 WEBHOOK_TIMESTAMP_EXPIRED`). |
| **Webhook Deduplication** | Unique DB constraint `(provider_code, provider_event_id)` guarantees replayed valid webhooks return `DUPLICATE` without double state mutation or double COD entries. |
| **Courier Secret Isolation** | Database stores only `credentialRef` and `webhookSecretRef`. No API keys, tokens, or webhook secrets are stored in DB, returned by serializers, or written to `CourierIntegrationLog`. |
| **Private Shipping Labels** | `CARRIER_LABEL` maps strictly to private bucket `dc-private-kyc` (`apps/api/src/common/crypto.ts`). Labels are accessed only through authenticated endpoints issuing short-lived signed URLs after strict ownership checks. |
| **Cross-Seller Tenant Isolation** | `SellerTenantGuard` + `SellerAccessService` enforce ownership on parcels, quotes, bookings, shipments, labels, pickups, exceptions, and read-only courier COD views. Cross-seller access returns `403 Forbidden`. |
| **Customer Tracking Isolation** | `GET /api/dc/v1/customer/orders/:orderGroupId/shipments` verifies `orderGroup.customerRefId === principal.sub`; cross-customer access returns `403 Forbidden`. Customer payload omits internal seller/finance/admin fields. |
| **Admin RBAC + TOTP MFA** | Provider create/patch, shipment timeout recovery, shipment cancellation, webhook retry, and exception resolution require `OPS_CARRIERS_MANAGE` + `@RequireAdminMfa()`. Courier COD remittance create/verify/dispute/reverse require `FINANCE_COURIER_RECONCILE` + `@RequireAdminMfa()`. |
| **Financial & COD Integrity** | All money uses `BIGINT` paise. Delivery webhooks never mark COD verified or payable eligible. Remittance webhooks only record `REPORTED` (unverified). Over-remittance blocked (`409`). Verified remittances are immutable; corrections require compensating reversal (`isReversal = true`) + balanced Phase 6 double-entry ledger entries. |
| **Zero Auto-Refund on RTO** | RTO and lost/damaged parcel events log exceptions and never automatically create or approve refunds. |
| **Zero Production Fallback** | `AppModule` binds `PHASE7_COURIER_REPOSITORY` strictly to `PrismaPhase7CourierRepository` (verified by NestJS DI reflection test). |
| **Bellary Online Isolation** | `D:\qelvora.in\bellaryonline\` verified untouched (`git status -s` empty, HEAD `36b0e95`); `PublicRefs=0` in Prisma schema and all 7 SQL migrations. |

---

## 2. Adversarial Tests Executed & Passed

All security cases were executed and passed in `apps/api/src/modules/phase7.integration.spec.ts`:
- Ops Admin without MFA blocked on provider create/patch (`403`), webhook retry (`403`), timeout recovery (`403`).
- Finance Admin without MFA blocked on remittance verify (`403`).
- Ops Admin without `FINANCE_COURIER_RECONCILE` blocked on remittance verify (`403`).
- Seller blocked from admin provider/courier/remittance endpoints (`403`).
- Seller B blocked from Seller A's parcels, shipping labels, and pickup cancellation (`403`).
- Customer 2 blocked from Customer 1's shipment tracking (`403`).
- Forged webhook signature (`401`), expired webhook timestamp (`401`), duplicate webhook replay (`200 DUPLICATE`), post-`DELIVERED` tracking rollback attempt (ignored cleanly).
- Duplicate remittance ref blocked, excess remittance above expected COD blocked (`409`).
