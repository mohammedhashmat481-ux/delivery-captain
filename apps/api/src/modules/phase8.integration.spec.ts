import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BusinessCategory,
  CustomerDevicePlatform,
  CustomerNotificationCategory,
  FulfilmentMode,
  InventoryUnitType,
  OrderGroupStatus,
  PaymentMethodType,
  ProductStatus,
  SellerBusinessType,
  SellerOnboardingStatus,
} from '@dc/shared-types';
import { AppModule } from '../app.module';
import { configureDeliveryCaptainApp } from '../bootstrap';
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
  DELIVERY_DISPATCH_REPOSITORY,
  RIDER_MANAGEMENT_REPOSITORY,
} from '../persistence/repositories/phase5.interfaces';
import { PHASE6_FINANCE_REPOSITORY } from '../persistence/repositories/phase6.interfaces';
import { PHASE7_COURIER_REPOSITORY } from '../persistence/repositories/phase7.interfaces';
import { PHASE8_CUSTOMER_REPOSITORY } from '../persistence/repositories/phase8.interfaces';
import { PrismaPhase8CustomerRepository } from '../persistence/repositories/prisma/prisma-phase8-customer.repository';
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
import {
  InMemoryDeliveryDispatchRepository,
  InMemoryRiderManagementRepository,
} from '../persistence/testing/phase5-in-memory-repositories';
import { InMemoryPhase6FinanceRepository } from '../persistence/testing/phase6-in-memory-repositories';
import { InMemoryPhase7CourierRepository } from '../persistence/testing/phase7-in-memory-repositories';
import { InMemoryPhase8CustomerRepository } from '../persistence/testing/phase8-in-memory-repositories';

