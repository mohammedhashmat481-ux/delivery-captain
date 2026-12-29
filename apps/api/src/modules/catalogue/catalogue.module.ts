import crypto from 'crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  assertPositivePaise,
  InventoryUnitType,
  PermissionCode,
  ProductStatus,
} from '@dc/shared-types';
import {
  adminProductDecisionSchema,
  productCreateSchema,
  productImageAttachSchema,
  productUpdateSchema,
  productVariantCreateSchema,
  productVariantUpdateSchema,
} from '@dc/validation';
import {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  CATALOGUE_REPOSITORY,
  CATEGORY_REPOSITORY,
  ICatalogueRepository,
  ICategoryRepository,
  PersistedProduct,
  PersistedProductVariant,
} from '../../persistence/repositories/phase3.interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';
import { SellerOnboardingModule } from '../seller-onboarding/seller-onboarding.module';
import { IObjectStorageAdapter, OBJECT_STORAGE_ADAPTER } from '../storage/storage.module';

const ALLOWED_PRODUCT_TRANSITIONS: Record<ProductStatus, ProductStatus[]> = {
  [ProductStatus.DRAFT]: [ProductStatus.PENDING_REVIEW, ProductStatus.ACTIVE, ProductStatus.ARCHIVED],
  [ProductStatus.PENDING_REVIEW]: [
    ProductStatus.APPROVED,
    ProductStatus.ACTIVE,
    ProductStatus.REJECTED,
  ],
  [ProductStatus.APPROVED]: [ProductStatus.ACTIVE, ProductStatus.INACTIVE, ProductStatus.ARCHIVED],
  [ProductStatus.REJECTED]: [ProductStatus.PENDING_REVIEW, ProductStatus.DRAFT, ProductStatus.ARCHIVED],
  [ProductStatus.ACTIVE]: [ProductStatus.INACTIVE, ProductStatus.ARCHIVED],
  [ProductStatus.INACTIVE]: [ProductStatus.ACTIVE, ProductStatus.ARCHIVED],
  [ProductStatus.ARCHIVED]: [],
};

function serializeVariant(v: PersistedProductVariant) {
  return {
    ...v,
    sellingPriceMinor: v.sellingPriceMinor.toString(),
    comparisonPriceMinor: v.comparisonPriceMinor ? v.comparisonPriceMinor.toString() : null,
  };
}

function serializeProduct(p: PersistedProduct) {
  return {
    ...p,
    baseSellingPriceMinor: p.baseSellingPriceMinor.toString(),
    comparisonPriceMinor: p.comparisonPriceMinor ? p.comparisonPriceMinor.toString() : null,
    variants: p.variants.map(serializeVariant),
  };
}

function slugifyProductName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return `${base || 'product'}-${crypto.randomUUID().slice(0, 6)}`;
}

@Injectable()
export class CatalogueService {
  constructor(
    @Inject(CATALOGUE_REPOSITORY) private readonly repo: ICatalogueRepository,
    @Inject(CATEGORY_REPOSITORY) private readonly categoryRepo: ICategoryRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(OBJECT_STORAGE_ADAPTER) private readonly storage: IObjectStorageAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private assertValidTransition(from: ProductStatus, to: ProductStatus): void {
    const allowed = ALLOWED_PRODUCT_TRANSITIONS[from] ?? [];
    if (!allowed.includes(to)) {
      throw new ConflictException({
        code: 'INVALID_PRODUCT_TRANSITION',
        message: `Invalid product status transition from ${from} to ${to}.`,
      });
    }
  }

  private validatePricing(sellingMinor: bigint, comparisonMinor: bigint | null | undefined): void {
    assertPositivePaise(sellingMinor, 'sellingPriceMinor');
    if (comparisonMinor !== null && comparisonMinor !== undefined && comparisonMinor < sellingMinor) {
      throw new BadRequestException({
        code: 'INVALID_COMPARISON_PRICE',
        message: 'Comparison price must be greater than or equal to selling price.',
      });
    }
  }

  async createProduct(
    principal: AuthenticatedPrincipal,
    body: {
      categoryId: string;
      subcategoryId?: string | null;
      name: string;
      description?: string;
      brand?: string;
      sku: string;
      barcode?: string;
      taxClassificationCode?: string;
      hasVariants: boolean;
      baseSellingPriceMinor: bigint;
      comparisonPriceMinor?: bigint | null;
      unitType: InventoryUnitType;
      isAvailable: boolean;
      attributes?: Record<string, string>;
    },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_WRITE',
      requireApprovedSeller: true,
    });
    this.validatePricing(body.baseSellingPriceMinor, body.comparisonPriceMinor);

