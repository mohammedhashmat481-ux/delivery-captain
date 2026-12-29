# PHASE 7 — BLOCKERS AND DEFERRED ITEMS

**Project:** DeliveryCaptain  
**Phase:** Phase 7 — Third-Party Courier Integration, Shipment Management, Tracking, Webhooks & COD Remittance  
**Status:** Complete Locally (**CONDITIONAL PASS** due to local infrastructure constraints)

---

## 1. Environment-Blocked Verification Items (Not Code Defects)

1. **Live PostgreSQL 16 + PostGIS Migration Execution (`prisma migrate deploy` & `pnpm test:pg`):**
   - **Status:** `BLOCKED / NOT VERIFIED`
   - **Reason:** Docker Desktop is intentionally not installed on the Windows development workstation, and VPS/remote server access is strictly forbidden.
   - **Mitigation Already Completed:** Full Prisma schema validation, Prisma Client v6.4.1 generation, 100% static SQL parity (`Models=66 Tables=66 Enums=49 Types=49 PublicRefs=0`), Mock-Prisma repository concurrency/optimistic-lock unit tests, and NestJS DI production wiring tests verifying all 22 Prisma repositories bind with zero silent fallback.
2. **Live Redis & BullMQ Queue Workers:**
   - **Status:** `BLOCKED / NOT VERIFIED` (no local Docker/Redis service).
3. **Live MinIO Object Storage (`dc-private-kyc` bucket for `CARRIER_LABEL`):**
   - **Status:** `BLOCKED / NOT VERIFIED` (mock storage adapter verified; bucket routing enforced in `apps/api/src/common/crypto.ts`).
4. **Rider Android Native Runtime / APK Build:**
   - **Status:** `BLOCKED / NOT VERIFIED` (unchanged in Phase 7; TypeScript build/typecheck and 5/5 unit tests verified).

---

## 2. Intentionally Deferred Scope (Future Phases — Not Started)

| Item | Target Phase | Notes |
|---|---|---|
| Full Customer Notifications Engine (SMS / WhatsApp / Push / Email) & Customer Tracking Frontend | **Phase 8** | Phase 7 delivers the clean, tenant-isolated customer tracking API (`GET /customer/orders/:orderGroupId/shipments`) as the handoff foundation. |
| Real Third-Party Courier Provider Credentials & Live Sandbox/Production API Integrations (e.g., Delhivery, Shiprocket, Blue Dart, DTDC, Xpressbees) | **Authorized Staging/Live Integration Phase** | Plug directly into `ICourierProviderAdapter` + `CourierAdapterRegistry` with zero order/ledger rewrites. |
| Bellary Online Customer Website & Super Admin Integration | **Separate Authorized Integration Phase** | Bellary Online (`D:\qelvora.in\bellaryonline\`) remains completely untouched at HEAD `36b0e95`. |
| Mode C — Hub-Consolidated Shipments (`HUB_CONSOLIDATED_SHIPMENT`) & Warehouse Operations | **Phase 10** | Deferred by owner architecture lock; data model remains compatible. |
| Live Bank UTR Auto-Import / Payment Gateway Reconciliation & CA/Legal Tax Sign-Off | **Pre-Production Finance Readiness** | Requires qualified CA/legal sign-off on GST treatment of courier deductions, COD remittance timing, and seller payout terms. |