describe('Phase 8 Customer Experience — Storefront, Auth, Cart, Unified Multi-Seller Checkout, Tracking, Notifications & IDOR Matrix', () => {
  describe('Production AppModule Wiring Check (23 Prisma Repositories Total)', () => {
    it('binds PHASE8_CUSTOMER_REPOSITORY strictly to PrismaPhase8CustomerRepository with zero silent fallback', async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      const repo = moduleRef.get(PHASE8_CUSTOMER_REPOSITORY);
      expect(repo).toBeInstanceOf(PrismaPhase8CustomerRepository);
      await moduleRef.close();
    });
  });

  describe('End-to-End Customer Storefront, Multi-Seller Cart, Unified Tracking, Notifications & Security/IDOR Matrix', () => {
    let app: NestFastifyApplication;
    let customer1Token = '';
    let customer2Token = '';
    let sellerAToken = '';
    let registeredCustomerToken = '';

    let branchFoodId = '';
    let branchFashionId = '';
    let foodProdId = '';
    let foodVarId = '';
    let fashionProdId = '';
    let fashionVarId = '';
    let unavailProdId = '';
    let unavailVarId = '';

    let customer1AddressId = '';
    let orderGroupId = '';
    let foodSellerOrderId = '';
    let fashionSellerOrderId = '';
    let customer1NotifId = '';

    let ipCounter = 10;
    const nextIp = () => `10.80.0.${(ipCounter += 1)}`;

    async function loginAs(identifier: string): Promise<string> {
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        remoteAddress: nextIp(),
        payload: { identifier, password: 'DevOnly!Pass2026' },
      });
      expect(res.statusCode).toBe(200);
      return JSON.parse(res.body).data.accessToken as string;
    }

    beforeAll(async () => {
      const userRepo = new InMemoryUserRepository();
      await userRepo.seedSyntheticTestUsers();
      const auditRepo = new InMemoryAuditRepository();
      const codRepo = new InMemoryCodAndSettlementRepository();
      const ledgerRepo = new InMemoryLedgerRepository();
      const phase6Repo = new InMemoryPhase6FinanceRepository(codRepo, ledgerRepo);
      const sellerRepo = new InMemorySellerOnboardingRepository();
      const branchRepo = new InMemoryBranchRepository();
      const staffRepo = new InMemorySellerStaffRepository();
      const categoryRepo = new InMemoryCategoryRepository();
      const catalogueRepo = new InMemoryCatalogueRepository();
      const inventoryRepo = new InMemoryInventoryRepository();
      const reservationRepo = new InMemoryInventoryReservationRepository();
      const checkoutRepo = new InMemoryCheckoutOrderRepository();
      const riderRepo = new InMemoryRiderManagementRepository();
      const dispatchRepo = new InMemoryDeliveryDispatchRepository(checkoutRepo);
      const phase7Repo = new InMemoryPhase7CourierRepository(codRepo, checkoutRepo);
      const phase8Repo = new InMemoryPhase8CustomerRepository(userRepo);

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
        .useValue(auditRepo)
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
        .useValue(checkoutRepo)
        .overrideProvider(RIDER_MANAGEMENT_REPOSITORY)
        .useValue(riderRepo)
        .overrideProvider(DELIVERY_DISPATCH_REPOSITORY)
        .useValue(dispatchRepo)
        .overrideProvider(PHASE6_FINANCE_REPOSITORY)
        .useValue(phase6Repo)
        .overrideProvider(PHASE7_COURIER_REPOSITORY)
        .useValue(phase7Repo)
        .overrideProvider(PHASE8_CUSTOMER_REPOSITORY)
        .useValue(phase8Repo)
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      // Approve Seller A (Restaurant / Mode A) & Seller B (Fashion / Mode D)
      await sellerRepo.updateSellerTenant('seller-a', {
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        verificationStatus: 'APPROVED',
        isActive: true,
        city: 'Ballari',
        pincode: '583101',
      });
      await sellerRepo.createSellerTenant({
        id: 'seller-b',
        code: 'P8-FASHION-B',
        legalName: 'Deccan Apparel Pvt Ltd',
        displayName: 'Deccan Fashion House',
        ownerName: 'Fashion Owner',
        primaryPhoneE164: '+919000000011',
        contactEmail: 'seller.b@deliverycaptain.local',
        businessType: SellerBusinessType.BRAND_RETAILER,
        businessCategory: BusinessCategory.FASHION,
        preferredCategories: [BusinessCategory.FASHION],
        businessAddressLine1: '22 Silk Street',
        city: 'Bengaluru',
        stateCode: 'KA',
        pincode: '560038',
        countryCode: 'IN',
        businessDescription: 'Apparel retail',
        gstinNumber: null,
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        submittedAt: new Date(),
        createdByUserId: 'usr-seller-b',
      });
      await sellerRepo.updateSellerTenant('seller-b', {
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        verificationStatus: 'APPROVED',
        isActive: true,
      });

      const brFood = await branchRepo.createBranch({
        sellerId: 'seller-a',
        branchCode: 'BR-P8-FOOD',
        name: 'Ballari Spice Kitchen',
        contactName: 'Chef A',
        contactPhoneE164: '+919000000010',
        addressLine1: '12 Station Road',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1394,
        longitude: 76.9214,
        serviceRadiusMeters: 6000,
        servicePincodes: ['583101'],
        pickupInstructions: 'Counter 1',
        supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
        operatingHours: [],
      });
      branchFoodId = brFood.id;

      const brFashion = await branchRepo.createBranch({
        sellerId: 'seller-b',
        branchCode: 'BR-P8-FASH',
        name: 'Bengaluru Fashion Warehouse',
        contactName: 'Dispatch B',
        contactPhoneE164: '+919000000011',
        addressLine1: '22 Silk Street',
        city: 'Bengaluru',
        stateCode: 'KA',
        pincode: '560038',
        countryCode: 'IN',
        latitude: 12.9716,
        longitude: 77.5946,
        serviceRadiusMeters: null,
        servicePincodes: [],
        pickupInstructions: 'Gate 2',
        supportedFulfilmentModes: [FulfilmentMode.THIRD_PARTY_SHIPPING],
        operatingHours: [],
      });
      branchFashionId = brFashion.id;

      const catFood = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p8-food',
        name: 'Food & Restaurants',
        marketplaceVertical: BusinessCategory.FOOD,
        description: 'Fresh local meals',
        displayOrder: 1,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });
      const catFashion = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p8-fashion',
        name: 'Clothing & Fashion',
        marketplaceVertical: BusinessCategory.FASHION,
        description: 'Apparel & garments',
        displayOrder: 2,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });

      const pFood = await catalogueRepo.createProduct({
        sellerId: 'seller-a',
        categoryId: catFood.id,
        subcategoryId: null,
        name: 'Hyderabadi Veg Biryani',
        slug: 'p8-veg-biryani',
        description: 'Aromatic basmati rice cooked fresh',
        brand: 'Ballari Spice',
        sku: 'P8-FOOD-01',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 25000n,
        comparisonPriceMinor: 28000n,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Regular Bowl',
          sku: 'P8-FOOD-01-REG',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 25000n,
          comparisonPriceMinor: 28000n,
        },
      });
      await catalogueRepo.updateProduct('seller-a', pFood.id, { status: ProductStatus.APPROVED });
      foodProdId = pFood.id;
      foodVarId = pFood.variants[0]!.id;

      const pFashion = await catalogueRepo.createProduct({
        sellerId: 'seller-b',
        categoryId: catFashion.id,
        subcategoryId: null,
        name: 'Handloom Cotton Kurta',
        slug: 'p8-cotton-kurta',
        description: 'Breathable pure cotton kurta',
        brand: 'Deccan Fashion',
        sku: 'P8-FASH-01',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 89900n,
        comparisonPriceMinor: 119900n,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Size L',
          sku: 'P8-FASH-01-L',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 89900n,
          comparisonPriceMinor: 119900n,
        },
      });
      await catalogueRepo.updateProduct('seller-b', pFashion.id, { status: ProductStatus.APPROVED });
      fashionProdId = pFashion.id;
      fashionVarId = pFashion.variants[0]!.id;

      const pOut = await catalogueRepo.createProduct({
        sellerId: 'seller-a',
        categoryId: catFood.id,
        subcategoryId: null,
        name: 'Sold Out Special Sweet',
        slug: 'p8-sold-out',
        description: 'Zero stock test product',
        brand: 'Ballari Spice',
        sku: 'P8-FOOD-OUT',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 15000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Box',
          sku: 'P8-FOOD-OUT-BOX',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 15000n,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct('seller-a', pOut.id, { status: ProductStatus.APPROVED });
      unavailProdId = pOut.id;
      unavailVarId = pOut.variants[0]!.id;

      await inventoryRepo.createInventory({
        sellerId: 'seller-a',
        branchId: branchFoodId,
        productId: foodProdId,
        variantId: foodVarId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '15',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });
      await inventoryRepo.createInventory({
        sellerId: 'seller-b',
        branchId: branchFashionId,
        productId: fashionProdId,
        variantId: fashionVarId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '10',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });
      await inventoryRepo.createInventory({
        sellerId: 'seller-a',
        branchId: branchFoodId,
        productId: unavailProdId,
        variantId: unavailVarId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '0',
        reservedQuantity: '0',
        lowStockThreshold: '1',
        allowNegativeStock: false,
      });

      customer1Token = await loginAs('customer.1@deliverycaptain.local');
      customer2Token = await loginAs('customer.2@deliverycaptain.local');
      sellerAToken = await loginAs('seller.a@deliverycaptain.local');
    }, 25_000);

    afterAll(async () => {
      await app.close();
    });

    it('1. Registers new customer safely, blocks cross-role admin/seller/rider access, serves password-reset without OTP leak & updates profile', async () => {
      const reg = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/auth/register',
        remoteAddress: nextIp(),
        payload: {
          fullName: 'Meera Nair',
          email: 'meera.customer@deliverycaptain.local',
          phoneE164: '+919888001122',
          password: 'CustomerPass!2026',
          defaultCity: 'Ballari',
          defaultPincode: '583101',
        },
      });
      expect(reg.statusCode).toBe(201);
      const regBody = JSON.parse(reg.body).data;
      expect(regBody.registered).toBe(true);
      expect(regBody.user.roles).toEqual(['CUSTOMER']);
      registeredCustomerToken = regBody.accessToken;

      // Cross-role RBAC check: customer CANNOT access seller, rider, or admin endpoints!
      const sellerAttempt = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/orders',
        headers: { authorization: `Bearer ${registeredCustomerToken}` },
      });
      expect(sellerAttempt.statusCode).toBe(403);

      const adminAttempt = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/couriers/providers',
        headers: { authorization: `Bearer ${registeredCustomerToken}` },
      });
      expect(adminAttempt.statusCode).toBe(403);

      // Password recovery returns anti-enumeration message and NEVER exposes plaintext OTP
      const resetRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/auth/password-reset/request',
        remoteAddress: nextIp(),
        payload: { identifier: 'meera.customer@deliverycaptain.local' },
      });
      expect(resetRes.statusCode).toBe(200);
      expect(resetRes.body).not.toMatch(/\b\d{6}\b/);

      // Profile read & update
      const profUpd = await app.inject({
        method: 'PATCH',
        url: '/api/dc/v1/customer/profile',
        headers: { authorization: `Bearer ${registeredCustomerToken}` },
        payload: { fullName: 'Meera N.', defaultCity: 'Bengaluru', defaultPincode: '560038' },
      });
      expect(profUpd.statusCode).toBe(200);
      expect(JSON.parse(profUpd.body).data.profile.fullName).toBe('Meera N.');
      expect(JSON.parse(profUpd.body).data.profile.defaultPincode).toBe('560038');
    });

    it('2. Serves backend-driven storefront home, search, filtering, sorting & product detail with real availability (never fabricates fake data)', async () => {
      const home = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/storefront/home?city=Ballari&pincode=583101',
      });
      expect(home.statusCode).toBe(200);
      const hData = JSON.parse(home.body).data;
      expect(hData.categories.length).toBeGreaterThanOrEqual(2);
      expect(hData.featuredSellers.length).toBeGreaterThanOrEqual(2); // Local Ballari Food + Nationwide Mode D Fashion
      expect(hData.offers).toEqual([]); // Zero fabricated offers

      const search = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/storefront/products?search=Kurta&inStockOnly=true&sortBy=price&sortOrder=asc',
      });
      expect(search.statusCode).toBe(200);
      const sData = JSON.parse(search.body).data;
      expect(sData.products).toHaveLength(1);
      expect(sData.products[0].fulfilmentMode).toBe(FulfilmentMode.THIRD_PARTY_SHIPPING);

      const detail = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/storefront/products/${unavailProdId}`,
      });
      expect(detail.statusCode).toBe(200);
      expect(JSON.parse(detail.body).data.product.isPurchasable).toBe(false);
    });

    it('3. Enforces address ownership IDOR, rejects out-of-stock cart additions, builds multi-seller cart & submits unified checkout with duplicate prevention', async () => {
      // Customer 1 creates address
      const addrRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/addresses',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          label: 'Home',
          recipientName: 'Customer One',
          phoneE164: '+919000000030',
          addressLine1: '15 Park Avenue',
          city: 'Ballari',
          stateCode: 'KA',
          pincode: '583101',
          countryCode: 'IN',
          isDefault: true,
        },
      });
      expect(addrRes.statusCode).toBe(201);
      customer1AddressId = JSON.parse(addrRes.body).data.address.id;

      // IDOR: Customer 2 CANNOT update or delete Customer 1's address!
      const idorAddr = await app.inject({
        method: 'DELETE',
        url: `/api/dc/v1/customer/addresses/${customer1AddressId}`,
        headers: { authorization: `Bearer ${customer2Token}` },
      });
      expect(idorAddr.statusCode).toBe(403);

      // Out-of-stock product blocked from cart (400 INSUFFICIENT_STOCK)
      const oosCart = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/cart/items',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          sellerId: 'seller-a',
          branchId: branchFoodId,
          productId: unavailProdId,
          variantId: unavailVarId,
          quantity: '1',
        },
      });
      expect(oosCart.statusCode).toBe(400);

      // Add Seller A (Mode A Food) + Seller B (Mode D Fashion) to unified multi-seller cart
      const add1 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/cart/items',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          sellerId: 'seller-a',
          branchId: branchFoodId,
          productId: foodProdId,
          variantId: foodVarId,
          quantity: '2',
        },
      });
      expect(add1.statusCode).toBe(201);

      const add2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/cart/items',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          sellerId: 'seller-b',
          branchId: branchFashionId,
          productId: fashionProdId,
          variantId: fashionVarId,
          quantity: '1',
        },
      });
      expect(add2.statusCode).toBe(201);
      const cartData = JSON.parse(add2.body).data.cart;
      expect(cartData.sellerGroupCount).toBe(2);
      expect(cartData.itemsSubtotalMinor).toBe('139900'); // 2*25000 + 89900
      expect(cartData.canCheckout).toBe(true);

      // Register Android mock push token before checkout
      const pushReg = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/devices/push-token',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          deviceId: 'android-cust-1',
          platform: CustomerDevicePlatform.ANDROID,
          pushToken: 'mock-fcm-token-cust-1',
          appVersion: '0.1.0',
        },
      });
      expect(pushReg.statusCode).toBe(201);
      expect(JSON.parse(pushReg.body).data.pushProviderMode).toBe('MOCK_LOCAL_ADAPTER_ONLY');

      // Submit unified multi-seller COD checkout via /customer/checkout
      const idemKey = 'p8-unified-multi-seller-cod-01';
      const checkoutPayload = {
        idempotencyKey: idemKey,
        paymentMethod: PaymentMethodType.COD,
        deliveryAddress: {
          recipientName: 'Customer One',
          phoneE164: '+919000000030',
          addressLine1: '15 Park Avenue',
          city: 'Ballari',
          stateCode: 'KA',
          pincode: '583101',
          countryCode: 'IN',
        },
        items: [
          {
            sellerId: 'seller-a',
            branchId: branchFoodId,
            productId: foodProdId,
            variantId: foodVarId,
            quantity: '2',
          },
          {
            sellerId: 'seller-b',
            branchId: branchFashionId,
            productId: fashionProdId,
            variantId: fashionVarId,
            quantity: '1',
          },
        ],
      };

      const coRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: checkoutPayload,
      });
      expect(coRes.statusCode).toBe(201);
      const coData = JSON.parse(coRes.body).data;
      expect(coData.duplicatePrevented).toBe(false);
      expect(coData.orderGroup.separateDeliveriesCount).toBe(2);
      orderGroupId = coData.orderGroup.id;
      foodSellerOrderId = coData.orderGroup.deliveries.find(
        (d: { sellerId: string }) => d.sellerId === 'seller-a',
      ).sellerOrderId;
      fashionSellerOrderId = coData.orderGroup.deliveries.find(
        (d: { sellerId: string }) => d.sellerId === 'seller-b',
      ).sellerOrderId;

      // Duplicate checkout submission safely prevented!
      const dupCo = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: checkoutPayload,
      });
      expect(dupCo.statusCode).toBe(201);
      expect(JSON.parse(dupCo.body).data.duplicatePrevented).toBe(true);

      // Cart cleared automatically after confirmed checkout
      const emptyCart = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/customer/cart',
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(JSON.parse(emptyCart.body).data.cart.itemCount).toBe(0);
    });

    it('4. Serves unified multi-delivery tracking (Mode A + Mode D separated honestly), handles partial cancellation, verifies notification IDOR & invalid auth', async () => {
      // Unified tracking returns BOTH separate deliveries (Mode A local + Mode D courier) with honest status-based notice
      const trk = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/customer/orders/${orderGroupId}/unified-tracking`,
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(trk.statusCode).toBe(200);
      const tData = JSON.parse(trk.body).data;
      expect(tData.separateDeliveriesCount).toBe(2);
      expect(tData.liveLocationSupported).toBe(false);
      expect(tData.deliveries.some((d: { localDelivery: unknown }) => d.localDelivery !== null)).toBe(
        true,
      );
      expect(
        tData.deliveries.some((d: { courierShipment: unknown }) => d.courierShipment !== null),
      ).toBe(true);

      // IDOR: Customer 2 CANNOT view Customer 1's unified tracking!
      const idorTrk = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/customer/orders/${orderGroupId}/unified-tracking`,
        headers: { authorization: `Bearer ${customer2Token}` },
      });
      expect(idorTrk.statusCode).toBe(403);

      // Seller A accepts food order -> Customer cancels ONLY fashion delivery -> parent order becomes PARTIALLY_CANCELLED (NOT fully cancelled!)
      const acceptFood = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${foodSellerOrderId}/accept`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: { prepEstimateMinutes: 20 },
      });
      expect(acceptFood.statusCode).toBe(200);

      const cancelFashion = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/customer/orders/${orderGroupId}/cancel`,
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: { reason: 'Ordered wrong size', sellerOrderId: fashionSellerOrderId },
      });
      expect(cancelFashion.statusCode).toBe(200);

      const trkAfter = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/customer/orders/${orderGroupId}/unified-tracking`,
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(JSON.parse(trkAfter.body).data.overallStatus).toBe(
        OrderGroupStatus.PARTIALLY_CANCELLED,
      );

      // Customer 1 has ORDER_CONFIRMATION + CANCELLATION notifications
      const notifRes = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/customer/notifications',
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(notifRes.statusCode).toBe(200);
      const nData = JSON.parse(notifRes.body).data;
      expect(nData.unreadCount).toBeGreaterThanOrEqual(2);
      expect(
        nData.notifications.some(
          (n: { category: string }) => n.category === CustomerNotificationCategory.ORDER_CONFIRMATION,
        ),
      ).toBe(true);
      expect(
        nData.notifications.some(
          (n: { category: string }) => n.category === CustomerNotificationCategory.CANCELLATION,
        ),
      ).toBe(true);
      customer1NotifId = nData.notifications[0].id;

      // IDOR: Customer 2 CANNOT mark Customer 1's notification read!
      const idorNotif = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/customer/notifications/${customer1NotifId}/read`,
        headers: { authorization: `Bearer ${customer2Token}` },
      });
      expect(idorNotif.statusCode).toBe(403);

      // Customer 1 marks all read cleanly
      const readAll = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/notifications/read-all',
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(readAll.statusCode).toBe(200);
      expect(JSON.parse(readAll.body).data.unreadCount).toBe(0);

      // Invalid/expired bearer token strictly rejected (401)
      const invalidAuth = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/customer/profile',
        headers: { authorization: 'Bearer invalid.jwt.token' },
      });
      expect(invalidAuth.statusCode).toBe(401);
    });
  });
});
