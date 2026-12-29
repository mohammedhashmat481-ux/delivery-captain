import { describe, expect, it, vi } from 'vitest';
import {
  BusinessCategory,
  FulfilmentMode,
  InventoryUnitType,
  ProductStatus,
  SellerBusinessType,
  SellerOnboardingStatus,
} from '@dc/shared-types';
import { loadAppConfig } from '../config/env';
import { MockMinioStorageAdapter } from '../modules/storage/storage.module';
import {
  computeStockState,
  formatMilliUnitsToDecimal,
  parseDecimalToMilliUnits,
} from '../modules/inventory/inventory.module';
import { PrismaService } from './prisma/prisma.service';
import {
  PrismaBranchRepository,
  PrismaSellerOnboardingRepository,
  PrismaSellerStaffRepository,
} from './repositories/prisma/prisma-seller-branch-staff.repositories';
import {
  PrismaCatalogueRepository,
  PrismaCategoryRepository,
  PrismaInventoryRepository,
} from './repositories/prisma/prisma-catalogue-inventory.repositories';

function createMockPrisma(mockClient: Record<string, unknown>): PrismaService {
  return {
    client: mockClient,
    resolveClient: (tx?: unknown) => tx ?? mockClient,
    runInTransaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(mockClient),
  } as unknown as PrismaService;
}

