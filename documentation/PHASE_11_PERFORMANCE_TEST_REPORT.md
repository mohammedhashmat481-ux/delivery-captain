# PHASE 11 — PERFORMANCE & LOAD TEST REPORT

**Project:** DeliveryCaptain  
**Date:** 2026-12-29  
**Method:** Local in-process NestJS + Fastify `inject()` benchmark using **in-memory test repositories** (5 approved sellers, 5 branches, 20 approved products, 7,210 total HTTP requests across concurrency tiers 50 / 100 / 250 / 500, plus 10-concurrent `scrypt` login check).

> [!NOTE]
> Live PostgreSQL 16 + PostGIS, Redis, MinIO, and network I/O are unavailable locally (`BLOCKED / NOT VERIFIED`). Latency numbers below measure **Node/Fastify routing, auth/RBAC guards, validation, serialization, and in-memory service logic** only — they do NOT include real database query latency or TCP connection pooling.

---

## 1. Measured Results (Actual Local Run)

**Heap Memory:** Start `46.07 MB` → End `131.75 MB` | **RSS End:** `292.48 MB` | **Total Errors:** `0 / 7,210` (`0.00%`)

| Endpoint | Concurrency | Errors | Avg (ms) | Median (ms) | p95 (ms) | p99 (ms) | Throughput (req/s) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `GET /health/live` | 50 | 0 | 29.77 | 29.77 | 29.99 | 30.06 | 1,654.8 |
| `GET /health/live` | 100 | 0 | 42.37 | 42.36 | 42.69 | 42.77 | 2,333.7 |
| `GET /health/live` | 250 | 0 | 130.17 | 130.16 | 130.70 | 130.73 | 1,907.7 |
| `GET /health/live` | 500 | 0 | 239.03 | 239.11 | 240.27 | 240.37 | 2,074.4 |
| `GET /storefront/home` | 50 | 0 | 51.30 | 51.30 | 51.45 | 51.54 | 969.0 |
| `GET /storefront/home` | 100 | 0 | 77.59 | 77.59 | 77.76 | 77.80 | 1,284.2 |
| `GET /storefront/home` | 250 | 0 | 209.26 | 209.26 | 209.66 | 209.69 | 1,191.1 |
| `GET /storefront/home` | 500 | 0 | 439.93 | 439.95 | 441.55 | 441.71 | 1,130.8 |
| `GET /storefront/products?search=Item` | 50 | 0 | 51.23 | 51.18 | 51.36 | 51.41 | 971.4 |
| `GET /storefront/products?search=Item` | 100 | 0 | 62.53 | 62.53 | 62.82 | 62.88 | 1,588.3 |
| `GET /storefront/products?search=Item` | 250 | 0 | 155.08 | 155.07 | 155.44 | 155.47 | 1,605.7 |
| `GET /storefront/products?search=Item` | 500 | 0 | 335.84 | 335.82 | 336.63 | 336.70 | 1,483.3 |
| `GET /customer/cart` | 50 | 0 | 83.69 | 83.69 | 83.88 | 83.93 | 595.5 |
| `GET /customer/cart` | 100 | 0 | 155.99 | 155.99 | 156.35 | 156.39 | 639.2 |
| `GET /customer/cart` | 250 | 0 | 406.74 | 406.86 | 407.22 | 407.26 | 613.5 |
| `GET /customer/cart` | 500 | 0 | 688.84 | 689.02 | 689.66 | 689.72 | 724.5 |
| `GET /orders` | 50 | 0 | 90.65 | 90.65 | 90.79 | 90.84 | 550.2 |
| `GET /orders` | 100 | 0 | 124.64 | 124.65 | 124.78 | 124.82 | 800.9 |
| `GET /orders` | 250 | 0 | 369.59 | 369.63 | 369.91 | 369.93 | 675.4 |
| `GET /orders` | 500 | 0 | 676.80 | 676.65 | 677.76 | 677.84 | 737.0 |
| `GET /admin/platform/dashboard` | 50 | 0 | 72.74 | 72.72 | 72.94 | 72.99 | 684.8 |
| `GET /admin/platform/dashboard` | 100 | 0 | 144.51 | 144.51 | 144.63 | 144.66 | 691.0 |
| `GET /admin/platform/dashboard` | 250 | 0 | 351.97 | 351.92 | 352.59 | 352.65 | 708.6 |
| `GET /admin/platform/dashboard` | 500 | 0 | 733.13 | 733.13 | 733.73 | 733.80 | 681.2 |
| `GET /admin/finance/cod/overview` | 50 | 0 | 66.39 | 66.39 | 66.45 | 66.50 | 751.6 |
| `GET /admin/finance/cod/overview` | 100 | 0 | 123.78 | 123.78 | 123.90 | 123.93 | 806.7 |
| `GET /admin/finance/cod/overview` | 250 | 0 | 346.19 | 346.18 | 346.52 | 346.55 | 721.1 |
| `GET /admin/finance/cod/overview` | 500 | 0 | 659.40 | 659.44 | 660.04 | 660.09 | 757.1 |
| `GET /hubs/dashboard` | 50 | 0 | 65.04 | 65.05 | 65.15 | 65.18 | 766.5 |
| `GET /hubs/dashboard` | 100 | 0 | 132.57 | 132.57 | 132.69 | 132.73 | 753.2 |
| `GET /hubs/dashboard` | 250 | 0 | 355.10 | 355.10 | 355.39 | 355.42 | 703.2 |
| `GET /hubs/dashboard` | 500 | 0 | 636.75 | 636.73 | 637.37 | 637.43 | 784.1 |
| `POST /auth/login (scrypt)` | 10 | 0 | 324.93 | 354.09 | 520.98 | 520.98 | 19.2 |

