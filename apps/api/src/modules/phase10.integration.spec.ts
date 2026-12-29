import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AccountStatus,
  BusinessCategory,
  FulfilmentMode,
  HubInboundStatus,
  HubOutboundHandoverMethod,
  HubPackageStatus,
  HubStatus,
  InventoryUnitType,
  PaymentMethodType,
  ProductStatus,
  RoleCode,
  SellerBusinessType,
  SellerOnboardingStatus,
} from '@dc/shared-types';
import { AppModule } from '../app.module';
import { configureDeliveryCaptainApp } from '../bootstrap';
import { hashPassword } from '../common/password';
import { generateTotpCode } from '../common/totp';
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
import { PHASE9_ADMIN_PLATFORM_REPOSITORY } from '../persistence/repositories/phase9.interfaces';
import { PHASE10_HUB_REPOSITORY } from '../persistence/repositories/phase10.interfaces';
import { PrismaPhase10HubRepository } from '../persistence/repositories/prisma/prisma-phase10-hub.repository';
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
import { InMemoryPhase9AdminPlatformRepository } from '../persistence/testing/phase9-in-memory-repositories';
import { InMemoryPhase10HubRepository } from '../persistence/testing/phase10-in-memory-repositories';

describe('Phase 10 Hub Management, Inbound, Receiving QC, Multi-Seller Consolidation, Outbound & Security Matrix', () => {
  describe('Production AppModule Wiring Check (25 Prisma Repositories Total)', () => {
    it('binds PHASE10_HUB_REPOSITORY strictly to PrismaPhase10HubRepository with zero silent fallback', async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      const repo = moduleRef.get(PHASE10_HUB_REPOSITORY);
      expect(repo).toBeInstanceOf(PrismaPhase10HubRepository);
      await moduleRef.close();
    });
  });

  describe('End-to-End Mode C Hub Workflows & Cross-Hub / Cross-Order / Seller / Customer Security Matrix', () => {
    let app: NestFastifyApplication;
    let superAdminNoMfa = '';
    let superAdminMfa = '';
    let hub1ManagerToken = '';
    let hub2ManagerToken = '';
    let sellerAToken = '';
    let sellerBToken = '';
    let customer1Token = '';
    let customer2Token = '';

    let hub1ManagerUserId = '';
    let hub2ManagerUserId = '';
    let hub1Id = '';
    let hub2Id = '';

    let orderGroup1Id = '';
    let orderGroup2Id = '';
    let so1AId = '';
    let so1BId = '';
    let so2AId = '';

    let cons1AId = '';
    let cons1BId = '';
    let cons2AId = '';
    let item1AId = '';
    let item1BId = '';
    let item2AId = '';
    let consolidatedPkgId = '';

    let ipCounter = 10;
    const nextIp = () => `10.100.0.${(ipCounter += 1)}`;

    async function loginAs(identifier: string, totpCode?: string): Promise<string> {
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        remoteAddress: nextIp(),
        payload: { identifier, password: 'DevOnly!Pass2026', ...(totpCode ? { totpCode } : {}) },
      });
      expect(res.statusCode).toBe(200);
      return JSON.parse(res.body).data.accessToken as string;
    }

    async function enableMfaAndRelogin(identifier: string): Promise<string> {
      const base = await loginAs(identifier);
      const setup = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/setup',
        headers: { authorization: `Bearer ${base}` },
      });
      const secret = JSON.parse(setup.body).data.secretBase32 as string;
      await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/enable',
        headers: { authorization: `Bearer ${base}` },
        payload: { totpCode: generateTotpCode(secret) },
      });
      return loginAs(identifier, generateTotpCode(secret));
    }

    beforeAll(async () => {
      const userRepo = new InMemoryUserRepository();
      await userRepo.seedSyntheticTestUsers();
      const pwHash = await hashPassword('DevOnly!Pass2026');

      const hm1 = await userRepo.create({
        email: 'hub1.mgr@deliverycaptain.local',
        phoneE164: '+919000000060',
        fullName: 'Hub 1 Manager',
        passwordHash: pwHash,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.HUB_MANAGER,
      });
      hub1ManagerUserId = hm1.id;

      const hm2 = await userRepo.create({
        email: 'hub2.mgr@deliverycaptain.local',
        phoneE164: '+919000000061',
        fullName: 'Hub 2 Manager',
        passwordHash: pwHash,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.HUB_MANAGER,
      });
      hub2ManagerUserId = hm2.id;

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
      const phase9Repo = new InMemoryPhase9AdminPlatformRepository(userRepo, phase8Repo);
      const phase10Repo = new InMemoryPhase10HubRepository();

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
        .overrideProvider(PHASE9_ADMIN_PLATFORM_REPOSITORY)
        .useValue(phase9Repo)
        .overrideProvider(PHASE10_HUB_REPOSITORY)
        .useValue(phase10Repo)
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      // Seed 2 sellers (Fashion A & Electronics B) + 2 real Mode D orders for consolidation tests
      await sellerRepo.updateSellerTenant('seller-a', {
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        verificationStatus: 'APPROVED',
        isActive: true,
        city: 'Ballari',
        pincode: '583101',
      });
      await sellerRepo.createSellerTenant({
        id: 'seller-b',
        code: 'P10-ELEC-B',
        legalName: 'Deccan Electronics',
        displayName: 'Deccan Electronics',
        ownerName: 'Elec Owner',
        primaryPhoneE164: '+919000000011',
        contactEmail: 'seller.b@deliverycaptain.local',
        businessType: SellerBusinessType.BRAND_RETAILER,
        businessCategory: BusinessCategory.ELECTRONICS,
        preferredCategories: [BusinessCategory.ELECTRONICS],
        businessAddressLine1: '20 Tech Road',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        businessDescription: 'Electronics',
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

      const brA = await branchRepo.createBranch({
        sellerId: 'seller-a',
        branchCode: 'BR-P10-A',
        name: 'Fashion Branch',
        contactName: 'Owner A',
        contactPhoneE164: '+919000000010',
        addressLine1: '10 Cloth St',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1394,
        longitude: 76.9214,
        serviceRadiusMeters: null,
        servicePincodes: [],
        pickupInstructions: 'Counter',
        supportedFulfilmentModes: [FulfilmentMode.THIRD_PARTY_SHIPPING],
        operatingHours: [],
      });
      const brB = await branchRepo.createBranch({
        sellerId: 'seller-b',
        branchCode: 'BR-P10-B',
        name: 'Electronics Branch',
        contactName: 'Owner B',
        contactPhoneE164: '+919000000011',
        addressLine1: '20 Tech Rd',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1394,
        longitude: 76.9214,
        serviceRadiusMeters: null,
        servicePincodes: [],
        pickupInstructions: 'Gate 2',
        supportedFulfilmentModes: [FulfilmentMode.THIRD_PARTY_SHIPPING],
        operatingHours: [],
      });

      const catFash = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p10-fash',
        name: 'Fashion',
        marketplaceVertical: BusinessCategory.FASHION,
        description: null,
        displayOrder: 1,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });
      const catElec = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p10-elec',
        name: 'Electronics',
        marketplaceVertical: BusinessCategory.ELECTRONICS,
        description: null,
        displayOrder: 2,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });

      const prodFash = await catalogueRepo.createProduct({
        sellerId: 'seller-a',
        categoryId: catFash.id,
        subcategoryId: null,
        name: 'Linen Shirt',
        slug: 'p10-shirt',
        description: 'Pure linen',
        brand: 'Fashion A',
        sku: 'P10-SHIRT',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 100000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'M',
          sku: 'P10-SHIRT-M',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 100000n,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct('seller-a', prodFash.id, { status: ProductStatus.APPROVED });

      const prodElec = await catalogueRepo.createProduct({
        sellerId: 'seller-b',
        categoryId: catElec.id,
        subcategoryId: null,
        name: 'USB-C Charger',
        slug: 'p10-charger',
        description: '65W charger',
        brand: 'Elec B',
        sku: 'P10-CHG',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 150000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Std',
          sku: 'P10-CHG-1',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 150000n,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct('seller-b', prodElec.id, { status: ProductStatus.APPROVED });

      await inventoryRepo.createInventory({
        sellerId: 'seller-a',
        branchId: brA.id,
        productId: prodFash.id,
        variantId: prodFash.variants[0]!.id,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '20',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });
      await inventoryRepo.createInventory({
        sellerId: 'seller-b',
        branchId: brB.id,
        productId: prodElec.id,
        variantId: prodElec.variants[0]!.id,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '20',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });

      customer1Token = await loginAs('customer.1@deliverycaptain.local');
      customer2Token = await loginAs('customer.2@deliverycaptain.local');
      sellerAToken = await loginAs('seller.a@deliverycaptain.local');
      sellerBToken = await loginAs('seller.b@deliverycaptain.local');

      const addr = {
        recipientName: 'Customer',
        phoneE164: '+919000000030',
        addressLine1: '10 Main St',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
      };

      const co1 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          idempotencyKey: 'p10-order-1',
          paymentMethod: PaymentMethodType.COD,
          deliveryAddress: addr,
          items: [
            { sellerId: 'seller-a', branchId: brA.id, productId: prodFash.id, variantId: prodFash.variants[0]!.id, quantity: '2' },
            { sellerId: 'seller-b', branchId: brB.id, productId: prodElec.id, variantId: prodElec.variants[0]!.id, quantity: '1' },
          ],
        },
      });
      expect(co1.statusCode).toBe(201);
      const o1 = JSON.parse(co1.body).data.orderGroup;
      orderGroup1Id = o1.id;
      so1AId = o1.deliveries.find((d: { sellerId: string }) => d.sellerId === 'seller-a').sellerOrderId;
      so1BId = o1.deliveries.find((d: { sellerId: string }) => d.sellerId === 'seller-b').sellerOrderId;

      const co2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/checkout',
        headers: { authorization: `Bearer ${customer2Token}` },
        payload: {
          idempotencyKey: 'p10-order-2',
          paymentMethod: PaymentMethodType.COD,
          deliveryAddress: addr,
          items: [
            { sellerId: 'seller-a', branchId: brA.id, productId: prodFash.id, variantId: prodFash.variants[0]!.id, quantity: '1' },
          ],
        },
      });
      expect(co2.statusCode).toBe(201);
      const o2 = JSON.parse(co2.body).data.orderGroup;
      orderGroup2Id = o2.id;
      so2AId = o2.deliveries[0].sellerOrderId;

      superAdminNoMfa = await loginAs('superadmin.dev@deliverycaptain.local');
      superAdminMfa = await enableMfaAndRelogin('superadmin.dev@deliverycaptain.local');
      hub1ManagerToken = await loginAs('hub1.mgr@deliverycaptain.local');
      hub2ManagerToken = await loginAs('hub2.mgr@deliverycaptain.local');
    }, 25_000);

    afterAll(async () => {
      await app.close();
    });

    it('1. Creates & activates multiple hubs (MFA), assigns hub-scoped staff, enforces eligibility rules & blocks cross-hub access', async () => {
      const noMfa = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs',
        headers: { authorization: `Bearer ${superAdminNoMfa}` },
        payload: {
          hubCode: 'HUB-BLR-01',
          name: 'Ballari Central Hub',
          addressLine1: 'Industrial Estate',
          city: 'Ballari',
          pincode: '583101',
          contactName: 'Lead 1',
          contactPhoneE164: '+919000000060',
          servicePincodes: ['583101'],
          eligibleCategories: [BusinessCategory.FASHION, BusinessCategory.ELECTRONICS],
        },
      });
      expect(noMfa.statusCode).toBe(403);

      const h1 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs',
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: {
          hubCode: 'HUB-BLR-01',
          name: 'Ballari Central Hub',
          addressLine1: 'Industrial Estate',
          city: 'Ballari',
          pincode: '583101',
          contactName: 'Lead 1',
          contactPhoneE164: '+919000000060',
          servicePincodes: ['583101'],
          eligibleCategories: [BusinessCategory.FASHION, BusinessCategory.ELECTRONICS],
          allowPerishables: false,
        },
      });
      expect(h1.statusCode).toBe(201);
      hub1Id = JSON.parse(h1.body).data.hub.id;

      const h2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs',
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: {
          hubCode: 'HUB-MYS-02',
          name: 'Mysuru North Hub',
          addressLine1: 'Ring Road',
          city: 'Mysuru',
          pincode: '570001',
          contactName: 'Lead 2',
          contactPhoneE164: '+919000000061',
          servicePincodes: ['570001'],
          eligibleCategories: [BusinessCategory.FASHION],
          allowPerishables: false,
        },
      });
      expect(h2.statusCode).toBe(201);
      hub2Id = JSON.parse(h2.body).data.hub.id;

      // Activate both hubs
      for (const id of [hub1Id, hub2Id]) {
        const act = await app.inject({
          method: 'PATCH',
          url: `/api/dc/v1/hubs/${id}/status`,
          headers: { authorization: `Bearer ${superAdminMfa}` },
          payload: { status: HubStatus.ACTIVE, reason: 'Operational launch readiness' },
        });
        expect(act.statusCode).toBe(200);
      }

      // Assign Hub 1 Manager to Hub 1 & Hub 2 Manager to Hub 2
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/hubs/${hub1Id}/staff`,
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: { userId: hub1ManagerUserId, hubRole: RoleCode.HUB_MANAGER },
      });
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/hubs/${hub2Id}/staff`,
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: { userId: hub2ManagerUserId, hubRole: RoleCode.HUB_MANAGER },
      });

      // Cross-hub access strictly denied (403 CROSS_HUB_ACCESS_DENIED)
      const crossHub = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/hubs/dashboard?hubId=${hub1Id}`,
        headers: { authorization: `Bearer ${hub2ManagerToken}` },
      });
      expect(crossHub.statusCode).toBe(403);

      // Unscoped query by non-admin hub staff strictly denied (403 HUB_SCOPE_REQUIRED)
      const unscopedHub = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/hubs/consignments',
        headers: { authorization: `Bearer ${hub2ManagerToken}` },
      });
      expect(unscopedHub.statusCode).toBe(403);

      // Eligibility: FOOD & perishables rejected
      const foodElig = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs/eligibility/check',
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: {
          hubId: hub1Id,
          sellerId: 'seller-a',
          category: BusinessCategory.FOOD,
          dropPincode: '583101',
          isPerishable: false,
          sellerHubOptIn: true,
        },
      });
      expect(JSON.parse(foodElig.body).data.eligible).toBe(false);
    });

    it('2. Executes inbound consignments, seller isolation, partial & full receiving QC, duplicate receiving block & auto-exceptions', async () => {
      const c1A = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs/consignments',
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: {
          hubId: hub1Id,
          orderGroupId: orderGroup1Id,
          sellerOrderId: so1AId,
          sellerId: 'seller-a',
          category: BusinessCategory.FASHION,
          isPerishable: false,
          items: [{ productId: 'p1', variantId: 'v1', productName: 'Linen Shirt', expectedQty: 2 }],
        },
      });
      expect(c1A.statusCode).toBe(201);
      cons1AId = JSON.parse(c1A.body).data.consignment.id;
      item1AId = JSON.parse(c1A.body).data.consignment.items[0].id;

      const c1B = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs/consignments',
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: {
          hubId: hub1Id,
          orderGroupId: orderGroup1Id,
          sellerOrderId: so1BId,
          sellerId: 'seller-b',
          category: BusinessCategory.ELECTRONICS,
          isPerishable: false,
          items: [{ productId: 'p2', variantId: 'v2', productName: 'USB-C Charger', expectedQty: 1 }],
        },
      });
      cons1BId = JSON.parse(c1B.body).data.consignment.id;
      item1BId = JSON.parse(c1B.body).data.consignment.items[0].id;

      const c2A = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs/consignments',
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: {
          hubId: hub1Id,
          orderGroupId: orderGroup2Id,
          sellerOrderId: so2AId,
          sellerId: 'seller-a',
          category: BusinessCategory.FASHION,
          isPerishable: false,
          items: [{ productId: 'p1', variantId: 'v1', productName: 'Linen Shirt', expectedQty: 1 }],
        },
      });
      cons2AId = JSON.parse(c2A.body).data.consignment.id;
      item2AId = JSON.parse(c2A.body).data.consignment.items[0].id;

      // Seller B CANNOT mark Seller A's consignment ready (403)
      const sellerCross = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/hub-consignments/${cons1AId}/ready`,
        headers: { authorization: `Bearer ${sellerBToken}` },
        payload: { toStatus: HubInboundStatus.READY_FOR_PICKUP },
      });
      expect(sellerCross.statusCode).toBe(403);

      // Seller A marks ready -> move through arrival
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/dc/v1/seller/hub-consignments/${cons1AId}/ready`,
            headers: { authorization: `Bearer ${sellerAToken}` },
            payload: { toStatus: HubInboundStatus.READY_FOR_PICKUP },
          })
        ).statusCode,
      ).toBe(200);

      for (const cid of [cons1BId, cons2AId]) {
        await app.inject({
          method: 'POST',
          url: `/api/dc/v1/hubs/consignments/${cid}/transition`,
          headers: { authorization: `Bearer ${hub1ManagerToken}` },
          payload: { toStatus: HubInboundStatus.READY_FOR_PICKUP },
        });
      }
      for (const cid of [cons1AId, cons1BId, cons2AId]) {
        await app.inject({
          method: 'POST',
          url: `/api/dc/v1/hubs/consignments/${cid}/transition`,
          headers: { authorization: `Bearer ${hub1ManagerToken}` },
          payload: { toStatus: HubInboundStatus.PICKED_UP, pickupRef: 'PK-100' },
        });
        await app.inject({
          method: 'POST',
          url: `/api/dc/v1/hubs/consignments/${cid}/transition`,
          headers: { authorization: `Bearer ${hub1ManagerToken}` },
          payload: { toStatus: HubInboundStatus.ARRIVED_AT_HUB },
        });
      }

      // Direct transition to RECEIVED blocked (400 USE_RECEIVING_QC_ENDPOINT)
      const directRecv = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/hubs/consignments/${cons1AId}/transition`,
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: { toStatus: HubInboundStatus.RECEIVED },
      });
      expect(directRecv.statusCode).toBe(400);

      // Partial receiving QC on Seller A (1 accepted, 1 damaged -> auto-exception created!)
      const partialQc = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/hubs/consignments/${cons1AId}/receive`,
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: {
          idempotencyKey: 'recv-1a-01',
          evidenceRef: 'qc-photo-1a',
          items: [
            {
              inboundItemId: item1AId,
              receivedQty: 2,
              acceptedQty: 1,
              damagedQty: 1,
              missingQty: 0,
              rejectedQty: 0,
              incorrectItem: false,
              issueNote: 'Torn sleeve on 1 shirt',
            },
          ],
        },
      });
      expect(partialQc.statusCode).toBe(200);
      expect(JSON.parse(partialQc.body).data.consignment.status).toBe(
        HubInboundStatus.PARTIALLY_RECEIVED,
      );

      // Duplicate receiving with DIFFERENT idempotencyKey blocked (409)
      const dupQc = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/hubs/consignments/${cons1AId}/receive`,
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: {
          idempotencyKey: 'recv-1a-dup-key',
          items: [{ inboundItemId: item1AId, receivedQty: 1, acceptedQty: 1, damagedQty: 0, missingQty: 0, rejectedQty: 0, incorrectItem: false }],
        },
      });
      expect(dupQc.statusCode).toBe(409);

      // Full receiving QC on Seller B (Order 1) & Seller A (Order 2)
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/dc/v1/hubs/consignments/${cons1BId}/receive`,
            headers: { authorization: `Bearer ${hub1ManagerToken}` },
            payload: {
              idempotencyKey: 'recv-1b-01',
              items: [{ inboundItemId: item1BId, receivedQty: 1, acceptedQty: 1, damagedQty: 0, missingQty: 0, rejectedQty: 0, incorrectItem: false }],
            },
          })
        ).statusCode,
      ).toBe(200);

      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/dc/v1/hubs/consignments/${cons2AId}/receive`,
            headers: { authorization: `Bearer ${hub1ManagerToken}` },
            payload: {
              idempotencyKey: 'recv-2a-01',
              items: [{ inboundItemId: item2AId, receivedQty: 1, acceptedQty: 1, damagedQty: 0, missingQty: 0, rejectedQty: 0, incorrectItem: false }],
            },
          })
        ).statusCode,
      ).toBe(200);

      const exList = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/hubs/exceptions?hubId=${hub1Id}`,
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
      });
      expect(JSON.parse(exList.body).data.exceptions.length).toBeGreaterThanOrEqual(1);
    });

    it('3. Consolidates multi-seller items for same order, blocks cross-order mixing, confirms outbound dispatch & enforces sanitized customer tracking', async () => {
      // Cross-order consolidation MUST fail (400 CROSS_ORDER_CONSOLIDATION_BLOCKED)!
      const mixAttempt = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs/packages/consolidate',
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: {
          hubId: hub1Id,
          orderGroupId: orderGroup1Id,
          idempotencyKey: 'pkg-mix-fail',
          items: [
            { inboundItemId: item1AId, quantity: 1 },
            { inboundItemId: item2AId, quantity: 1 }, // belongs to Order 2!
          ],
        },
      });
      expect(mixAttempt.statusCode).toBe(400);

      // Valid multi-seller consolidation (Seller A + Seller B both in Order 1!)
      const pkgRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/hubs/packages/consolidate',
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: {
          hubId: hub1Id,
          orderGroupId: orderGroup1Id,
          idempotencyKey: 'pkg-ord1-01',
          weightGrams: 1200,
          items: [
            { inboundItemId: item1AId, quantity: 1 },
            { inboundItemId: item1BId, quantity: 1 },
          ],
        },
      });
      expect(pkgRes.statusCode).toBe(201);
      consolidatedPkgId = JSON.parse(pkgRes.body).data.package.id;
      expect(JSON.parse(pkgRes.body).data.package.items).toHaveLength(2);

      // Unconfirmed handover rejected (400 HANDOVER_CONFIRMATION_REQUIRED)
      const unconf = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/hubs/packages/${consolidatedPkgId}/dispatch`,
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: {
          idempotencyKey: 'disp-fail-01',
          handoverMethod: HubOutboundHandoverMethod.THIRD_PARTY_COURIER,
          handoverRef: 'COURIER-AWB-HUB1',
          confirmHandover: false,
        },
      });
      expect(unconf.statusCode).toBe(400);

      // Confirmed outbound dispatch succeeds & duplicate dispatch blocked (409)
      const disp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/hubs/packages/${consolidatedPkgId}/dispatch`,
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: {
          idempotencyKey: 'disp-ok-01',
          handoverMethod: HubOutboundHandoverMethod.THIRD_PARTY_COURIER,
          handoverRef: 'COURIER-AWB-HUB1',
          confirmHandover: true,
          carrierCode: 'MOCK_EXPRESS_AIR',
        },
      });
      expect(disp.statusCode).toBe(200);
      expect(JSON.parse(disp.body).data.package.status).toBe(HubPackageStatus.DISPATCHED);

      const dupDisp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/hubs/packages/${consolidatedPkgId}/dispatch`,
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
        payload: {
          idempotencyKey: 'disp-dup-different-key',
          handoverMethod: HubOutboundHandoverMethod.LOCAL_RIDER,
          handoverRef: 'RIDER-99',
          confirmHandover: true,
        },
      });
      expect(dupDisp.statusCode).toBe(409);

      // Advance to DELIVERED
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/dc/v1/hubs/packages/${consolidatedPkgId}/status`,
            headers: { authorization: `Bearer ${hub1ManagerToken}` },
            payload: { toStatus: HubPackageStatus.DELIVERED },
          })
        ).statusCode,
      ).toBe(200);

      // Customer 1 views sanitized hub tracking; Customer 2 blocked (403)
      const custTrack = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/customer/orders/${orderGroup1Id}/hub-tracking`,
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(custTrack.statusCode).toBe(200);
      const tJson = JSON.parse(custTrack.body).data;
      expect(tJson.hasHubFulfilment).toBe(true);
      expect(tJson.consolidatedPackages[0].status).toBe(HubPackageStatus.DELIVERED);
      expect(custTrack.body).not.toContain(hub1ManagerUserId); // zero internal staff IDs leaked!

      const idorTrack = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/customer/orders/${orderGroup1Id}/hub-tracking`,
        headers: { authorization: `Bearer ${customer2Token}` },
      });
      expect(idorTrack.statusCode).toBe(403);

      // Verify full custody audit log trail recorded
      const logs = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/hubs/audit-logs?hubId=${hub1Id}`,
        headers: { authorization: `Bearer ${hub1ManagerToken}` },
      });
      expect(logs.statusCode).toBe(200);
      expect(JSON.parse(logs.body).data.logs.length).toBeGreaterThanOrEqual(8);
    });
  });
});
