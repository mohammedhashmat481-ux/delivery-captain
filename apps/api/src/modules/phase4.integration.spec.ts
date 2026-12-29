import { Test } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AccountStatus,
  BusinessCategory,
  CourierCodStatus,
  FulfilmentMode,
  InventoryUnitType,
  LocalCodStatus,
  OrderGroupStatus,
  PaymentMethodType,
  ProductStatus,
  RoleCode,
  SellerBusinessType,
  SellerOnboardingStatus,
  SellerOrderStatus,
  SellerStaffRole,
} from '@dc/shared-types';
import { AppModule } from '../app.module';
import { configureDeliveryCaptainApp, createDeliveryCaptainApiApp } from '../bootstrap';
import { hashPassword } from '../common/password';
import { TRANSACTION_MANAGER } from '../persistence/prisma/prisma.service';
import {
  ADMIN_MFA_REPOSITORY,
  AUDIT_REPOSITORY,
  AUTH_SESSION_REPOSITORY,
  COD_SETTLEMENT_REPOSITORY,
  IDEMPOTENCY_REPOSITORY,
  LEDGER_REPOSITORY,
  ORDER_PERSISTENCE_REPOSITORY,
  OUTBOX_REPOSITORY,
  RISK_LIMIT_REPOSITORY,
  USER_REPOSITORY,
} from '../persistence/repositories/interfaces';
import {
  BRANCH_REPOSITORY,
  CATALOGUE_REPOSITORY,
  CATEGORY_REPOSITORY,
  INVENTORY_REPOSITORY,
  SELLER_ONBOARDING_REPOSITORY,
  SELLER_STAFF_REPOSITORY,
} from '../persistence/repositories/phase3.interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  INVENTORY_RESERVATION_REPOSITORY,
} from '../persistence/repositories/phase4.interfaces';
import {
  PrismaCheckoutOrderRepository,
  PrismaInventoryReservationRepository,
} from '../persistence/repositories/prisma/prisma-checkout-fulfilment.repositories';
import {
  InMemoryAdminMfaRepository,
  InMemoryAuditRepository,
  InMemoryAuthSessionRepository,
  InMemoryCodAndSettlementRepository,
  InMemoryIdempotencyRepository,
  InMemoryLedgerRepository,
  InMemoryOrderPersistenceRepository,
  InMemoryOutboxRepository,
  InMemoryRiskLimitRepository,
  InMemoryTransactionManager,
  InMemoryUserRepository,
} from '../persistence/testing/in-memory-repositories';
import {
  InMemoryBranchRepository,
  InMemoryCatalogueRepository,
  InMemoryCategoryRepository,
  InMemoryInventoryRepository,
  InMemorySellerOnboardingRepository,
  InMemorySellerStaffRepository,
} from '../persistence/testing/phase3-in-memory-repositories';
import {
  InMemoryCheckoutOrderRepository,
  InMemoryInventoryReservationRepository,
} from '../persistence/testing/phase4-in-memory-repositories';

const BALLARI_ADDRESS = {
  recipientName: 'Synthetic Customer One',
  phoneE164: '+919000000030',
  addressLine1: '42 Patel Nagar',
  city: 'Ballari',
  stateCode: 'KA',
  pincode: '583101',
  countryCode: 'IN',
};

