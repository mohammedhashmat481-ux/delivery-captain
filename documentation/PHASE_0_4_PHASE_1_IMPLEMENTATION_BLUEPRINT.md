# Phase 0.4 — Phase 1 Implementation Blueprint (DeliveryCaptain Foundation)

> **Status:** **`RECOMMENDED` Blueprint — DO NOT EXECUTE UNTIL EXPLICIT OWNER APPROVAL**  
> **Strict Phase 1 Isolation Rule:**  
> - **100% isolated inside `d:\qelvora.in\delivery captain\`** using local Docker containers only.  
> - **ZERO connection to Bellary Online live VPS or live PostgreSQL database.**  
> - **ZERO modifications to `d:\qelvora.in\bellaryonline\`** during isolated Phase 1 Foundation.  
> - **ZERO real payment gateway, ZERO real courier accounts, and ZERO real SMS/payout integrations** in Phase 1 — all external integrations run exclusively through deterministic **Mock Adapters**.

---

## 1. Dependency-Ordered Phase 1 Execution Plan (14 Work Areas)

```mermaid
flowchart TD
    W1["1. Monorepo Foundation\n(pnpm, packages/config,\nshared-types, validation)"]
    --> W2["2. Local Docker Infra\n(3. PG16+PostGIS, 4. Split Redis,\n5. MinIO Private/Public)"]
    W1 --> W10["10. Shared UI Tokens\n(packages/ui-tokens:\n#173B57 / #FF7043 / #249B65)"]
    W2 --> W6["6. NestJS + Fastify API Core\n(/api/dc/v1, Pino, OTel,\nHealth, Idempotency, Outbox)"]
    W6 --> W7["7. DeliveryCaptain Prisma Schema\n(deliverycaptain schema +\nSafe Local Baseline & Test Limits)"]
    W7 --> W8["8. Auth & Rotating Refresh Tokens\n(Rider OTP, Seller, Admin)"]
    W8 --> W9["9. Granular RBAC & Admin TOTP MFA\n(Tenant Isolation + Audit Logs)"]
    W9 --> W12["12. Pluggable Mock Adapters\n(MockPayment, MockCarrier,\nMockSms/FCM, MockPayout)"]
    W10 --> W11["11. Expo CNG Rider App Foundation\n(Dev Client, Keystore, UI Kit,\nNavigation Shell, Config Plugins)"]
    W12 --> W13["13. Automated Tests & Security Checks\n(Unit, Integration, Tenant Isolation,\nCOD Uniqueness, Ledger Invariants)"]
    W11 --> W13
    W13 --> W14["14. Local Verification & Evidence Report\n(Phase 1 Exit Gate Before Phase 2)"]
