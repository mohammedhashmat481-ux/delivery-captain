# Phase 5 — Rider Onboarding & Governance Report

> **Service:** `RiderManagementService` (`apps/api/src/modules/local-delivery/rider-management.service.ts`)  
> **Endpoints:** `POST /api/dc/v1/rider/applications`, `POST /rider/phone-otp/{request,verify}`, `POST /rider/application/submit`, `GET /rider/application/status`, `POST /admin/riders/:riderId/{approve,reject,request-information,suspend,reactivate}`

---

## 1. Onboarding State Machine

| State | Allowed Transitions | Notes |
|---|---|---|
| `APPLICATION_DRAFT` | `APPLICATION_SUBMITTED` | Initial self-application or profile draft |
| `APPLICATION_SUBMITTED` | `UNDER_REVIEW`, `ADDITIONAL_INFORMATION_REQUIRED`, `APPROVED`, `REJECTED` | Queued for Operations Admin review |
| `UNDER_REVIEW` | `ADDITIONAL_INFORMATION_REQUIRED`, `APPROVED`, `REJECTED` | Active admin review |
| `ADDITIONAL_INFORMATION_REQUIRED` | `APPLICATION_SUBMITTED`, `APPROVED`, `REJECTED` | Rider uploads requested info & resubmits |
| `APPROVED` | `SUSPENDED`, `INACTIVE` | Only state permitted to go `ONLINE` and accept jobs |
| `REJECTED` | `APPLICATION_SUBMITTED` | Mandatory rejection reason recorded |
| `SUSPENDED` | `APPROVED`, `INACTIVE` | Forces `dutyStatus = SUSPENDED`, `isActive = false` |
| `INACTIVE` | `APPROVED` | Reactivation controlled by admin |

---

## 2. Security & Governance Guarantees

- **Mock Phone OTP Verification:** Dispatches a 6-digit code via `MockSmsAdapter` (zero live SMS sent), stores only HMAC-SHA256 hashed OTP with 10-minute expiry and 5-attempt cap.
- **Strict Admin RBAC & MFA:** Every approval, rejection, information request, suspension, and reactivation requires `PermissionCode.OPS_RIDERS_MANAGE` **AND** `@RequireAdminMfa()`.
- **Audit & Review Trail:** Every decision creates an immutable `RiderOnboardingReview` row, a `RiderNotification` + mock push, and an `AuditLog` event inside a `Serializable` transaction.
- **Internal Note Redaction:** `sanitizeRiderForSelf` strips `internalAdminNotes` and `reviews[].internalNote` before returning any payload to a rider.
