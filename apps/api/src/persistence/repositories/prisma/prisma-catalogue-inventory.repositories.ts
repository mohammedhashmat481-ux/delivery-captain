import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BusinessCategory,
  InventoryMovementType,
  InventoryUnitType,
  ProductStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { PersistenceTx } from '../interfaces';
import {
  ICatalogueRepository,
  ICategoryRepository,
  IInventoryRepository,
  PersistedBranchInventory,
  PersistedInventoryMovement,
  PersistedPriceHistory,
  PersistedProduct,
  PersistedProductCategory,
  PersistedProductImage,
  PersistedProductReview,
  PersistedProductVariant,
} from '../phase3.interfaces';

function mapCategory(
  row: Prisma.ProductCategoryGetPayload<{ include: { attributes: true } }>,
): PersistedProductCategory {
  return {
    id: row.id,
    parentId: row.parentId,
    slug: row.slug,
    name: row.name,
    marketplaceVertical: row.marketplaceVertical as BusinessCategory,
    description: row.description,
    displayOrder: row.displayOrder,
    isActive: row.isActive,
    requiresProductApproval: row.requiresProductApproval,
    attributes: row.attributes.map((a) => ({
      id: a.id,
      attributeKey: a.attributeKey,
      label: a.label,
      valueType: a.valueType,
      isVariantAxis: a.isVariantAxis,
      isRequired: a.isRequired,
      allowedValues: [...a.allowedValues],
    })),
    createdAt: row.createdAt.toISOString(),
  };
}

