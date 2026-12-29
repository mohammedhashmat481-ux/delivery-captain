# PHASE 13 — INFRASTRUCTURE & SECURITY REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Unresolved Critical / High Vulnerabilities (Static & Automated):** **0**  
**Live Host / TLS / Penetration Verification:** **BLOCKED / NOT VERIFIED** (no authorized server yet)

---

## 1. Security Control Verification Matrix

| Control | Status | Evidence / Notes |
|---|---|---|
| **HTTPS / TLS 1.2+ & HSTS** | **CONFIGURED (template)** / **BLOCKED (live)** | `infrastructure/nginx/deliverycaptain-production.conf.example` enforces TLSv1.2/1.3, HTTP→HTTPS redirect, HSTS `max-age=31536000; includeSubDomains; preload`. |
| **Secure Cookies & Trust Proxy** | **PASS (enforced)** | `env.ts` refuses boot if `DC_APP_ENV=production` and `DC_COOKIE_SECURE !== true` or `DC_TRUST_PROXY !== true`. |
| **JWT Configuration** | **PASS** | `HS256`-pinned, 900s access TTL, rotating SHA-256 hashed refresh tokens, strict placeholder refusal (now case-insensitive). *Note: Redis access-JWT revocation (`OPEN-004`) remains open for active Redis deployment.* |
| **Password Hashing & Timing Safety** | **PASS** | `scrypt` ($N=16384, r=8, p=1$); dummy `scrypt` on unknown login identifier (`OPEN-010`). |
| **RBAC & Admin MFA Protection** | **PASS** | 17 roles, TOTP MFA enforced on sensitive Ops/Finance/Hub routes, `MFA_ALREADY_ENABLED` overwrite guard (`DEF-004`). |
| **Rate Limiting** | **PASS (single-node)** / **OPEN (`SEC-OPEN-2`)** | Auth/login rate limits active in-process; Nginx template adds `dc_api_auth` (`5r/m`) & `dc_api_general` (`30r/s`). Migrate app-level counters to Redis before multi-replica scaling. |
| **API Validation** | **PASS** | Strict Zod pipes enforced (including `OPEN-009` fixes on `release-reserve` & `completeRefund`); `1 MB` payload cap. |
| **CORS Restrictions** | **PASS (enforced)** | `env.ts` blocks empty, `*`, `http://`, `localhost`, `127.0.0.1`, and `.example` origins in production. |
| **Secure Headers & CSP** | **PASS** | Fastify Helmet (`same-site`, `no-referrer`); strict CSP configured in Nginx template for web SPAs. Swagger auto-disabled in production. |
| **File Upload Restrictions** | **PASS (adapter)** / **BLOCKED (live MinIO)** | Private `dc-private-kyc` bucket isolated from `dc-public-media`, MIME allow-list, 5 MB cap, path traversal guard, 120s signed URLs. |
| **Webhook Authentication** | **PASS** | Fastify `preParsing` raw-byte HMAC capture (`DEF-008`, 1 MB limit), constant-time verification, strict prod secret guard. |
| **Secret Management** | **PASS** | Zero hardcoded secrets found; case-insensitive placeholder rejection added in `env.ts`; `.env.production.example` contains placeholders only. |
| **Audit Logs & Log Redaction** | **PASS** | Structured Pino logger now honors `DC_LOG_LEVEL` and redacts tokens, cookies, signatures, OTPs, PAN/Aadhaar, IFSC, UPI, bank accounts, and `addressLine1`. |
| **Network Isolation** | **PASS (config)** | `docker-compose.production.yml` puts Postgres, Redis-Live, Redis-Queue, and MinIO on `internal: true` network (zero host ports); API binds strictly to `127.0.0.1:5100`. |
| **Container Hardening** | **PASS (config)** | Non-root `dcuser`, `no-new-privileges:true`, `read_only: true` + `/tmp` tmpfs on `api`/`worker`/`ws`, `rename-command` disables `FLUSHALL`/`FLUSHDB`/`CONFIG`/`DEBUG` in production Redis configs. |

---

## 2. Static Code Security Scan Results (Phase 13 Run)

| Pattern | Matches | Assessment |
|---|---:|---|
| `dangerouslySetInnerHTML` | `0` | CLEAN |
| `innerHTML=` | `0` | CLEAN |
| `\beval\(` / `new Function` | `0` | CLEAN |
| `console.log(` | `0` | CLEAN |
| `rejectUnauthorized: false` | `0` | CLEAN |
| `$queryRawUnsafe` / `$executeRawUnsafe` | `0` | CLEAN |
| `Math.random(` | `0` | CLEAN |
| `BEGIN PRIVATE KEY` / `AKIA` / `AIza` / `sk_live_` / `rzp_live_` | `0` | CLEAN |
| `bellaryonline` | `10` | ALL explicit refusal guards (`seed.ts`, `seed-staging.ts`, `seed-production.ts`, `env.ts`, `prisma.service.ts`) |

---

## 3. Security Pre-Conditions Before Public Launch

1. Enable Redis-backed JWT revocation list (`OPEN-004`) and distributed rate limiting (`SEC-OPEN-2`).
2. Verify live MinIO bucket ACLs (`dc-private-kyc` returns anonymous `403`).
3. Verify `/api/dc/v1/health/ready` is restricted to loopback/monitoring subnet in Nginx.
4. Rotate any secret immediately if exposed during provisioning; confirm `.env.production` is `chmod 600` and excluded from Git.
5. Note: `apps/api/prisma/seed-production.ts` creates no admin accounts — initial Super Admin bootstrap must be performed through a controlled one-time operator procedure with immediate TOTP MFA enrollment.
