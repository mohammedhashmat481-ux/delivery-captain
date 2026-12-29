# Phase 0.3 — UI / UX & Design System Readiness Review

> **Phase:** Phase 0.3 — Read-Only UI/UX Readiness Audit (Zero UI Code Implemented)  
> **Canonical Design Spec:** [DELIVERYCAPTAIN_DESIGN_SYSTEM.md](file:///d:/qelvora.in/delivery%20captain/documentation/DELIVERYCAPTAIN_DESIGN_SYSTEM.md) *(supersedes earlier `BELLARYONLINE_DESIGN_SYSTEM.md` filename while keeping Bellary Online's storefront branding 100% untouched)*

---

## 1. Design System Validation

| Criterion | Verified Design Token / Standard | Readiness Verdict |
| :--- | :--- | :---: |
| **Brand Palette** | Deep Navy `#173B57`, Coral Orange `#FF7043`, White `#FFFFFF`, Soft Grey `#F5F7FA`, Success Green `#249B65`. | **Ready** |
| **WCAG 2.1 AA Accessibility** | Added `#C8431B` (`dc.coralAccessibleText`, > 5.0:1 on white) for small Coral links/labels while preserving `#FF7043` on bold CTAs/badges/countdown bars; primary text `#122333` (> 13:1 on white). | **Ready** |
| **Light Theme & Calm Aesthetics** | `#F5F7FA` canvas + `#FFFFFF` cards + subtle `1px #DCE3EB` borders + restrained `≤ 200ms` transitions (zero distracting animations). | **Ready** |
| **Multilingual & Numeric Hygiene** | `Plus Jakarta Sans` + `Inter`/`Roboto` + `Noto Sans Kannada` & `Noto Sans Devanagari` fallbacks; mandatory `tabular-nums` on all ₹ amounts, OTPs, Pickup Codes, AWB numbers, and timers. | **Ready** |
| **Brand Separation** | Bellary Online (`BellaryNow`) storefront and Super Admin keep their existing palette untouched; DeliveryCaptain apps share `packages/ui-tokens`. | **Ready** |

---

## 2. Application-by-Application UX Readiness (Including Phase 0.3 COD Enhancements)

### 2.1 DeliveryCaptain Rider Android App (`apps/rider-android`)
- **Validated Core UX:** Minimum `52dp–56dp` bottom-dock primary buttons, `≥ 48dp` icon targets, Swipe-to-Confirm on irreversible steps, minimal focused screens showing only active job actions, and Google Play Prominent Disclosure UX.
- **Phase 0.3 Mandatory UX Addition — Cash Collection & Cash Handover Workflows:**
  - **COD Collection Step (At Customer Drop):** When a job has `cod_amount_due_minor > 0`, display a bold high-contrast Coral/Navy **"Collect ₹X Cash"** card BEFORE Delivery OTP confirmation, requiring the rider to confirm exact cash received (preventing accidental free handovers).
  - **Cash-in-Hand & Handover Screen (New Dedicated Tab/Card):**
    - Clearly displays Rider's current **Unverified Cash-in-Hand (`₹X / ₹Limit`)** with a visual progress bar turning Warning Amber at 75% and Coral/Danger at 100% (*"Hand over cash to continue receiving COD orders"*).
    - One-tap **"Submit Cash Handover"** flow: lists collected COD orders, lets rider select *Physical Counter Handover* (generates Handover Batch Code to show Ops Admin) or *Bank/UPI Deposit* (enter UTR + upload receipt photo), and displays live verification status (`Pending Ops Verification` → `Verified` / `Shortage Flagged`).

### 2.2 DeliveryCaptain Seller Web Panel (`apps/seller-web`)
- **Validated Core UX:** Responsive desktop & kitchen-tablet layout (`#173B57` sidebar collapsing to icon rail), category-adaptive Food/Grocery/Retail catalogs, instant Out-of-Stock & branch Open/Pause/Close toggles, live `/ws/seller` order board with audible alerts and Pickup Code / AWB printing.
- **Phase 0.3 Mandatory UX Addition — COD vs Online Earnings & Settlement Transparency:**
  - **Seller Earnings & Payouts Dashboard** MUST clearly separate:
    - **Online Prepaid Orders** vs **COD Orders** (showing COD status transparently: *Cash with Rider* → *Handed Over* → *Verified by Ops* → *Eligible for Settlement* → *Settled*).
    - Per-order breakdown: Gross Item Total − Seller Discount − Platform Commission − Applicable Taxes/Fees = **Net Seller Payable**.
    - **Settlement History Table:** Settlement Batch Code, Date, Paid Amount (`tabular-nums`), Payment Mode (IMPS/NEFT/UPI), Bank UTR Reference, Status badge (`PENDING` / `PAID` / `REVERSED`), and downloadable CSV/PDF statement.

### 2.3 DeliveryCaptain Operations Console (`apps/operations-admin`)
- **Validated Core UX:** Centralized order management, Rider/Seller KYC split-pane document inspector, Live Dispatch Map & manual assignment, Shipment/Carrier monitoring, Refunds/Exceptions, and searchable Audit Log viewer.
- **Phase 0.3 Mandatory UX Additions — Cash Reconciliation & Settlement Approval Screens:**
  - **Cash Reconciliation Desk:** Queue of rider `cod_handover_batches` (`SUBMITTED`) showing expected amount vs rider-declared amount, side-by-side order list, **Count & Verify** action (recording physical cash verified + generating receipt number), **Flag Short Cash** workflow (auto-booking `CASH_SHORTAGE_DISPUTE`), and **Daily Cash Reconciliation Summary** highlighting riders holding cash > 24 hours.
  - **Seller Settlement Approval Console (Maker-Checker):** Maker generates seller payout batch from `SELLER_PAYABLE_ELIGIBLE` verified balances → Checker (distinct admin user) reviews per-seller order breakdown (COD + Online minus commissions/refunds/adjustments), approves batch, and records disbursement UTR references.
