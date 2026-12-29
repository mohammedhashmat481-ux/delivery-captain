# Phase 3 — Global Product Category Management Report

> **Module:** `apps/api/src/modules/categories/categories.module.ts`  
> **Repository:** `CATEGORY_REPOSITORY` (`PrismaCategoryRepository`)  
> **Models:** `ProductCategory` (self-referencing parent/subcategory hierarchy), `ProductCategoryAttribute`  
> **Status:** **PASS**

## 1. Marketplace Categories Supported

Supports all approved DeliveryCaptain verticals (`FOOD`, `GROCERY`, `VEGETABLES_FRUITS`, `MILK_ESSENTIALS`, `FASHION`, `ELECTRONICS`, `GENERAL_RETAIL`, `EXTERNAL_ECOMMERCE`) with:
- Parent categories and nested subcategories (`parentId` FK with circular-parent prevention `400 CIRCULAR_CATEGORY_PARENT`)
- Unique `slug`, `displayOrder`, `description`, `isActive`, and configurable `requiresProductApproval`
- Category-specific attribute schemas (`ProductCategoryAttribute`: `attributeKey`, `label`, `valueType`, `isVariantAxis`, `isRequired`, `allowedValues`)

## 2. API Endpoints & Access Control

- Read (public/seller): `GET /api/dc/v1/categories`, `GET /api/dc/v1/categories/:categoryId`
- Manage (Operations Admin / Super Admin ONLY via `PermissionCode.OPS_CATEGORIES_MANAGE`): `POST /api/dc/v1/admin/categories`, `PATCH /api/dc/v1/admin/categories/:categoryId`
- Verified by integration test: Sellers receive `403 FORBIDDEN` when attempting to create or modify global categories. Both Seller Web and Operations Admin consume live API category data rather than hardcoding catalogue trees.