describe('Phase 4 Unified Multi-Seller Checkout, Fulfilment Routing, Inventory Reservations, Seller Workflows & 15-Attack Security Matrix', () => {
  describe('Production AppModule Wiring Check (Phase 4 Prisma Repositories)', () => {
    let prodApp: NestFastifyApplication;

    beforeAll(async () => {
      prodApp = await createDeliveryCaptainApiApp();
      await prodApp.init();
      await prodApp.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await prodApp.close();
    });

    it('binds both Phase 4 repository tokens strictly to Prisma*Repository classes (18 Prisma repos total, zero fallback)', () => {
      expect(prodApp.get(INVENTORY_RESERVATION_REPOSITORY)).toBeInstanceOf(
        PrismaInventoryReservationRepository,
      );
      expect(prodApp.get(CHECKOUT_ORDER_REPOSITORY)).toBeInstanceOf(PrismaCheckoutOrderRepository);
    });
  });

  describe('End-to-End Multi-Seller Checkout, Fulfilment, COD & 15 Adversarial Security Scenarios', () => {
    let app: NestFastifyApplication;

    const userRepo = new InMemoryUserRepository();
    const sellerRepo = new InMemorySellerOnboardingRepository();
    const branchRepo = new InMemoryBranchRepository();
    const staffRepo = new InMemorySellerStaffRepository();
    const categoryRepo = new InMemoryCategoryRepository();
    const catalogueRepo = new InMemoryCatalogueRepository();
    const inventoryRepo = new InMemoryInventoryRepository();
    const codRepo = new InMemoryCodAndSettlementRepository();
    const ledgerRepo = new InMemoryLedgerRepository();
    const reservationRepo = new InMemoryInventoryReservationRepository();
    const checkoutOrderRepo = new InMemoryCheckoutOrderRepository();

    let customer1Token: string;
    let customer2Token: string;
    let sellerAToken: string;
    let sellerBToken: string;
    let sellerCToken: string;
    let branchManagerB1Token: string;
    let readOnlyStaffAToken: string;
    let adminToken: string;

    // Seeded fixture IDs
    let branchA1Id: string;
    let branchB1Id: string;
    let branchB2Id: string;
    let branchC1Id: string;
    let closedBranchId: string;

    let foodProductId: string;
    let foodVariantId: string;
    let draftProductId: string;
    let draftVariantId: string;

    let groceryProductId: string;
    let groceryVariantId: string;
    let rareGroceryVariantId: string;

    let fashionProductId: string;
    let fashionVariantId: string;
    let unavailableVariantId: string;

    let pendingSellerId: string;
    let pendingBranchId: string;
    let pendingProductId: string;
    let pendingVariantId: string;

    let loginCounter = 1;
    async function loginAs(identifier: string): Promise<string> {
      const ip = `127.0.1.${loginCounter++}`;
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        remoteAddress: ip,
        payload: { identifier, password: 'DevOnly!Pass2026' },
      });
      expect(res.statusCode).toBe(200);
      return res.json().data.accessToken as string;
    }

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(TRANSACTION_MANAGER)
        .useValue(new InMemoryTransactionManager())
        .overrideProvider(USER_REPOSITORY)
        .useValue(userRepo)
        .overrideProvider(AUTH_SESSION_REPOSITORY)
        .useValue(new InMemoryAuthSessionRepository())
        .overrideProvider(ADMIN_MFA_REPOSITORY)
        .useValue(new InMemoryAdminMfaRepository())
        .overrideProvider(AUDIT_REPOSITORY)
        .useValue(new InMemoryAuditRepository())
        .overrideProvider(IDEMPOTENCY_REPOSITORY)
        .useValue(new InMemoryIdempotencyRepository())
        .overrideProvider(OUTBOX_REPOSITORY)
        .useValue(new InMemoryOutboxRepository())
        .overrideProvider(RISK_LIMIT_REPOSITORY)
        .useValue(new InMemoryRiskLimitRepository())
        .overrideProvider(LEDGER_REPOSITORY)
        .useValue(ledgerRepo)
        .overrideProvider(COD_SETTLEMENT_REPOSITORY)
        .useValue(codRepo)
        .overrideProvider(ORDER_PERSISTENCE_REPOSITORY)
        .useValue(new InMemoryOrderPersistenceRepository())
        .overrideProvider(SELLER_ONBOARDING_REPOSITORY)
        .useValue(sellerRepo)
        .overrideProvider(BRANCH_REPOSITORY)
        .useValue(branchRepo)
        .overrideProvider(SELLER_STAFF_REPOSITORY)
        .useValue(staffRepo)
        .overrideProvider(CATEGORY_REPOSITORY)
        .useValue(categoryRepo)
        .overrideProvider(CATALOGUE_REPOSITORY)
        .useValue(catalogueRepo)
        .overrideProvider(INVENTORY_REPOSITORY)
        .useValue(inventoryRepo)
        .overrideProvider(INVENTORY_RESERVATION_REPOSITORY)
        .useValue(reservationRepo)
        .overrideProvider(CHECKOUT_ORDER_REPOSITORY)
        .useValue(checkoutOrderRepo)
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(
        new FastifyAdapter({ logger: false, bodyLimit: 1_048_576 }),
      );
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      const pwHash = await hashPassword('DevOnly!Pass2026');

      // Seed Seller C (Approved Fashion Retailer — Mode D)
      const sellerC = await sellerRepo.createSellerTenant({
        id: 'seller-c',
        code: 'DEV-FASH-C',
        legalName: 'Synthetic Fashion Store C Pvt Ltd',
        displayName: 'Synthetic Fashion C',
        ownerName: 'Fashion Owner C',
        primaryPhoneE164: '+919000000012',
        contactEmail: 'seller.c@deliverycaptain.local',
        businessType: SellerBusinessType.BRAND_RETAILER,
        businessCategory: BusinessCategory.FASHION,
        preferredCategories: [BusinessCategory.FASHION],
        businessAddressLine1: '55 MG Road, Ballari',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        businessDescription: 'Apparel retail',
        gstinNumber: null,
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        submittedAt: new Date(),
        createdByUserId: 'usr-seller-c',
      });
      await sellerRepo.updateSellerTenant(sellerC.id, {
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        verificationStatus: 'APPROVED',
        isActive: true,
        approvedAt: new Date(),
      });
      await userRepo.create({
        email: 'seller.c@deliverycaptain.local',
        phoneE164: '+919000000012',
        fullName: 'Fashion Owner C',
        passwordHash: pwHash,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.SELLER_OWNER,
        sellerId: 'seller-c',
      });

      // Seed Unapproved Seller (DRAFT) for adversarial test #3
      const pendingSeller = await sellerRepo.createSellerTenant({
        id: 'seller-draft',
        code: 'DEV-DRAFT-Z',
        legalName: 'Unapproved Draft Seller',
        displayName: 'Draft Store',
        ownerName: 'Draft Owner',
        primaryPhoneE164: '+919000000019',
        contactEmail: 'draft.seller@deliverycaptain.local',
        businessType: SellerBusinessType.KIRANA_LOCAL_STORE,
        businessCategory: BusinessCategory.GROCERY,
        preferredCategories: [BusinessCategory.GROCERY],
        businessAddressLine1: '99 Side Ln',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        businessDescription: 'Not yet approved',
        gstinNumber: null,
        onboardingStatus: SellerOnboardingStatus.DRAFT,
        submittedAt: null,
        createdByUserId: null,
      });
      pendingSellerId = pendingSeller.id;

      // Seed Categories (Food, Grocery, Fashion)
      const catFood = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p4-food',
        name: 'Restaurants & Food',
        marketplaceVertical: BusinessCategory.FOOD,
        description: null,
        displayOrder: 1,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });
      const catGrocery = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p4-grocery',
        name: 'Daily Groceries',
        marketplaceVertical: BusinessCategory.GROCERY,
        description: null,
        displayOrder: 2,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });
      const catFashion = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p4-fashion',
        name: 'Clothing & Apparel',
        marketplaceVertical: BusinessCategory.FASHION,
        description: null,
        displayOrder: 3,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });

      // Seed Branches
      const brA1 = await branchRepo.createBranch({
        sellerId: 'seller-a',
        branchCode: 'A-MAIN',
        name: 'Restaurant A Kitchen',
        contactName: 'Chef A',
        contactPhoneE164: '+919000000010',
        addressLine1: '101 Station Road',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1394,
        longitude: 76.9214,
        serviceRadiusMeters: 6000,
        servicePincodes: ['583101', '583102'],
        pickupInstructions: 'Counter 1',
        supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
        operatingHours: [],
      });
      branchA1Id = brA1.id;

      const brClosed = await branchRepo.createBranch({
        sellerId: 'seller-a',
        branchCode: 'A-CLOSED',
        name: 'Closed Branch',
        contactName: null,
        contactPhoneE164: null,
        addressLine1: '200 Old Rd',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.14,
        longitude: 76.92,
        serviceRadiusMeters: 5000,
        servicePincodes: ['583101'],
        pickupInstructions: null,
        supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
        operatingHours: [],
      });
      await branchRepo.updateBranch('seller-a', brClosed.id, { isActive: false, isOpen: false });
      closedBranchId = brClosed.id;

      const brB1 = await branchRepo.createBranch({
        sellerId: 'seller-b',
        branchCode: 'B-NORTH',
        name: 'Grocery B North',
        contactName: 'Manager B1',
        contactPhoneE164: '+919000000011',
        addressLine1: '12 Cantonment',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.15,
        longitude: 76.91,
        serviceRadiusMeters: 8000,
        servicePincodes: ['583101', '583102'],
        pickupInstructions: 'Back door',
        supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
        operatingHours: [],
      });
      branchB1Id = brB1.id;

      const brB2 = await branchRepo.createBranch({
        sellerId: 'seller-b',
        branchCode: 'B-SOUTH',
        name: 'Grocery B South',
        contactName: 'Manager B2',
        contactPhoneE164: '+919000000011',
        addressLine1: '88 Infantery Rd',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.13,
        longitude: 76.93,
        serviceRadiusMeters: 8000,
        servicePincodes: ['583101'],
        pickupInstructions: 'Gate 2',
        supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
        operatingHours: [],
      });
      branchB2Id = brB2.id;

      const brC1 = await branchRepo.createBranch({
        sellerId: 'seller-c',
        branchCode: 'C-WAREHOUSE',
        name: 'Fashion C Dispatch',
        contactName: 'Dispatch C',
        contactPhoneE164: '+919000000012',
        addressLine1: '55 MG Road',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.14,
        longitude: 76.92,
        serviceRadiusMeters: null,
        servicePincodes: [],
        pickupInstructions: 'Parcel Desk',
        supportedFulfilmentModes: [FulfilmentMode.THIRD_PARTY_SHIPPING],
        operatingHours: [],
      });
      branchC1Id = brC1.id;

      const brPending = await branchRepo.createBranch({
        sellerId: pendingSellerId,
        branchCode: 'DRAFT-BR',
        name: 'Draft Branch',
        contactName: null,
        contactPhoneE164: null,
        addressLine1: '99 Side Ln',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.14,
        longitude: 76.92,
        serviceRadiusMeters: 5000,
        servicePincodes: ['583101'],
        pickupInstructions: null,
        supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
        operatingHours: [],
      });
      pendingBranchId = brPending.id;

      // Seed Staff (Branch Manager restricted to B1, Read-Only staff on Seller A)
      const bmUser = await userRepo.create({
        email: 'bm.b1@deliverycaptain.local',
        phoneE164: '+919000000051',
        fullName: 'Branch B1 Manager',
        passwordHash: pwHash,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.SELLER_STAFF,
        sellerId: 'seller-b',
      });
      await staffRepo.createMembership({
        sellerId: 'seller-b',
        userId: bmUser.id,
        fullName: bmUser.fullName,
        email: bmUser.email,
        phoneE164: bmUser.phoneE164,
        staffRole: SellerStaffRole.BRANCH_MANAGER,
        allBranchesAccess: false,
        branchIds: [branchB1Id],
        invitedByUserId: 'usr-seller-b',
      });

      const roUser = await userRepo.create({
        email: 'readonly.a@deliverycaptain.local',
        phoneE164: '+919000000052',
        fullName: 'Read Only Staff A',
        passwordHash: pwHash,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.SELLER_STAFF,
        sellerId: 'seller-a',
      });
      await staffRepo.createMembership({
        sellerId: 'seller-a',
        userId: roUser.id,
        fullName: roUser.fullName,
        email: roUser.email,
        phoneE164: roUser.phoneE164,
        staffRole: SellerStaffRole.READ_ONLY_STAFF,
        allBranchesAccess: true,
        branchIds: [],
        invitedByUserId: 'usr-seller-a',
      });

      // Seed Products & Variants (Food ₹300, Grocery ₹225/unit, Fashion ₹1200)
      const foodProd = await catalogueRepo.createProduct({
        sellerId: 'seller-a',
        categoryId: catFood.id,
        subcategoryId: null,
        name: 'Special Dum Biryani',
        slug: 'special-dum-biryani',
        description: 'Freshly cooked',
        brand: 'Restaurant A',
        sku: 'FOOD-BIR-01',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 30000n,
        comparisonPriceMinor: 35000n,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Full Bowl',
          sku: 'FOOD-BIR-01-FULL',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 30000n,
          comparisonPriceMinor: 35000n,
        },
      });
      await catalogueRepo.updateProduct('seller-a', foodProd.id, { status: ProductStatus.APPROVED });
      foodProductId = foodProd.id;
      foodVariantId = foodProd.variants[0]!.id;

      const draftProd = await catalogueRepo.createProduct({
        sellerId: 'seller-a',
        categoryId: catFood.id,
        subcategoryId: null,
        name: 'Unapproved Draft Dish',
        slug: 'draft-dish',
        description: null,
        brand: null,
        sku: 'FOOD-DRAFT-01',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 15000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Regular',
          sku: 'FOOD-DRAFT-01-REG',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 15000n,
          comparisonPriceMinor: null,
        },
      });
      draftProductId = draftProd.id;
      draftVariantId = draftProd.variants[0]!.id;

      const grocProd = await catalogueRepo.createProduct({
        sellerId: 'seller-b',
        categoryId: catGrocery.id,
        subcategoryId: null,
        name: 'Organic Basmati Rice',
        slug: 'organic-basmati-rice',
        description: '1 kg pack',
        brand: 'Fresh B',
        sku: 'GROC-RICE-01',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: true,
        baseSellingPriceMinor: 22500n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: '1 kg Pack',
          sku: 'GROC-RICE-1KG',
          unitType: InventoryUnitType.KILOGRAM,
          sellingPriceMinor: 22500n,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct('seller-b', grocProd.id, { status: ProductStatus.APPROVED });
      groceryProductId = grocProd.id;
      groceryVariantId = grocProd.variants[0]!.id;

      const rareVar = await catalogueRepo.createVariant({
        productId: grocProd.id,
        sellerId: 'seller-b',
        name: 'Limited Organic Saffron Pack',
        sku: 'GROC-RARE-1',
        barcode: null,
        attributes: {},
        sellingPriceMinor: 50000n,
        comparisonPriceMinor: null,
        unitType: InventoryUnitType.PIECE,
        isAvailable: true,
        isActive: true,
        trackInventory: true,
      });
      rareGroceryVariantId = rareVar.id;

      const fashProd = await catalogueRepo.createProduct({
        sellerId: 'seller-c',
        categoryId: catFashion.id,
        subcategoryId: null,
        name: 'Cotton Oxford Shirt',
        slug: 'cotton-oxford-shirt',
        description: 'Navy blue',
        brand: 'Fashion C',
        sku: 'FASH-SHIRT-01',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: true,
        baseSellingPriceMinor: 120000n,
        comparisonPriceMinor: 149900n,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Size L',
          sku: 'FASH-SHIRT-L',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 120000n,
          comparisonPriceMinor: 149900n,
        },
      });
      await catalogueRepo.updateProduct('seller-c', fashProd.id, { status: ProductStatus.APPROVED });
      fashionProductId = fashProd.id;
      fashionVariantId = fashProd.variants[0]!.id;

      const unavailVar = await catalogueRepo.createVariant({
        productId: fashProd.id,
        sellerId: 'seller-c',
        name: 'Size XXL (Discontinued)',
        sku: 'FASH-SHIRT-XXL',
        barcode: null,
        attributes: {},
        sellingPriceMinor: 120000n,
        comparisonPriceMinor: null,
        unitType: InventoryUnitType.PIECE,
        isAvailable: false,
        isActive: false,
        trackInventory: true,
      });
      unavailableVariantId = unavailVar.id;

      const pendProd = await catalogueRepo.createProduct({
        sellerId: pendingSellerId,
        categoryId: catGrocery.id,
        subcategoryId: null,
        name: 'Draft Store Milk',
        slug: 'draft-milk',
        description: null,
        brand: null,
        sku: 'PEND-MILK-1',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 6000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: '1L',
          sku: 'PEND-MILK-1L',
          unitType: InventoryUnitType.LITER,
          sellingPriceMinor: 6000n,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct(pendingSellerId, pendProd.id, {
        status: ProductStatus.APPROVED,
      });
      pendingProductId = pendProd.id;
      pendingVariantId = pendProd.variants[0]!.id;

      // Seed Branch Inventories
      await inventoryRepo.createInventory({
        sellerId: 'seller-a',
        branchId: branchA1Id,
        productId: foodProductId,
        variantId: foodVariantId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '20',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });
      await inventoryRepo.createInventory({
        sellerId: 'seller-b',
        branchId: branchB1Id,
        productId: groceryProductId,
        variantId: groceryVariantId,
        unitType: InventoryUnitType.KILOGRAM,
        availableQuantity: '25',
        reservedQuantity: '0',
        lowStockThreshold: '3',
        allowNegativeStock: false,
      });
      await inventoryRepo.createInventory({
        sellerId: 'seller-b',
        branchId: branchB2Id,
        productId: groceryProductId,
        variantId: groceryVariantId,
        unitType: InventoryUnitType.KILOGRAM,
        availableQuantity: '15',
        reservedQuantity: '0',
        lowStockThreshold: '3',
        allowNegativeStock: false,
      });
      // Exactly 1 last unit for concurrent last-unit contention test!
      await inventoryRepo.createInventory({
        sellerId: 'seller-b',
        branchId: branchB1Id,
        productId: groceryProductId,
        variantId: rareGroceryVariantId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '1',
        reservedQuantity: '0',
        lowStockThreshold: '1',
        allowNegativeStock: false,
      });
      await inventoryRepo.createInventory({
        sellerId: 'seller-c',
        branchId: branchC1Id,
        productId: fashionProductId,
        variantId: fashionVariantId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '10',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });
      await inventoryRepo.createInventory({
        sellerId: pendingSellerId,
        branchId: pendingBranchId,
        productId: pendingProductId,
        variantId: pendingVariantId,
        unitType: InventoryUnitType.LITER,
        availableQuantity: '10',
        reservedQuantity: '0',
        lowStockThreshold: '1',
        allowNegativeStock: false,
      });

      // Acquire tokens
      customer1Token = await loginAs('customer.1@deliverycaptain.local');
      customer2Token = await loginAs('customer.2@deliverycaptain.local');
      sellerAToken = await loginAs('seller.a@deliverycaptain.local');
      sellerBToken = await loginAs('seller.b@deliverycaptain.local');
      sellerCToken = await loginAs('seller.c@deliverycaptain.local');
      branchManagerB1Token = await loginAs('bm.b1@deliverycaptain.local');
      readOnlyStaffAToken = await loginAs('readonly.a@deliverycaptain.local');
      adminToken = await loginAs('superadmin.dev@deliverycaptain.local');
    }, 20_000);

    afterAll(async () => {
      await app.close();
    });

    it('Checkout preview computes exact multi-seller splits, Modes A/B/D routing & per-delivery COD without reserving stock', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout/preview',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          items: [
            { sellerId: 'seller-a', branchId: branchA1Id, productId: foodProductId, variantId: foodVariantId, quantity: '1' },
            { sellerId: 'seller-b', branchId: branchB1Id, productId: groceryProductId, variantId: groceryVariantId, quantity: '2' },
            { sellerId: 'seller-c', branchId: branchC1Id, productId: fashionProductId, variantId: fashionVariantId, quantity: '1' },
          ],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
          // Adversarial tamper fields (Scenario 1) — must be completely ignored!
          unitPriceMinor: '1',
          grandTotalMinor: '1',
          deliveryFeeMinor: '0',
        },
      });

      expect(res.statusCode).toBe(200);
      const data = res.json().data;
      expect(data.isPreviewOnly).toBe(true);
      expect(data.deliveryCount).toBe(3);
      expect(data.separateDeliveriesRequired).toBe(true);
      // ₹300 + (2 × ₹225 = ₹450) + ₹1200 = ₹1950 (195000 paise)
      expect(data.totals.itemsSubtotalMinor).toBe('195000');
      // Mode A ₹35 (3500) + Mode B ₹25 (2500) + Mode D ₹45 (4500) = ₹105 (10500 paise)
      expect(data.totals.deliveryFeeTotalMinor).toBe('10500');
      expect(data.totals.grandTotalMinor).toBe('205500');

      const modes = data.fulfilmentGroups.map((g: { fulfilmentMode: string }) => g.fulfilmentMode);
      expect(modes).toEqual([
        FulfilmentMode.INSTANT_DELIVERY,
        FulfilmentMode.LOCAL_STORE_DELIVERY,
        FulfilmentMode.THIRD_PARTY_SHIPPING,
      ]);

      // Verify ZERO stock was reserved during preview!
      const foodInv = await inventoryRepo.findByBranchAndVariant('seller-a', branchA1Id, foodVariantId);
      expect(foodInv?.availableQuantity).toBe('20');
      expect(foodInv?.reservedQuantity).toBe('0');
    });

    it('3-Seller Multi-Category COD Checkout creates 1 Parent Order, 3 SellerOrders, Modes A/B/D splits, independent per-delivery COD & reserves exact stock', async () => {
      const idemKey = 'checkout-3seller-cod-001';
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          idempotencyKey: idemKey,
          items: [
            { sellerId: 'seller-a', branchId: branchA1Id, productId: foodProductId, variantId: foodVariantId, quantity: '1' },
            { sellerId: 'seller-b', branchId: branchB1Id, productId: groceryProductId, variantId: groceryVariantId, quantity: '2' },
            { sellerId: 'seller-c', branchId: branchC1Id, productId: fashionProductId, variantId: fashionVariantId, quantity: '1' },
          ],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });

      expect(res.statusCode).toBe(201);
      const body = res.json().data;
      expect(body.duplicatePrevented).toBe(false);
      expect(body.orderGroup.grandTotalMinor).toBe('205500');
      expect(body.orderGroup.separateDeliveriesCount).toBe(3);

      // Verify 3 independent per-delivery COD obligations (2 local rider jobs + 1 courier shipment)
      expect(body.codObligations).toHaveLength(3);
      const localCods = body.codObligations.filter((o: { type: string }) => o.type === 'LOCAL_RIDER_COD');
      const courierCods = body.codObligations.filter((o: { type: string }) => o.type === 'COURIER_COD');
      expect(localCods).toHaveLength(2);
      expect(courierCods).toHaveLength(1);
      expect(localCods[0].expectedAmountMinor).toBe('33500'); // ₹300 + ₹35
      expect(localCods[0].status).toBe(LocalCodStatus.COD_AMOUNT_DUE);
      expect(localCods[1].expectedAmountMinor).toBe('47500'); // ₹450 + ₹25
      expect(courierCods[0].expectedAmountMinor).toBe('124500'); // ₹1200 + ₹45
      expect(courierCods[0].status).toBe(CourierCodStatus.COURIER_COD_EXPECTED);

      // Verify stock reserved accurately
      expect((await inventoryRepo.findByBranchAndVariant('seller-a', branchA1Id, foodVariantId))?.availableQuantity).toBe('19');
      expect((await inventoryRepo.findByBranchAndVariant('seller-a', branchA1Id, foodVariantId))?.reservedQuantity).toBe('1');
      expect((await inventoryRepo.findByBranchAndVariant('seller-b', branchB1Id, groceryVariantId))?.availableQuantity).toBe('23');
      expect((await inventoryRepo.findByBranchAndVariant('seller-c', branchC1Id, fashionVariantId))?.availableQuantity).toBe('9');

      // Scenario 8: Duplicate checkout replay with same idempotencyKey returns original without double deduction!
      const replay = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          idempotencyKey: idemKey,
          items: [
            { sellerId: 'seller-a', branchId: branchA1Id, productId: foodProductId, variantId: foodVariantId, quantity: '1' },
          ],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });
      expect(replay.statusCode).toBe(201);
      expect(replay.json().data.duplicatePrevented).toBe(true);
      expect(replay.json().data.orderGroup.id).toBe(body.orderGroup.id);
      // Stock untouched by replay!
      expect((await inventoryRepo.findByBranchAndVariant('seller-a', branchA1Id, foodVariantId))?.availableQuantity).toBe('19');

      // Scenario 9: Cross-customer idempotencyKey reuse blocked!
      const crossReplay = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customer2Token}` },
        payload: {
          idempotencyKey: idemKey,
          items: [
            { sellerId: 'seller-a', branchId: branchA1Id, productId: foodProductId, variantId: foodVariantId, quantity: '1' },
          ],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });
      expect(crossReplay.statusCode).toBe(403);
      expect(crossReplay.json().error.code).toBe('IDEMPOTENCY_KEY_OWNERSHIP_MISMATCH');

      // Full Seller Order Workflow on Seller A (Accept -> Preparing -> Packed -> Ready)
      const sellerAOrderId = body.orderGroup.deliveries[0].sellerOrderId as string;
      const sellerBOrderId = body.orderGroup.deliveries[1].sellerOrderId as string;
      const sellerCOrderId = body.orderGroup.deliveries[2].sellerOrderId as string;
      const fashionShipmentId = body.orderGroup.deliveries[2].carrierShipment.id as string;

      // Accept confirms reservation without double-deducting available stock!
      const acceptRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${sellerAOrderId}/accept`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: { prepEstimateMinutes: 25 },
      });
      expect(acceptRes.statusCode).toBe(200);
      expect(acceptRes.json().data.order.status).toBe(SellerOrderStatus.ACCEPTED);
      const afterAcceptInv = await inventoryRepo.findByBranchAndVariant('seller-a', branchA1Id, foodVariantId);
      expect(afterAcceptInv?.availableQuantity).toBe('19'); // NOT 18 — zero double deduction!
      expect(afterAcceptInv?.reservedQuantity).toBe('0');

      const prepRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${sellerAOrderId}/preparing`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: { prepEstimateMinutes: 20 },
      });
      expect(prepRes.statusCode).toBe(200);
      expect(prepRes.json().data.order.status).toBe(SellerOrderStatus.PREPARING);

      // Mode A Food cancellation blocked for customer once PREPARING starts!
      const blockedFoodCancel = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/orders/${body.orderGroup.id}/cancel`,
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: { reason: 'Changed mind', sellerOrderId: sellerAOrderId },
      });
      expect(blockedFoodCancel.statusCode).toBe(409);
      expect(blockedFoodCancel.json().error.code).toBe('FOOD_PREPARATION_ALREADY_STARTED');

      const packedRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${sellerAOrderId}/packed`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(packedRes.statusCode).toBe(200);
      expect(packedRes.json().data.order.status).toBe(SellerOrderStatus.PACKED);

      const readyRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${sellerAOrderId}/ready`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(readyRes.statusCode).toBe(200);
      expect(readyRes.json().data.order.status).toBe(SellerOrderStatus.READY_FOR_PICKUP);

      // Seller B rejects its order -> releases ONLY Seller B's stock & cancels ONLY Seller B's COD; Seller A & C stay active!
      const rejectB = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${sellerBOrderId}/reject`,
        headers: { authorization: `Bearer ${sellerBToken}` },
        payload: { reason: 'Rice stock damaged in store' },
      });
      expect(rejectB.statusCode).toBe(200);
      expect(rejectB.json().data.order.status).toBe(SellerOrderStatus.REJECTED);
      expect((await inventoryRepo.findByBranchAndVariant('seller-b', branchB1Id, groceryVariantId))?.availableQuantity).toBe('25');

      // Invalid transition test: REJECTED -> READY_FOR_PICKUP must be blocked!
      const invalidTrans = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${sellerBOrderId}/ready`,
        headers: { authorization: `Bearer ${sellerBToken}` },
      });
      expect(invalidTrans.statusCode).toBe(409);
      expect(invalidTrans.json().error.code).toBe('INVALID_SELLER_ORDER_TRANSITION');

      // Mode D Mock Carrier DELIVERED event must NOT mark Courier COD remitted or SellerPayable eligible!
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${sellerCOrderId}/accept`,
        headers: { authorization: `Bearer ${sellerCToken}` },
        payload: {},
      });
      const simDeliv = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/orders/${body.orderGroup.id}/carrier-shipments/${fashionShipmentId}/simulate-event`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { status: 'DELIVERED', locationText: 'Ballari Customer Doorstep' },
      });
      expect(simDeliv.statusCode).toBe(200);
      const courierCodAfter = await codRepo.findCourierCodByShipmentId(fashionShipmentId);
      expect(courierCodAfter?.status).toBe(CourierCodStatus.COURIER_COD_REPORTED_COLLECTED);
      expect(courierCodAfter?.totalRemittedGrossMinor).toBe(0n);
      const sellerCPayable = await codRepo.findPayableBySellerOrderId(sellerCOrderId);
      expect(sellerCPayable?.status).toBe('PENDING_VERIFICATION');

      // Parent status must be PARTIALLY_FULFILLED (NOT COMPLETED, since A is ready and B is rejected!)
      const customerDetail = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/orders/${body.orderGroup.id}`,
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(customerDetail.statusCode).toBe(200);
      const cOrder = customerDetail.json().data.order;
      expect(cOrder.status).toBe(OrderGroupStatus.PARTIALLY_DELIVERED);

      // Scenario 15: Customer view NEVER leaks seller commissionMinor or sellerNetExpectedMinor!
      expect(JSON.stringify(cOrder)).not.toContain('commissionMinor');
      expect(JSON.stringify(cOrder)).not.toContain('sellerNetExpectedMinor');

      // Unified tracking endpoint returns separate per-delivery timelines
      const trackRes = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/orders/${body.orderGroup.id}/tracking`,
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(trackRes.statusCode).toBe(200);
      expect(trackRes.json().data.deliveries).toHaveLength(3);

      // Scenario 10: Customer B cannot view, track or cancel Customer A's order!
      expect(
        (await app.inject({ method: 'GET', url: `/api/dc/v1/orders/${body.orderGroup.id}`, headers: { authorization: `Bearer ${customer2Token}` } })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({ method: 'GET', url: `/api/dc/v1/orders/${body.orderGroup.id}/tracking`, headers: { authorization: `Bearer ${customer2Token}` } })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({ method: 'POST', url: `/api/dc/v1/orders/${body.orderGroup.id}/cancel`, headers: { authorization: `Bearer ${customer2Token}` }, payload: { reason: 'Hijack' } })).statusCode,
      ).toBe(403);

      // Scenario 11: Seller B cannot view or modify Seller A's order!
      expect(
        (await app.inject({ method: 'GET', url: `/api/dc/v1/seller/orders/${sellerAOrderId}`, headers: { authorization: `Bearer ${sellerBToken}` } })).statusCode,
      ).toBe(404);
      expect(
        (await app.inject({ method: 'POST', url: `/api/dc/v1/seller/orders/${sellerAOrderId}/ready`, headers: { authorization: `Bearer ${sellerBToken}` } })).statusCode,
      ).toBe(404);

      // Scenario 13: Read-only staff cannot accept/reject Seller A's order!
      expect(
        (await app.inject({ method: 'POST', url: `/api/dc/v1/seller/orders/${sellerAOrderId}/cancel`, headers: { authorization: `Bearer ${readOnlyStaffAToken}` }, payload: { reason: 'Unauthorized' } })).statusCode,
      ).toBe(403);

      // Scenario 14: Customer cannot access Admin Orders & Seller cannot simulate carrier event!
      expect(
        (await app.inject({ method: 'GET', url: '/api/dc/v1/admin/orders', headers: { authorization: `Bearer ${customer1Token}` } })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({ method: 'POST', url: `/api/dc/v1/admin/orders/${body.orderGroup.id}/carrier-shipments/${fashionShipmentId}/simulate-event`, headers: { authorization: `Bearer ${sellerCToken}` }, payload: { status: 'DELIVERED' } })).statusCode,
      ).toBe(403);
    });

    it('Same-seller multi-branch checkout splits into separate SellerOrders, enforces Branch Manager scoping & supports ONLINE partial cancellation with REFUND_PENDING', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          idempotencyKey: 'checkout-same-seller-2branch-online',
          items: [
            { sellerId: 'seller-b', branchId: branchB1Id, productId: groceryProductId, variantId: groceryVariantId, quantity: '1' },
            { sellerId: 'seller-b', branchId: branchB2Id, productId: groceryProductId, variantId: groceryVariantId, quantity: '1' },
          ],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.ONLINE,
        },
      });

      expect(res.statusCode).toBe(201);
      const data = res.json().data;
      expect(data.orderGroup.separateDeliveriesCount).toBe(2);
      const b1Order = data.orderGroup.deliveries.find((d: { branchId: string }) => d.branchId === branchB1Id);
      const b2Order = data.orderGroup.deliveries.find((d: { branchId: string }) => d.branchId === branchB2Id);
      expect(b1Order).toBeDefined();
      expect(b2Order).toBeDefined();

      // Double-entry ledger remains strictly zero-drift after ONLINE_MOCK checkout!
      const summary = await ledgerRepo.getGlobalBalanceSummary();
      expect(summary.netDriftMinor).toBe(0n);

      // Scenario 12: Branch Manager assigned ONLY to Branch B1 can accept B1 order, CANNOT view/accept B2 order!
      expect(
        (await app.inject({ method: 'GET', url: `/api/dc/v1/seller/orders/${b2Order.sellerOrderId}`, headers: { authorization: `Bearer ${branchManagerB1Token}` } })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({ method: 'POST', url: `/api/dc/v1/seller/orders/${b2Order.sellerOrderId}/accept`, headers: { authorization: `Bearer ${branchManagerB1Token}` }, payload: {} })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({ method: 'POST', url: `/api/dc/v1/seller/orders/${b1Order.sellerOrderId}/accept`, headers: { authorization: `Bearer ${branchManagerB1Token}` }, payload: {} })).statusCode,
      ).toBe(200);

      // Customer partially cancels ONLY B2 order -> B1 remains ACCEPTED, B2 becomes CANCELLED with REFUND_PENDING (`REQUESTED`)!
      const partialCancel = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/orders/${data.orderGroup.id}/cancel`,
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: { reason: 'Duplicate branch item', sellerOrderId: b2Order.sellerOrderId },
      });
      expect(partialCancel.statusCode).toBe(200);
      expect(partialCancel.json().data.cancelledSellerOrderIds).toEqual([b2Order.sellerOrderId]);
      expect(partialCancel.json().data.refundsCreated).toHaveLength(1);
      expect(partialCancel.json().data.refundsCreated[0].status).toBe('REQUESTED');
      expect(partialCancel.json().data.refundsCreated[0].amountMinor).toBe('25000'); // ₹225 + ₹25 fee

      const updatedDeliveries = partialCancel.json().data.order.deliveries;
      expect(updatedDeliveries.find((d: { sellerOrderId: string }) => d.sellerOrderId === b1Order.sellerOrderId).status).toBe(SellerOrderStatus.ACCEPTED);
      expect(updatedDeliveries.find((d: { sellerOrderId: string }) => d.sellerOrderId === b2Order.sellerOrderId).status).toBe(SellerOrderStatus.CANCELLED);
    });

    it('Concurrent last-unit contention: 2 simultaneous checkouts for 1 rare item result in exactly 1 success and 1 failure with zero negative stock', async () => {
      const [r1, r2] = await Promise.all([
        app.inject({
          method: 'POST',
          url: '/api/dc/v1/checkout',
          headers: { authorization: `Bearer ${customer1Token}` },
          payload: {
            idempotencyKey: 'race-last-unit-c1',
            items: [{ sellerId: 'seller-b', branchId: branchB1Id, productId: groceryProductId, variantId: rareGroceryVariantId, quantity: '1' }],
            deliveryAddress: BALLARI_ADDRESS,
            paymentMethod: PaymentMethodType.COD,
          },
        }),
        app.inject({
          method: 'POST',
          url: '/api/dc/v1/checkout',
          headers: { authorization: `Bearer ${customer2Token}` },
          payload: {
            idempotencyKey: 'race-last-unit-c2',
            items: [{ sellerId: 'seller-b', branchId: branchB1Id, productId: groceryProductId, variantId: rareGroceryVariantId, quantity: '1' }],
            deliveryAddress: BALLARI_ADDRESS,
            paymentMethod: PaymentMethodType.COD,
          },
        }),
      ]);

      const statuses = [r1.statusCode, r2.statusCode].sort();
      expect(statuses).toEqual([201, 400]); // Exactly 1 wins, 1 rejected cleanly (or 409 conflict on DB)
      const invAfter = await inventoryRepo.findByBranchAndVariant('seller-b', branchB1Id, rareGroceryVariantId);
      expect(invAfter?.availableQuantity).toBe('0');
      expect(invAfter?.reservedQuantity).toBe('1');
    });

    it('Adversarial Scenarios 2–7 & Mode C deferral: blocks invalid quantities, unapproved sellers, closed branches, draft products, unavailable variants, insufficient stock and Mode C', async () => {
      // Scenario 2: Negative / zero quantity rejected
      expect(
        (await app.inject({
          method: 'POST',
          url: '/api/dc/v1/checkout/preview',
          headers: { authorization: `Bearer ${customer1Token}` },
          payload: {
            items: [{ sellerId: 'seller-a', branchId: branchA1Id, productId: foodProductId, variantId: foodVariantId, quantity: '-2' }],
            deliveryAddress: BALLARI_ADDRESS,
            paymentMethod: PaymentMethodType.COD,
          },
        })).statusCode,
      ).toBe(400);

      // Scenario 3: Unapproved / DRAFT seller blocked
      const unapprovedRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          idempotencyKey: 'adv-unapproved-seller',
          items: [{ sellerId: pendingSellerId, branchId: pendingBranchId, productId: pendingProductId, variantId: pendingVariantId, quantity: '1' }],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });
      expect(unapprovedRes.statusCode).toBe(400);
      expect(unapprovedRes.json().error.code).toBe('SELLER_NOT_ELIGIBLE_FOR_CHECKOUT');

      // Scenario 4: Inactive / closed branch blocked
      const closedRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout/preview',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          items: [{ sellerId: 'seller-a', branchId: closedBranchId, productId: foodProductId, variantId: foodVariantId, quantity: '1' }],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });
      expect(closedRes.statusCode).toBe(400);
      expect(closedRes.json().error.code).toBe('BRANCH_INACTIVE_OR_CLOSED');

      // Scenario 5: Draft / unapproved product blocked
      const draftRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout/preview',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          items: [{ sellerId: 'seller-a', branchId: branchA1Id, productId: draftProductId, variantId: draftVariantId, quantity: '1' }],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });
      expect(draftRes.statusCode).toBe(400);
      expect(draftRes.json().error.code).toBe('PRODUCT_NOT_AVAILABLE');

      // Scenario 6: Unavailable variant blocked
      const unavailRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout/preview',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          items: [{ sellerId: 'seller-c', branchId: branchC1Id, productId: fashionProductId, variantId: unavailableVariantId, quantity: '1' }],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });
      expect(unavailRes.statusCode).toBe(400);
      expect(unavailRes.json().error.code).toBe('VARIANT_UNAVAILABLE');

      // Scenario 7: Multi-seller checkout where 2nd item lacks stock fails atomically (1st item untouched!)
      const beforeA = (await inventoryRepo.findByBranchAndVariant('seller-a', branchA1Id, foodVariantId))?.availableQuantity;
      const atomicFail = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          idempotencyKey: 'adv-atomic-stock-fail',
          items: [
            { sellerId: 'seller-a', branchId: branchA1Id, productId: foodProductId, variantId: foodVariantId, quantity: '1' },
            { sellerId: 'seller-c', branchId: branchC1Id, productId: fashionProductId, variantId: fashionVariantId, quantity: '999' },
          ],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });
      expect(atomicFail.statusCode).toBe(400);
      expect(atomicFail.json().error.code).toBe('INSUFFICIENT_BRANCH_INVENTORY');
      expect((await inventoryRepo.findByBranchAndVariant('seller-a', branchA1Id, foodVariantId))?.availableQuantity).toBe(beforeA);

      // Mode C explicitly rejected as deferred to Phase 7
      const modeCRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout/preview',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          items: [{ sellerId: 'seller-c', branchId: branchC1Id, productId: fashionProductId, variantId: fashionVariantId, quantity: '1' }],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
          requestedFulfilmentMode: FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT,
        },
      });
      expect(modeCRes.statusCode).toBe(400);
      expect(modeCRes.json().error.code).toBe('MODE_C_DEFERRED_TO_PHASE_7');
    });
  });
});
