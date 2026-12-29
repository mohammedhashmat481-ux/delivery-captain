import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  BusinessCategory,
  FulfilmentMode,
  ProductStatus,
  SellerOnboardingStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, parsePaginationQuery } from '../../common/pagination';
import {
  BRANCH_REPOSITORY,
  CATALOGUE_REPOSITORY,
  CATEGORY_REPOSITORY,
  IBranchRepository,
  ICatalogueRepository,
  ICategoryRepository,
  IInventoryRepository,
  INVENTORY_REPOSITORY,
  ISellerOnboardingRepository,
  PersistedProduct,
  PersistedProductCategory,
  PersistedSellerBranch,
  PersistedSellerTenant,
  SELLER_ONBOARDING_REPOSITORY,
} from '../../persistence/repositories/phase3.interfaces';
import { FulfilmentRoutingService } from '../checkout-fulfilment/fulfilment-routing.service';

export interface CustomerStorefrontVariantView {
  id: string;
  name: string;
  sku: string;
  unitType: string;
  sellingPriceMinor: string;
  comparisonPriceMinor: string | null;
  isAvailable: boolean;
  availableQuantity: string;
  isInStock: boolean;
}

export interface CustomerStorefrontProductView {
  id: string;
  sellerId: string;
  sellerName: string;
  branchId: string;
  branchName: string;
  branchCity: string;
  branchPincode: string;
  branchIsOpen: boolean;
  categoryId: string;
  categoryName: string;
  marketplaceVertical: BusinessCategory;
  fulfilmentMode: FulfilmentMode;
  fulfilmentLabel: string;
  name: string;
  slug: string;
  description: string | null;
  brand: string | null;
  baseSellingPriceMinor: string;
  comparisonPriceMinor: string | null;
  primaryImageKey: string | null;
  images: Array<{ id: string; objectKey: string; altText: string | null; isPrimary: boolean }>;
  isAvailable: boolean;
  isPurchasable: boolean;
  variants: CustomerStorefrontVariantView[];
}

function describeFulfilmentMode(mode: FulfilmentMode): string {
  switch (mode) {
    case FulfilmentMode.INSTANT_DELIVERY:
      return 'Instant Local Delivery (Food & Meals)';
    case FulfilmentMode.LOCAL_STORE_DELIVERY:
      return 'Local Store Delivery (Groceries & Essentials)';
    case FulfilmentMode.THIRD_PARTY_SHIPPING:
      return 'Third-Party Courier Shipping';
    case FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT:
      return 'Hub Consolidated (Deferred)';
  }
}

@Injectable()
export class CustomerStorefrontService {
  constructor(
    @Inject(SELLER_ONBOARDING_REPOSITORY)
    private readonly sellerRepo: ISellerOnboardingRepository,
    @Inject(BRANCH_REPOSITORY) private readonly branchRepo: IBranchRepository,
    @Inject(CATEGORY_REPOSITORY) private readonly categoryRepo: ICategoryRepository,
    @Inject(CATALOGUE_REPOSITORY) private readonly catalogueRepo: ICatalogueRepository,
    @Inject(INVENTORY_REPOSITORY) private readonly inventoryRepo: IInventoryRepository,
    @Inject(FulfilmentRoutingService) private readonly routingService: FulfilmentRoutingService,
  ) {}

  private isCustomerVisibleProduct(p: PersistedProduct): boolean {
    return p.status === ProductStatus.APPROVED || p.status === ProductStatus.ACTIVE;
  }

  private isApprovedActiveSeller(s: PersistedSellerTenant): boolean {
    return s.onboardingStatus === SellerOnboardingStatus.APPROVED && s.isActive;
  }

  private resolveProductFulfilmentMode(
    category: PersistedProductCategory | undefined,
    seller: PersistedSellerTenant,
    branch: PersistedSellerBranch,
  ): FulfilmentMode {
    const vertical = category?.marketplaceVertical ?? seller.businessCategory;
    let mode = this.routingService.resolveDefaultModeForCategory(vertical);
    if (
      mode === FulfilmentMode.THIRD_PARTY_SHIPPING &&
      vertical === BusinessCategory.GENERAL_RETAIL &&
      !branch.supportedFulfilmentModes.includes(FulfilmentMode.THIRD_PARTY_SHIPPING) &&
      branch.supportedFulfilmentModes.includes(FulfilmentMode.LOCAL_STORE_DELIVERY)
    ) {
      mode = FulfilmentMode.LOCAL_STORE_DELIVERY;
    }
    return mode;
  }

