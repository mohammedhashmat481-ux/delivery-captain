# Phase 3 — Product Variants & Pricing Report

> **Module:** `apps/api/src/modules/catalogue/catalogue.module.ts`  
> **Models:** `ProductVariant`, `ProductPriceHistory`  
> **Status:** **PASS**

## 1. Category-Aware Flexible Variants

- Simple products (`hasVariants: false`) automatically create one standard default variant (`<SKU>-STD`) so branch inventory works uniformly without forcing manual variant setup on simple items.
- Multi-variant products support flexible category-aware `attributes` JSON (e.g. clothing `size`/`colour`, food `portion`/`add_ons`, grocery `weight`/`pack_size`, electronics `model`/`storage`) with variant-specific `sku` (unique per seller), `barcode`, `unitType`, `sellingPriceMinor`, `comparisonPriceMinor`, `isAvailable`, `isActive`, and `trackInventory`.
- Endpoints: `POST /api/dc/v1/seller/products/:productId/variants`, `GET /api/dc/v1/seller/products/:productId/variants`, `PATCH /api/dc/v1/seller/products/:productId/variants/:variantId`.

## 2. Integer-Paise Pricing & Immutable Price History

- **100% BIGINT Paise:** Every price column (`base_selling_price_minor`, `selling_price_minor`, `comparison_price_minor`, and all `product_price_history` columns) uses PostgreSQL `BIGINT` minor units and TypeScript `bigint` — zero floating-point calculations.
- **Validation:** `sellingPriceMinor > 0` and `comparisonPriceMinor >= sellingPriceMinor` enforced at both Zod/service and PostgreSQL `CHECK` constraint levels.
- **Immutable Audit History:** Every initial product/variant price and every subsequent price change writes a new immutable `ProductPriceHistory` row inside the same transaction as the price update, recording actor, previous/new prices, and change reason.
- Sellers cannot modify platform-wide commissions, fees, or payouts; no GST rates are calculated or invented.
