# Phase 0.3 — Cross-Document Architecture Validation & Reconciliation

> **Purpose:** Audit all Phase 0, Phase 0.1, and Phase 0.2 documents for contradictions, terminology drift, missing requirements, and supersession clarity — without silently altering earlier decisions.

---

## 1. Contradictions & Drift Identified Across Phases 0, 0.1, and 0.2

| ID | Conflicting Documents | Exact Discrepancy Found | Canonical Resolution Locked in Phase 0.3 |
| :--- | :--- | :--- | :--- |
| **DOC-01** | `API_DESIGN.md` & `SYSTEM_ARCHITECTURE.md` (Phase 0) vs `PHASE_0_1_ARCHITECTURE_REVIEW.md` & `UNIFIED_CHECKOUT_ARCHITECTURE.md` (Phase 0.1/0.2) | Phase 0 used route prefix **`/api/v2/*`**; Phases 0.1 & 0.2 used **`/api/dc/v1/*`** once DeliveryCaptain became an independent product. | **Lock `/api/dc/v1/*`** (and `/ws/*`) as the sole canonical API namespace for DeliveryCaptain (`apps/api`), keeping Bellary Online's `/api/v1/*` distinct and untouched. |
| **DOC-02** | `DATABASE_DESIGN.md` (Phase 0) vs `PHASE_0_1_DATABASE_REVIEW.md` & `MARKETPLACE_DATABASE_DESIGN.md` (Phase 0.1/0.2) | Phase 0 proposed altering Bellary Online's `public` tables (making `User.email` nullable, adding columns to `Product`, `Order`, `AuditLog`). Phase 0.1/0.2 revoked edits to `public."User"` and isolated all new tables in the **`deliverycaptain` schema**. | **Lock `deliverycaptain` schema isolation.** Bellary Online's `public` schema stays untouched; `MARKETPLACE_DATABASE_DESIGN.md` supersedes `DATABASE_DESIGN.md`. |
| **DOC-03** | `MARKETPLACE_FINANCIAL_FLOW.md` (Phase 0.2) vs Phase 0.3 Confirmed Legal/Compliance Rule | Phase 0.2 labeled `PLATFORM_CUSTOMER_CLEARING` as an **"(Escrow Holding Account)"**. | **Explicitly retracted.** Rename to **`PLATFORM_COLLECTION_CLEARING`** (internal accounting clearing account). Do **NOT** claim legal/RBI escrow status without qualified legal & payment-aggregator verification. |
| **DOC-04** | `MARKETPLACE_FINANCIAL_FLOW.md` & `UNIFIED_CHECKOUT_ARCHITECTURE.md` (Phase 0.2) vs Phase 0.3 Confirmed COD Requirement | Phase 0.2 (a) suggested blocking COD on mixed carts unless all groups matched, and (b) immediately credited `PLATFORM_CUSTOMER_CLEARING` & `SELLER_PAYABLE` when a rider tapped Delivered on COD. | **Superseded by `PHASE_0_3_COD_AND_FINANCIAL_FLOW_VALIDATION.md`.** Multi-seller COD is **CONFIRMED**, and COD cash MUST pass through 6 explicit states including **physical handover & Ops cash verification** before marking cash received/settled. |
| **DOC-05** | `BELLARYONLINE_DESIGN_SYSTEM.md` (Phase 0.1) vs `DELIVERYCAPTAIN_DESIGN_SYSTEM.md` (Phase 0.2) | Both files define DeliveryCaptain's `#173B57` / `#FF7043` palette, creating two design-system docs with a confusing filename (`BELLARYONLINE_DESIGN_SYSTEM.md`). | **`DELIVERYCAPTAIN_DESIGN_SYSTEM.md` is the sole canonical design spec** for DeliveryCaptain apps. Bellary Online's existing storefront palette (`#14213D` / `#FAF8F5` / `#2456E6` / `#F59E0B`) remains completely untouched. |
| **DOC-06** | `EXISTING_ADMIN_PANEL_AUDIT.md` & `SYSTEM_ARCHITECTURE.md` (Phase 0) vs Phase 0.1/0.2 | Phase 0 proposed adding 10+ new tabs inside `bellaryonline/frontend/src/admin/`. Phase 0.1/0.2 changed this to a standalone **DeliveryCaptain Operations Console (`apps/operations-admin`)**. | **Lock standalone `apps/operations-admin`** under DeliveryCaptain branding; preserve Bellary Online's existing `/admin` untouched (linked only via navigation/optional future SSO). |
| **DOC-07** | `DATABASE_DESIGN.md` (Phase 0) vs `MARKETPLACE_DATABASE_DESIGN.md` (Phase 0.2) | Phase 0 modeled `Order ↔ Delivery` as **1:1 (`order_id UNIQUE`)** and used `Order.status` heavily. Phase 0.2 replaced this with **1:N `CustomerOrderGroup → SellerOrder → FulfilmentGroup → Shipment → DeliveryJob`** and 8 dedicated state machines. | **Lock Phase 0.2's 8 state machines & 1:N hierarchy** (`ORDER_AND_SHIPMENT_STATE_MACHINES.md` & `MARKETPLACE_DATABASE_DESIGN.md`). |

