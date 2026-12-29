# PHASE 11 — SECURITY AUDIT & AUTHORIZATION REVIEW REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-29  
**Scope:** Authorized local security review across all 6 apps, API guards, auth/MFA, RBAC, webhooks, CSV exports, file storage, config guards, and financial endpoints (non-destructive, local only).

---

## 1. Findings Summary by Severity

| Severity | Found | Fixed in Phase 11 | Open / Accepted |
|---|---:|---:|---:|
| **CRITICAL** | 0 | 0 | 0 |
| **HIGH** | 3 | 3 | 0 |
| **MEDIUM** | 8 | 7 | 1 (architectural / deferred) |
| **LOW** | 6 | 3 | 3 |
| **INFORMATIONAL** | 2 | 0 | 2 |

**Zero unresolved CRITICAL or HIGH security defects remain in local code.**

---

## 2. Detailed Security Findings

### Fixed Findings
1. **DEF-001 (HIGH — Financial Integrity):** `CodOperationsService.verifyHandoverAdmin` added the full batch shortage to every COD collection (`N×` inflation). **Fixed & tested.**
2. **DEF-002 (HIGH — Broken Access Control / Self-Verification Bypass):** `verifyHandoverAdmin` compared `batch.riderId` (`RiderProfile.id`) against `principal.sub` (`User.id`). **Fixed (`riderProfile.userId === principal.sub`) & tested.**
3. **DEF-003 (HIGH — Insecure Default Configuration in Production):** `env.ts` refused default `DC_JWT_ACCESS_SECRET` in production but did not refuse default `DC_MFA_ENCRYPTION_KEY` or `DC_WEBHOOK_HMAC_SECRET`. Also added missing port `5176` (`customer-web`) to default `DC_CORS_ORIGINS` and `.env.example`. **Fixed & tested.**
4. **DEF-004 (MEDIUM — MFA Re-Enrollment Bypass & Unbounded Rate-Limit Map):** `AuthService.setupAdminMfa` permitted overwriting an already-enabled MFA secret from a non-MFA session token. `loginAttempts` `Map` lacked pruning (OOM DoS risk). **Fixed & tested.**
5. **DEF-005 (MEDIUM — CSV Formula Injection):** `AdminPlatformDashboardReportsService.escapeCsvCell` failed to neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r`. **Fixed & tested.**
6. **DEF-006 (MEDIUM — Cross-Order Refund Linkage):** `SettlementAndRefundService.createRefundRequest` did not confirm `payable.orderGroupId === input.orderGroupId`. **Fixed & tested.**
7. **DEF-008 (MEDIUM — Webhook HMAC Raw-Body Mismatch):** `CourierWebhookController` expected `req.rawBody`, which `bootstrap.ts` never captured, causing fallback to `JSON.stringify(req.body)`. **Fixed via Fastify `preParsing` raw-byte capture (1 MB cap) for `/webhooks/` routes & tested.**
8. **DEF-009 (MEDIUM — Rate-Limit Memory Growth & Float Math):** `CustomerAccountCartTrackingService.authRateCounters` unbounded `Map` pruned; float `Number()` replaced with `parseDecimalToMilliUnits`. **Fixed.**
9. **DEF-011 (MEDIUM — Hub Eligibility Bypass):** `HubOperationsService.createInboundConsignment` used placeholder `hub.servicePincodes[0]` instead of `orderGroup.deliveryPincode` and skipped order-seller check. **Fixed & tested.**
10. **DEF-012 (LOW — API Schema Exposure in Production):** Swagger UI gated to `config.NODE_ENV !== 'production'`. **Fixed.**
11. **DEF-013 (LOW — JWT Algorithm Pinning):** Pinned `algorithms: ['HS256']` in `JwtAuthGuard` (rejects `alg: none` / confusion attacks). **Fixed & tested.**
12. **DEF-014 (LOW — Weak Randomness for Idempotency Key):** Replaced `Math.random()` in `customer-web/src/App.tsx` with `crypto.randomUUID()` fallback. **Fixed.**

### Remaining Open / Follow-Up Items
- **SEC-OPEN-1 (MEDIUM — Access Token Revocation):** `JwtAuthGuard` verifies signature/expiry/issuer but does not check Redis/DB revocation lists. Logout and account suspension revoke the refresh token family, while existing access JWTs remain valid up to `DC_JWT_ACCESS_TTL_SECONDS` (default 900s). Implement Redis session blacklist/version check when Redis-Live is deployed.
- **SEC-OPEN-2 (MEDIUM — In-Process Rate Limiting):** `AuthService.loginAttempts` and `CustomerAccountCartTrackingService.authRateCounters` are memory-bounded now, but remain per-process; migrate to Redis-Queue/Live before multi-replica staging.
- **SEC-OPEN-3 (LOW — Timing Side-Channel on Login):** `AuthService.login` skips `scrypt` for unknown identifiers (returns faster than wrong password). Add dummy scrypt verification before public internet exposure.
- **SEC-OPEN-4 (LOW — Body Validation Pipes):** `POST /admin/finance/payables/:sellerOrderId/release-reserve` and `POST /admin/finance/refunds/:refundId/complete` should wrap optional `@Body()` with `ZodValidationPipe`.
- **SEC-OPEN-5 (LOW — Seller Web Logout):** `apps/seller-web/src/App.tsx` clears session state locally without calling `POST /auth/logout`.
- **INFO-1 (INFO):** `fastifyHelmet({ contentSecurityPolicy: false })` — enable strict CSP headers at reverse-proxy / edge or when serving static web apps.
- **INFO-2 (INFO):** Static scan confirmed 0 `dangerouslySetInnerHTML`, 0 `innerHTML=`, 0 `eval(`, 0 `new Function`, 0 `console.log`, 0 `rejectUnauthorized: false`, 0 `0.0.0.0`, 0 `$queryRawUnsafe`/`$executeRawUnsafe`, and 0 `public.` SQL references.

---

## 3. Verification Across Security Domains

- **Auth / MFA / Suspension:** Invalid credentials (`401`), expired/forged/`alg:none` JWT (`401`), refresh token reuse revokes family, suspended accounts blocked (`403`), MFA enforced on sensitive admin/finance/hub operations (`403 MFA_REQUIRED`).
- **Tenant & Object Isolation (IDOR):** Cross-customer address/order/tracking/notification (`403`), cross-seller order/catalogue/inventory/shipping/finance (`403`/`404`), cross-rider job/COD/handover (`403`), cross-hub & unscoped-hub (`403`).
- **Private File Storage:** Controlled object keys block path traversal (`..`), unsafe MIME types rejected (`text/html`), 5 MB size cap, KYC/POD/COD receipts/labels routed to `dc-private-kyc`. Live MinIO ACLs remain `BLOCKED / NOT VERIFIED`.
