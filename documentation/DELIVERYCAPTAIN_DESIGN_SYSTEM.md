# DeliveryCaptain Design System

> **Product:** **DeliveryCaptain** (Independent Multi-Vendor Delivery & Fulfilment Management Platform)  
> **Applies Exclusively To:**
> 1. DeliveryCaptain **Rider Android App** (`apps/rider-android`)
> 2. DeliveryCaptain **Restaurant / Seller Web Panel** (`apps/seller-web`)
> 3. DeliveryCaptain **Operations Console** (`apps/operations-admin`)
>
> **Strict Brand Isolation Rule:** **Bellary Online** (`bellaryonline.qelvora.in`, branded *BellaryNow*) keeps its own existing customer-facing branding untouched. Do NOT rename Bellary Online or apply DeliveryCaptain's palette to overwrite Bellary Online's customer storefront.

---

## 1. Brand Personality & Design Goals

DeliveryCaptain's visual identity projects **speed, operational trust, precision, and effortless simplicity**:
- **Elegant, Attractive & Modern:** Clean light surfaces (`#F5F7FA` canvas + `#FFFFFF` elevated cards), crisp Deep Navy authority (`#173B57`), and warm energetic Coral Orange accents (`#FF7043`).
- **Light Theme Default:** Maximizes readability for riders outdoors in bright sunlight and reduces visual fatigue during 8-hour kitchen/ops shifts.
- **Ultra-Simple & Uncluttered:** Clear typography hierarchy, generous padding, zero crowded toolbars, and restrained micro-transitions (`≤ 200ms`) with zero distracting animations.

---

## 2. Official DeliveryCaptain Color System

### 2.1 Core Brand Palette

| Token | Name | Hex | Primary Usage |
| :--- | :--- | :--- | :--- |
| `dc.navy` | **Deep Navy** | `#173B57` | Brand anchor: app headers, Ops/Seller navigation sidebar, page headings, primary structural buttons, OTP/Pickup Code badges. |
| `dc.coral` | **Coral Orange** | `#FF7043` | Primary high-energy accent: DeliveryCaptain mark, Go Online / urgent alerts, Offer countdown bar, active nav indicator, New Order badge. |
| `dc.white` | **White** | `#FFFFFF` | Cards, bottom sheets, form inputs, data table rows, modals. |
| `dc.softGrey` | **Soft Grey** | `#F5F7FA` | Default screen/page background canvas and subtle table header tint. |
| `dc.success` | **Success Green** | `#249B65` | Online status, Accept Order / Delivered / KYC Approved / Payout Settled / Positive earnings. |

### 2.2 Accessible Supporting Tokens (WCAG 2.1 AA Verified Guidance)

| Token | Hex | Contrast & Usage Rule |
| :--- | :--- | :--- |
| `dc.navyDark` | `#102B40` | Pressed/hover state for Deep Navy controls. |
| `dc.coralDark` | `#E0562B` | Pressed/hover state for Coral buttons. |
| `dc.coralAccessibleText` | `#C8431B` | **WCAG AA Rule:** Raw `#FF7043` on `#FFFFFF` has ~2.85:1 contrast (too light for small text). Always use `#C8431B` (> 5.0:1) for small Coral text links on white, and use `#173B57` dark text or `≥ 18px bold` white text on `#FF7043` surfaces. |
| `dc.coralSoft` | `#FFF1EC` | Soft tint background for urgent offer banners, escalated alerts, and Mode A Food pills. |
| `dc.successSoft` | `#E9F7F0` | Soft tint for Online, Delivered, Verified, and Paid status badges. |
| `dc.warning` / `Soft` | `#D97706` / `#FEF3C7` | Pending KYC, Preparing/Delay warnings, Consolidation cutoff alert, Offline banner. |
| `dc.danger` / `Soft` | `#C62828` / `#FDECEC` | Cancelled, Rejected, Failed Delivery, RTO alert, SOS Emergency button. |
| `dc.textPrimary` | `#122333` | Main readable text & numbers (> 13:1 on white). |
| `dc.textSecondary` | `#526475` | Captions, timestamps, helper copy (> 5.8:1 on white). |
| `dc.border` | `#DCE3EB` | Clean `1px` card borders, form borders, and table dividers. |

