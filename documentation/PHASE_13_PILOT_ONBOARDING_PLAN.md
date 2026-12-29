# PHASE 13 — CONTROLLED PILOT ONBOARDING PLAN

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Pilot Status:** **PLAN PREPARED — NOT LAUNCHED** (zero real sellers, riders, or customers onboarded)

---

## 1. Proposed Controlled Pilot Scope (Owner Approval Required)

| Cohort | Initial Pilot Cap (Recommended) | Notes |
|---|---|---|
| **Sellers** | 3–5 approved local stores | Mix of Grocery/Daily Essentials (`LOCAL_STORE_DELIVERY`) and Retail/Fashion (`THIRD_PARTY_SHIPPING` once carrier approved) |
| **Riders** | 3–5 approved local riders | Dedicated to pilot pincode(s) with COD cash cap enforced |
| **Customers** | 15–30 invited pilot testers | Controlled test cohort only — no public marketing until pilot sign-off |
| **Delivery Area** | 1–2 contiguous Bellari pincodes (e.g., `583101`) | Configured per branch `serviceRadiusMeters` & `servicePincodes` |

---

## 2. Onboarding Checklist (Manual Approval Required — Zero Auto-Onboarding)

### A. Seller Onboarding
- [ ] Business identity & owner phone verified manually.
- [ ] KYC documents uploaded to private `dc-private-kyc` bucket (never public).
- [ ] Operations/Seller Approval Admin approves seller (`APPROVED`) via MFA-protected admin portal.
- [ ] Store branch coordinates, pincode, radius, operating hours, and fulfilment mode verified.
- [ ] Product catalog approved with accurate INR prices (BigInt paise) and real inventory counts.
- [ ] Settlement bank details verified off-band before any real payout (no automatic real payouts).
- [ ] Seller trained on Accept → Prepare → Pack → Ready workflow and COD policy.

### B. Rider Onboarding
- [ ] Identity, driving licence, vehicle registration, and emergency contact verified manually.
- [ ] KYC documents stored strictly in `dc-private-kyc`.
- [ ] Rider approved (`APPROVED`) by Ops Admin and assigned pilot `servicePincodes`.
- [ ] COD collection cap (`max_outstanding_cod_per_rider_minor`) & handover delay limit (`max_cod_handover_delay_hours`) approved by owner and entered as `PRODUCTION_OWNER_APPROVED` `RiskLimitConfig`.
- [ ] Rider trained on OTP delivery verification, POD photo, full combined COD collection, and cash handover to Bellary Online operations desk.

### C. Operational Support & Finance Readiness
- [ ] Designated Operations desk location/hours for daily rider cash handover.
- [ ] Designated Support Admin & escalation contact for order failures/refunds.
- [ ] Reconciliation cadence: daily end-of-day cash handover & ledger drift check (`netDriftMinor === 0n`).

---

## 3. Pre-Launch Pilot Test Script (Execute with Controlled Test Accounts First)

1. Customer registration
2. Customer login
3. Product browsing & search
4. Multi-seller cart
5. Unified checkout (with duplicate-click idempotency check)
6. Atomic multi-seller order creation
7. Seller acceptance & status progression
8. Order preparation & packing (`READY_FOR_PICKUP`)
9. Rider assignment (`MANUAL`)
10. Rider pickup & hashed OTP generation
11. Delivery completion (OTP + `PHOTO_AND_OTP` POD)
12. Full combined COD collection recorded by rider
13. Operations Admin MFA verification & cash reconciliation
14. Seller-wise payable calculation & reserve release check
15. Partial/full cancellation & refund workflow (no auto-refund on RTO)

---

## 4. Strict Pilot Restrictions

- Do **not** onboard real sellers, riders, or customers automatically.
- Do **not** send real SMS, WhatsApp, email, or push notifications without explicit approval and approved provider credentials.
- Do **not** execute real financial transactions or bank payouts without explicit authorization.
