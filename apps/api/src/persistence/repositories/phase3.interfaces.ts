import {
  BusinessCategory,
  FulfilmentMode,
  InventoryMovementType,
  InventoryUnitType,
  ProductStatus,
  SellerBusinessType,
  SellerDocumentStatus,
  SellerDocumentType,
  SellerOnboardingStatus,
  SellerStaffRole,
} from '@dc/shared-types';
import { PaginatedResult, PaginationParams } from '../../common/pagination';
import { PersistenceTx } from './interfaces';

/* ============================================================================
 * 1. Seller Onboarding, Profile, Documents & Reviews Repository
 * ============================================================================ */

export interface PersistedSellerTenant {
  id: string;
  code: string;
  legalName: string;
  displayName: string;
  ownerName: string | null;
  primaryPhoneE164: string | null;
  contactEmail: string | null;
  businessType: SellerBusinessType;
  businessCategory: BusinessCategory;
  preferredCategories: string[];
  businessAddressLine1: string | null;
  city: string | null;
  stateCode: string | null;
  pincode: string | null;
  countryCode: string;
  businessDescription: string | null;
  verificationStatus: string;
  onboardingStatus: SellerOnboardingStatus;
  commissionBps: number;
  gstinNumber: string | null;
  rejectionReason: string | null;
  additionalInfoRequiredNote: string | null;
  internalAdminNotes: string | null;
  reverificationRequired: boolean;
  submittedAt: string | null;
  approvedAt: string | null;
  suspendedAt: string | null;
  createdByUserId: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedSellerDocument {
  id: string;
  sellerId: string;
  documentType: SellerDocumentType;
  documentNumberMasked: string | null;
  storageBucket: 'dc-private-kyc';
  objectKey: string;
  mimeType: string;
  fileSizeBytes: number;
  isPublic: false;
  status: SellerDocumentStatus;
  reviewNote: string | null;
  uploadedByUserId: string | null;
  reviewedByAdminId: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface PersistedSellerOnboardingReview {
  id: string;
  sellerId: string;
  fromStatus: SellerOnboardingStatus;
  toStatus: SellerOnboardingStatus;
  decision: string;
  sellerVisibleFeedback: string | null;
  internalNote: string | null;
  reviewedByAdminId: string;
  createdAt: string;
}

export interface ISellerOnboardingRepository {
  findSellerById(sellerId: string, tx?: PersistenceTx): Promise<PersistedSellerTenant | null>;
  findSellerByContactEmail(email: string, tx?: PersistenceTx): Promise<PersistedSellerTenant | null>;
  createSellerTenant(
    input: {
      id?: string;
      code: string;
      legalName: string;
      displayName: string;
      ownerName: string;
      primaryPhoneE164: string;
      contactEmail: string;
      businessType: SellerBusinessType;
      businessCategory: BusinessCategory;
      preferredCategories: string[];
      businessAddressLine1: string;
      city: string;
      stateCode: string;
      pincode: string;
      countryCode: string;
      businessDescription: string | null;
      gstinNumber: string | null;
      onboardingStatus: SellerOnboardingStatus;
      submittedAt: Date | null;
      createdByUserId: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerTenant>;
  updateSellerTenant(
    sellerId: string,
    patch: Partial<{
      legalName: string;
      displayName: string;
      ownerName: string | null;
      primaryPhoneE164: string | null;
      contactEmail: string | null;
      businessAddressLine1: string | null;
      city: string | null;
      stateCode: string | null;
      pincode: string | null;
      countryCode: string;
      businessDescription: string | null;
      gstinNumber: string | null;
      preferredCategories: string[];
      verificationStatus: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
      onboardingStatus: SellerOnboardingStatus;
      rejectionReason: string | null;
      additionalInfoRequiredNote: string | null;
      internalAdminNotes: string | null;
      reverificationRequired: boolean;
      submittedAt: Date | null;
      approvedAt: Date | null;
      suspendedAt: Date | null;
      isActive: boolean;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerTenant>;
  listSellersPaginated(
    filter: { onboardingStatus?: SellerOnboardingStatus; businessCategory?: BusinessCategory; search?: string },
    pagination: PaginationParams<'createdAt' | 'displayName' | 'onboardingStatus'>,
  ): Promise<PaginatedResult<PersistedSellerTenant>>;
  createDocument(
    input: {
      sellerId: string;
      documentType: SellerDocumentType;
      documentNumberMasked: string | null;
      storageBucket: 'dc-private-kyc';
      objectKey: string;
      mimeType: string;
      fileSizeBytes: number;
      uploadedByUserId: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerDocument>;
  listDocumentsBySeller(sellerId: string, tx?: PersistenceTx): Promise<PersistedSellerDocument[]>;
  findDocumentById(
    sellerId: string,
    documentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerDocument | null>;
  createReviewRecord(
    input: {
      sellerId: string;
      fromStatus: SellerOnboardingStatus;
      toStatus: SellerOnboardingStatus;
      decision: string;
      sellerVisibleFeedback: string | null;
      internalNote: string | null;
      reviewedByAdminId: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerOnboardingReview>;
  listReviewsBySeller(
    sellerId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerOnboardingReview[]>;
}

export const SELLER_ONBOARDING_REPOSITORY = Symbol('DC_SELLER_ONBOARDING_REPOSITORY');

/* ============================================================================
 * 2. Store & Branch Management Repository
 * ============================================================================ */

export interface PersistedBranchOperatingHour {
  dayOfWeek: number;
  isClosed: boolean;
  openTimeMinutes: number;
  closeTimeMinutes: number;
}

export interface PersistedSellerBranch {
  id: string;
  sellerId: string;
  branchCode: string;
  name: string;
  contactName: string | null;
  contactPhoneE164: string | null;
  addressLine1: string;
  city: string;
  stateCode: string;
  pincode: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  serviceRadiusMeters: number | null;
  servicePincodes: string[];
  pickupInstructions: string | null;
  supportedFulfilmentModes: FulfilmentMode[];
  isOpen: boolean;
  isActive: boolean;
  operatingHours: PersistedBranchOperatingHour[];
  createdAt: string;
  updatedAt: string;
}

export interface IBranchRepository {
  createBranch(
    input: Omit<PersistedSellerBranch, 'id' | 'isOpen' | 'isActive' | 'createdAt' | 'updatedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch>;
  findBranchById(
    sellerId: string,
    branchId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch | null>;
  findBranchByCode(
    sellerId: string,
    branchCode: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch | null>;
  listBranchesBySeller(
    sellerId: string,
    filter?: { isActive?: boolean; allowedBranchIds?: string[] },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch[]>;
  updateBranch(
    sellerId: string,
    branchId: string,
    patch: Partial<
      Omit<
        PersistedSellerBranch,
        'id' | 'sellerId' | 'branchCode' | 'createdAt' | 'updatedAt'
      >
    >,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch>;
}

export const BRANCH_REPOSITORY = Symbol('DC_BRANCH_REPOSITORY');

/* ============================================================================
 * 3. Seller Staff & Branch Access Repository
 * ============================================================================ */

export interface PersistedSellerStaffMembership {
  id: string;
  sellerId: string;
  userId: string;
  email: string | null;
  phoneE164: string | null;
  fullName: string;
  staffRole: SellerStaffRole;
  allBranchesAccess: boolean;
  branchIds: string[];
  isActive: boolean;
  deactivatedAt: string | null;
  createdAt: string;
}

export interface ISellerStaffRepository {
  findMembershipByUser(
    sellerId: string,
    userId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership | null>;
  findMembershipById(
    sellerId: string,
    staffId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership | null>;
  listBySeller(sellerId: string, tx?: PersistenceTx): Promise<PersistedSellerStaffMembership[]>;
  createMembership(
    input: {
      sellerId: string;
      userId: string;
      fullName: string;
      email: string | null;
      phoneE164: string | null;
      staffRole: SellerStaffRole;
      allBranchesAccess: boolean;
      branchIds: string[];
      invitedByUserId: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership>;
  updateMembership(
    sellerId: string,
    staffId: string,
    patch: Partial<{
      staffRole: SellerStaffRole;
      allBranchesAccess: boolean;
      branchIds: string[];
      isActive: boolean;
      deactivatedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership>;
}

export const SELLER_STAFF_REPOSITORY = Symbol('DC_SELLER_STAFF_REPOSITORY');

/* ============================================================================
 * 4. Global Product Categories Repository
 * ============================================================================ */

export interface PersistedCategoryAttribute {
  id: string;
  attributeKey: string;
  label: string;
  valueType: string;
  isVariantAxis: boolean;
  isRequired: boolean;
  allowedValues: string[];
}

export interface PersistedProductCategory {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  marketplaceVertical: BusinessCategory;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  requiresProductApproval: boolean;
  attributes: PersistedCategoryAttribute[];
  createdAt: string;
}

export interface ICategoryRepository {
  findById(categoryId: string, tx?: PersistenceTx): Promise<PersistedProductCategory | null>;
  findBySlug(slug: string, tx?: PersistenceTx): Promise<PersistedProductCategory | null>;
  listCategories(filter?: {
    marketplaceVertical?: BusinessCategory;
    isActive?: boolean;
    parentId?: string | null;
  }): Promise<PersistedProductCategory[]>;
  createCategory(
    input: {
      parentId: string | null;
      slug: string;
      name: string;
      marketplaceVertical: BusinessCategory;
      description: string | null;
      displayOrder: number;
      isActive: boolean;
      requiresProductApproval: boolean;
      attributes: Array<Omit<PersistedCategoryAttribute, 'id'>>;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedProductCategory>;
  updateCategory(
    categoryId: string,
    patch: Partial<{
      parentId: string | null;
      name: string;
      marketplaceVertical: BusinessCategory;
      description: string | null;
      displayOrder: number;
      isActive: boolean;
      requiresProductApproval: boolean;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedProductCategory>;
}

export const CATEGORY_REPOSITORY = Symbol('DC_CATEGORY_REPOSITORY');

/* ============================================================================
 * 5. Product Catalogue, Variants, Images, Pricing History & Review Repository
 * ============================================================================ */

export interface PersistedProductVariant {
  id: string;
  productId: string;
  sellerId: string;
  name: string;
  sku: string;
  barcode: string | null;
  attributes: Record<string, string>;
  sellingPriceMinor: bigint;
  comparisonPriceMinor: bigint | null;
  unitType: InventoryUnitType;
  isAvailable: boolean;
  isActive: boolean;
  trackInventory: boolean;
  createdAt: string;
}

export interface PersistedProductImage {
  id: string;
  productId: string;
  sellerId: string;
  storageBucket: 'dc-public-media';
  objectKey: string;
  mimeType: string;
  fileSizeBytes: number;
  altText: string | null;
  displayOrder: number;
  isPrimary: boolean;
  isApprovedPublic: boolean;
  createdAt: string;
}

export interface PersistedPriceHistory {
  id: string;
  productId: string;
  variantId: string | null;
  sellerId: string;
  previousSellingPriceMinor: bigint | null;
  newSellingPriceMinor: bigint;
  previousComparisonPriceMinor: bigint | null;
  newComparisonPriceMinor: bigint | null;
  changedByUserId: string;
  reason: string | null;
  createdAt: string;
}

export interface PersistedProductReview {
  id: string;
  productId: string;
  fromStatus: ProductStatus;
  toStatus: ProductStatus;
  decision: string;
  reason: string | null;
  reviewedByAdminId: string;
  createdAt: string;
}

export interface PersistedProduct {
  id: string;
  sellerId: string;
  categoryId: string;
  subcategoryId: string | null;
  name: string;
  slug: string;
  description: string | null;
  brand: string | null;
  sku: string;
  barcode: string | null;
  taxClassificationCode: string | null;
  status: ProductStatus;
  hasVariants: boolean;
  baseSellingPriceMinor: bigint;
  comparisonPriceMinor: bigint | null;
  isAvailable: boolean;
  rejectionReason: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  archivedAt: string | null;
  attributes: Record<string, string>;
  variants: PersistedProductVariant[];
  images: PersistedProductImage[];
  createdAt: string;
  updatedAt: string;
}

export interface ICatalogueRepository {
  createProduct(
    input: {
      sellerId: string;
      categoryId: string;
      subcategoryId: string | null;
      name: string;
      slug: string;
      description: string | null;
      brand: string | null;
      sku: string;
      barcode: string | null;
      taxClassificationCode: string | null;
      hasVariants: boolean;
      baseSellingPriceMinor: bigint;
      comparisonPriceMinor: bigint | null;
      isAvailable: boolean;
      attributes: Record<string, string>;
      defaultVariant?: {
        name: string;
        sku: string;
        unitType: InventoryUnitType;
        sellingPriceMinor: bigint;
        comparisonPriceMinor: bigint | null;
      };
    },
    tx?: PersistenceTx,
  ): Promise<PersistedProduct>;
  findProductByIdForSeller(
    sellerId: string,
    productId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProduct | null>;
  findProductByIdAdmin(productId: string, tx?: PersistenceTx): Promise<PersistedProduct | null>;
  findProductBySku(
    sellerId: string,
    sku: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProduct | null>;
  listProductsForSellerPaginated(
    sellerId: string,
    filter: { status?: ProductStatus; categoryId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'name' | 'baseSellingPriceMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedProduct>>;
  listProductsAdminPaginated(
    filter: { sellerId?: string; status?: ProductStatus; categoryId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'name' | 'status'>,
  ): Promise<PaginatedResult<PersistedProduct>>;
  updateProduct(
    sellerId: string,
    productId: string,
    patch: Partial<{
      categoryId: string;
      subcategoryId: string | null;
      name: string;
      description: string | null;
      brand: string | null;
      barcode: string | null;
      taxClassificationCode: string | null;
      status: ProductStatus;
      hasVariants: boolean;
      baseSellingPriceMinor: bigint;
      comparisonPriceMinor: bigint | null;
      isAvailable: boolean;
      rejectionReason: string | null;
      submittedAt: Date | null;
      approvedAt: Date | null;
      archivedAt: Date | null;
      attributes: Record<string, string>;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedProduct>;
  createVariant(
    input: {
      productId: string;
      sellerId: string;
      name: string;
      sku: string;
      barcode: string | null;
      attributes: Record<string, string>;
      sellingPriceMinor: bigint;
      comparisonPriceMinor: bigint | null;
      unitType: InventoryUnitType;
      isAvailable: boolean;
      isActive: boolean;
      trackInventory: boolean;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedProductVariant>;
  findVariantByIdForSeller(
    sellerId: string,
    variantId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProductVariant | null>;
  listVariantsByProduct(
    sellerId: string,
    productId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedProductVariant[]>;
  updateVariant(
    sellerId: string,
    variantId: string,
    patch: Partial<{
      name: string;
      barcode: string | null;
      attributes: Record<string, string>;
      sellingPriceMinor: bigint;
      comparisonPriceMinor: bigint | null;
      isAvailable: boolean;
      isActive: boolean;
      trackInventory: boolean;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedProductVariant>;
  addProductImage(
    input: {
      productId: string;
      sellerId: string;
      storageBucket: 'dc-public-media';
      objectKey: string;
      mimeType: string;
      fileSizeBytes: number;
      altText: string | null;
      displayOrder: number;
      isPrimary: boolean;
      isApprovedPublic: boolean;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedProductImage>;
  markProductImagesApprovedPublic(productId: string, tx?: PersistenceTx): Promise<void>;
  recordPriceHistory(
    input: Omit<PersistedPriceHistory, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedPriceHistory>;
  listPriceHistory(
    sellerId: string,
    productId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPriceHistory[]>;
  createProductReview(
    input: Omit<PersistedProductReview, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedProductReview>;
}

export const CATALOGUE_REPOSITORY = Symbol('DC_CATALOGUE_REPOSITORY');

/* ============================================================================
 * 6. Branch Inventory & Movement History Repository
 * ============================================================================ */

export interface PersistedBranchInventory {
  id: string;
  sellerId: string;
  branchId: string;
  productId: string;
  variantId: string;
  unitType: InventoryUnitType;
  /** Exact decimal string (up to 3 fractional places, scaled to milli-units internally). */
  availableQuantity: string;
  reservedQuantity: string;
  lowStockThreshold: string;
  allowNegativeStock: boolean;
  version: number;
  updatedAt: string;
}

export interface PersistedInventoryMovement {
  id: string;
  inventoryId: string;
  sellerId: string;
  branchId: string;
  variantId: string;
  movementType: InventoryMovementType;
  quantityDelta: string;
  quantityBefore: string;
  quantityAfter: string;
  reason: string;
  idempotencyKey: string | null;
  actorUserId: string;
  createdAt: string;
}

export interface IInventoryRepository {
  findByBranchAndVariant(
    sellerId: string,
    branchId: string,
    variantId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedBranchInventory | null>;
  listBySeller(
    sellerId: string,
    filter?: { branchId?: string; variantId?: string; allowedBranchIds?: string[] },
    tx?: PersistenceTx,
  ): Promise<PersistedBranchInventory[]>;
  createInventory(
    input: {
      sellerId: string;
      branchId: string;
      productId: string;
      variantId: string;
      unitType: InventoryUnitType;
      availableQuantity: string;
      reservedQuantity: string;
      lowStockThreshold: string;
      allowNegativeStock: boolean;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedBranchInventory>;
  updateInventoryOptimistic(
    input: {
      inventoryId: string;
      sellerId: string;
      expectedVersion: number;
      availableQuantity: string;
      reservedQuantity?: string;
      lowStockThreshold?: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedBranchInventory | null>;
  findMovementByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryMovement | null>;
  createMovement(
    input: Omit<PersistedInventoryMovement, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedInventoryMovement>;
  listMovementsPaginated(
    sellerId: string,
    filter: { branchId?: string; variantId?: string; allowedBranchIds?: string[] },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedInventoryMovement>>;
}

export const INVENTORY_REPOSITORY = Symbol('DC_INVENTORY_REPOSITORY');
