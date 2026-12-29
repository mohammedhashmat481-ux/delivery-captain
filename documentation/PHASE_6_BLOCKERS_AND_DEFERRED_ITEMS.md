# Phase 6 — Blockers & Deferred Items Report

**Project:** DeliveryCaptain  
**Phase:** Phase 6  
**Status:** NO CODE BLOCKERS; INFRASTRUCTURE & REGULATORY ITEMS EXPLICITLY DOCUMENTED

## 1. Environment-Blocked Runtime Verifications (Honestly Classified)
| Item | Status | Reason | Required Next Environment |
|---|---|---|---|
| Live PostgreSQL 16 + PostGIS migration execution (`prisma migrate deploy` for Migrations 1–6) | **BLOCKED / NOT VERIFIED** | Docker unavailable on Windows dev host; remote VPS access prohibited | Dedicated staging/local PostgreSQL 16 + PostGIS instance |
| Real PostgreSQL `Serializable` transaction & row-lock tests (`pnpm test:pg`) | **BLOCKED / NOT VERIFIED** | Same as above | Same as above |
| Live MinIO `dc-private-kyc` receipt binary uploads | **BLOCKED / NOT VERIFIED** | Local MinIO container unavailable | Staging/local MinIO instance |
| Live Redis & BullMQ workers | **BLOCKED / NOT VERIFIED** | Local Redis containers unavailable | Staging/local Redis instances |
| Real Bank / NEFT / IMPS / UPI Settlement Payout Execution | **DEFERRED / NOT VERIFIED** | Intentionally uses `MockPayoutAdapter` in Phase 6 | Owner-selected payout provider & bank compliance |
| Online Payment Gateway Integration | **NOT_VERIFIED / DEFERRED** | Bellary Online payment gateway remains `PAYMENT_GATEWAY_STATUS = NOT_VERIFIED` | Dedicated future integration phase |
| Android Physical Device / Emulator APK Build & Runtime Test | **BLOCKED / NOT VERIFIED** | Android SDK/Emulator not executed on this host | Android build pipeline / Expo CNG dev build |

## 2. Business, Tax & Legal Sign-Offs Required Before Production
1. **Risk Limit Approval:** All configured COD limits (`max_cod_per_delivery_minor`, `max_outstanding_cod_per_rider_minor`, `max_cod_handover_delay_hours`, `seller_payout_hold_days_default`) remain flagged `LOCAL_DEV_TEST_ONLY` (`approvedForProduction: false`) and require owner sign-off.
2. **Tax & Accounting Counsel:** GST on commissions/delivery fees, e-commerce TCS/TDS obligations, SAC codes, invoice generation, and settlement regulatory structure require review by a qualified Chartered Accountant and legal advisor.
3. **No Escrow Claims:** DeliveryCaptain does NOT implement or claim an RBI-regulated escrow account; funds are tracked as internal operational payables and bank/cash clearing balances.

## 3. Intentionally Deferred Future Phases (Not Built in Phase 6)
- **Phase 7:** Mode D Third-Party Carrier Integrations & Courier COD Remittance Operations.
- **Phase 8:** Live Customer/Seller/Rider Notification & Communication Pipelines (FCM/SMS/WhatsApp/Email).
- **Phase 9:** Bellary Online Production/Staging Integration & WooCommerce Connectors.
- **Phase 10:** Mode C Hub Consolidated Shipping & Physical Warehouse Operations.