  private async loadApprovedSellersAndBranches(locationFilter?: {
    city?: string;
    pincode?: string;
  }) {
    const sellersRes = await this.sellerRepo.listSellersPaginated(
      { onboardingStatus: SellerOnboardingStatus.APPROVED },
      { page: 1, limit: 200, skip: 0, sortBy: 'displayName', sortOrder: 'asc' },
    );
    const activeSellers = sellersRes.items.filter((s) => this.isApprovedActiveSeller(s));

    const sellerBranches = new Map<string, PersistedSellerBranch[]>();
    const branchEntries = await Promise.all(
      activeSellers.map(async (seller) => ({
        sellerId: seller.id,
        branches: await this.branchRepo.listBranchesBySeller(seller.id, { isActive: true }),
      })),
    );
    for (const { sellerId, branches } of branchEntries) {
      const matched = branches.filter((b) => {
        if (!b.isActive) return false;
        if (locationFilter?.city) {
          const cityNorm = locationFilter.city.trim().toLowerCase();
          if (b.city.trim().toLowerCase() !== cityNorm) {
            // Mode D third-party sellers remain visible nationwide even from other cities
            if (!b.supportedFulfilmentModes.includes(FulfilmentMode.THIRD_PARTY_SHIPPING)) {
              return false;
            }
          }
        }
        if (locationFilter?.pincode) {
          const pin = locationFilter.pincode.trim();
          const localMatch = b.pincode === pin || b.servicePincodes.includes(pin);
          const nationwideCourier = b.supportedFulfilmentModes.includes(
            FulfilmentMode.THIRD_PARTY_SHIPPING,
          );
          if (!localMatch && !nationwideCourier) return false;
        }
        return true;
      });
      if (matched.length > 0) {
        sellerBranches.set(sellerId, matched);
      }
    }

    return {
      sellers: activeSellers.filter((s) => sellerBranches.has(s.id)),
      sellerBranches,
    };
  }

  private async buildProductView(
    product: PersistedProduct,
    seller: PersistedSellerTenant,
    branch: PersistedSellerBranch,
    categoryMap: Map<string, PersistedProductCategory>,
  ): Promise<CustomerStorefrontProductView> {
    const category = categoryMap.get(product.categoryId);
    const mode = this.resolveProductFulfilmentMode(category, seller, branch);

    const activeVariants = product.variants.filter((v) => v.isActive);
    const invList = await Promise.all(
      activeVariants.map((v) => this.inventoryRepo.findByBranchAndVariant(seller.id, branch.id, v.id)),
    );
    const variants: CustomerStorefrontVariantView[] = activeVariants.map((v, idx) => {
      const inv = invList[idx] ?? null;
      const availQty = inv ? inv.availableQuantity : '0';
      const inStock =
        v.isAvailable &&
        (!v.trackInventory || (inv !== null && (Number(inv.availableQuantity) > 0 || inv.allowNegativeStock)));
      return {
        id: v.id,
        name: v.name,
        sku: v.sku,
        unitType: v.unitType,
        sellingPriceMinor: v.sellingPriceMinor.toString(),
        comparisonPriceMinor: v.comparisonPriceMinor ? v.comparisonPriceMinor.toString() : null,
        isAvailable: v.isAvailable,
        availableQuantity: availQty,
        isInStock: inStock,
      };
    });

    const approvedImages = product.images
      .filter((img) => img.isApprovedPublic)
      .sort((a, b) => a.displayOrder - b.displayOrder);
    const primary = approvedImages.find((img) => img.isPrimary) ?? approvedImages[0] ?? null;
    const anyPurchasableVariant = variants.some((v) => v.isInStock);

    return {
      id: product.id,
      sellerId: seller.id,
      sellerName: seller.displayName,
      branchId: branch.id,
      branchName: branch.name,
      branchCity: branch.city,
      branchPincode: branch.pincode,
      branchIsOpen: branch.isOpen,
      categoryId: product.categoryId,
      categoryName: category?.name ?? seller.businessCategory,
      marketplaceVertical: category?.marketplaceVertical ?? seller.businessCategory,
      fulfilmentMode: mode,
      fulfilmentLabel: describeFulfilmentMode(mode),
      name: product.name,
      slug: product.slug,
      description: product.description,
      brand: product.brand,
      baseSellingPriceMinor: product.baseSellingPriceMinor.toString(),
      comparisonPriceMinor: product.comparisonPriceMinor
        ? product.comparisonPriceMinor.toString()
        : null,
      primaryImageKey: primary?.objectKey ?? null,
      images: approvedImages.map((img) => ({
        id: img.id,
        objectKey: img.objectKey,
        altText: img.altText,
        isPrimary: img.isPrimary,
      })),
      isAvailable: product.isAvailable,
      isPurchasable: product.isAvailable && branch.isOpen && anyPurchasableVariant,
      variants,
    };
  }