---

## 3. Typography, Spacing & Radius Tokens

- **Fonts:** `Plus Jakarta Sans` (headings & KPI figures) + `Inter` (web body & tables) + `Roboto` (Android native body) with `Noto Sans Kannada` and `Noto Sans Devanagari` fallbacks for regional Indian names and addresses.
- **Tabular Numerals (`tabular-nums`):** Mandatory on all ₹ amounts, OTP boxes, 4-digit Pickup Codes, AWB/Parcel barcodes, countdown timers, and distances.
- **Spacing Scale (`4px` grid):** `4 / 8 / 12 / 16 / 20 / 24 / 32 / 48px`.
- **Border Radius:** `10px` (web buttons/inputs), `12px` (web cards & Android buttons), `16px` (Android bottom sheets/modals), `9999px` (status pills).
- **Shadows:** Ultra-clean `#173B57`-tinted subtle shadows (`0 1px 3px rgba(23,59,87,0.06)` for cards; `0 10px 28px rgba(23,59,87,0.14)` for floating modals).

---

## 4. Consistent Component Patterns Across All 3 DeliveryCaptain Surfaces

### 4.1 Rider Android App (`apps/rider-android`)
- **Large Accessible Controls:** Primary bottom CTAs `52dp–56dp` tall, secondary icon targets `≥ 48dp`, high-contrast Swipe-to-Confirm on irreversible steps (Pickup, Delivered, RTO Handover).
- **Single-Focus Active Job Screen:** Shows ONLY the active step (Pickup OR Drop OR Hub Scan OR Return QC) with one-tap Google Maps navigation, job-type badge (`Food` / `Grocery` / `Hub Pickup` / `Hub Route` / `Return`), and a persistent non-intrusive Offline/GPS status strip.
- **Offer Modal:** High-contrast white sheet over Deep Navy scrim, Coral Orange countdown bar, bold `28px` estimated payout, coarse area preview, and large `Reject` + `Accept` buttons.

### 4.2 Seller Panel (`apps/seller-web`)
- **Desktop & Counter-Tablet Ready:** Deep Navy `#173B57` sidebar (collapsing to icon rail on 8"–10" kitchen tablets), `#F5F7FA` canvas, large touch-friendly order cards.
- **Live Order Board:** Audible new-order alert banner in `#FFF1EC` / `#FF7043`, branch selector + prominent **Open / Pause / Closed** switch, clear status tabs, one-click prep timer chips, parcel barcode/AWB print buttons, and visible 4-digit Pickup Code card.
- **Category-Adaptive Forms:** Restaurants see Menu Sections, Veg/Non-Veg dots & Add-ons; Retail/Electronics sellers see Variants, Weight/Dimensions, SKU, HSN/GST & Hub/Courier dispatch actions.

### 4.3 Operations Console (`apps/operations-admin`)
- **Unified Ops Language:** Same Deep Navy sidebar, Soft Grey canvas, white cards, and semantic status pills as `seller-web`.
- **Specialized Operational Views:**
  - Split-pane KYC Document Reviewer (time-limited image viewer + structured checklist + Approve/Re-upload/Reject).
  - Live Fleet & Dispatch Map (light map theme with `#249B65` idle riders, `#173B57` active riders, `#FF7043` escalated orders, `#C62828` SOS alerts).
  - Hub Barcode Scanner & Consolidation Bin Tracker (progress bar showing `1/2` or `2/2` parcels arrived + one-click Partial Split action when cutoff hits).

---

## 5. Shared Implementation Package (`packages/ui-tokens` — Future Phase 1B)

All color, spacing, typography, radius, and status-badge tokens will be authored once in `packages/ui-tokens` (zero runtime dependencies) and consumed by both Tailwind CSS (`apps/seller-web`, `apps/operations-admin`) and React Native (`apps/rider-android`) so DeliveryCaptain maintains one unmistakable, unified visual identity everywhere.
