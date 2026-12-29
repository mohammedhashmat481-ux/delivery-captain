# DeliveryCaptain Shared Design System (Integrating with Bellary Online)

> **Phase:** Phase 0.1 — Design System Specification (**Design Requirements Only — Zero UI Code Modified**)  
> **Brand Governance Rule:**  
> - **DeliveryCaptain** is the independent software product powering the **Rider Android App**, **Restaurant / Seller Web Panel**, and **DeliveryCaptain Operations Console**. It carries its own elegant, consistent brand identity defined in this document.  
> - **Bellary Online** (`bellaryonline.qelvora.in`, branded *BellaryNow*) is the existing customer-facing platform integrating with DeliveryCaptain. **This document does NOT authorize renaming Bellary Online or modifying its existing customer website or Super Admin branding.**

---

## 1. Design Philosophy & Core Principles

1. **Clarity Under Operational Pressure:** Riders glance at screens while parked in bright outdoor sunlight; restaurant staff accept orders during dinner rush; dispatchers triage stuck orders. Every screen prioritizes one primary action and unmistakable status hierarchy.
2. **Light Theme by Default:** Clean `#FFFFFF` cards floating over `#F5F7FA` canvas minimize eye strain indoors and maximize legibility outdoors.
3. **Zero Visual Clutter:** Generous whitespace, restrained borders, structured tabular numbers (`tabular-nums`), and subtle functional transitions only — **no gratuitous or distracting animations**.
4. **Accessible & Multilingual First:** Built from day one for **English**, **Kannada**, and **Hindi** text expansion (reserving line-height headroom and avoiding truncated icon-only controls) and compliant with WCAG 2.1 AA contrast ratios.

---

## 2. Brand Identity & Color Palette

### 2.1 Primary Brand Colors (User-Specified Palette)

| Token Name | Hex | Role & Intended Usage |
| :--- | :--- | :--- |
| `brand.navy` (**Deep Navy**) | `#173B57` | Primary brand anchor: top app bars, navigation sidebars, primary headings, high-emphasis text, trustworthy structural buttons, map header cards. |
| `brand.coral` (**Coral Orange**) | `#FF7043` | High-energy primary action accent: Go Online / Accept Offer CTAs, active navigation highlights, urgent attention badges, DeliveryCaptain emblem accent. |
| `surface.white` (**Pure White**) | `#FFFFFF` | Primary card surfaces, modals, input fields, table rows, clean bottom sheets. |
| `surface.canvas` (**Soft Grey**) | `#F5F7FA` | Default page/app background canvas creating calm contrast behind white cards. |
| `semantic.success` (**Success Green**) | `#249B65` | Online duty status, KYC Approved, Order Ready / Delivered, Payout Completed, positive earnings/profit indicators. |

### 2.2 Derived Supporting Neutrals & Semantic Tokens (WCAG AA Safe)

| Token Name | Hex | Purpose & Contrast Guidance |
| :--- | :--- | :--- |
| `brand.navyHover` | `#102B40` | Hover/pressed state for Deep Navy buttons and dark sidebar active hover. |
| `brand.coralHover` | `#E85B30` | Pressed/hover state for Coral Orange CTAs. |
| `brand.coralText` | `#C8431B` | **Accessibility Rule:** Raw `#FF7043` on `#FFFFFF` has ~2.85:1 contrast (insufficient for small body text). Use `#C8431B` (contrast > 5.0:1 on white) for small Coral text links/labels, and use `#173B57` or bold large white text (`≥ 18px bold`) on `#FF7043` CTA buttons (or `#E85B30` / `#D84315` for small button text). |
| `brand.coralTint` | `#FFF1EC` | Soft background tint for Coral alerts, selected offer highlights, and active pill backgrounds. |
| `semantic.successTint` | `#E9F7F0` | Soft background tint for Delivered / Online / Verified status badges. |
| `semantic.warning` / `Tint` | `#D97706` / `#FEF3C7` | Pending KYC, Preparing / Wait-time warnings, low stock, offline indicator banner. |
| `semantic.danger` / `Tint` | `#C62828` / `#FDECEC` | Order Cancelled, KYC Rejected, SOS Emergency button, Failed Delivery / RTO alert, destructive confirmations. |
| `text.primary` | `#122333` | Primary body copy and numbers (contrast > 13:1 on `#FFFFFF`). |
| `text.secondary` | `#526475` | Helper text, subtitles, timestamps, secondary metadata (contrast > 5.8:1 on `#FFFFFF`). |
| `border.subtle` | `#DCE3EB` | Clean 1px dividers, card outlines, input borders. |
| `border.focus` | `#173B57` | High-visibility focus ring (`2px` outline + offset) for keyboard accessibility. |

