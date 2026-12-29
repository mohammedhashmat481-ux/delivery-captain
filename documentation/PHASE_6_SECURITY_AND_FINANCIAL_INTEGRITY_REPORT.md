# Phase 6 — Security & Financial Integrity Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** VERIFIED IN HERMETIC SECURITY MATRIX (Live PostgreSQL / Bank Penetration Tests Deferred)

## 1. Enforced Financial & Security Controls
| Control Area | Enforcement Mechanism | Verified Behavior |
|---|---|---|
| Integer Money Precision | `BigInt` paise across Prisma `BIGINT`, Zod validation, services & UI formatting | Zero IEEE-754 floating-point math in accounting |
| Double-Entry Balance Invariant | `FinancialLedgerService.postTransaction` + `verifyGlobalBalanceInvariant` | `SUM(DEBIT) === SUM(CREDIT)`, `netDriftMinor === '0'` |
| Immutable Ledger & Settlements | Reversals only via `reverseTransaction`; completed settlements reject mutation | `409 SETTLEMENT_IMMUTABLE` on re-confirm; reversal posts balanced entry |
| Rider Cash Ownership | `DeliveryJob.riderProfileId === riderProfile.id` & `CodCollection.riderId` check | `403 RIDER_OWNERSHIP_MISMATCH` & `403 RIDER_HANDOVER_ISOLATION_VIOLATION` |
| Delivery OTP Gate | `deliveryOtpVerifiedAt !== null` or `DELIVERED` required before cash collection | `400 DELIVERY_OTP_REQUIRED` |
| Rider Self-Verification Block | `PermissionCode.OPS_COD_VERIFY` + `@RequireAdminMfa()` + `batch.riderId !== principal.sub` | `403 FORBIDDEN` for riders; `403 MFA_REQUIRED` for Ops without MFA |
| Maker-Checker Segregation | `principal.sub !== settlement.createdByAdminId` + `@RequireAdminMfa()` | `403 MAKER_CHECKER_VIOLATION` on maker self-approval |
| Two-Stage Payout Separation | Distinct `approve` -> `initiate-payment` -> `confirm-payment` endpoints | `409 SETTLEMENT_NOT_DISBURSING` if confirming before initiation |
| Concurrent Settlement Lock | Payable `settlementId` lock + `Serializable` tx + optimistic `version` lock | `409 PAYABLE_ALREADY_IN_SETTLEMENT` / `409 CONCURRENT_*_MODIFICATION` |
| Over-Refund & Negative Payable Block | Cumulative refund ceiling check + debit <= net payable check | `400 OVER_REFUND_BLOCKED` / `400 ADJUSTMENT_EXCEEDS_NET_PAYABLE` |
| Seller Tenant Isolation | `SellerAccessService.resolveAccess` + `SELLER_SETTLEMENTS_READ` (read-only) | Cross-seller data invisible; seller settlement write blocked (`403`) |
| CSV Formula Injection Defense | `escapeCsvCell` prefixes `=`, `+`, `-`, `@`, `\t`, `\r` with `'` | Safe RFC-4180 CSV export |
| Private Receipt Storage | `COD_RECEIPT` routed exclusively to `dc-private-kyc` bucket | Never placed in public media bucket |
| Mandatory Audit Trail | `AuditService.record(...)` inside same transaction for all 17+ financial actions | Verified in `phase6.integration.spec.ts` |

## 2. Explicit Scope & Compliance Boundaries
- Bellary Online source code (`D:\qelvora.in\bellaryonline\`), `public` schema, and Super Admin remain 100% untouched (verified clean at HEAD `36b0e95`).
- No real bank APIs, payment gateways, SMS, push, or courier APIs connected.
- DeliveryCaptain makes **no** claim of holding escrow funds; tax/GST/TCS/TDS and payment-aggregator regulatory review remain mandatory pre-production sign-offs with a qualified CA and legal counsel.