---

## 2. Database & Scalability Bottlenecks Identified via Code Audit

1. **N+1 Queries — `CustomerStorefrontService.getHomeFeed` (`HIGH` impact on live Postgres):** Loops over sellers → branches → products → variants calling `findByBranchAndVariant` sequentially. At 50 sellers × 20 products × 3 variants, one request triggers ~3,100+ round-trips. **Recommendation:** Add batch `findByBranchAndVariantIds` Prisma query (`WHERE variantId IN (...)`) + short Redis-Live cache.
2. **N+1 Queries — `CustomerAccountCartTrackingService.getCart` (`MEDIUM` impact):** 4 sequential queries per cart item (`findSellerById`, `findBranchById`, `findProductByIdForSeller`, `findByBranchAndVariant`). **Recommendation:** Batch lookup via `IN (...)` maps.
3. **N+1 + In-Memory Aggregation — `AdminPlatformDashboardReportsService.getDashboardOverview` (`MEDIUM` impact):** Loops over sellers for branch counts and loads up to 1,000 rows per entity into memory. **Recommendation:** Replace with Prisma `count()` / `groupBy()` / `aggregate()` queries in staging phase.
4. **In-Memory Role Filtering — `AdminPlatformGovernanceService.listCustomers` / `listAdminUsers` (`MEDIUM` impact):** Loads up to 500–1,000 users before filtering roles in JS (silently truncates pagination >1,000 customers). **Recommendation:** Push role filter into Prisma `where: { roles: { some: { role: { code } } } }`.
5. **`scrypt` Login Throughput (`EXPECTED`):** `N=16384, r=8, p=1` intentionally caps login throughput (~19.2 req/s per Node worker) for brute-force resistance; rate limiting and horizontal scaling handle bursts cleanly.
6. **Memory Leak Prevention Applied (`FIXED`):** Bounded pruning added to `AuthService.loginAttempts` and `CustomerAccountCartTrackingService.authRateCounters` so identifier spraying cannot exhaust Node heap.

---

## 3. Web Production Bundle Sizes (Post-Fix Verified)

| Web Application | HTML | CSS | JS | Build Time |
|---|---:|---:|---:|---:|
| `apps/seller-web` | 0.47 kB (0.34 kB gz) | 16.42 kB (3.77 kB gz) | 261.03 kB (74.95 kB gz) | 1.88s |
| `apps/operations-admin` | 0.48 kB (0.34 kB gz) | 16.68 kB (3.80 kB gz) | 312.76 kB (84.52 kB gz) | 1.96s |
| `apps/customer-web` | 0.48 kB (0.34 kB gz) | 19.60 kB (4.39 kB gz) | 249.67 kB (73.08 kB gz) | 1.77s |

---

## 4. What Remains Unverified

- Live PostgreSQL query plans (`EXPLAIN ANALYZE`), index selectivity, Serializable transaction retry rates, and connection pool saturation under real concurrency.
- Live Redis-Live/Redis-Queue latency, BullMQ queue backlog handling, and WebSocket reconnection load.
- Real network latency, TLS termination, and reverse-proxy throughput.