    return this.txManager.runInTransaction(async (tx) => {
      const category = await this.categoryRepo.findById(body.categoryId, tx);
      if (!category || !category.isActive) {
        throw new BadRequestException({
          code: 'INVALID_CATEGORY',
          message: 'Selected product category is invalid or inactive.',
        });
      }
      if (body.subcategoryId) {
        const sub = await this.categoryRepo.findById(body.subcategoryId, tx);
        if (!sub || !sub.isActive) {
          throw new BadRequestException({
            code: 'INVALID_SUBCATEGORY',
            message: 'Selected subcategory is invalid or inactive.',
          });
        }
      }
      if (await this.repo.findProductBySku(access.sellerId, body.sku, tx)) {
        throw new ConflictException({
          code: 'DUPLICATE_PRODUCT_SKU',
          message: `SKU ${body.sku} already exists in your catalogue.`,
        });
      }

      // Create default variant automatically for simple (non-multi-variant) products so inventory works seamlessly
      const product = await this.repo.createProduct(
        {
          sellerId: access.sellerId,
          categoryId: body.categoryId,
          subcategoryId: body.subcategoryId ?? null,
          name: body.name,
          slug: slugifyProductName(body.name),
          description: body.description ?? null,
          brand: body.brand ?? null,
          sku: body.sku,
          barcode: body.barcode ?? null,
          taxClassificationCode: body.taxClassificationCode ?? null,
          hasVariants: body.hasVariants,
          baseSellingPriceMinor: body.baseSellingPriceMinor,
          comparisonPriceMinor: body.comparisonPriceMinor ?? null,
          isAvailable: body.isAvailable,
          attributes: body.attributes ?? {},
          defaultVariant: body.hasVariants
            ? undefined
            : {
                name: 'Default',
                sku: `${body.sku}-STD`,
                unitType: body.unitType,
                sellingPriceMinor: body.baseSellingPriceMinor,
                comparisonPriceMinor: body.comparisonPriceMinor ?? null,
              },
        },
        tx,
      );

      await this.repo.recordPriceHistory(
        {
          productId: product.id,
          variantId: product.variants[0]?.id ?? null,
          sellerId: access.sellerId,
          previousSellingPriceMinor: null,
          newSellingPriceMinor: body.baseSellingPriceMinor,
          previousComparisonPriceMinor: null,
          newComparisonPriceMinor: body.comparisonPriceMinor ?? null,
          changedByUserId: principal.sub,
          reason: 'INITIAL_PRODUCT_PRICE',
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_PRODUCT_CREATED',
          resourceType: 'Product',
          resourceId: product.id,
          afterJson: {
            sellerId: access.sellerId,
            sku: product.sku,
            status: product.status,
            baseSellingPriceMinor: product.baseSellingPriceMinor.toString(),
          },
        },
        tx,
      );

      return { product: serializeProduct(product) };
    });
  }

  async listSellerProducts(principal: AuthenticatedPrincipal, query: Record<string, unknown>) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_READ',
    });
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'name', 'baseSellingPriceMinor', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' &&
      Object.values(ProductStatus).includes(query.status as ProductStatus)
        ? (query.status as ProductStatus)
        : undefined;
    const categoryId =
      typeof query.categoryId === 'string' && query.categoryId.trim()
        ? query.categoryId.trim()
        : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;

    const result = await this.repo.listProductsForSellerPaginated(
      access.sellerId,
      { status, categoryId, search },
      pagination,
    );
    return {
      products: result.items.map(serializeProduct),
      pagination: result.pagination,
    };
  }

  async getSellerProduct(principal: AuthenticatedPrincipal, productId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_READ',
    });
    const product = await this.repo.findProductByIdForSeller(access.sellerId, productId);
    if (!product) {
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
    }
    const priceHistory = await this.repo.listPriceHistory(access.sellerId, productId);
    return {
      product: serializeProduct(product),
      priceHistory: priceHistory.map((h) => ({
        ...h,
        previousSellingPriceMinor: h.previousSellingPriceMinor?.toString() ?? null,
        newSellingPriceMinor: h.newSellingPriceMinor.toString(),
        previousComparisonPriceMinor: h.previousComparisonPriceMinor?.toString() ?? null,
        newComparisonPriceMinor: h.newComparisonPriceMinor?.toString() ?? null,
      })),
    };
  }

  async updateProduct(
    principal: AuthenticatedPrincipal,
    productId: string,
    body: {
      categoryId?: string;
      subcategoryId?: string | null;
      name?: string;
      description?: string;
      brand?: string | null;
      barcode?: string | null;
      taxClassificationCode?: string | null;
      baseSellingPriceMinor?: bigint;
      comparisonPriceMinor?: bigint | null;
      isAvailable?: boolean;
      priceChangeReason?: string;
      attributes?: Record<string, string>;
    },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_WRITE',
      requireApprovedSeller: true,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findProductByIdForSeller(access.sellerId, productId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
      }
      if (existing.status === ProductStatus.ARCHIVED) {
        throw new ConflictException({
          code: 'PRODUCT_ARCHIVED',
          message: 'Archived products cannot be edited.',
        });
      }

      const nextSell = body.baseSellingPriceMinor ?? existing.baseSellingPriceMinor;
      const nextComp =
        body.comparisonPriceMinor !== undefined
          ? body.comparisonPriceMinor
          : existing.comparisonPriceMinor;
      this.validatePricing(nextSell, nextComp);

      const updated = await this.repo.updateProduct(
        access.sellerId,
        productId,
        {
          ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
          ...(body.subcategoryId !== undefined ? { subcategoryId: body.subcategoryId } : {}),
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.brand !== undefined ? { brand: body.brand } : {}),
          ...(body.barcode !== undefined ? { barcode: body.barcode } : {}),
          ...(body.taxClassificationCode !== undefined
            ? { taxClassificationCode: body.taxClassificationCode }
            : {}),
          ...(body.baseSellingPriceMinor !== undefined
            ? { baseSellingPriceMinor: body.baseSellingPriceMinor }
            : {}),
          ...(body.comparisonPriceMinor !== undefined
            ? { comparisonPriceMinor: body.comparisonPriceMinor }
            : {}),
          ...(body.isAvailable !== undefined ? { isAvailable: body.isAvailable } : {}),
          ...(body.attributes !== undefined ? { attributes: body.attributes } : {}),
        },
        tx,
      );

      if (
        body.baseSellingPriceMinor !== undefined &&
        (body.baseSellingPriceMinor !== existing.baseSellingPriceMinor ||
          nextComp !== existing.comparisonPriceMinor)
      ) {
        await this.repo.recordPriceHistory(
          {
            productId: existing.id,
            variantId: null,
            sellerId: access.sellerId,
            previousSellingPriceMinor: existing.baseSellingPriceMinor,
            newSellingPriceMinor: nextSell,
            previousComparisonPriceMinor: existing.comparisonPriceMinor,
            newComparisonPriceMinor: nextComp,
            changedByUserId: principal.sub,
            reason: body.priceChangeReason ?? 'SELLER_PRICE_UPDATE',
          },
          tx,
        );
      }

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_PRODUCT_UPDATED',
          resourceType: 'Product',
          resourceId: updated.id,
          beforeJson: { baseSellingPriceMinor: existing.baseSellingPriceMinor.toString() },
          afterJson: { baseSellingPriceMinor: updated.baseSellingPriceMinor.toString() },
        },
        tx,
      );

      return { product: serializeProduct(updated) };
    });
  }

  async submitProductForReview(principal: AuthenticatedPrincipal, productId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_WRITE',
      requireApprovedSeller: true,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findProductByIdForSeller(access.sellerId, productId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
      }

      const category = await this.categoryRepo.findById(existing.categoryId, tx);
      const targetStatus =
        category && !category.requiresProductApproval
          ? ProductStatus.ACTIVE
          : ProductStatus.PENDING_REVIEW;

      this.assertValidTransition(existing.status, targetStatus);

      const updated = await this.repo.updateProduct(
        access.sellerId,
        productId,
        {
          status: targetStatus,
          submittedAt: new Date(),
          rejectionReason: null,
          ...(targetStatus === ProductStatus.ACTIVE ? { approvedAt: new Date() } : {}),
        },
        tx,
      );

      if (targetStatus === ProductStatus.ACTIVE) {
        await this.repo.markProductImagesApprovedPublic(productId, tx);
      }

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_PRODUCT_SUBMITTED',
          resourceType: 'Product',
          resourceId: updated.id,
          beforeJson: { status: existing.status },
          afterJson: { status: updated.status },
        },
        tx,
      );

      return { product: serializeProduct(updated) };
    });
  }

  async archiveProduct(principal: AuthenticatedPrincipal, productId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_WRITE',
      requireApprovedSeller: true,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findProductByIdForSeller(access.sellerId, productId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
      }
      this.assertValidTransition(existing.status, ProductStatus.ARCHIVED);

      const updated = await this.repo.updateProduct(
        access.sellerId,
        productId,
        { status: ProductStatus.ARCHIVED, isAvailable: false, archivedAt: new Date() },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_PRODUCT_ARCHIVED',
          resourceType: 'Product',
          resourceId: updated.id,
          beforeJson: { status: existing.status },
          afterJson: { status: updated.status },
        },
        tx,
      );

      return { product: serializeProduct(updated) };
    });
  }

  async attachProductImage(
    principal: AuthenticatedPrincipal,
    productId: string,
    body: { mimeType: string; fileSizeBytes: number; altText?: string; isPrimary: boolean },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_WRITE',
      requireApprovedSeller: true,
    });

    const upload = await this.storage.createSignedUploadUrl({
      purpose: 'PRODUCT_IMAGE',
      ownerId: `${access.sellerId}_${productId}`,
      mimeType: body.mimeType,
      fileSizeBytes: body.fileSizeBytes,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const product = await this.repo.findProductByIdForSeller(access.sellerId, productId, tx);
      if (!product) {
        throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
      }

      // Only already-approved/active products get immediate public visibility
      const isApprovedPublic =
        product.status === ProductStatus.APPROVED || product.status === ProductStatus.ACTIVE;

      const image = await this.repo.addProductImage(
        {
          productId: product.id,
          sellerId: access.sellerId,
          storageBucket: 'dc-public-media',
          objectKey: upload.objectKey,
          mimeType: body.mimeType,
          fileSizeBytes: body.fileSizeBytes,
          altText: body.altText ?? null,
          displayOrder: product.images.length,
          isPrimary: body.isPrimary || product.images.length === 0,
          isApprovedPublic,
        },
        tx,
      );

      return { image, upload };
    });
  }

  /* ============================================================================
   * PRODUCT VARIANTS
   * ============================================================================ */

  async createVariant(
    principal: AuthenticatedPrincipal,
    productId: string,
    body: {
      name: string;
      sku: string;
      barcode?: string;
      attributes: Record<string, string>;
      sellingPriceMinor: bigint;
      comparisonPriceMinor?: bigint | null;
      unitType: InventoryUnitType;
      isAvailable: boolean;
      isActive: boolean;
      trackInventory: boolean;
    },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_WRITE',
      requireApprovedSeller: true,
    });
    this.validatePricing(body.sellingPriceMinor, body.comparisonPriceMinor);

    return this.txManager.runInTransaction(async (tx) => {
      const product = await this.repo.findProductByIdForSeller(access.sellerId, productId, tx);
      if (!product) {
        throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
      }

      const variant = await this.repo.createVariant(
        {
          productId: product.id,
          sellerId: access.sellerId,
          name: body.name,
          sku: body.sku,
          barcode: body.barcode ?? null,
          attributes: body.attributes,
          sellingPriceMinor: body.sellingPriceMinor,
          comparisonPriceMinor: body.comparisonPriceMinor ?? null,
          unitType: body.unitType,
          isAvailable: body.isAvailable,
          isActive: body.isActive,
          trackInventory: body.trackInventory,
        },
        tx,
      );

      if (!product.hasVariants) {
        await this.repo.updateProduct(access.sellerId, product.id, { hasVariants: true }, tx);
      }

      await this.repo.recordPriceHistory(
        {
          productId: product.id,
          variantId: variant.id,
          sellerId: access.sellerId,
          previousSellingPriceMinor: null,
          newSellingPriceMinor: body.sellingPriceMinor,
          previousComparisonPriceMinor: null,
          newComparisonPriceMinor: body.comparisonPriceMinor ?? null,
          changedByUserId: principal.sub,
          reason: 'INITIAL_VARIANT_PRICE',
        },
        tx,
      );

      return { variant: serializeVariant(variant) };
    });
  }

  async listVariants(principal: AuthenticatedPrincipal, productId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_READ',
    });
    const product = await this.repo.findProductByIdForSeller(access.sellerId, productId);
    if (!product) {
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
    }
    const variants = await this.repo.listVariantsByProduct(access.sellerId, productId);
    return { variants: variants.map(serializeVariant) };
  }

  async updateVariant(
    principal: AuthenticatedPrincipal,
    productId: string,
    variantId: string,
    body: {
      name?: string;
      barcode?: string | null;
      attributes?: Record<string, string>;
      sellingPriceMinor?: bigint;
      comparisonPriceMinor?: bigint | null;
      isAvailable?: boolean;
      isActive?: boolean;
      trackInventory?: boolean;
      priceChangeReason?: string;
    },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'CATALOG_WRITE',
      requireApprovedSeller: true,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findVariantByIdForSeller(access.sellerId, variantId, tx);
      if (!existing || existing.productId !== productId) {
        throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Product variant not found.' });
      }

      const nextSell = body.sellingPriceMinor ?? existing.sellingPriceMinor;
      const nextComp =
        body.comparisonPriceMinor !== undefined
          ? body.comparisonPriceMinor
          : existing.comparisonPriceMinor;
      this.validatePricing(nextSell, nextComp);

      const updated = await this.repo.updateVariant(
        access.sellerId,
        variantId,
        {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.barcode !== undefined ? { barcode: body.barcode } : {}),
          ...(body.attributes !== undefined ? { attributes: body.attributes } : {}),
          ...(body.sellingPriceMinor !== undefined
            ? { sellingPriceMinor: body.sellingPriceMinor }
            : {}),
          ...(body.comparisonPriceMinor !== undefined
            ? { comparisonPriceMinor: body.comparisonPriceMinor }
            : {}),
          ...(body.isAvailable !== undefined ? { isAvailable: body.isAvailable } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          ...(body.trackInventory !== undefined ? { trackInventory: body.trackInventory } : {}),
        },
        tx,
      );

      if (
        body.sellingPriceMinor !== undefined &&
        (body.sellingPriceMinor !== existing.sellingPriceMinor ||
          nextComp !== existing.comparisonPriceMinor)
      ) {
        await this.repo.recordPriceHistory(
          {
            productId,
            variantId: existing.id,
            sellerId: access.sellerId,
            previousSellingPriceMinor: existing.sellingPriceMinor,
            newSellingPriceMinor: nextSell,
            previousComparisonPriceMinor: existing.comparisonPriceMinor,
            newComparisonPriceMinor: nextComp,
            changedByUserId: principal.sub,
            reason: body.priceChangeReason ?? 'SELLER_VARIANT_PRICE_UPDATE',
          },
          tx,
        );
      }

      return { variant: serializeVariant(updated) };
    });
  }

  /* ============================================================================
   * OPERATIONS ADMIN PRODUCT REVIEW
   * ============================================================================ */

  async adminListProducts(query: Record<string, unknown>) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'name', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' &&
      Object.values(ProductStatus).includes(query.status as ProductStatus)
        ? (query.status as ProductStatus)
        : undefined;
    const sellerId =
      typeof query.sellerId === 'string' && query.sellerId.trim() ? query.sellerId.trim() : undefined;
    const categoryId =
      typeof query.categoryId === 'string' && query.categoryId.trim()
        ? query.categoryId.trim()
        : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;

    const result = await this.repo.listProductsAdminPaginated(
      { sellerId, status, categoryId, search },
      pagination,
    );
    return {
      products: result.items.map(serializeProduct),
      pagination: result.pagination,
    };
  }

  async adminReviewProduct(params: {
    productId: string;
    decision: 'APPROVE' | 'REJECT';
    adminPrincipal: AuthenticatedPrincipal;
    reason?: string;
    activateImmediately?: boolean;
  }) {
    if (params.decision === 'REJECT' && !params.reason) {
      throw new BadRequestException({
        code: 'REJECTION_REASON_REQUIRED',
        message: 'A written rejection reason is required when rejecting a product.',
      });
    }

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findProductByIdAdmin(params.productId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
      }

      const targetStatus =
        params.decision === 'REJECT'
          ? ProductStatus.REJECTED
          : params.activateImmediately === false
            ? ProductStatus.APPROVED
            : ProductStatus.ACTIVE;

      this.assertValidTransition(existing.status, targetStatus);

      const updated = await this.repo.updateProduct(
        existing.sellerId,
        existing.id,
        {
          status: targetStatus,
          rejectionReason: params.decision === 'REJECT' ? (params.reason ?? null) : null,
          ...(params.decision === 'APPROVE' ? { approvedAt: new Date() } : {}),
        },
        tx,
      );

      if (params.decision === 'APPROVE') {
        await this.repo.markProductImagesApprovedPublic(existing.id, tx);
      }

      await this.repo.createProductReview(
        {
          productId: existing.id,
          fromStatus: existing.status,
          toStatus: targetStatus,
          decision: params.decision,
          reason: params.reason ?? null,
          reviewedByAdminId: params.adminPrincipal.sub,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: params.adminPrincipal.sub,
          actorRole: params.adminPrincipal.roles.join(','),
          action: `ADMIN_PRODUCT_${params.decision}`,
          resourceType: 'Product',
          resourceId: existing.id,
          beforeJson: { status: existing.status },
          afterJson: { status: updated.status, reason: params.reason ?? null },
        },
        tx,
      );

      return { product: serializeProduct(updated) };
    });
  }
}

