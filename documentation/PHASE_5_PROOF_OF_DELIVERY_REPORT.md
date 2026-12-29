# Phase 5 — Proof of Delivery & Customer OTP Security Report

> **Endpoints:** `POST /api/dc/v1/rider/delivery-jobs/:jobId/verify-otp`, `POST /api/dc/v1/rider/delivery-jobs/:jobId/proof`, `GET /api/dc/v1/deliveries/:jobId/proof-photo`  
> **Model:** `DeliveryProof` (`delivery_proofs`) + `DeliveryJob` hashed OTP fields

---

## 1. Customer Delivery OTP Security Controls

| Security Control | Implementation |
|---|---|
| **Zero Plaintext Storage** | On pickup confirmation, generates a 6-digit OTP via `crypto.randomInt`, computes `HMAC-SHA256(secret:delivery-otp:jobId, otp)` and persists ONLY `deliveryOtpHash`. |
| **Constant-Time Verification** | `verifyOtpConstantTime` uses `crypto.timingSafeEqual` to eliminate timing side-channels. |
| **Expiry Enforcement** | `deliveryOtpExpiresAt = now + 45 mins`. Expired OTPs fail with `400 DELIVERY_OTP_EXPIRED`. |
| **Attempt Limiting** | Tracks `deliveryOtpAttempts` atomically; blocks on attempt 5+ with `429 DELIVERY_OTP_MAX_ATTEMPTS_EXCEEDED`. |
| **Single-Use Replay Block** | Sets `deliveryOtpConsumed = true` and `deliveryOtpVerifiedAt = now`; any reuse attempt fails with `409 DELIVERY_OTP_ALREADY_USED`. |
| **Server-Enforced POD Gate** | `submitDeliveryProof` refuses completion when `otpRequired && !deliveryOtpVerifiedAt` (`403 DELIVERY_OTP_REQUIRED`); frontend flags are NEVER trusted. |

---

## 2. Private Proof Photo Protection

- Optional POD photograph uploads are routed exclusively via `OBJECT_STORAGE_ADAPTER.prepareUpload({ purpose: 'POD_PHOTO', ... })` into **`dc-private-kyc`** (enforced by PostgreSQL CHECK constraint `photo_storage_bucket IS NULL OR photo_storage_bucket = 'dc-private-kyc'`).
- `GET /api/dc/v1/deliveries/:jobId/proof-photo` verifies caller is strictly the assigned rider OR an authorized Operations Admin (`OPS_ORDERS_READ`). Unauthorized riders, sellers, and customers receive `403 PRIVATE_PROOF_ACCESS_DENIED`.
