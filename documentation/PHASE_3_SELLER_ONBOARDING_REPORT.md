# Phase 3 — Seller Onboarding Report

> **Module:** `apps/api/src/modules/seller-onboarding/seller-onboarding.module.ts`  
> **Repository:** `SELLER_ONBOARDING_REPOSITORY` (`PrismaSellerOnboardingRepository`)  
> **Status:** **PASS** (API, 7-state machine, configurable non-GST-mandatory documents, admin MFA decisions, audit logging & tests verified; live PostgreSQL persistence `BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE`)

## 1. Onboarding Workflow & State Machine

Implemented a controlled 7-state `SellerOnboardingStatus` machine with explicit allowed transitions (`409 INVALID_ONBOARDING_TRANSITION` on invalid transitions):
- `DRAFT → SUBMITTED`
- `SUBMITTED → UNDER_REVIEW | ADDITIONAL_INFORMATION_REQUIRED | APPROVED | REJECTED`
- `UNDER_REVIEW → ADDITIONAL_INFORMATION_REQUIRED | APPROVED | REJECTED`
- `ADDITIONAL_INFORMATION_REQUIRED → SUBMITTED | UNDER_REVIEW | APPROVED | REJECTED`
- `APPROVED → SUSPENDED | UNDER_REVIEW` (re-verification)
- `REJECTED → SUBMITTED` (resubmission after feedback)
- `SUSPENDED → APPROVED` (reactivation)

## 2. Configurable Verification Documents (GST Not Mandatory)

- Document checklists are configured per `SellerBusinessType` (`INDIVIDUAL_PROPRIETOR`, `PARTNERSHIP`, `PRIVATE_LIMITED`, `LLP`, `RESTAURANT_CLOUD_KITCHEN`, `KIRANA_LOCAL_STORE`, `OTHER`).
- **GST registration (`GST_CERTIFICATE` / `gstinNumber`) is explicitly optional** across all business types — no invented GST/tax eligibility rules.
- All seller verification documents are routed exclusively to private bucket `dc-private-kyc` (`isPublic = false` enforced by both application guard and PostgreSQL `CHECK` constraint `seller_documents_private_only_chk`).

## 3. Endpoints & Administrative Safeguards

- Seller endpoints: `POST /api/dc/v1/seller/onboarding`, `GET /api/dc/v1/seller/onboarding/status`, `POST /api/dc/v1/seller/onboarding/submit`, `POST /api/dc/v1/seller/onboarding/documents`, `GET /api/dc/v1/seller/dashboard`.
- Admin endpoints: `GET /api/dc/v1/admin/sellers`, `GET /api/dc/v1/admin/sellers/:sellerId`, `POST /api/dc/v1/admin/sellers/:sellerId/{approve,reject,request-information,suspend,reactivate}`, `GET /api/dc/v1/admin/sellers/:sellerId/documents/:documentId/access`.
- Safeguards: Duplicate email blocked (`409 DUPLICATE_SELLER_REGISTRATION`), self-approval blocked (`403 SELF_APPROVAL_FORBIDDEN`), `@RequireAdminMfa()` enforced on Approve/Reject/Suspend/Reactivate, written reasons required for Reject/Request Info/Suspend, `internalAdminNotes` stripped before returning seller views, and every transition atomically logs `SellerOnboardingReview` + `AuditLog`.
