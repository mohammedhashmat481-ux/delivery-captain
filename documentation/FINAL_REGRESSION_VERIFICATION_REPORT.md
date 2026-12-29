# FINAL REGRESSION VERIFICATION REPORT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Automated Verification Verdict:** **PASS (`171 / 171`, `0` Failed, `0` Skipped)**  
**Live Infrastructure Verdict:** **`NOT VERIFIED`**

---

## 1. Suite Results & Exact Exit Codes

| Check / Workspace | Files | Passed | Failed | Exit Code |
|---|---:|---:|---:|---:|
| `packages/*` build (`shared-types`, `ui-tokens`, `validation`) | — | PASS | — | `0` |
| `@dc/api` build (`tsc`) | — | PASS | — | `0` |
| `@dc/seller-web` Vite build (`263.91 kB` JS / `16.42 kB` CSS) | — | PASS | — | `0` |
| `@dc/operations-admin` Vite build (`312.89 kB` JS / `16.68 kB` CSS) | — | PASS | — | `0` |
| `@dc/customer-web` Vite build (`249.95 kB` JS / `19.60 kB` CSS) | — | PASS | — | `0` |
| Monorepo `typecheck` (`10` projects) | — | PASS | — | `0` |
| ESLint (`0` errors, `0` warnings) | — | PASS | — | `0` |
| Prisma `validate` (`v6.4.1`) | — | PASS | — | `0` |
| Unit: `@dc/shared-types` | 1 | 3 | 0 | `0` |
| Unit: `@dc/validation` | 1 | 2 | 0 | `0` |
| Unit: `@dc/ui-tokens` | 1 | 2 | 0 | `0` |
| Unit: `@dc/api` *(incl. all new regression suites)* | 21 | **77** | 0 | `0` |
| Unit: `@dc/rider-android` | 1 | 5 | 0 | `0` |
| Unit: `@dc/seller-web` | 1 | 9 | 0 | `0` |
| Unit: `@dc/operations-admin` | 1 | 9 | 0 | `0` |
| Unit: `@dc/customer-web` | 1 | 3 | 0 | `0` |
| Unit: `@dc/customer-android` | 1 | 5 | 0 | `0` |
| **Unit Subtotal** | **29** | **115** | **0** | **`0`** |
| **API Integration (`src/**/*.integration.spec.ts`)** | **11** | **56** | **0** | **`0`** |
| **GRAND TOTAL** | **40** | **171** | **0** | **`0`** |

## 2. Key Regressions Updated for Stronger Security

- `phase3.integration.spec.ts`: Pre-suspension seller JWT now receives **`401 TOKEN_REVOKED`** immediately from `JwtAuthGuard` (previously `403 SELLER_ACCOUNT_SUSPENDED` after passing JWT guard).
- `phase5.integration.spec.ts`: Pre-suspension rider JWT now receives **`401 TOKEN_REVOKED`** immediately on both `/rider/availability` and `/rider/delivery-jobs/:id/accept` (previously `403 RIDER_SUSPENDED` after passing JWT guard).
- `phase12.staging.integration.spec.ts`: Logged-out seller JWT receives **`401 TOKEN_REVOKED`** on `/auth/me`.

## 3. Performance Note (`OPEN-005`)

- `AdminPlatformDashboardReportsService.getDashboardOverview()` now surfaces `aggregationTruncated: boolean` and `truncatedSources: string[]` whenever repository total exceeds capped in-memory fetch windows — zero silent truncation.
- Full SQL `COUNT`/`GROUP BY` aggregates and storefront batched inventory queries remain documented as pending live PostgreSQL `EXPLAIN ANALYZE` (zero speculative migrations added).

## 4. Stop Confirmation

No files staged or committed (all changes unstaged on `main` above `378631f`), no deployments executed, no Docker installed locally, Bellary Online untouched (`36b0e95`), Phase 14 and Phase 15 not started.
