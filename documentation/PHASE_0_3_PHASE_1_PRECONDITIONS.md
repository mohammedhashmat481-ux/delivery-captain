# Phase 0.3 — Phase 1 Entry Preconditions & Go/No-Go Gate

> **Gate Purpose:** Formal verification checklist that MUST be satisfied before starting **Phase 1 — DeliveryCaptain Foundation** and before touching any staging or production Bellary Online system.

---

## 1. Gate A — Required Before Starting Phase 1B (Isolated DeliveryCaptain Local Foundation)

These are the **only** preconditions required to begin isolated local development inside `d:\qelvora.in\delivery captain` (zero touch on Bellary Online or live VPS):

- [ ] **Owner Review & Explicit Approval** of this Phase 0.3 Readiness Report and reconciled architecture (`PHASE_0_3_ARCHITECTURE_VALIDATION.md`, `PHASE_0_3_COD_AND_FINANCIAL_FLOW_VALIDATION.md`).
- [ ] **Canonical Conventions Confirmed (`DEC-02`):** Confirm `/api/dc/v1/*` API namespace, isolated `deliverycaptain` PostgreSQL schema, standalone `apps/operations-admin`, and `DELIVERYCAPTAIN_DESIGN_SYSTEM.md` (`#173B57`, `#FF7043`, `#FFFFFF`, `#F5F7FA`, `#249B65`).
- [ ] **Tooling Choices Confirmed (`DEC-06`):** Confirm Bare React Native CLI vs Expo CNG (Prebuild) for `apps/rider-android`, and confirm local Docker Desktop availability for isolated local dev (`PostgreSQL 16 + PostGIS + Split Redis + MinIO`).
- [ ] **COD Policy Defaults Confirmed (`DEC-05`):** Initial configurable defaults for rider cash cap, unhanded cash alert SLA, and seller settlement hold windows.

---

## 2. Gate B — Required Before Touching Any Staging / Production Bellary Online System (Phase 1A & Staging Integration)

**HARD STOP — NO Staging or Production Bellary Online Changes Permitted Until ALL Items Below Pass:**

- [ ] **Live VPS Read-Only Inspection Completed:** Verified PostgreSQL version (15/16+), `PostGIS` availability, live Nginx routing, PM2/systemd/Docker process setup, and server resource headroom.
- [ ] **Verified Production Backup & Restore Drill:** Confirmed automated encrypted off-host PostgreSQL backup + WAL PITR, and successfully restored a live `pg_dump` snapshot into an **isolated staging PostgreSQL database**.
- [ ] **Zero-Reset Prisma Baseline Verified on Staging:** Executed `prisma db pull` drift check against staging clone, generated `00000000000000_baseline/migration.sql`, ran `prisma migrate resolve --applied` on staging, and verified `prisma migrate status` reports clean sync with **zero data modified** and **100% Bellary Online `/api/v1` regression pass**.
- [ ] **Live Payment Gateway Status Resolved (`PAYMENT_GATEWAY_STATUS`):** Owner confirmed what is running on live `bellaryonline.qelvora.in`, selected the official Indian payment gateway, and explicitly authorized the separate Phase 1A remediation plan for `BO-SEC-01` (unverified online payment acceptance) and `BO-SEC-02` (unrestricted admin `paymentStatus`/`status` mutations).
- [ ] **Staging Cloud Services Provisioned:** Separate staging Redis (with AOF + `noeviction` for `Redis-Queue`) and private S3-compatible bucket (Block Public Access + SSE-KMS) verified.

---

## 3. Gate C — Required Before Public Pilot Launch (Phases 5–6 Preconditions)

- [ ] **Qualified CA / Tax Sign-Off:** Written confirmation of GST Section 9(5), TCS Section 52, TDS 194-O, SAC codes, multi-state Place of Supply, and regulatory compliance of customer fund collection & seller disbursement.
- [ ] **Carrier Evaluation Completed:** 10-criteria Ballari `583*` carrier comparison completed with verified API credentials & COD remittance terms before enabling live Mode D shipping.
- [ ] **TRAI DLT SMS Templates, Firebase FCM, Google Maps Restricted Keys & Google Play Console Closed-Track Approval** (including Background Location & Foreground Service Prominent Disclosure review video) obtained.
- [ ] **Security Audit & All 9 Marketplace Load Tests (`MLT-01`–`MLT-09`) Passed** at 1.5×–2.0× target pilot load with zero double-assignments, zero COD discrepancies, and 100% balanced double-entry ledger reconciliation.

---

## 4. Final Readiness Verdict

| Scope | Verdict | Condition |
| :--- | :---: | :--- |
| **Phase 1B: Isolated DeliveryCaptain Local Foundation (`d:\qelvora.in\delivery captain`)** | **CONDITIONAL GO** | Ready immediately upon owner sign-off on Gate A (zero risk to live Bellary Online). |
| **Phase 1A: Bellary Online Hardening & Live DB Baseline** | **HOLD UNTIL GATE B** | Requires read-only VPS inspection, staging DB clone, backup restore drill, and explicit owner decision on `PAYMENT_GATEWAY_STATUS`. |
| **Public Multi-Vendor Pilot Launch** | **HOLD UNTIL GATE C** | Requires CA tax sign-off, verified carrier selection, Play Store approval, and staging load-test evidence. |