@ApiTags('Seller Product Catalogue & Variants')
@ApiBearerAuth()
@Controller('seller/products')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerCatalogueController {
  constructor(@Inject(CatalogueService) private readonly service: CatalogueService) {}

  @Post()
  @RequirePermissions(PermissionCode.SELLER_CATALOG_WRITE)
  create(
    @Body(new ZodValidationPipe(productCreateSchema))
    body: Parameters<CatalogueService['createProduct']>[1],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.createProduct(req.principal!, body);
  }

  @Get()
  @RequirePermissions(PermissionCode.SELLER_CATALOG_READ)
  list(@Query() query: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    return this.service.listSellerProducts(req.principal!, query);
  }

  @Get(':productId')
  @RequirePermissions(PermissionCode.SELLER_CATALOG_READ)
  getOne(@Param('productId') productId: string, @Req() req: AuthenticatedRequest) {
    return this.service.getSellerProduct(req.principal!, productId);
  }

  @Patch(':productId')
  @RequirePermissions(PermissionCode.SELLER_CATALOG_WRITE)
  update(
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(productUpdateSchema))
    body: Parameters<CatalogueService['updateProduct']>[2],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.updateProduct(req.principal!, productId, body);
  }

  @Post(':productId/submit')
  @RequirePermissions(PermissionCode.SELLER_CATALOG_WRITE)
  @HttpCode(HttpStatus.OK)
  submit(@Param('productId') productId: string, @Req() req: AuthenticatedRequest) {
    return this.service.submitProductForReview(req.principal!, productId);
  }

  @Post(':productId/archive')
  @RequirePermissions(PermissionCode.SELLER_CATALOG_WRITE)
  @HttpCode(HttpStatus.OK)
  archive(@Param('productId') productId: string, @Req() req: AuthenticatedRequest) {
    return this.service.archiveProduct(req.principal!, productId);
  }

  @Post(':productId/images')
  @RequirePermissions(PermissionCode.SELLER_CATALOG_WRITE)
  attachImage(
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(productImageAttachSchema))
    body: Parameters<CatalogueService['attachProductImage']>[2],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.attachProductImage(req.principal!, productId, body);
  }

  @Post(':productId/variants')
  @RequirePermissions(PermissionCode.SELLER_CATALOG_WRITE)
  createVariant(
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(productVariantCreateSchema))
    body: Parameters<CatalogueService['createVariant']>[2],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.createVariant(req.principal!, productId, body);
  }

  @Get(':productId/variants')
  @RequirePermissions(PermissionCode.SELLER_CATALOG_READ)
  listVariants(@Param('productId') productId: string, @Req() req: AuthenticatedRequest) {
    return this.service.listVariants(req.principal!, productId);
  }

  @Patch(':productId/variants/:variantId')
  @RequirePermissions(PermissionCode.SELLER_CATALOG_WRITE)
  updateVariant(
    @Param('productId') productId: string,
    @Param('variantId') variantId: string,
    @Body(new ZodValidationPipe(productVariantUpdateSchema))
    body: Parameters<CatalogueService['updateVariant']>[3],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.updateVariant(req.principal!, productId, variantId, body);
  }
}