```

---

## 2. Detailed Breakdown of All 14 Work Areas

| # | Work Area | Deliverables & Technical Scope | Verification Criteria |
| :---: | :--- | :--- | :--- |
| **1** | **Monorepo Foundation** | Initialize `pnpm-workspace.yaml`, root scripts, `packages/config` (TS/ESLint/Prettier), `packages/shared-types` (all 8 state machine enums, 6-stage local COD & 7-state courier COD types), and `packages/validation` (Zod schemas). | `pnpm typecheck` & `pnpm lint` pass cleanly across all workspace packages. |
| **2** | **Local Dev Infrastructure** | Author `infrastructure/docker-compose.yml` + `.env.example` (zero secrets committed) orchestrating PostgreSQL, Split Redis, and MinIO locally with reproducible healthchecks. | `docker compose up -d` brings all local services to `healthy` status in < 30s. |
| **3** | **Local PostgreSQL 16 + PostGIS** | Provision `postgis/postgis:16-3.4` container with init SQL creating `deliverycaptain` schema and enabling `postgis` extension (simulating exact target isolation without touching live DB). | `SELECT PostGIS_Version();` and `deliverycaptain` schema verified locally. |
| **4** | **Split Redis (`Redis-Live` + `Redis-Queue`)** | Two isolated local Redis containers/ports: `redis-live` (GEO, presence, Socket.IO adapter) and `redis-queue` configured with `--appendonly yes --maxmemory-policy noeviction` for BullMQ & distributed locks. | Automated config check confirms `noeviction` + AOF active on `redis-queue`. |
| **5** | **Local MinIO Object Storage** | Local S3-compatible MinIO with auto-bootstrapped `dc-private-kyc` (private, no anonymous access) and `dc-public-media` buckets + presigned URL helper service. | Presigned PUT/GET test passes; unauthenticated GET on `dc-private-kyc` returns `403`. |
| **6** | **NestJS + Fastify API Foundation** | Bootstrap `apps/api` with `@nestjs/platform-fastify`, canonical `/api/dc/v1/` prefix, Zod validation pipe, standardized error envelope, Pino logger (with PII redaction), `Idempotency-Key` interceptor, Transactional Outbox worker scaffold, `/health/live` & `/health/ready` (checking PG + both Redis + MinIO). | `/api/dc/v1/health/ready` returns `200 OK` only when all local dependencies are up. |
| **7** | **DeliveryCaptain Schema & Prisma Baseline Strategy** | Author `apps/api/prisma/schema.prisma` scoped strictly to `deliverycaptain` schema (including all Phase 0.4 models: `CustomerOrderGroup`, `SellerOrder`, `FulfilmentGroup`, `Shipment`, `DeliveryJob`, `CODCollection`, `CashHandoverBatch`, `CourierRemittance`, `SellerPayable`, `SellerSettlement`, `Refund`, `LedgerAccount/Transaction/Entry`, `dc_risk_limits_config`, `dc_audit_logs`, `outbox_events`, `webhook_inbox`) + local-only `DEV_ONLY_TEST_LIMITS` seed (flagged `approved_for_production = false`). | `prisma migrate deploy` runs cleanly on local Docker PG; duplicate `CODCollection` insert rejected by DB unique constraint. |
| **8** | **Auth & Rotating Refresh Tokens** | Implement `IdentityAuthModule`: Rider Phone+OTP (via `MockSmsProvider`), Seller login, Admin login, 15m JWT access tokens, SHA-256-hashed rotating opaque refresh tokens (`auth_sessions`) with token-family reuse detection & instant Redis revocation, single active Rider device check. | Integration tests verify token rotation, reuse-detection revocation, and single-device logout. |
| **9** | **Granular RBAC, Seller Isolation & Admin TOTP MFA** | Implement RBAC guards (`RIDER`, `SELLER_OWNER`, `BRANCH_MANAGER`, `STORE_OPERATOR`, `KYC_REVIEWER`, `DISPATCHER`, `CASH_VERIFIER`, `FINANCE_ADMIN`, `SUPER_ADMIN`), mandatory Admin TOTP MFA flow, Seller tenant-scoping guard, and `dc_audit_logs` interceptor. | Automated tests verify Seller A gets `403` on Seller B's resources; Admin without MFA blocked from Finance/KYC endpoints. |
| **10** | **Shared DeliveryCaptain UI Tokens** | Create `packages/ui-tokens` exporting `#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`, accessible `#C8431B`, spacing, typography, radii, and status badge maps for both Tailwind Web and React Native. | Unit tests validate token exports and contrast-safe mappings; consumed cleanly by web & mobile shells. |
| **11** | **Expo CNG Rider App Foundation** | Initialize `apps/rider-android` with **React Native + Expo CNG (Prebuild)**, TypeScript, `expo-secure-store`, `expo-sqlite`, `packages/ui-tokens`, Config Plugin scaffolding (`allowBackup="false"`, Android permissions & notification channel stubs), Login/OTP screen shell, and authenticated bootstrap hook against local API. | `npx expo prebuild --platform android` generates clean native Android project; TypeScript & Jest tests pass. |
| **12** | **Pluggable Mock Adapters** | Implement interface-compliant mock adapters strictly for local dev/testing: `MockPaymentAdapter` (respecting `PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`), `MockCarrierAdapter` (with simulated AWB + tracking + remittance CSV), `MockSmsAndFcmAdapter`, and `MockPayoutAdapter`. | Adapter contract tests verify clean swappability without touching domain services. |
| **13** | **Automated Testing & Security Checks** | Build automated Jest/Vitest unit + supertest integration suite covering: Auth/MFA/RBAC, cross-tenant Seller isolation, Idempotency-Key replays, `CODCollection` uniqueness, 6-stage local COD & 7-state courier COD state guards, double-entry ledger balance invariant (`SUM(DEBIT)==SUM(CREDIT)`), raw-body HMAC webhook signature verification, and PII log redaction. | 100% of Phase 1 automated test & security checks pass locally. |
| **14** | **Local Verification & Evidence Report** | Run full local end-to-end smoke check, capture command outputs, test results, schema diagram verification, and produce `PHASE_1_VERIFICATION_REPORT.md` for owner review before Phase 2. | Owner reviews Phase 1 verification evidence before approving Phase 2 (Seller Panel & Multi-Seller Checkout). |

---

## 3. Explicit Out-of-Scope Boundaries for Phase 1

- **NO** edits to `d:\qelvora.in\bellaryonline\` (Bellary Online storefront, Express API, or Super Admin).
- **NO** VPS SSH, Nginx edits, PM2/Docker production changes, or live DB connections.
- **NO** live payment gateway integration (`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`).
- **NO** live carrier account registration or real SMS/FCM production billing charges.
- **NO** Mode C physical hub UI or WooCommerce live store onboarding (deferred to Phase 7).