---

## 2. Canonical Document Authority & Supersession Map

To prevent developer confusion in Phase 1, follow this strict precedence:

| Domain | Canonical Authoritative Document(s) | Historical / Superseded Earlier Drafts |
| :--- | :--- | :--- |
| **Existing Bellary Online Audit** | `EXISTING_BELLARYONLINE_AUDIT.md`, `EXISTING_BACKEND_ANALYSIS.md`, `EXISTING_DATABASE_ANALYSIS.md`, `EXISTING_ADMIN_PANEL_AUDIT.md`, `PHASE_0_3_PAYMENT_GATEWAY_INVESTIGATION.md` | — |
| **Overall Architecture & Checkout** | `PHASE_0_2_MARKETPLACE_ARCHITECTURE.md`, `UNIFIED_CHECKOUT_ARCHITECTURE.md`, `CATEGORY_BASED_FULFILMENT.md`, `PHASE_0_3_ARCHITECTURE_VALIDATION.md` | `PROJECT_REQUIREMENTS.md`, `SYSTEM_ARCHITECTURE.md` (older pre-multi-mode drafts) |
| **State Machines, Hubs & Carriers** | `ORDER_AND_SHIPMENT_STATE_MACHINES.md`, `WAREHOUSE_AND_HUB_ARCHITECTURE.md`, `EXTERNAL_CARRIER_INTEGRATION.md`, `PHASE_0_3_CARRIER_READINESS_REVIEW.md` | — |
| **Assignment, Mobile & Workflows** | `DELIVERY_ASSIGNMENT_ARCHITECTURE.md`, `CUSTOMER_SELLER_RIDER_WORKFLOWS.md`, `MOBILE_ARCHITECTURE.md` (Kotlin FGS/FCM detail) | `DELIVERY_PARTNER_REQUIREMENTS.md` (single-mode COD detail superseded by Phase 0.3) |
| **Database & Infrastructure** | `MARKETPLACE_DATABASE_DESIGN.md`, `PHASE_0_1_DATABASE_REVIEW.md`, `PHASE_0_3_DATABASE_AND_INFRASTRUCTURE_READINESS.md` | `DATABASE_DESIGN.md` (superseded `public` table edits & 1:1 delivery) |
| **COD & Financial Architecture** | `PHASE_0_3_COD_AND_FINANCIAL_FLOW_VALIDATION.md` + `MARKETPLACE_FINANCIAL_FLOW.md` (excluding retracted escrow label & single-step COD) | — |
| **Security & Scalability** | `PHASE_0_3_SECURITY_READINESS_REVIEW.md`, `PHASE_0_1_SECURITY_AND_RISK_REVIEW.md`, `PHASE_0_1_SCALABILITY_REVIEW.md`, `PHASE_0_2_FINAL_RECOMMENDATIONS.md` | `SECURITY_REQUIREMENTS.md`, `SCALABILITY_PLAN.md` |
| **UI / Design System** | `DELIVERYCAPTAIN_DESIGN_SYSTEM.md` + `PHASE_0_3_UI_UX_READINESS_REVIEW.md` | `BELLARYONLINE_DESIGN_SYSTEM.md` (historical Phase 0.1 draft) |
| **Phase 1 Gate & Roadmap** | `PHASE_0_3_FINAL_READINESS_REPORT.md`, `PHASE_0_3_OPEN_DECISIONS_AND_DEPENDENCIES.md`, `PHASE_0_3_PHASE_1_PRECONDITIONS.md` | `IMPLEMENTATION_ROADMAP.md` (older pre-Mode C/D sequence) |

---

## 3. Validation of Confirmed Launch Architecture (Modes A + B + D, Mode C Ready)

- **Mode A (`INSTANT_DELIVERY`):** Validated. Single restaurant = single rider job default; JIT dispatch aligned to `prepEtaMins`; Delivery OTP; thermal-bag compatibility; no forced multi-restaurant chaining.
- **Mode B (`LOCAL_STORE_DELIVERY`):** Validated. Single local store (grocery, vegetables, fruits, milk, nearby retail) = single rider job default; weight/bag/cold-chain checks; multiple local stores in one checkout generate separate jobs.
- **Mode D (`THIRD_PARTY_SHIPPING`):** Validated for **Day-1 Retail (Clothing, Electronics, General Retail)** and future WooCommerce/external e-commerce sellers via pluggable `ICarrierAdapter` — zero warehouse investment required at launch.
- **Mode C (`HUB_CONSOLIDATED_SHIPMENT`):** Architecturally supported in schema (`fulfilment_hubs`, `hub_parcels`, `parcel_items`, `hub_manifests`, `shipment_parcels`) and state machines, kept inactive (`hubConsolidationEnabled = false`) until multi-seller retail volume justifies physical/partner hubs.
- **Single-Writer Ownership Validated:** Bellary Online owns customer storefront, cart UX, and legacy `/api/v1` commerce; DeliveryCaptain owns multi-seller order decomposition, Seller orders, Rider jobs, Carrier shipments, COD cash reconciliation, and Seller/Rider settlements.