### 2.3 Brand Co-Existence with Bellary Online
- **Bellary Online Customer Website (`bellaryonline.qelvora.in`):** Keeps its existing verified *BellaryNow* theme (`#14213D`, `#FAF8F5`, `#2456E6`, `#F59E0B`) untouched.
- **Co-Branded Touchpoints (Optional Future):** If Bellary Online embeds a DeliveryCaptain live tracking card on `TrackOrderPage`, it can display a subtle neutral *"Fulfilled by DeliveryCaptain"* badge without altering Bellary Online's header, palette, or storefront identity.

---

## 3. Typography & Multilingual Scale

### Font Families
- **Web (`seller-web`, `operations-admin`):** `Plus Jakarta Sans` (headings/KPIs) + `Inter` (UI body/tables), with automatic fallbacks to `Noto Sans Kannada` and `Noto Sans Devanagari` for regional names and addresses.
- **Android (`rider-android`):** Native `Roboto` / `Inter` bundled cleanly with Android system Noto Kannada/Devanagari support for zero font-load flicker on low-RAM devices.
- **Numeric Discipline:** Apply `font-variant-numeric: tabular-nums` on **every** ₹ currency figure, countdown timer, distance (`2.4 km`), OTP digit box, and order code so numbers never jitter as values update.

### Type Scale

| Role | Size / Line-Height | Weight | Usage |
| :--- | :--- | :--- | :--- |
| `display.kpi` | `28px / 34px` | `700` (Bold) | Today's Earnings (`₹1,240`), Offer Payout, Dashboard primary KPIs |
| `heading.page` | `22px / 28px` | `700` (Bold) | Screen/page titles (`#173B57`) |
| `heading.section` | `17px / 24px` | `600` (SemiBold) | Card titles, Order numbers (`DC-48291`), Store names |
| `body.default` | `15px / 22px` | `400` / `500` | Primary readable text, addresses, instructions |
| `body.compact` | `13px / 18px` | `500` | Table cells, badges, timestamps, helper text |
| `label.caps` | `11px / 16px` | `700` | Uppercase table column headers & micro-tags (`0.04em` tracking) |

---

## 4. Spacing, Radius, Elevation & Layout Grid

- **Spacing Scale (4px base):** `4`, `8`, `12`, `16`, `20`, `24`, `32`, `48` px.
  - Card internal padding: `16px` (mobile) / `20px` (web).
  - Gap between cards/sections: `12px–16px` (mobile) / `20px–24px` (web).
- **Border Radius:**
  - Buttons & inputs: `10px` (web), `12px` (Android)
  - Cards & modals: `12px` (web), `16px` (Android bottom sheets)
  - Status badges / pills: `9999px` (full pill)
- **Elevation (Subtle, Light-First):**
  - Default cards rely on `1px solid #DCE3EB` + ultra-soft shadow (`0 1px 3px rgba(23, 59, 87, 0.06)`).
  - Floating modals / Offer bottom sheets use elevated shadow (`0 10px 28px rgba(23, 59, 87, 0.14)`).
- **Motion Discipline:**
  - Maximum `150–220ms` ease-out transitions for drawers, modals, and status badge swaps.
  - No looping decorative animations, parallax, or heavy blur layers that drain Android rider batteries or drop frames on 3–4 GB RAM devices.

---

## 5. Application-Specific UX & Component Guidelines

### 5.1 DeliveryCaptain Rider Android App (`apps/rider-android`)
- **Thumb-Zone Ergonomics & Large Touch Targets:**
  - All primary buttons: minimum **`52dp–56dp` height**, full-width in bottom action dock (`paddingBottom` safe-area aware).
  - Secondary icon/action buttons: minimum **`48dp × 48dp`** tap area.
- **High-Contrast Duty Toggle:** Prominent pill header bar switching clearly between **OFFLINE** (Soft Grey `#F5F7FA` + Navy text) and **ONLINE** (Success Green `#249B65` + crisp white text + active GPS pulse dot).
- **Incoming Offer Modal:** Clean white card over `#173B57/80` scrim showing:
  - Top bar: Vertical pill (`FOOD` / `GROCERY` / `RETAIL`) + circular/linear server-synced countdown bar in Coral Orange `#FF7043`.
  - Center: Large `display.kpi` Estimated Payout (`₹65`), total distance, Pickup area, Coarse Drop area, COD tag (if applicable).
  - Bottom: Large `Reject` button (outlined `#DCE3EB`) + large primary `Accept Order` button (`#249B65` Success Green or `#FF7043` Coral Orange).
