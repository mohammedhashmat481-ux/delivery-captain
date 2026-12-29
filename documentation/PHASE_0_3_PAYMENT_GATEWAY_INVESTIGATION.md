# Phase 0.3 — Existing Bellary Online Payment Gateway Investigation

> **Investigation Mode:** Strictly Read-Only Static Source Code Inspection (`d:\qelvora.in\bellaryonline`)  
> **Live API Calls / Modifications:** **ZERO** (No live payment APIs called; no code, env vars, or gateway settings touched)  
> **Formal Investigation Result:** **`PAYMENT_GATEWAY_STATUS = NOT_VERIFIED`**

---

## 1. Forensic Evidence Summary

We searched the entire Bellary Online repository (`d:\qelvora.in\bellaryonline`, excluding `node_modules`, `dist`, `.git`, and secret `.env` values) for payment SDKs, environment keys, initiation/verification routes, webhook handlers, refund calls, and gateway references.

| Check Area | Inspected Files | Verified Source-Code Evidence |
| :--- | :--- | :--- |
| **Payment Gateway SDKs** | `package.json`, `backend/package.json`, `frontend/package.json` | **None found.** No `razorpay`, `cashfree`, `phonepe`, `stripe`, `paytm`, `payu`, `instamojo`, or `ccavenue` dependency exists in any manifest. |
| **Payment Env Var Names** | `backend/.env` (keys only), `backend/.env.example` | `backend/.env` has **zero** payment keys (`NODE_ENV`, `PORT`, `CORS_ORIGIN`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `UPLOAD_MAX_MB`). `backend/.env.example` has only `PAYMENT_PROVIDER="manual_cod"`. |
| **Provider Interfaces & Stubs** | `backend/src/interfaces/providers.ts`, `backend/src/providers/freeDefaults.ts` | Defines `IPaymentGateway` (`createIntent`, `verifyPayment`) and a stub `ManualCodAndTestGateway` (`defaultPaymentGateway`), with a code comment mentioning *"swap in Razorpay, Shiprocket..."*. **`defaultPaymentGateway` is never imported or called anywhere in the backend.** |
| **Payment Initiation / Verification / Webhook Endpoints** | `backend/src/routes/v1/index.ts`, `backend/src/modules/**` | **None found.** Zero `/payments/*` or `/webhooks/*` endpoints exist. |
| **Checkout & Order Payment Logic** | `backend/src/modules/orders/orders.routes.ts` (L152, L400–410), `frontend/src/pages/CheckoutPage.tsx` (L21, L425–472) | Accepts `paymentMethod` in `['UPI', 'CARD', 'NETBANKING', 'WALLET', 'COD']`. On `POST /api/v1/orders`, sets `status = isCod ? PLACED : PAYMENT_CONFIRMED` and `paymentStatus = isCod ? 'PENDING' : 'PAID'`, leaving `Order.paymentRef` as `null`. `CheckoutPage.tsx` displays explicit **"Test Mode"** buttons (`Pay ₹...`, `Test Pending`, `Test Failure`). |
| **Admin Payment & Refund Logic** | `backend/src/modules/admin/orders.routes.ts` (L90, L134), `backend/src/modules/admin/operations.routes.ts` (L205, L214) | Admin/Staff can manually set `Order.paymentStatus` (`PENDING`/`PAID`/`FAILED`/`REFUNDED`) and manually enter `ReturnRequest.refundAmount` — no payment provider refund API call exists. |

---

## 2. Formal Status Classification

- **Local Repository Finding:** **No live online payment gateway is implemented in the inspected Bellary Online repository.** Only manual COD and a test-mode online payment simulation exist.
- **Live Production Caveat:** Because the live VPS (`https://bellaryonline.qelvora.in`) was **NOT** directly inspected (per Phase 0.3 restrictions), we cannot prove whether production runs identical code or a different branch/proxy config.
- **Recorded Status:**
  ```text
  PAYMENT_GATEWAY_STATUS = NOT_VERIFIED
  ```

---

## 3. Architectural Strategy: Integrating Future Online Payments Safely

1. **Do NOT Replace or Modify Existing Payment Code Now:** Any change to Bellary Online's existing payment behavior requires explicit owner confirmation of what is running on live `bellaryonline.qelvora.in` and formal selection of a payment provider.
2. **Keep COD Accounting 100% Independent of Online Payment Gateways:**
   - All Phase 0.3 multi-seller COD workflows (`COD_AMOUNT_DUE` → `CASH_COLLECTED_BY_RIDER` → `CASH_HANDED_OVER_PENDING_VERIFY` → `CASH_VERIFIED_BY_OPS` → `SELLER_PAYABLE_ELIGIBLE` → `SELLER_SETTLED`) operate strictly inside DeliveryCaptain's own ledger and Operations Console — zero dependency on any online payment gateway!
3. **Never Assume Unsupported Marketplace / Split-Settlement Gateway Features:**
   - Many standard Indian payment gateway accounts support **single-merchant collection + standard refunds**, whereas automated multi-vendor route/split-settlement APIs (like Razorpay Route or Cashfree Easy Split) require separate **marketplace / aggregator KYC approval** and specific RBI compliance!
   - Therefore, DeliveryCaptain's `IPaymentAdapter` is designed around the **lowest-common-denominator safe model** first:
     - **Single Parent Collection:** Gateway collects the single parent checkout total (`PaymentTransaction`) into the business owner's primary merchant settlement account (verified strictly via raw-body HMAC webhook before marking `CAPTURED`).
     - **Standard Partial Refunds:** Uses standard gateway refund APIs against `gateway_payment_id` for partial seller rejections/cancellations/returns (`RefundTransaction` with unique `idempotency_key`).
     - **Separate Seller Settlements:** DeliveryCaptain computes exact seller-wise net payables in its double-entry ledger, and the business owner disburses each seller separately (manual bank/UPI with recorded UTR initially, or via an approved `IPayoutProvider` adapter later) — **with optional future support for gateway split-settlements ONLY if and when the payment provider formally approves marketplace split capabilities**.
4. **Separate Production Security Warning (For Owner Action):**
   - If live `bellaryonline.qelvora.in` is currently running the audited `CheckoutPage.tsx` + `orders.routes.ts` code with non-COD options enabled publicly, any user can submit a fake `UPI`/`CARD` order that immediately shows `PAID`. Owner should confirm whether live checkout is currently COD-only or test-only, and authorize a dedicated Phase 1A remediation once a payment gateway is chosen.
