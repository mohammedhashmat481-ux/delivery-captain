/**
 * CONTROLLED TEST-ONLY PHASE 3 IN-MEMORY REPOSITORY ADAPTERS
 *
 * STRICT SEPARATION RULE:
 * - NEVER imported by production AppModule or PrismaModule.
 * - Used strictly by isolated unit tests and explicit NestJS Test `.overrideProvider(...)` suites.
 */
import crypto from 'crypto';
import {
  BusinessCategory,
  ProductStatus,
  SellerBusinessType,
  SellerDocumentStatus,
  SellerOnboardingStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../common/pagination';
import {
  IBranchRepository,
  ICatalogueRepository,
  ICategoryRepository,
  IInventoryRepository,
  ISellerOnboardingRepository,
  ISellerStaffRepository,
  PersistedBranchInventory,
  PersistedInventoryMovement,
  PersistedPriceHistory,
  PersistedProduct,
  PersistedProductCategory,
  PersistedProductImage,
  PersistedProductReview,
  PersistedProductVariant,
  PersistedSellerBranch,
  PersistedSellerDocument,
  PersistedSellerOnboardingReview,
  PersistedSellerStaffMembership,
  PersistedSellerTenant,
} from '../repositories/phase3.interfaces';

export class InMemorySellerOnboardingRepository implements ISellerOnboardingRepository {
  private readonly sellers = new Map<string, PersistedSellerTenant>();
  private readonly documents = new Map<string, PersistedSellerDocument>();
  private readonly reviews: PersistedSellerOnboardingReview[] = [];

  constructor() {
    const now = new Date().toISOString();
    // Seed synthetic Seller A (Approved) and Seller B (Approved) for isolated tenant tests
    const seedA: PersistedSellerTenant = {
      id: 'seller-a',
      code: 'DEV-REST-A',
      legalName: 'Synthetic Restaurant A Pvt Ltd',
      displayName: 'Synthetic Restaurant A',
      ownerName: 'Synthetic Restaurant A Owner',
      primaryPhoneE164: '+919000000010',
      contactEmail: 'seller.a@deliverycaptain.local',
      businessType: SellerBusinessType.RESTAURANT_CLOUD_KITCHEN,
      businessCategory: BusinessCategory.FOOD,
      preferredCategories: [BusinessCategory.FOOD],
      businessAddressLine1: '101 Station Road, Ballari',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      countryCode: 'IN',
      businessDescription: 'Synthetic food seller for local testing',
      verificationStatus: 'APPROVED',
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      commissionBps: 1500,
      gstinNumber: null,
      rejectionReason: null,
      additionalInfoRequiredNote: null,
      internalAdminNotes: 'CONFIDENTIAL_INTERNAL_NOTE_SELLER_A',
      reverificationRequired: false,
      submittedAt: now,
      approvedAt: now,
      suspendedAt: null,
      createdByUserId: 'usr-seller-a',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    const seedB: PersistedSellerTenant = {
      ...seedA,
      id: 'seller-b',
      code: 'DEV-GROC-B',
      legalName: 'Synthetic Grocery B Retail',
      displayName: 'Synthetic Grocery B',
      ownerName: 'Synthetic Grocery B Owner',
      primaryPhoneE164: '+919000000011',
      contactEmail: 'seller.b@deliverycaptain.local',
      businessType: SellerBusinessType.KIRANA_LOCAL_STORE,
      businessCategory: BusinessCategory.GROCERY,
      preferredCategories: [BusinessCategory.GROCERY, BusinessCategory.VEGETABLES_FRUITS],
      internalAdminNotes: 'CONFIDENTIAL_INTERNAL_NOTE_SELLER_B',
      createdByUserId: 'usr-seller-b',
    };
    this.sellers.set(seedA.id, seedA);
    this.sellers.set(seedB.id, seedB);
  }

  async findSellerById(sellerId: string): Promise<PersistedSellerTenant | null> {
    return this.sellers.get(sellerId) ?? null;
  }

  async findSellerByContactEmail(email: string): Promise<PersistedSellerTenant | null> {
    const lowered = email.trim().toLowerCase();
    for (const s of this.sellers.values()) {
      if (s.contactEmail?.toLowerCase() === lowered) return s;
    }
    return null;
  }

  async createSellerTenant(
    input: Parameters<ISellerOnboardingRepository['createSellerTenant']>[0],
  ): Promise<PersistedSellerTenant> {
    const now = new Date().toISOString();
    const rec: PersistedSellerTenant = {
      id: input.id ?? crypto.randomUUID(),
      code: input.code,
      legalName: input.legalName,
      displayName: input.displayName,
      ownerName: input.ownerName,
      primaryPhoneE164: input.primaryPhoneE164,
      contactEmail: input.contactEmail.toLowerCase(),
      businessType: input.businessType,
      businessCategory: input.businessCategory,
      preferredCategories: [...input.preferredCategories],
      businessAddressLine1: input.businessAddressLine1,
      city: input.city,
      stateCode: input.stateCode,
      pincode: input.pincode,
      countryCode: input.countryCode,
      businessDescription: input.businessDescription,
      verificationStatus:
        input.onboardingStatus === SellerOnboardingStatus.SUBMITTED ? 'UNDER_REVIEW' : 'PENDING',
      onboardingStatus: input.onboardingStatus,
      commissionBps: 1000,
      gstinNumber: input.gstinNumber,
      rejectionReason: null,
      additionalInfoRequiredNote: null,
      internalAdminNotes: null,
      reverificationRequired: false,
      submittedAt: input.submittedAt?.toISOString() ?? null,
      approvedAt: null,
      suspendedAt: null,
      createdByUserId: input.createdByUserId,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.sellers.set(rec.id, rec);
    return rec;
  }

  async updateSellerTenant(
    sellerId: string,
    patch: Parameters<ISellerOnboardingRepository['updateSellerTenant']>[1],
  ): Promise<PersistedSellerTenant> {
    const existing = this.sellers.get(sellerId)!;
    const updated: PersistedSellerTenant = {
      ...existing,
      ...patch,
      submittedAt:
        patch.submittedAt !== undefined
          ? (patch.submittedAt?.toISOString() ?? null)
          : existing.submittedAt,
      approvedAt:
        patch.approvedAt !== undefined
          ? (patch.approvedAt?.toISOString() ?? null)
          : existing.approvedAt,
      suspendedAt:
        patch.suspendedAt !== undefined
          ? (patch.suspendedAt?.toISOString() ?? null)
          : existing.suspendedAt,
      updatedAt: new Date().toISOString(),
    };
    this.sellers.set(sellerId, updated);
    return updated;
  }

  async listSellersPaginated(
    filter: { onboardingStatus?: SellerOnboardingStatus; businessCategory?: BusinessCategory; search?: string },
    pagination: PaginationParams<'createdAt' | 'displayName' | 'onboardingStatus'>,
  ): Promise<PaginatedResult<PersistedSellerTenant>> {
    const items = Array.from(this.sellers.values()).filter((s) => {
      if (filter.onboardingStatus && s.onboardingStatus !== filter.onboardingStatus) return false;
      if (filter.businessCategory && s.businessCategory !== filter.businessCategory) return false;
      if (filter.search) {
        const q = filter.search.toLowerCase();
        if (
          !s.displayName.toLowerCase().includes(q) &&
          !s.legalName.toLowerCase().includes(q) &&
          !(s.contactEmail?.toLowerCase().includes(q) ?? false) &&
          !s.code.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
    items.sort((a, b) => {
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    return buildPaginatedResult(
      items.slice(pagination.skip, pagination.skip + pagination.limit),
      items.length,
      pagination,
    );
  }

  async createDocument(
    input: Parameters<ISellerOnboardingRepository['createDocument']>[0],
  ): Promise<PersistedSellerDocument> {
    const doc: PersistedSellerDocument = {
      id: crypto.randomUUID(),
      sellerId: input.sellerId,
      documentType: input.documentType,
      documentNumberMasked: input.documentNumberMasked,
      storageBucket: 'dc-private-kyc',
      objectKey: input.objectKey,
      mimeType: input.mimeType,
      fileSizeBytes: input.fileSizeBytes,
      isPublic: false,
      status: SellerDocumentStatus.SUBMITTED,
      reviewNote: null,
      uploadedByUserId: input.uploadedByUserId,
      reviewedByAdminId: null,
      reviewedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.documents.set(doc.id, doc);
    return doc;
  }

  async listDocumentsBySeller(sellerId: string): Promise<PersistedSellerDocument[]> {
    return Array.from(this.documents.values()).filter((d) => d.sellerId === sellerId);
  }

  async findDocumentById(sellerId: string, documentId: string): Promise<PersistedSellerDocument | null> {
    const doc = this.documents.get(documentId);
    return doc && doc.sellerId === sellerId ? doc : null;
  }

  async createReviewRecord(
    input: Parameters<ISellerOnboardingRepository['createReviewRecord']>[0],
  ): Promise<PersistedSellerOnboardingReview> {
    const rec: PersistedSellerOnboardingReview = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.reviews.unshift(rec);
    return rec;
  }

  async listReviewsBySeller(sellerId: string): Promise<PersistedSellerOnboardingReview[]> {
    return this.reviews.filter((r) => r.sellerId === sellerId);
  }
}

export class InMemoryBranchRepository implements IBranchRepository {
  private readonly branches = new Map<string, PersistedSellerBranch>();

  async createBranch(
    input: Parameters<IBranchRepository['createBranch']>[0],
  ): Promise<PersistedSellerBranch> {
    const now = new Date().toISOString();
    const rec: PersistedSellerBranch = {
      ...input,
      id: crypto.randomUUID(),
      isOpen: true,
      isActive: true,
      servicePincodes: [...input.servicePincodes],
      supportedFulfilmentModes: [...input.supportedFulfilmentModes],
      operatingHours: [...input.operatingHours],
      createdAt: now,
      updatedAt: now,
    };
    this.branches.set(rec.id, rec);
    return rec;
  }

  async findBranchById(sellerId: string, branchId: string): Promise<PersistedSellerBranch | null> {
    const b = this.branches.get(branchId);
    return b && b.sellerId === sellerId ? b : null;
  }

  async findBranchByCode(sellerId: string, branchCode: string): Promise<PersistedSellerBranch | null> {
    for (const b of this.branches.values()) {
      if (b.sellerId === sellerId && b.branchCode === branchCode) return b;
    }
    return null;
  }

  async listBranchesBySeller(
    sellerId: string,
    filter?: { isActive?: boolean; allowedBranchIds?: string[] },
  ): Promise<PersistedSellerBranch[]> {
    return Array.from(this.branches.values()).filter((b) => {
      if (b.sellerId !== sellerId) return false;
      if (filter?.isActive !== undefined && b.isActive !== filter.isActive) return false;
      if (filter?.allowedBranchIds && !filter.allowedBranchIds.includes(b.id)) return false;
      return true;
    });
  }

  async updateBranch(
    sellerId: string,
    branchId: string,
    patch: Parameters<IBranchRepository['updateBranch']>[2],
  ): Promise<PersistedSellerBranch> {
    const existing = this.branches.get(branchId);
    if (!existing || existing.sellerId !== sellerId) throw new Error('BRANCH_NOT_FOUND');
    const updated: PersistedSellerBranch = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.branches.set(branchId, updated);
    return updated;
  }
}

export class InMemorySellerStaffRepository implements ISellerStaffRepository {
  private readonly members = new Map<string, PersistedSellerStaffMembership>();

  async findMembershipByUser(
    sellerId: string,
    userId: string,
  ): Promise<PersistedSellerStaffMembership | null> {
    for (const m of this.members.values()) {
      if (m.sellerId === sellerId && m.userId === userId) return m;
    }
    return null;
  }

  async findMembershipById(
    sellerId: string,
    staffId: string,
  ): Promise<PersistedSellerStaffMembership | null> {
    const m = this.members.get(staffId);
    return m && m.sellerId === sellerId ? m : null;
  }

  async listBySeller(sellerId: string): Promise<PersistedSellerStaffMembership[]> {
    return Array.from(this.members.values()).filter((m) => m.sellerId === sellerId);
  }

  async createMembership(
    input: Parameters<ISellerStaffRepository['createMembership']>[0],
  ): Promise<PersistedSellerStaffMembership> {
    const rec: PersistedSellerStaffMembership = {
      id: crypto.randomUUID(),
      sellerId: input.sellerId,
      userId: input.userId,
      email: input.email,
      phoneE164: input.phoneE164,
      fullName: input.fullName,
      staffRole: input.staffRole,
      allBranchesAccess: input.allBranchesAccess,
      branchIds: [...input.branchIds],
      isActive: true,
      deactivatedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.members.set(rec.id, rec);
    return rec;
  }

  async updateMembership(
    sellerId: string,
    staffId: string,
    patch: Parameters<ISellerStaffRepository['updateMembership']>[2],
  ): Promise<PersistedSellerStaffMembership> {
    const existing = this.members.get(staffId);
    if (!existing || existing.sellerId !== sellerId) throw new Error('STAFF_NOT_FOUND');
    const updated: PersistedSellerStaffMembership = {
      ...existing,
      ...(patch.staffRole !== undefined ? { staffRole: patch.staffRole } : {}),
      ...(patch.allBranchesAccess !== undefined ? { allBranchesAccess: patch.allBranchesAccess } : {}),
      ...(patch.branchIds !== undefined ? { branchIds: [...patch.branchIds] } : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
      ...(patch.deactivatedAt !== undefined
        ? { deactivatedAt: patch.deactivatedAt?.toISOString() ?? null }
        : {}),
    };
    this.members.set(staffId, updated);
    return updated;
  }
}

export class InMemoryCategoryRepository implements ICategoryRepository {
  private readonly categories = new Map<string, PersistedProductCategory>();

  constructor() {
    const now = new Date().toISOString();
    const seeds: Array<{ id: string; slug: string; name: string; vertical: BusinessCategory; order: number }> = [
      { id: 'cat-food', slug: 'restaurants-food', name: 'Restaurants & Food', vertical: BusinessCategory.FOOD, order: 1 },
      { id: 'cat-grocery', slug: 'grocery', name: 'Grocery', vertical: BusinessCategory.GROCERY, order: 2 },
      { id: 'cat-veg', slug: 'vegetables-fruits', name: 'Vegetables & Fruits', vertical: BusinessCategory.VEGETABLES_FRUITS, order: 3 },
      { id: 'cat-milk', slug: 'milk-daily-essentials', name: 'Milk & Daily Essentials', vertical: BusinessCategory.MILK_ESSENTIALS, order: 4 },
      { id: 'cat-fashion', slug: 'clothing-fashion', name: 'Clothing & Fashion', vertical: BusinessCategory.FASHION, order: 5 },
      { id: 'cat-electronics', slug: 'electronics', name: 'Electronics', vertical: BusinessCategory.ELECTRONICS, order: 6 },
      { id: 'cat-retail', slug: 'general-retail', name: 'General Retail', vertical: BusinessCategory.GENERAL_RETAIL, order: 7 },
    ];
    for (const s of seeds) {
      this.categories.set(s.id, {
        id: s.id,
        parentId: null,
        slug: s.slug,
        name: s.name,
        marketplaceVertical: s.vertical,
        description: `${s.name} marketplace category`,
        displayOrder: s.order,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
        createdAt: now,
      });
    }
  }

  async findById(categoryId: string): Promise<PersistedProductCategory | null> {
    return this.categories.get(categoryId) ?? null;
  }

  async findBySlug(slug: string): Promise<PersistedProductCategory | null> {
    for (const c of this.categories.values()) {
      if (c.slug === slug) return c;
    }
    return null;
  }

  async listCategories(filter?: {
    marketplaceVertical?: BusinessCategory;
    isActive?: boolean;
    parentId?: string | null;
  }): Promise<PersistedProductCategory[]> {
    return Array.from(this.categories.values())
      .filter((c) => {
        if (filter?.marketplaceVertical && c.marketplaceVertical !== filter.marketplaceVertical) return false;
        if (filter?.isActive !== undefined && c.isActive !== filter.isActive) return false;
        if (filter?.parentId !== undefined && c.parentId !== filter.parentId) return false;
        return true;
      })
      .sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
  }

  async createCategory(
    input: Parameters<ICategoryRepository['createCategory']>[0],
  ): Promise<PersistedProductCategory> {
    const rec: PersistedProductCategory = {
      id: crypto.randomUUID(),
      ...input,
      attributes: input.attributes.map((a) => ({ ...a, id: crypto.randomUUID() })),
      createdAt: new Date().toISOString(),
    };
    this.categories.set(rec.id, rec);
    return rec;
  }

  async updateCategory(
    categoryId: string,
    patch: Parameters<ICategoryRepository['updateCategory']>[1],
  ): Promise<PersistedProductCategory> {
    const existing = this.categories.get(categoryId)!;
    const updated: PersistedProductCategory = { ...existing, ...patch };
    this.categories.set(categoryId, updated);
    return updated;
  }
}

export class InMemoryCatalogueRepository implements ICatalogueRepository {
  private readonly products = new Map<string, PersistedProduct>();
  private readonly variants = new Map<string, PersistedProductVariant>();
  private readonly priceHistory: PersistedPriceHistory[] = [];
  private readonly reviews: PersistedProductReview[] = [];

  async createProduct(
    input: Parameters<ICatalogueRepository['createProduct']>[0],
  ): Promise<PersistedProduct> {
    const now = new Date().toISOString();
    const productId = crypto.randomUUID();
    const variants: PersistedProductVariant[] = [];
    if (input.defaultVariant) {
      const v: PersistedProductVariant = {
        id: crypto.randomUUID(),
        productId,
        sellerId: input.sellerId,
        name: input.defaultVariant.name,
        sku: input.defaultVariant.sku,
        barcode: null,
        attributes: {},
        sellingPriceMinor: input.defaultVariant.sellingPriceMinor,
        comparisonPriceMinor: input.defaultVariant.comparisonPriceMinor,
        unitType: input.defaultVariant.unitType,
        isAvailable: input.isAvailable,
        isActive: true,
        trackInventory: true,
        createdAt: now,
      };
      this.variants.set(v.id, v);
      variants.push(v);
    }

    const product: PersistedProduct = {
      id: productId,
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
      status: ProductStatus.DRAFT,
      hasVariants: input.hasVariants,
      baseSellingPriceMinor: input.baseSellingPriceMinor,
      comparisonPriceMinor: input.comparisonPriceMinor,
      isAvailable: input.isAvailable,
      rejectionReason: null,
      submittedAt: null,
      approvedAt: null,
      archivedAt: null,
      attributes: { ...input.attributes },
      variants,
      images: [],
      createdAt: now,
      updatedAt: now,
    };
    this.products.set(product.id, product);
    return product;
  }

  async findProductByIdForSeller(
    sellerId: string,
    productId: string,
  ): Promise<PersistedProduct | null> {
    const p = this.products.get(productId);
    return p && p.sellerId === sellerId ? p : null;
  }

  async findProductByIdAdmin(productId: string): Promise<PersistedProduct | null> {
    return this.products.get(productId) ?? null;
  }

  async findProductBySku(sellerId: string, sku: string): Promise<PersistedProduct | null> {
    for (const p of this.products.values()) {
      if (p.sellerId === sellerId && p.sku === sku) return p;
    }
    return null;
  }

  async listProductsForSellerPaginated(
    sellerId: string,
    filter: { status?: ProductStatus; categoryId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'name' | 'baseSellingPriceMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedProduct>> {
    const items = Array.from(this.products.values()).filter((p) => {
      if (p.sellerId !== sellerId) return false;
      if (filter.status && p.status !== filter.status) return false;
      if (filter.categoryId && p.categoryId !== filter.categoryId) return false;
      if (filter.search) {
        const q = filter.search.toLowerCase();
        if (!p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    return buildPaginatedResult(
      items.slice(pagination.skip, pagination.skip + pagination.limit),
      items.length,
      pagination,
    );
  }

  async listProductsAdminPaginated(
    filter: { sellerId?: string; status?: ProductStatus; categoryId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'name' | 'status'>,
  ): Promise<PaginatedResult<PersistedProduct>> {
    const items = Array.from(this.products.values()).filter((p) => {
      if (filter.sellerId && p.sellerId !== filter.sellerId) return false;
      if (filter.status && p.status !== filter.status) return false;
      if (filter.categoryId && p.categoryId !== filter.categoryId) return false;
      if (filter.search) {
        const q = filter.search.toLowerCase();
        if (!p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    return buildPaginatedResult(
      items.slice(pagination.skip, pagination.skip + pagination.limit),
      items.length,
      pagination,
    );
  }

  async updateProduct(
    sellerId: string,
    productId: string,
    patch: Parameters<ICatalogueRepository['updateProduct']>[2],
  ): Promise<PersistedProduct> {
    const existing = this.products.get(productId);
    if (!existing || existing.sellerId !== sellerId) throw new Error('PRODUCT_NOT_FOUND');
    const updated: PersistedProduct = {
      ...existing,
      ...patch,
      submittedAt:
        patch.submittedAt !== undefined
          ? (patch.submittedAt?.toISOString() ?? null)
          : existing.submittedAt,
      approvedAt:
        patch.approvedAt !== undefined
          ? (patch.approvedAt?.toISOString() ?? null)
          : existing.approvedAt,
      archivedAt:
        patch.archivedAt !== undefined
          ? (patch.archivedAt?.toISOString() ?? null)
          : existing.archivedAt,
      updatedAt: new Date().toISOString(),
    };
    this.products.set(productId, updated);
    return updated;
  }

  async createVariant(
    input: Parameters<ICatalogueRepository['createVariant']>[0],
  ): Promise<PersistedProductVariant> {
    const v: PersistedProductVariant = {
      id: crypto.randomUUID(),
      ...input,
      attributes: { ...input.attributes },
      createdAt: new Date().toISOString(),
    };
    this.variants.set(v.id, v);
    const p = this.products.get(input.productId);
    if (p) p.variants.push(v);
    return v;
  }

  async findVariantByIdForSeller(
    sellerId: string,
    variantId: string,
  ): Promise<PersistedProductVariant | null> {
    const v = this.variants.get(variantId);
    return v && v.sellerId === sellerId ? v : null;
  }

  async listVariantsByProduct(sellerId: string, productId: string): Promise<PersistedProductVariant[]> {
    return Array.from(this.variants.values()).filter(
      (v) => v.sellerId === sellerId && v.productId === productId,
    );
  }

  async updateVariant(
    sellerId: string,
    variantId: string,
    patch: Parameters<ICatalogueRepository['updateVariant']>[2],
  ): Promise<PersistedProductVariant> {
    const existing = this.variants.get(variantId);
    if (!existing || existing.sellerId !== sellerId) throw new Error('VARIANT_NOT_FOUND');
    const updated: PersistedProductVariant = { ...existing, ...patch };
    this.variants.set(variantId, updated);
    const p = this.products.get(existing.productId);
    if (p) {
      const idx = p.variants.findIndex((x) => x.id === variantId);
      if (idx >= 0) p.variants[idx] = updated;
    }
    return updated;
  }

  async addProductImage(
    input: Parameters<ICatalogueRepository['addProductImage']>[0],
  ): Promise<PersistedProductImage> {
    const p = this.products.get(input.productId);
    if (p && input.isPrimary) {
      for (const img of p.images) img.isPrimary = false;
    }
    const img: PersistedProductImage = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    if (p) p.images.push(img);
    return img;
  }

  async markProductImagesApprovedPublic(productId: string): Promise<void> {
    const p = this.products.get(productId);
    if (p) {
      for (const img of p.images) img.isApprovedPublic = true;
    }
  }

  async recordPriceHistory(
    input: Omit<PersistedPriceHistory, 'id' | 'createdAt'>,
  ): Promise<PersistedPriceHistory> {
    const rec: PersistedPriceHistory = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.priceHistory.unshift(rec);
    return rec;
  }

  async listPriceHistory(sellerId: string, productId: string): Promise<PersistedPriceHistory[]> {
    return this.priceHistory.filter((h) => h.sellerId === sellerId && h.productId === productId);
  }

  async createProductReview(
    input: Omit<PersistedProductReview, 'id' | 'createdAt'>,
  ): Promise<PersistedProductReview> {
    const rec: PersistedProductReview = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.reviews.unshift(rec);
    return rec;
  }
}

export class InMemoryInventoryRepository implements IInventoryRepository {
  private readonly items = new Map<string, PersistedBranchInventory>();
  private readonly movements: PersistedInventoryMovement[] = [];
  private readonly movementByIdem = new Map<string, PersistedInventoryMovement>();

  async findByBranchAndVariant(
    sellerId: string,
    branchId: string,
    variantId: string,
  ): Promise<PersistedBranchInventory | null> {
    for (const inv of this.items.values()) {
      if (inv.sellerId === sellerId && inv.branchId === branchId && inv.variantId === variantId) {
        return inv;
      }
    }
    return null;
  }

  async listBySeller(
    sellerId: string,
    filter?: { branchId?: string; variantId?: string; allowedBranchIds?: string[] },
  ): Promise<PersistedBranchInventory[]> {
    return Array.from(this.items.values()).filter((inv) => {
      if (inv.sellerId !== sellerId) return false;
      if (filter?.branchId && inv.branchId !== filter.branchId) return false;
      if (filter?.variantId && inv.variantId !== filter.variantId) return false;
      if (filter?.allowedBranchIds && !filter.allowedBranchIds.includes(inv.branchId)) return false;
      return true;
    });
  }

  async createInventory(
    input: Parameters<IInventoryRepository['createInventory']>[0],
  ): Promise<PersistedBranchInventory> {
    const rec: PersistedBranchInventory = {
      id: crypto.randomUUID(),
      ...input,
      version: 1,
      updatedAt: new Date().toISOString(),
    };
    this.items.set(rec.id, rec);
    return rec;
  }

  async updateInventoryOptimistic(
    input: Parameters<IInventoryRepository['updateInventoryOptimistic']>[0],
  ): Promise<PersistedBranchInventory | null> {
    const existing = this.items.get(input.inventoryId);
    if (!existing || existing.sellerId !== input.sellerId || existing.version !== input.expectedVersion) {
      return null;
    }
    const updated: PersistedBranchInventory = {
      ...existing,
      availableQuantity: input.availableQuantity,
      reservedQuantity: input.reservedQuantity ?? existing.reservedQuantity,
      lowStockThreshold: input.lowStockThreshold ?? existing.lowStockThreshold,
      version: existing.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.items.set(updated.id, updated);
    return updated;
  }

  async findMovementByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<PersistedInventoryMovement | null> {
    return this.movementByIdem.get(idempotencyKey) ?? null;
  }

  async createMovement(
    input: Omit<PersistedInventoryMovement, 'id' | 'createdAt'>,
  ): Promise<PersistedInventoryMovement> {
    const rec: PersistedInventoryMovement = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.movements.unshift(rec);
    if (rec.idempotencyKey) this.movementByIdem.set(rec.idempotencyKey, rec);
    return rec;
  }

  async listMovementsPaginated(
    sellerId: string,
    filter: { branchId?: string; variantId?: string; allowedBranchIds?: string[] },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedInventoryMovement>> {
    const filtered = this.movements.filter((m) => {
      if (m.sellerId !== sellerId) return false;
      if (filter.branchId && m.branchId !== filter.branchId) return false;
      if (filter.variantId && m.variantId !== filter.variantId) return false;
      if (filter.allowedBranchIds && !filter.allowedBranchIds.includes(m.branchId)) return false;
      return true;
    });
    return buildPaginatedResult(
      filtered.slice(pagination.skip, pagination.skip + pagination.limit),
      filtered.length,
      pagination,
    );
  }
}