- **Irreversible Action Guard (`SwipeConfirmButton`):** Used for **Confirm Pickup**, **Complete Delivery**, and **Go Offline** to prevent accidental pocket taps while riding.
- **Delivery OTP Entry:** 4–6 large square input boxes (`52dp × 56dp`, `24px bold tabular-nums`, `#173B57` active border) with instant inline remaining-attempt feedback.
- **Persistent System Banners:** Unobtrusive top strip showing *Offline — Actions Queued* (`#FEF3C7` / `#D97706`) when network drops.

### 5.2 DeliveryCaptain Restaurant / Seller Web Panel (`apps/seller-web`)
- **Responsive Breakpoints:**
  - Desktop (`≥ 1024px`): Fixed `240px` Deep Navy `#173B57` sidebar + fluid `#F5F7FA` workspace (`max-w-[1440px]`).
  - Counter Tablet (`768px–1023px`, common in restaurant kitchens): Collapsible icon rail + large touch-friendly Order Cards (`44px+` tap buttons).
  - Mobile Web (`< 768px`): Bottom nav / drawer + single-column cards.
- **Live Order Board (Primary Screen):**
  - Top bar features **Branch Selector**, live WebSocket health dot (`Connected` in `#249B65`), and a prominent **Store Open / Pause / Closed** switch.
  - Clean status tabs with live counts: `New (Coral badge)`, `Preparing / Packing`, `Ready for Pickup`, `Out for Delivery`, `Completed`.
  - Each New Order Card clearly shows Order ID, vertical/channel tag (*Bellary Online* / *WooCommerce*), item list with customizations, prep-time selector (`10m / 15m / 20m / 30m`), and side-by-side **Reject** (outlined danger) + **Accept Order** (`#249B65` solid) buttons.
  - Assigned Rider Strip displays rider name, ETA to store, and bold `tabular-nums` **4-digit Pickup Code** (`#173B57` badge).
- **Adaptive Category UI:** Food stores see Veg/Non-Veg dots, Menu Sections, and Add-ons; Retail/Grocery stores see Variants, SKU, Stock Qty, and HSN/GST fields — never cluttered with irrelevant fields.

### 5.3 DeliveryCaptain Operations Console (`apps/operations-admin`)
- Shares exact Deep Navy `#173B57` sidebar, `#F5F7FA` canvas, `#FFFFFF` cards, and status badge grammar with `seller-web` so internal staff have zero cognitive friction.
- **KYC Review Split View:** Left pane renders time-limited document image with zoom/rotate controls and clear metadata; right pane displays structured verification checklist, Approve (`#249B65`), Request Re-Upload (`#D97706`), and Reject (`#C62828`) with mandatory reason code.
- **Live Fleet Control Room:** Full-height light-styled Google Map with crisp status pins (Idle Rider = `#249B65`, On Delivery = `#173B57`, Escalated/Stuck Order = `#FF7043`, SOS Alert = `#C62828`) paired with a clean right-hand queue drawer.

---

## 6. Shared Design Token Architecture (`packages/ui-tokens/` — Future Phase 1B)

To maintain visual consistency across React Native (Android) and React + Tailwind CSS (Seller Web & Ops Console), all tokens will live in a single zero-dependency TypeScript package (`packages/ui-tokens`):
- Exports `colors`, `typography`, `spacing`, `radii`, `shadows`, and semantic `statusBadgeMap` (`ONLINE`, `OFFLINE`, `PENDING`, `PREPARING`, `READY`, `OUT_FOR_DELIVERY`, `DELIVERED`, `FAILED`, `RTO`, `CANCELLED`).
- Generates CSS custom properties (`--dc-navy: #173B57`, etc.) for Tailwind web apps and typed JS theme objects for React Native StyleSheet.

---

## 7. Facts, Assumptions & Approval Items

- **Verified Fact:** Bellary Online's existing storefront (`d:\qelvora.in\bellaryonline\frontend`) uses its own *BellaryNow* theme (`#14213D`, `#FAF8F5`, `#2456E6`, `#F59E0B`) and has not been altered.
- **Assumption:** DeliveryCaptain applications will ship in Light Theme only for Phases 1–6 (Dark Theme deferred unless rider night-shift feedback requests it in a later phase).
- **Recommendation:** Adopt `#C8431B` (`brand.coralText`) for small text links on white backgrounds and bold `#FFFFFF` or `#173B57` text on `#FF7043` CTA buttons to guarantee WCAG AA accessibility.
- **Requires User Approval:** Confirm this DeliveryCaptain visual identity and shared token specification before Phase 1B UI scaffolding begins.
