# Existing Database Analysis — Bellary Online PostgreSQL Schema

> **Audited File:** `d:\qelvora.in\bellaryonline\backend\prisma\schema.prisma`  
> **Database Engine:** PostgreSQL (`datasource db { provider = "postgresql" }`)  
> **ORM:** Prisma 6.4.1 (`cuid()` string primary keys, `Decimal(10, 2)` for INR currency)  
> **Migrations Status:** **No `prisma/migrations/` folder exists in the repository** — schema appears synced via `prisma db push`.

---

## 1. Complete Inventory of Existing Tables (20 Models, 4 Enums)

| Domain | Models | Key Relationships & Observations |
| :--- | :--- | :--- |
| **Identity & Customer** | `User`, `Address`, `WishlistItem`, `Review`, `LoyaltyAccount` | `User` supports `CUSTOMER`, `STAFF`, `ADMIN` roles. `email` is `@unique` and **required** (problematic for phone-first Indian riders/customers without email!). `phone` is nullable `@unique`. `Address` has no `lat`/`lng` columns. |
| **Catalog & Pricing** | `Category`, `Product`, `ProductImage`, `ProductVariant`, `PriceHistory` | Hierarchical `Category` (`parentId`). `Product` has rich Indian retail metadata (`gstRate`, `hsnCode`, `taxInclusive`, `costPrice`, `countryOfOrigin`, `weightGrams`, `codAvailable`, `freeDelivery`). **No `storeId` / `sellerId` column.** |
| **Orders & Returns** | `Order`, `OrderItem`, `ReturnRequest` | `Order` supports guest checkout (`userId` nullable, `guestPhone`, `guestEmail`, `shippingAddress` JSON), `idempotencyKey`, GST splits (`cgstTotal`, `sgstTotal`, `igstTotal`), and courier text (`trackingNumber`, `courierName`, `courierUrl`). **No `storeId`, `branchId`, `riderId`, `deliveryOtp`, `orderSource`, or pickup/drop coordinates.** |
| **Services & Bookings** | `Booking`, `BookableService` | Standalone local technician booking module (`ac-service`, `ro-service`, `appliance-install`). |
| **Promotions & CMS** | `Offer`, `HomeAd`, `StoreSetting` | Coupons/offers, homepage Bento ads, and single-store global key-value settings. |
| **Delivery Zones** | `DeliveryZone` | PIN-prefix lookup (`pinPrefix` unique, e.g. `583`, `560`, `*`), flat fee, `freeAbove`, `etaMinDays`, `etaMaxDays`, `codAvailable`. **Not geospatial / polygon-based.** |
| **Governance** | `AuditLog` | `actorId`, `actorRole`, `action`, `entityType`, `entityId`, `metadata (Json)`, `createdAt`. Indexed on `(entityType, entityId)` and `(createdAt)`. |

---

## 2. Existing Enums & State Models

| Enum | Existing Values | Gap Analysis for Swiggy/Zomato/Flipkart Ecosystem |
| :--- | :--- | :--- |
| `UserRole` | `CUSTOMER`, `STAFF`, `ADMIN` | Missing `SELLER_OWNER`, `SELLER_STAFF`, `RIDER`, `KYC_REVIEWER`, `DISPATCHER`, `FINANCE_ADMIN`, `SUPPORT_AGENT`, `SUPER_ADMIN` (or dedicated RBAC role/permission tables). |
| `OrderStatus` | `PLACED`, `PAYMENT_CONFIRMED`, `PROCESSING`, `PACKED`, `SHIPPED`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED` | Missing seller acceptance/rejection (`STORE_ACCEPTED`, `STORE_REJECTED`, `PREPARING`, `READY_FOR_PICKUP`) and hyperlocal delivery failure/RTO states (`FAILED_DELIVERY`, `RTO_IN_PROGRESS`, `RTO_COMPLETED`). Note: existing statuses **must be preserved** for backward compatibility with the Customer Website and Super Admin Panel! |
| `ReturnStatus` | `SUBMITTED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `PICKUP_IN_PROGRESS`, `RETURNED`, `REFUND_PROCESSING`, `REFUND_COMPLETED` | Good baseline; needs link to reverse-pickup delivery assignment and financial refund ledger entry. |
| `BookingStatus` | `PENDING`, `CONFIRMED`, `RESCHEDULED`, `CANCELLED`, `COMPLETED` | Adequate for technician bookings; orthogonal to product/food delivery. |

---