  async getHomeFeed(query: Record<string, unknown> = {}) {
    const city = typeof query.city === 'string' && query.city.trim() ? query.city.trim() : undefined;
    const pincode =
      typeof query.pincode === 'string' && /^\d{6}$/.test(query.pincode.trim())
        ? query.pincode.trim()
        : undefined;

    const [categories, sellerData] = await Promise.all([
      this.categoryRepo.listCategories({ isActive: true }),
      this.loadApprovedSellersAndBranches({ city, pincode }),
    ]);

    const categoryMap = new Map(categories.map((c) => [c.id, c]));
    // OPEN-005: parallelize seller catalogue reads & product view hydration
    const perSellerProductLists = await Promise.all(
      sellerData.sellers.map(async (seller) => {
        const branches = sellerData.sellerBranches.get(seller.id) ?? [];
        const primaryBranch = branches.find((b) => b.isOpen) ?? branches[0];
        if (!primaryBranch) return [];
        const prodRes = await this.catalogueRepo.listProductsForSellerPaginated(
          seller.id,
          {},
          { page: 1, limit: 50, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        );
        const visible = prodRes.items.filter((p) => this.isCustomerVisibleProduct(p));
        return Promise.all(
          visible.map((p) => this.buildProductView(p, seller, primaryBranch, categoryMap)),
        );
      }),
    );
    const allProducts: CustomerStorefrontProductView[] = perSellerProductLists.flat();

    const sectionDefinitions: Array<{ key: BusinessCategory; title: string }> = [
      { key: BusinessCategory.FOOD, title: 'Food & Restaurants' },
      { key: BusinessCategory.GROCERY, title: 'Grocery' },
      { key: BusinessCategory.VEGETABLES_FRUITS, title: 'Fruits & Vegetables' },
      { key: BusinessCategory.MILK_ESSENTIALS, title: 'Milk & Daily Essentials' },
      { key: BusinessCategory.FASHION, title: 'Clothing & Fashion' },
      { key: BusinessCategory.ELECTRONICS, title: 'Electronics' },
      { key: BusinessCategory.GENERAL_RETAIL, title: 'General Retail' },
    ];

    const sections = sectionDefinitions.map((sec) => ({
      vertical: sec.key,
      title: sec.title,
      products: allProducts.filter((p) => p.marketplaceVertical === sec.key).slice(0, 12),
    }));

    return {
      location: { city: city ?? null, pincode: pincode ?? null },
      categories: categories.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        marketplaceVertical: c.marketplaceVertical,
        description: c.description,
        displayOrder: c.displayOrder,
      })),
      featuredSellers: sellerData.sellers.slice(0, 12).map((s) => {
        const branches = sellerData.sellerBranches.get(s.id) ?? [];
        return {
          id: s.id,
          displayName: s.displayName,
          businessCategory: s.businessCategory,
          city: s.city,
          pincode: s.pincode,
          businessDescription: s.businessDescription,
          branchCount: branches.length,
          openBranchCount: branches.filter((b) => b.isOpen).length,
          branches: branches.map((b) => ({
            id: b.id,
            name: b.name,
            city: b.city,
            pincode: b.pincode,
            isOpen: b.isOpen,
            supportedFulfilmentModes: b.supportedFulfilmentModes,
          })),
        };
      }),
      popularProducts: allProducts.filter((p) => p.isPurchasable).slice(0, 16),
      sections,
      offers: [] as Array<never>, // Never fabricate fake offers when promotions engine is absent
    };
  }

  async listSellers(query: Record<string, unknown> = {}) {
    const pagination = parsePaginationQuery(query, ['displayName'] as const, 'displayName');
    const city = typeof query.city === 'string' && query.city.trim() ? query.city.trim() : undefined;
    const pincode =
      typeof query.pincode === 'string' && /^\d{6}$/.test(query.pincode.trim())
        ? query.pincode.trim()
        : undefined;
    const vertical =
      typeof query.vertical === 'string' &&
      Object.values(BusinessCategory).includes(query.vertical as BusinessCategory)
        ? (query.vertical as BusinessCategory)
        : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim()
        ? query.search.trim().toLowerCase()
        : undefined;

    const { sellers, sellerBranches } = await this.loadApprovedSellersAndBranches({ city, pincode });
    const filtered = sellers
      .filter((s) => (!vertical ? true : s.businessCategory === vertical))
      .filter((s) =>
        !search
          ? true
          : s.displayName.toLowerCase().includes(search) ||
            (s.businessDescription ?? '').toLowerCase().includes(search),
      )
      .sort((a, b) =>
        pagination.sortOrder === 'asc'
          ? a.displayName.localeCompare(b.displayName)
          : b.displayName.localeCompare(a.displayName),
      );

    const sliced = filtered.slice(pagination.skip, pagination.skip + pagination.limit).map((s) => {
      const branches = sellerBranches.get(s.id) ?? [];
      return {
        id: s.id,
        displayName: s.displayName,
        businessCategory: s.businessCategory,
        city: s.city,
        pincode: s.pincode,
        businessDescription: s.businessDescription,
        branches: branches.map((b) => ({
          id: b.id,
          name: b.name,
          addressLine1: b.addressLine1,
          city: b.city,
          pincode: b.pincode,
          isOpen: b.isOpen,
          supportedFulfilmentModes: b.supportedFulfilmentModes,
        })),
      };
    });

    const pageResult = buildPaginatedResult(sliced, filtered.length, pagination);
    return { sellers: pageResult.items, pagination: pageResult.pagination };
  }

  async getSellerDetail(sellerId: string) {
    const seller = await this.sellerRepo.findSellerById(sellerId);
    if (!seller || !this.isApprovedActiveSeller(seller)) {
      throw new NotFoundException({ code: 'SELLER_NOT_FOUND', message: 'Seller not found.' });
    }
    const [branches, categories, prodRes] = await Promise.all([
      this.branchRepo.listBranchesBySeller(seller.id, { isActive: true }),
      this.categoryRepo.listCategories({ isActive: true }),
      this.catalogueRepo.listProductsForSellerPaginated(
        seller.id,
        {},
        { page: 1, limit: 100, skip: 0, sortBy: 'name', sortOrder: 'asc' },
      ),
    ]);
    const categoryMap = new Map(categories.map((c) => [c.id, c]));
    const primaryBranch = branches.find((b) => b.isOpen) ?? branches[0];
    const products: CustomerStorefrontProductView[] = [];
    if (primaryBranch) {
      for (const p of prodRes.items) {
        if (!this.isCustomerVisibleProduct(p)) continue;
        products.push(await this.buildProductView(p, seller, primaryBranch, categoryMap));
      }
    }

    return {
      seller: {
        id: seller.id,
        displayName: seller.displayName,
        businessCategory: seller.businessCategory,
        businessDescription: seller.businessDescription,
        city: seller.city,
        stateCode: seller.stateCode,
        pincode: seller.pincode,
        branches: branches.map((b) => ({
          id: b.id,
          name: b.name,
          addressLine1: b.addressLine1,
          city: b.city,
          pincode: b.pincode,
          isOpen: b.isOpen,
          supportedFulfilmentModes: b.supportedFulfilmentModes,
        })),
      },
      products,
    };
  }

  async searchProducts(query: Record<string, unknown> = {}) {
    const pagination = parsePaginationQuery(query, ['price', 'name'] as const, 'name');
    const search =
      typeof query.search === 'string' && query.search.trim()
        ? query.search.trim().toLowerCase()
        : undefined;
    const categoryId =
      typeof query.categoryId === 'string' && query.categoryId.trim()
        ? query.categoryId.trim()
        : undefined;
    const sellerId =
      typeof query.sellerId === 'string' && query.sellerId.trim()
        ? query.sellerId.trim()
        : undefined;
    const vertical =
      typeof query.vertical === 'string' &&
      Object.values(BusinessCategory).includes(query.vertical as BusinessCategory)
        ? (query.vertical as BusinessCategory)
        : undefined;
    const city = typeof query.city === 'string' && query.city.trim() ? query.city.trim() : undefined;
    const pincode =
      typeof query.pincode === 'string' && /^\d{6}$/.test(query.pincode.trim())
        ? query.pincode.trim()
        : undefined;
    const inStockOnly = query.inStockOnly === 'true';

    const [categories, sellerData] = await Promise.all([
      this.categoryRepo.listCategories({ isActive: true }),
      this.loadApprovedSellersAndBranches({ city, pincode }),
    ]);
    const categoryMap = new Map(categories.map((c) => [c.id, c]));

    const items: CustomerStorefrontProductView[] = [];
    for (const seller of sellerData.sellers) {
      if (sellerId && seller.id !== sellerId) continue;
      const branches = sellerData.sellerBranches.get(seller.id) ?? [];
      const primaryBranch = branches.find((b) => b.isOpen) ?? branches[0];
      if (!primaryBranch) continue;

      const prodRes = await this.catalogueRepo.listProductsForSellerPaginated(
        seller.id,
        { categoryId },
        { page: 1, limit: 100, skip: 0, sortBy: 'name', sortOrder: 'asc' },
      );

      for (const p of prodRes.items) {
        if (!this.isCustomerVisibleProduct(p)) continue;
        const view = await this.buildProductView(p, seller, primaryBranch, categoryMap);
        if (vertical && view.marketplaceVertical !== vertical) continue;
        if (inStockOnly && !view.isPurchasable) continue;
        if (search) {
          const hay = `${view.name} ${view.description ?? ''} ${view.brand ?? ''} ${view.sellerName} ${view.categoryName}`.toLowerCase();
          if (!hay.includes(search)) continue;
        }
        items.push(view);
      }
    }

    items.sort((a, b) => {
      if (pagination.sortBy === 'price') {
        const av = BigInt(a.baseSellingPriceMinor);
        const bv = BigInt(b.baseSellingPriceMinor);
        const diff = av < bv ? -1 : av > bv ? 1 : 0;
        return pagination.sortOrder === 'asc' ? diff : -diff;
      }
      const cmp = a.name.localeCompare(b.name);
      return pagination.sortOrder === 'asc' ? cmp : -cmp;
    });

    const sliced = items.slice(pagination.skip, pagination.skip + pagination.limit);
    const pageResult = buildPaginatedResult(sliced, items.length, pagination);
    return { products: pageResult.items, pagination: pageResult.pagination };
  }

  async getProductDetail(productId: string, branchId?: string) {
    const product = await this.catalogueRepo.findProductByIdAdmin(productId);
    if (!product || !this.isCustomerVisibleProduct(product)) {
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
    }
    const seller = await this.sellerRepo.findSellerById(product.sellerId);
    if (!seller || !this.isApprovedActiveSeller(seller)) {
      throw new NotFoundException({ code: 'PRODUCT_NOT_FOUND', message: 'Product not available.' });
    }
    const [branches, categories] = await Promise.all([
      this.branchRepo.listBranchesBySeller(seller.id, { isActive: true }),
      this.categoryRepo.listCategories({ isActive: true }),
    ]);
    const selectedBranch =
      (branchId ? branches.find((b) => b.id === branchId) : undefined) ??
      branches.find((b) => b.isOpen) ??
      branches[0];
    if (!selectedBranch) {
      throw new NotFoundException({
        code: 'BRANCH_UNAVAILABLE',
        message: 'No active seller branch available for this product.',
      });
    }

    const categoryMap = new Map(categories.map((c) => [c.id, c]));
    const detail = await this.buildProductView(product, seller, selectedBranch, categoryMap);
    return {
      product: detail,
      sellerBranches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        city: b.city,
        pincode: b.pincode,
        isOpen: b.isOpen,
        supportedFulfilmentModes: b.supportedFulfilmentModes,
      })),
    };
  }
}
