# Phase 1B — Pluggable Mock External Adapters Report

> **Location:** `apps/api/src/modules/adapters/adapters.module.ts`  
> **Safety Guarantee:** **ZERO real external APIs are called.** All 5 adapters are deterministic local mock implementations clearly flagged with `isMock = true` and `LOCAL_DEV_MOCK_ONLY` notices.

---

## 1. Implemented Adapter Interfaces & Local Mocks

| Interface | Mock Implementation | Deterministic Behavior | Vendor Independence Note |
| :--- | :--- | :--- | :--- |
| `IPaymentAdapter` | `MockPaymentAdapter` | Idempotent `createPaymentIntent` (`MOCK_PAY_ORD_*`) and `createPartialRefund` (`MOCK_REF_*`). | Explicitly reports `PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`; makes zero assumptions about Bellary Online's payment gateway. |
| `ICarrierAdapter` | `MockCarrierAdapter` | PIN-code serviceability check, deterministic AWB generation (`MOCKAWB*`), controlled private label key, constant-time HMAC-SHA256 `verifyWebhook`. | Does **not** assume Shiprocket, Delhivery, or Blue Dart has been selected. |
| `ISmsAdapter` | `MockSmsAdapter` | Records sent OTP events in memory (`MOCK_SMS_*`) without ever logging plaintext OTP codes. | Ready for future TRAI DLT-registered Indian SMS provider. |
| `INotificationAdapter` | `MockNotificationAdapter` | Records push event metadata (`MOCK_PUSH_*`) with `eventId` deduplication support. | Ready for future Firebase Cloud Messaging (FCM) integration. |
| `IPayoutAdapter` | `MockPayoutAdapter` | Idempotent disbursement returning `MOCK_UTR_*` (`COMPLETED`) plus optional `forceFail: true` mode for testing failed payout rollback & ledger safety. | Ready for future owner-approved payout provider or manual UTR recording. |

---

## 2. Isolation Enforcement

- Environment config (`apps/api/src/config/env.ts`) locks `DC_PAYMENT_ADAPTER`, `DC_CARRIER_ADAPTER`, `DC_SMS_ADAPTER`, `DC_NOTIFICATION_ADAPTER`, and `DC_PAYOUT_ADAPTER` strictly to `'mock'` during Phase 1B.
- No third-party payment SDKs, courier SDKs, or live credentials exist anywhere in the workspace.
