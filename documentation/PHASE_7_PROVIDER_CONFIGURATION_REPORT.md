# PHASE 7 — COURIER PROVIDER CONFIGURATION REPORT

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration  
**Status:** Verified Locally (No Real Courier Credentials Stored or Connected)

---

## 1. Provider Directory & Configuration Model

`CourierProvider` (stored in `deliverycaptain.courier_providers`) manages all registered third-party courier integrations with strict configuration versioning and secret hygiene:

- **Identity & Activation:** `code` (unique, e.g. `MOCK_EXPRESS_AIR`, `MOCK_SURFACE_LOGISTICS`), `name`, `adapterType`, `isActive`, `isMockProvider`.
- **Capabilities & Limits:** `supportedServices[]`, `supportedRegions[]`, `supportsCod`, `supportsPrepaid`, `supportsReversePickup`, `supportsTracking`, `maxWeightGrams`, `maxLengthCm`, `maxWidthCm`, `maxHeightCm`.
- **Operational Controls:** `timeoutMs`, `maxRetries`, `rateLimitPerMinute`, `configVersion` (monotonically incremented on every update), `circuitState`, `consecutiveFailures`.
- **Health Telemetry:** `lastHealthCheckAt`, `lastHealthStatus`, `lastErrorMessage`, `lastErrorAt`.
- **Secret Isolation:** Only symbolic references (`credentialRef`, `webhookSecretRef`) are persisted in PostgreSQL. Plaintext API keys, tokens, or webhook secrets are **never** stored in the database, **never** returned in any API serializer, and **never** written to logs.

---

## 2. Operations Admin Configuration Endpoints

Implemented in `AdminCourierController` (`apps/api/src/modules/courier-logistics/courier-logistics.controllers.ts`) under `/api/dc/v1/admin/couriers/`:

| Method & Route | Permission | MFA Required | Purpose |
|---|---|---|---|
| `GET /admin/couriers/providers` | `OPS_ORDERS_READ` | No | List all configured courier providers (secret refs masked/sanitized; no secret values) |
| `POST /admin/couriers/providers` | `OPS_CARRIERS_MANAGE` | **Yes** (`@RequireAdminMfa()`) | Register a new courier provider configuration |
| `PATCH /admin/couriers/providers/:code` | `OPS_CARRIERS_MANAGE` | **Yes** (`@RequireAdminMfa()`) | Update active status, limits, COD/prepaid flags, timeouts; bumps `configVersion` |
| `POST /admin/couriers/providers/:code/health-check` | `OPS_CARRIERS_MANAGE` | No | Execute adapter health probe and update provider telemetry + integration log |
| `GET /admin/couriers/integration-logs` | `OPS_ORDERS_READ` | No | Paginated view of PII-scrubbed provider call telemetry (`providerCode`, `failedOnly` filters) |

---

## 3. Security & Governance Guarantees

1. **RBAC + MFA Enforcement:** Creating or mutating courier provider configs requires both `PermissionCode.OPS_CARRIERS_MANAGE` and verified Admin TOTP MFA (`HTTP 403 ADMIN_MFA_REQUIRED` without MFA).
2. **Seller Isolation:** Sellers have zero access to provider credentials, provider creation, or provider health/circuit settings (`HTTP 403` on all `/admin/couriers/*` routes).
3. **Audit Trail:** Every provider creation, config update (with before/after `configVersion`), and health check records an immutable `AuditLog` entry.
4. **No Real Secrets:** Local development uses deterministic mock providers (`isMockProvider: true`) and local test HMAC signing secret from `AppEnvConfig.DC_WEBHOOK_HMAC_SECRET`.

---

## 4. Verification Summary

- Verified in `apps/api/src/modules/phase7.integration.spec.ts` (Test 1):
  - Ops Admin without MFA blocked (`403`) on provider upsert/patch.
  - Ops Admin with MFA creates custom mock provider, patches limits, verifies `configVersion` increments from `1 -> 2`.
  - Serialized provider responses confirmed free of `webhookSecret`, `apiKey`, `secret`, or plaintext credential leaks.
  - Health checks record `HEALTHY_MOCK` and populate `CourierIntegrationLog`.