describe('Phase 3 Storage Security, Exact Fractional Inventory Math & Mock-Prisma Repositories', () => {
  it('enforces MockMinioStorageAdapter bucket isolation, size/MIME limits, and path traversal blocks', () => {
    const storage = new MockMinioStorageAdapter(loadAppConfig({}));

    const docUpload = storage.prepareUpload({
      purpose: 'SELLER_DOCUMENT',
      ownerId: '../evil/seller_a',
      mimeType: 'application/pdf',
      fileSizeBytes: 1024,
    });
    expect(docUpload.bucket).toBe('dc-private-kyc');
    expect(docUpload.isPublicBucket).toBe(false);
    expect(docUpload.objectKey).not.toContain('..');
    expect(docUpload.isMock).toBe(true);

    // Public URL strictly refused for private documents and unapproved product images
    expect(() =>
      storage.getPublicMediaUrl({
        bucket: 'dc-private-kyc',
        objectKey: docUpload.objectKey,
        isApprovedPublic: true,
      }),
    ).toThrow();
    expect(() =>
      storage.getPublicMediaUrl({
        bucket: 'dc-public-media',
        objectKey: 'product_image/seller_a/1.jpg',
        isApprovedPublic: false,
      }),
    ).toThrow();

    // Approved product image returns clean public URL
    const imgUrl = storage.getPublicMediaUrl({
      bucket: 'dc-public-media',
      objectKey: 'product_image/seller_a/1.jpg',
      isApprovedPublic: true,
    });
    expect(imgUrl).toContain('/dc-public-media/product_image/seller_a/1.jpg');

    // Rejects PDF as product image and oversized files > 5MB
    expect(() =>
      storage.prepareUpload({
        purpose: 'PRODUCT_IMAGE',
        ownerId: 'seller_a',
        mimeType: 'application/pdf',
        fileSizeBytes: 500,
      }),
    ).toThrow();
    expect(() =>
      storage.prepareUpload({
        purpose: 'SELLER_DOCUMENT',
        ownerId: 'seller_a',
        mimeType: 'application/pdf',
        fileSizeBytes: 10 * 1024 * 1024,
      }),
    ).toThrow();
  });

  it('computes fractional inventory quantities using exact BigInt milli-units without float drift', () => {
    const start = parseDecimalToMilliUnits('1.5');
    const deduct = parseDecimalToMilliUnits('-0.75');
    const remain = start + deduct;
    expect(remain).toBe(750n);
    expect(formatMilliUnitsToDecimal(remain)).toBe('0.75');
    expect(formatMilliUnitsToDecimal(parseDecimalToMilliUnits('0.1') + parseDecimalToMilliUnits('0.2'))).toBe('0.3');

    expect(computeStockState('0', '5')).toBe('OUT_OF_STOCK');
    expect(computeStockState('2.5', '5')).toBe('LOW_STOCK');
    expect(computeStockState('10', '5')).toBe('IN_STOCK');
  });

  it('verifies PrismaSellerOnboardingRepository, PrismaBranchRepository & PrismaSellerStaffRepository tenant scoping', async () => {
    const now = new Date();
    const sellerCreate = vi.fn().mockImplementation(({ data }) =>
      Promise.resolve({
        id: 'sel-1',
        commissionBps: 1000,
        rejectionReason: null,
        additionalInfoRequiredNote: null,
        internalAdminNotes: null,
        reverificationRequired: false,
        approvedAt: null,
        suspendedAt: null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
        ...data,
      }),
    );
    const branchFindFirst = vi.fn().mockResolvedValue({
      id: 'br-1',
      sellerId: 'seller-a',
      branchCode: 'BLR-1',
      name: 'Main Store',
      contactName: null,
      contactPhoneE164: null,
      addressLine1: '101 Main Rd',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      countryCode: 'IN',
      latitude: 15.1394,
      longitude: 76.9214,
      serviceRadiusMeters: 5000,
      servicePincodes: ['583101'],
      pickupInstructions: null,
      supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
      isOpen: true,
      isActive: true,
      operatingHours: [],
      createdAt: now,
      updatedAt: now,
    });
    const staffFindFirst = vi.fn().mockResolvedValue(null);

    const mockPrisma = createMockPrisma({
      sellerTenant: { create: sellerCreate },
      sellerBranch: { findFirst: branchFindFirst },
      sellerStaffMembership: { findFirst: staffFindFirst },
    });

    const sellerRepo = new PrismaSellerOnboardingRepository(mockPrisma);
    const created = await sellerRepo.createSellerTenant({
      code: 'SEL-1',
      legalName: 'Shop One',
      displayName: 'Shop One',
      ownerName: 'Owner',
      primaryPhoneE164: '+919876543210',
      contactEmail: 'shop1@example.local',
      businessType: SellerBusinessType.KIRANA_LOCAL_STORE,
      businessCategory: BusinessCategory.GROCERY,
      preferredCategories: [BusinessCategory.GROCERY],
      businessAddressLine1: '101 Main Rd',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      countryCode: 'IN',
      businessDescription: null,
      gstinNumber: null,
      onboardingStatus: SellerOnboardingStatus.DRAFT,
      submittedAt: null,
      createdByUserId: 'u1',
    });
    expect(created.onboardingStatus).toBe(SellerOnboardingStatus.DRAFT);

    const branchRepo = new PrismaBranchRepository(mockPrisma);
    const b = await branchRepo.findBranchById('seller-a', 'br-1');
    expect(b?.branchCode).toBe('BLR-1');
    expect(branchFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'br-1', sellerId: 'seller-a' } }),
    );

    const staffRepo = new PrismaSellerStaffRepository(mockPrisma);
    expect(await staffRepo.findMembershipById('seller-a', 'st-1')).toBeNull();
    expect(staffFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'st-1', sellerId: 'seller-a' } }),
    );
  });

  it('verifies PrismaCategoryRepository, PrismaCatalogueRepository & PrismaInventoryRepository optimistic concurrency', async () => {
    const now = new Date();
    const catList = vi.fn().mockResolvedValue([
      {
        id: 'cat-1',
        parentId: null,
        slug: 'grocery',
        name: 'Grocery',
        marketplaceVertical: BusinessCategory.GROCERY,
        description: null,
        displayOrder: 1,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
        createdAt: now,
      },
    ]);
    const prodFindFirst = vi.fn().mockResolvedValue({
      id: 'prod-1',
      sellerId: 'seller-a',
      categoryId: 'cat-1',
      subcategoryId: null,
      name: 'Basmati Rice',
      slug: 'basmati-rice',
      description: null,
      brand: null,
      sku: 'RICE-1',
      barcode: null,
      taxClassificationCode: null,
      status: ProductStatus.DRAFT,
      hasVariants: false,
      baseSellingPriceMinor: 15000n,
      comparisonPriceMinor: 18000n,
      isAvailable: true,
      rejectionReason: null,
      submittedAt: null,
      approvedAt: null,
      archivedAt: null,
      variants: [],
      images: [],
      attributeValues: [],
      createdAt: now,
      updatedAt: now,
    });
    const invUpdateMany = vi.fn().mockResolvedValue({ count: 0 }); // simulates optimistic lock miss

    const mockPrisma = createMockPrisma({
      productCategory: { findMany: catList },
      product: { findFirst: prodFindFirst },
      branchInventory: { updateMany: invUpdateMany },
    });

    const catRepo = new PrismaCategoryRepository(mockPrisma);
    expect(await catRepo.listCategories({ isActive: true })).toHaveLength(1);

    const catalogueRepo = new PrismaCatalogueRepository(mockPrisma);
    const p = await catalogueRepo.findProductByIdForSeller('seller-a', 'prod-1');
    expect(p?.baseSellingPriceMinor).toBe(15000n);
    expect(prodFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'prod-1', sellerId: 'seller-a' } }),
    );

    const invRepo = new PrismaInventoryRepository(mockPrisma);
    const staleUpdate = await invRepo.updateInventoryOptimistic({
      inventoryId: 'inv-1',
      sellerId: 'seller-a',
      expectedVersion: 1,
      availableQuantity: '10',
    });
    expect(staleUpdate).toBeNull();
    expect(invUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'inv-1', sellerId: 'seller-a', version: 1 },
        data: expect.objectContaining({ version: { increment: 1 } }),
      }),
    );
    expect(InventoryUnitType.KILOGRAM).toBe('KILOGRAM');
  });
});
