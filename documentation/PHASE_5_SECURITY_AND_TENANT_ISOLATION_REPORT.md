# Phase 5 — Security, RBAC, MFA & 24-Attack Adversarial Audit Report

> **Test Suite:** `apps/api/src/modules/phase5.integration.spec.ts`  
> **Scope:** All 24 mandatory Phase 5 security, IDOR, concurrency, OTP, private storage, RBAC, MFA, and audit immutability scenarios.

---

## 1. Complete 24-Scenario Security Verification Matrix

| # | Adversarial / Security Scenario | Enforcement Mechanism | Expected Result |
|---|---|---|---|
| 1 | Unapproved rider attempts to go `ONLINE` | `RiderManagementService.updateAvailability` checks `onboardingStatus === APPROVED` | `403 RIDER_NOT_APPROVED` |
| 2 | Suspended rider attempts to go online or accept jobs | `resolveOwnedRiderJob` & `updateAvailability` check `SUSPENDED`/`isActive` | `403 RIDER_SUSPENDED` |
| 3 | Offline rider assigned via manual dispatch | `DispatchEngineService.evaluateRiderEligibility` enforces `dutyStatus === ONLINE` | `400 RIDER_INELIGIBLE_FOR_DISPATCH` |
| 4 | Rider B views Rider A's assigned job | `resolveOwnedRiderJob` enforces `job.riderProfileId === rider.id` | `403 RIDER_JOB_OWNERSHIP_DENIED` |
| 5 | Rider B accepts Rider A's assignment | `acceptJob` enforces rider ownership & active assignment ownership | `403 RIDER_JOB_OWNERSHIP_DENIED` |
| 6 | Two riders attempt to accept the same job | Partial unique index `WHERE is_active = true` + optimistic `DeliveryJob.version` | Only 1 active rider; other blocked (`403`/`409`) |
| 7 | Rider skips pickup confirmation (`ACCEPTED -> ARRIVED`) | `DELIVERY_JOB_TRANSITIONS` strict transition check | `409 INVALID_DELIVERY_JOB_TRANSITION` |
| 8 | Rider marks job delivered before pickup | `DELIVERY_JOB_TRANSITIONS` blocks `ACCEPTED -> DELIVERED` | `409 INVALID_DELIVERY_JOB_TRANSITION` |
| 9 | Rider attempts to submit POD bypassing OTP | `submitDeliveryProof` blocks when `otpRequired && !deliveryOtpVerifiedAt` | `403 DELIVERY_OTP_REQUIRED` |
| 10 | Rider submits expired customer OTP | `deliveryOtpExpiresAt < now` check | `400 DELIVERY_OTP_EXPIRED` |
| 11 | Rider replays already-verified OTP | `deliveryOtpConsumed === true` check | `409 DELIVERY_OTP_ALREADY_USED` |
| 12 | Rider brute-forces OTP (5+ wrong attempts) | `deliveryOtpAttempts >= 5` cap | `429 DELIVERY_OTP_MAX_ATTEMPTS_EXCEEDED` |
| 13 | Seller A accesses Seller B's delivery jobs | Repository filter `sellerId === access.sellerId` | `404 SELLER_DELIVERY_JOB_NOT_FOUND` |
| 14 | Seller attempts to access private rider KYC doc | `AdminRidersController` requires `OPS_RIDERS_MANAGE` + `@RequireAdminMfa()` | `403 Forbidden` |
| 15 | Admin without `OPS_RIDERS_MANAGE` (Finance Admin) approves rider | `PermissionsGuard` enforces `OPS_RIDERS_MANAGE` | `403 Forbidden` |
| 16 | Admin without MFA approves/suspends rider or reassigns job | `PermissionsGuard` enforces `@RequireAdminMfa()` | `403 MFA_REQUIRED` |
| 17 | Invalid state transition attempted | Central `DELIVERY_JOB_TRANSITIONS` & `ALLOWED_RIDER_ONBOARDING_TRANSITIONS` | `409 Conflict` |
| 18 | Duplicate assignment request with same `idempotencyKey` | `findAssignmentByIdempotencyKey` inside `Serializable` tx | `200` (`duplicatePrevented: true`, 1 assignment) |
| 19 | Assignment offer times out before acceptance | `expireTimedOutAssignments` sets `TIMED_OUT` + `isActive = false` atomically | Zero dual active assignments |
| 20 | Cancelled job assigned or completed | `TERMINAL_JOB_STATUSES` & `DELIVERY_JOB_TRANSITIONS[CANCELLED]` | `409 JOB_TERMINAL_CANNOT_ASSIGN` |
| 21 | Failed delivery submitted without valid reason/note | `deliveryFailSchema` strict `DeliveryFailureReason` enum + min 5 chars | `400 Bad Request` |
| 22 | Unauthorized Rider / Seller / Customer accesses private POD photo | `getPrivateProofPhotoAccess` allows ONLY assigned rider or `OPS_ORDERS_READ` | `403 PRIVATE_PROOF_ACCESS_DENIED` |
| 23 | Cross-tenant identifier substitution (Seller A passes Seller B job/branch) | `SellerAccessService` + `sellerId` ownership enforcement | `403` / `404` |
| 24 | Rider or Seller attempts to read/modify audit records | `AuditModule` is append-only (no write routes) and read requires `ADMIN_AUDIT_READ` | `403 Forbidden` |