@ApiTags('Admin Product Review')
@ApiBearerAuth()
@Controller('admin/products')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminCatalogueController {
  constructor(@Inject(CatalogueService) private readonly service: CatalogueService) {}

  @Get()
  @RequirePermissions(PermissionCode.OPS_PRODUCTS_REVIEW)
  list(@Query() query: Record<string, unknown>) {
    return this.service.adminListProducts(query);
  }

  @Post(':productId/approve')
  @RequirePermissions(PermissionCode.OPS_PRODUCTS_REVIEW)
  @HttpCode(HttpStatus.OK)
  approve(
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(adminProductDecisionSchema))
    body: { reason?: string; activateImmediately?: boolean },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adminReviewProduct({
      productId,
      decision: 'APPROVE',
      adminPrincipal: req.principal!,
      reason: body.reason,
      activateImmediately: body.activateImmediately,
    });
  }

  @Post(':productId/reject')
  @RequirePermissions(PermissionCode.OPS_PRODUCTS_REVIEW)
  @HttpCode(HttpStatus.OK)
  reject(
    @Param('productId') productId: string,
    @Body(new ZodValidationPipe(adminProductDecisionSchema))
    body: { reason?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adminReviewProduct({
      productId,
      decision: 'REJECT',
      adminPrincipal: req.principal!,
      reason: body.reason,
    });
  }
}

@Module({
  imports: [SellerOnboardingModule, AuditModule],
  controllers: [SellerCatalogueController, AdminCatalogueController],
  providers: [CatalogueService],
  exports: [CatalogueService],
})
export class CatalogueModule {}