## 3. Schema Strengths Worth Preserving

1. **PostgreSQL + Prisma Alignment:** Already uses PostgreSQL — zero database engine migration needed! We can enable the **PostGIS** extension on the same PostgreSQL cluster for geospatial zones and geofencing.
2. **Indian Regulatory & Tax Readiness:** `Product` and `OrderItem` already capture `gstRate`, `taxInclusive`, `taxableAmount`, `gstAmount`, `hsnCode`, `cgstTotal`, `sgstTotal`, `igstTotal`, `unitCost`, and `PriceHistory` (30-day lowest price). Multi-vendor expansion should preserve these fields and extend them with seller GSTIN / FSSAI metadata.
3. **Order Idempotency & Audit Table:** `Order.idempotencyKey` and `AuditLog` are already present and can be extended cleanly.
4. **CUID Consistency:** Existing models use `String @id @default(cuid())`. New tables can use `cuid()` or UUIDv7 consistently (standardizing foreign keys cleanly with existing `String` IDs).

---

## 4. Schema Limitations & Risks Identified

| Limitation | Impact on Ecosystem Expansion | Mitigation in Phase 1+ (Additive Design) |
| :--- | :--- | :--- |
| **No `prisma/migrations/` history** | Risky schema drift between local dev, staging, and live VPS DB. | Baseline the existing live schema into a formal `0000_baseline` Prisma migration before applying any Phase 1 additive migrations (`prisma migrate deploy`). |
| **Single-store assumption on `Product`, `Order`, `Offer`** | Cannot attribute products, inventory, menus, orders, or payouts to individual restaurants/shops. | Add `Store` & `StoreBranch` models; add **nullable** `storeId` / `branchId` FKs to `Product` and `Order` (backfilling existing rows to a default "BellaryNow Flagship Store" so existing queries never break). |
| **Multi-store cart splitting not modeled** | If a customer adds items from Restaurant A and Grocery Shop B in one cart, one `Order` cannot have two different pickup locations and prep times. | Model parent `OrderGroup` / `CheckoutSession` (optional) or enforce single-store cart for Food/Quick-Commerce while splitting multi-seller Retail orders into per-store `Order` / `Delivery` records. |
| **No geocoordinates on `Address` or `Order.shippingAddress`** | Cannot calculate rider proximity, route distance, or geofenced drop-off arrival. | Add optional `lat`, `lng`, `geohash` fields on `Address` and `DeliveryStop` (with geocoding fallback for legacy PIN-only addresses). |
| **`User.email` is non-null `@unique`** | Many Indian delivery partners and local customers register via mobile number only without an email address. | Keep existing `User` table compatible; make `User.email` nullable OR house Rider auth identity in a dedicated `Rider` / `IdentityAccount` model keyed by `phoneE164`. |
| **Mutable `Decimal` money without ledger** | Cannot safely manage rider earnings, incentives, seller commissions, COD cash-in-hand, refunds, or payouts. | Introduce an **append-only double-entry ledger** (`LedgerAccount`, `LedgerTransaction`, `LedgerEntry`) for all Rider and Seller financial settlements without altering existing `Order` columns. |
| **No `OrderItem` food modifiers/add-ons** | Restaurants need customizations (e.g., spice level, extra cheese, half/full portion, veg/non-veg flag, prep time). | Add vertical-specific extension fields (`businessType`, `foodMetaJson`, `selectedAddonsJson`) cleanly without cluttering general retail products. |
| **Missing DB indexes for scale** | `Order.createdAt`, `OrderItem.orderId`, `OrderItem.productId`, `ReturnRequest.status`, and `AuditLog.actorId` lack dedicated indexes. | Add non-blocking (`CREATE INDEX CONCURRENTLY`) indexes during Phase 1 hardening. |

---

## 5. Single-Database Recommendation

**Do NOT introduce a second PostgreSQL database.**  
Keeping existing Bellary Online tables and all new Seller, Delivery Partner, Dispatch, Ledger, Payout, and Integration tables inside **one PostgreSQL database** (with hot GPS state in Redis and cold GPS history in a partitioned table inside PostgreSQL):
- Guarantees **ACID consistency** between customer `Order` status, `Delivery` assignment, stock restoration, and `LedgerTransaction` posting.
- Eliminates dual-write sync bugs and ETL lag between storefront orders and seller/rider dashboards.
- Allows the existing Super Admin Panel to query unified reporting across storefront orders, sellers, and riders directly.
