# Phase 3 — Product Catalogue Management Report

> **Module:** `apps/api/src/modules/catalogue/catalogue.module.ts`  
> **Repository:** `CATALOGUE_REPOSITORY` (`PrismaCatalogueRepository`)  
> **Models:** `Product`, `ProductAttributeValue`, `ProductImage`, `ProductReview`  
> **Status:** **PASS**

## 1. Controlled 7-State Product Lifecycle

Products start in `DRAFT` (never automatically public!) and transition strictly via validated rules:
- `DRAFT → PENDING_REVIEW` (or `ACTIVE` only when category configures `requiresProductApproval = false`) / `ARCHIVED`
- `PENDING_REVIEW → APPROVED | ACTIVE | REJECTED` (Operations Admin with `OPS_PRODUCTS_REVIEW` only)
- `REJECTED → PENDING_REVIEW | DRAFT | ARCHIVED`
- `APPROVED → ACTIVE | INACTIVE | ARCHIVED`
- `ACTIVE ↔ INACTIVE → ARCHIVED` (`ARCHIVED` is terminal; edits & resubmissions rejected with `409`)

## 2. API Endpoints & Governance

- Seller: `POST /api/dc/v1/seller/products`, `GET /api/dc/v1/seller/products` (search, status/category filter, safe pagination), `GET /api/dc/v1/seller/products/:productId`, `PATCH /api/dc/v1/seller/products/:productId`, `POST /api/dc/v1/seller/products/:productId/submit`, `POST /api/dc/v1/seller/products/:productId/archive`, `POST /api/dc/v1/seller/products/:productId/images`.
- Operations Admin: `GET /api/dc/v1/admin/products`, `POST /api/dc/v1/admin/products/:productId/approve`, `POST /api/dc/v1/admin/products/:productId/reject` (written reason required).
- Tax classification field (`taxClassificationCode`) stores seller-entered reference code only — **never calculates or invents GST rates**.
- Product images attach with `isApprovedPublic = false` and are promoted to `isApprovedPublic = true` atomically upon Operations Admin approval.