function mapVariant(
  row: Prisma.ProductVariantGetPayload<Record<string, never>>,
): PersistedProductVariant {
  return {
    id: row.id,
    productId: row.productId,
    sellerId: row.sellerId,
    name: row.name,
    sku: row.sku,
    barcode: row.barcode,
    attributes: (row.attributesJson as Record<string, string>) ?? {},
    sellingPriceMinor: row.sellingPriceMinor,
    comparisonPriceMinor: row.comparisonPriceMinor,
    unitType: row.unitType as InventoryUnitType,
    isAvailable: row.isAvailable,
    isActive: row.isActive,
    trackInventory: row.trackInventory,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapImage(
  row: Prisma.ProductImageGetPayload<Record<string, never>>,
): PersistedProductImage {
  return {
    id: row.id,
    productId: row.productId,
    sellerId: row.sellerId,
    storageBucket: 'dc-public-media',
    objectKey: row.objectKey,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    altText: row.altText,
    displayOrder: row.displayOrder,
    isPrimary: row.isPrimary,
    isApprovedPublic: row.isApprovedPublic,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapProduct(
  row: Prisma.ProductGetPayload<{
    include: { variants: true; images: true; attributeValues: true };
  }>,
): PersistedProduct {
  const attributes: Record<string, string> = {};
  for (const av of row.attributeValues) {
    attributes[av.attributeKey] = av.valueText;
  }
  return {
    id: row.id,
    sellerId: row.sellerId,
    categoryId: row.categoryId,
    subcategoryId: row.subcategoryId,
    name: row.name,
    slug: row.slug,
    description: row.description,
    brand: row.brand,
    sku: row.sku,
    barcode: row.barcode,
    taxClassificationCode: row.taxClassificationCode,
    status: row.status as ProductStatus,
    hasVariants: row.hasVariants,
    baseSellingPriceMinor: row.baseSellingPriceMinor,
    comparisonPriceMinor: row.comparisonPriceMinor,
    isAvailable: row.isAvailable,
    rejectionReason: row.rejectionReason,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    attributes,
    variants: row.variants.map(mapVariant),
    images: row.images.sort((a, b) => a.displayOrder - b.displayOrder).map(mapImage),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapInventory(
  row: Prisma.BranchInventoryGetPayload<Record<string, never>>,
): PersistedBranchInventory {
  return {
    id: row.id,
    sellerId: row.sellerId,
    branchId: row.branchId,
    productId: row.productId,
    variantId: row.variantId,
    unitType: row.unitType as InventoryUnitType,
    availableQuantity: row.availableQuantity.toString(),
    reservedQuantity: row.reservedQuantity.toString(),
    lowStockThreshold: row.lowStockThreshold.toString(),
    allowNegativeStock: row.allowNegativeStock,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapMovement(
  row: Prisma.InventoryMovementGetPayload<Record<string, never>>,
): PersistedInventoryMovement {
  return {
    id: row.id,
    inventoryId: row.inventoryId,
    sellerId: row.sellerId,
    branchId: row.branchId,
    variantId: row.variantId,
    movementType: row.movementType as InventoryMovementType,
    quantityDelta: row.quantityDelta.toString(),
    quantityBefore: row.quantityBefore.toString(),
    quantityAfter: row.quantityAfter.toString(),
    reason: row.reason,
    idempotencyKey: row.idempotencyKey,
    actorUserId: row.actorUserId,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class PrismaCategoryRepository implements ICategoryRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findById(
    categoryId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProductCategory | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.productCategory.findUnique({
      where: { id: categoryId },
      include: { attributes: true },
    });
    return row ? mapCategory(row) : null;
  }

  async findBySlug(slug: string, tx?: PersistenceTx): Promise<PersistedProductCategory | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.productCategory.findUnique({
      where: { slug },
      include: { attributes: true },
    });
    return row ? mapCategory(row) : null;
  }

  async listCategories(filter?: {
    marketplaceVertical?: BusinessCategory;
    isActive?: boolean;
    parentId?: string | null;
  }): Promise<PersistedProductCategory[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.productCategory.findMany({
      where: {
        ...(filter?.marketplaceVertical ? { marketplaceVertical: filter.marketplaceVertical } : {}),
        ...(filter?.isActive !== undefined ? { isActive: filter.isActive } : {}),
        ...(filter?.parentId !== undefined ? { parentId: filter.parentId } : {}),
      },
      include: { attributes: true },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(mapCategory);
  }

  async createCategory(
    input: Parameters<ICategoryRepository['createCategory']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedProductCategory> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.productCategory.create({
      data: {
        parentId: input.parentId,
        slug: input.slug,
        name: input.name,
        marketplaceVertical: input.marketplaceVertical,
        description: input.description,
        displayOrder: input.displayOrder,
        isActive: input.isActive,
        requiresProductApproval: input.requiresProductApproval,
        attributes: {
          create: input.attributes.map((a) => ({
            attributeKey: a.attributeKey,
            label: a.label,
            valueType: a.valueType,
            isVariantAxis: a.isVariantAxis,
            isRequired: a.isRequired,
            allowedValues: a.allowedValues,
          })),
        },
      },
      include: { attributes: true },
    });
    return mapCategory(row);
  }

  async updateCategory(
    categoryId: string,
    patch: Parameters<ICategoryRepository['updateCategory']>[1],
    tx?: PersistenceTx,
  ): Promise<PersistedProductCategory> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.productCategory.update({
      where: { id: categoryId },
      data: patch,
      include: { attributes: true },
    });
    return mapCategory(row);
  }
}

@Injectable()
export class PrismaCatalogueRepository implements ICatalogueRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async createProduct(
    input: Parameters<ICatalogueRepository['createProduct']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedProduct> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.product.create({
      data: {
        sellerId: input.sellerId,
        categoryId: input.categoryId,
        subcategoryId: input.subcategoryId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        brand: input.brand,
        sku: input.sku,
        barcode: input.barcode,
        taxClassificationCode: input.taxClassificationCode,
        hasVariants: input.hasVariants,
        baseSellingPriceMinor: input.baseSellingPriceMinor,
        comparisonPriceMinor: input.comparisonPriceMinor,
        isAvailable: input.isAvailable,
        attributeValues: {
          create: Object.entries(input.attributes).map(([attributeKey, valueText]) => ({
            attributeKey,
            valueText,
          })),
        },
        ...(input.defaultVariant
          ? {
              variants: {
                create: {
                  sellerId: input.sellerId,
                  name: input.defaultVariant.name,
                  sku: input.defaultVariant.sku,
                  sellingPriceMinor: input.defaultVariant.sellingPriceMinor,
                  comparisonPriceMinor: input.defaultVariant.comparisonPriceMinor,
                  unitType: input.defaultVariant.unitType,
                  isAvailable: input.isAvailable,
                  isActive: true,
                  trackInventory: true,
                },
              },
            }
          : {}),
      },
      include: { variants: true, images: true, attributeValues: true },
    });
    return mapProduct(row);
  }

  async findProductByIdForSeller(
    sellerId: string,
    productId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProduct | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.product.findFirst({
      where: { id: productId, sellerId },
      include: { variants: true, images: true, attributeValues: true },
    });
    return row ? mapProduct(row) : null;
  }

  async findProductByIdAdmin(
    productId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProduct | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.product.findUnique({
      where: { id: productId },
      include: { variants: true, images: true, attributeValues: true },
    });
    return row ? mapProduct(row) : null;
  }

  async findProductBySku(
    sellerId: string,
    sku: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProduct | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.product.findUnique({
      where: { sellerId_sku: { sellerId, sku } },
      include: { variants: true, images: true, attributeValues: true },
    });
    return row ? mapProduct(row) : null;
  }

  async listProductsForSellerPaginated(
    sellerId: string,
    filter: { status?: ProductStatus; categoryId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'name' | 'baseSellingPriceMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedProduct>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.ProductWhereInput = {
      sellerId,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
      ...(filter.search
        ? {
            OR: [
              { name: { contains: filter.search, mode: 'insensitive' } },
              { sku: { contains: filter.search, mode: 'insensitive' } },
              { brand: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      db.product.findMany({
        where,
        include: { variants: true, images: true, attributeValues: true },
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.product.count({ where }),
    ]);

    return buildPaginatedResult(rows.map(mapProduct), total, pagination);
  }

  async listProductsAdminPaginated(
    filter: { sellerId?: string; status?: ProductStatus; categoryId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'name' | 'status'>,
  ): Promise<PaginatedResult<PersistedProduct>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.ProductWhereInput = {
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
      ...(filter.search
        ? {
            OR: [
              { name: { contains: filter.search, mode: 'insensitive' } },
              { sku: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      db.product.findMany({
        where,
        include: { variants: true, images: true, attributeValues: true },
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.product.count({ where }),
    ]);

    return buildPaginatedResult(rows.map(mapProduct), total, pagination);
  }

  async updateProduct(
    sellerId: string,
    productId: string,
    patch: Parameters<ICatalogueRepository['updateProduct']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedProduct> {
    const db = this.prisma.resolveClient(tx);
    const { attributes, ...scalarPatch } = patch;
    const existing = await db.product.findFirst({ where: { id: productId, sellerId } });
    if (!existing) throw new Error('PRODUCT_NOT_FOUND');

    if (attributes) {
      await db.productAttributeValue.deleteMany({ where: { productId } });
      const pairs = Object.entries(attributes);
      if (pairs.length > 0) {
        await db.productAttributeValue.createMany({
          data: pairs.map(([attributeKey, valueText]) => ({ productId, attributeKey, valueText })),
        });
      }
    }

    const row = await db.product.update({
      where: { id: productId },
      data: scalarPatch,
      include: { variants: true, images: true, attributeValues: true },
    });
    return mapProduct(row);
  }

  async createVariant(
    input: Parameters<ICatalogueRepository['createVariant']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedProductVariant> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.productVariant.create({
      data: {
        productId: input.productId,
        sellerId: input.sellerId,
        name: input.name,
        sku: input.sku,
        barcode: input.barcode,
        attributesJson: input.attributes as Prisma.InputJsonValue,
        sellingPriceMinor: input.sellingPriceMinor,
        comparisonPriceMinor: input.comparisonPriceMinor,
        unitType: input.unitType,
        isAvailable: input.isAvailable,
        isActive: input.isActive,
        trackInventory: input.trackInventory,
      },
    });
    return mapVariant(row);
  }

  async findVariantByIdForSeller(
    sellerId: string,
    variantId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProductVariant | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.productVariant.findFirst({ where: { id: variantId, sellerId } });
    return row ? mapVariant(row) : null;
  }

  async listVariantsByProduct(
    sellerId: string,
    productId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProductVariant[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.productVariant.findMany({
      where: { productId, sellerId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapVariant);
  }

  async updateVariant(
    sellerId: string,
    variantId: string,
    patch: Parameters<ICatalogueRepository['updateVariant']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedProductVariant> {
    const db = this.prisma.resolveClient(tx);
    const existing = await db.productVariant.findFirst({ where: { id: variantId, sellerId } });
    if (!existing) throw new Error('VARIANT_NOT_FOUND');

    const { attributes, ...rest } = patch;
    const row = await db.productVariant.update({
      where: { id: variantId },
      data: {
        ...rest,
        ...(attributes !== undefined ? { attributesJson: attributes as Prisma.InputJsonValue } : {}),
      },
    });
    return mapVariant(row);
  }

  async addProductImage(
    input: Parameters<ICatalogueRepository['addProductImage']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedProductImage> {
    const db = this.prisma.resolveClient(tx);
    if (input.isPrimary) {
      await db.productImage.updateMany({
        where: { productId: input.productId, sellerId: input.sellerId },
        data: { isPrimary: false },
      });
    }
    const row = await db.productImage.create({ data: input });
    return mapImage(row);
  }

  async markProductImagesApprovedPublic(productId: string, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.productImage.updateMany({
      where: { productId },
      data: { isApprovedPublic: true },
    });
  }

  async recordPriceHistory(
    input: Omit<PersistedPriceHistory, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedPriceHistory> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.productPriceHistory.create({ data: input });
    return {
      ...row,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listPriceHistory(
    sellerId: string,
    productId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPriceHistory[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.productPriceHistory.findMany({
      where: { sellerId, productId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async createProductReview(
    input: Omit<PersistedProductReview, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedProductReview> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.productReview.create({ data: input });
    return {
      id: row.id,
      productId: row.productId,
      fromStatus: row.fromStatus as ProductStatus,
      toStatus: row.toStatus as ProductStatus,
      decision: row.decision,
      reason: row.reason,
      reviewedByAdminId: row.reviewedByAdminId,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

@Injectable()
export class PrismaInventoryRepository implements IInventoryRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByBranchAndVariant(
    sellerId: string,
    branchId: string,
    variantId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedBranchInventory | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.branchInventory.findFirst({ where: { sellerId, branchId, variantId } });
    return row ? mapInventory(row) : null;
  }

  async listBySeller(
    sellerId: string,
    filter?: { branchId?: string; variantId?: string; allowedBranchIds?: string[] },
    tx?: PersistenceTx,
  ): Promise<PersistedBranchInventory[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.branchInventory.findMany({
      where: {
        sellerId,
        ...(filter?.branchId ? { branchId: filter.branchId } : {}),
        ...(filter?.variantId ? { variantId: filter.variantId } : {}),
        ...(filter?.allowedBranchIds ? { branchId: { in: filter.allowedBranchIds } } : {}),
      },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(mapInventory);
  }

  async createInventory(
    input: Parameters<IInventoryRepository['createInventory']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedBranchInventory> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.branchInventory.create({
      data: {
        sellerId: input.sellerId,
        branchId: input.branchId,
        productId: input.productId,
        variantId: input.variantId,
        unitType: input.unitType,
        availableQuantity: new Prisma.Decimal(input.availableQuantity),
        reservedQuantity: new Prisma.Decimal(input.reservedQuantity),
        lowStockThreshold: new Prisma.Decimal(input.lowStockThreshold),
        allowNegativeStock: input.allowNegativeStock,
      },
    });
    return mapInventory(row);
  }

  /**
   * Optimistic concurrency update: increments `version` ONLY when `version === expectedVersion`.
   * Returns null if a concurrent adjustment modified the row first.
   */
  async updateInventoryOptimistic(
    input: Parameters<IInventoryRepository['updateInventoryOptimistic']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedBranchInventory | null> {
    const db = this.prisma.resolveClient(tx);
    const updated = await db.branchInventory.updateMany({
      where: {
        id: input.inventoryId,
        sellerId: input.sellerId,
        version: input.expectedVersion,
      },
      data: {
        availableQuantity: new Prisma.Decimal(input.availableQuantity),
        ...(input.reservedQuantity !== undefined
          ? { reservedQuantity: new Prisma.Decimal(input.reservedQuantity) }
          : {}),
        ...(input.lowStockThreshold !== undefined
          ? { lowStockThreshold: new Prisma.Decimal(input.lowStockThreshold) }
          : {}),
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) return null;
    const row = await db.branchInventory.findUniqueOrThrow({ where: { id: input.inventoryId } });
    return mapInventory(row);
  }

  async findMovementByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryMovement | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.inventoryMovement.findUnique({ where: { idempotencyKey } });
    return row ? mapMovement(row) : null;
  }

  async createMovement(
    input: Omit<PersistedInventoryMovement, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryMovement> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.inventoryMovement.create({
      data: {
        inventoryId: input.inventoryId,
        sellerId: input.sellerId,
        branchId: input.branchId,
        variantId: input.variantId,
        movementType: input.movementType,
        quantityDelta: new Prisma.Decimal(input.quantityDelta),
        quantityBefore: new Prisma.Decimal(input.quantityBefore),
        quantityAfter: new Prisma.Decimal(input.quantityAfter),
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        actorUserId: input.actorUserId,
      },
    });
    return mapMovement(row);
  }

  async listMovementsPaginated(
    sellerId: string,
    filter: { branchId?: string; variantId?: string; allowedBranchIds?: string[] },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedInventoryMovement>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.InventoryMovementWhereInput = {
      sellerId,
      ...(filter.branchId ? { branchId: filter.branchId } : {}),
      ...(filter.variantId ? { variantId: filter.variantId } : {}),
      ...(filter.allowedBranchIds ? { branchId: { in: filter.allowedBranchIds } } : {}),
    };

    const [rows, total] = await Promise.all([
      db.inventoryMovement.findMany({
        where,
        orderBy: { createdAt: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.inventoryMovement.count({ where }),
    ]);

    return buildPaginatedResult(rows.map(mapMovement), total, pagination);
  }
}
