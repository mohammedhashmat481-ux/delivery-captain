import crypto from 'crypto';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AccountStatus,
  BusinessCategory,
  CodCollectionExceptionType,
  CustomerDevicePlatform,
  CustomerNotificationCategory,
  DeliveryJobStatus,
  FulfilmentMode,
  HubStatus,
  InventoryUnitType,
  LocalCodStatus,
  PaymentMethodType,
  ProductStatus,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
  RoleCode,
  SellerBusinessType,
  SellerOnboardingStatus,
} from '@dc/shared-types';
import { AppModule } from '../app.module';
import { configureDeliveryCaptainApp } from '../bootstrap';
import { computeHmacSha256Hex } from '../common/crypto';
import { hashPassword } from '../common/password';
import { generateTotpCode } from '../common/totp';
import { AppEnvConfig } from '../config/env';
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
import { MockNotificationAdapter } from './adapters/adapters.module';
import { CustomerNotificationsService } from './customer-experience/customer-notifications.service';

describe('Phase 11 Platform-Wide QA, Security, Financial Integrity & Reliability Regression Suite', () => {
  let app: NestFastifyApplication;
  let config: AppEnvConfig;
  let userRepo: InMemoryUserRepository;
  let codRepo: InMemoryCodAndSettlementRepository;
  let ledgerRepo: InMemoryLedgerRepository;
  let phase6Repo: InMemoryPhase6FinanceRepository;
  let riderRepo: InMemoryRiderManagementRepository;
  let dispatchRepo: InMemoryDeliveryDispatchRepository;
  let checkoutRepo: InMemoryCheckoutOrderRepository;
  let phase8Repo: InMemoryPhase8CustomerRepository;
  let notifService: CustomerNotificationsService;
  let pushAdapter: MockNotificationAdapter;

  let superAdminMfaToken = '';
  let superAdminNoMfaToken = '';
  let financeMfaToken = '';
  let dualRoleUserId = '';
  let dualRoleToken = '';
  let rider1UserId = '';
  let rider1ProfileId = '';
  let rider1Token = '';
  let customerToken = '';
  let customerUserId = '';

  let foodSellerBranchId = '';
  let foodProdId = '';
  let foodVarId = '';
  let groceryBranchId = '';
  let groceryProdId = '';
  let groceryVarId = '';
  let fashionBranchId = '';
  let fashionProdId = '';
  let fashionVarId = '';

  let mixedOrderGroupId = '';
  let mixedSoFoodId = '';
  let mixedSoGroceryId = '';
  let mixedSoFashionId = '';
  let mixedAwb = '';
  let mixedHubId = '';

  let ipCounter = 1;
  const nextIp = () => `10.111.0.${(ipCounter += 1)}`;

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

  async function enableMfaAndRelogin(identifier: string): Promise<{ token: string; secret: string }> {
    const base = await loginAs(identifier);
    const setup = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/auth/admin/mfa/setup',
      headers: { authorization: `Bearer ${base}` },
    });
    expect(setup.statusCode).toBe(201);
    const secret = JSON.parse(setup.body).data.secretBase32 as string;
    const enable = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/auth/admin/mfa/enable',
      headers: { authorization: `Bearer ${base}` },
      payload: { totpCode: generateTotpCode(secret) },
    });
    expect(enable.statusCode).toBe(200);
    const token = await loginAs(identifier, generateTotpCode(secret));
    return { token, secret };
  }

  beforeAll(async () => {
    userRepo = new InMemoryUserRepository();
    await userRepo.seedSyntheticTestUsers();
    const pwHash = await hashPassword('DevOnly!Pass2026');

    const r1User = await userRepo.create({
      email: 'p11.rider1@deliverycaptain.local',
      phoneE164: '+919110000001',
      fullName: 'P11 Rider One',
      passwordHash: pwHash,
      status: AccountStatus.ACTIVE,
      roleCode: RoleCode.RIDER,
    });
    rider1UserId = r1User.id;

    // Dual-role user (has both SUPER_ADMIN + a linked RiderProfile whose id !== userId)
    const dualUser = await userRepo.create({
      email: 'p11.dual@deliverycaptain.local',
      phoneE164: '+919110000002',
      fullName: 'P11 Dual Role User',
      passwordHash: pwHash,
      status: AccountStatus.ACTIVE,
      roleCode: RoleCode.SUPER_ADMIN,
    });
    dualRoleUserId = dualUser.id;

    const auditRepo = new InMemoryAuditRepository();
    codRepo = new InMemoryCodAndSettlementRepository();
    ledgerRepo = new InMemoryLedgerRepository();
    phase6Repo = new InMemoryPhase6FinanceRepository(codRepo, ledgerRepo);
    const sellerRepo = new InMemorySellerOnboardingRepository();
    const branchRepo = new InMemoryBranchRepository();
    const staffRepo = new InMemorySellerStaffRepository();
    const categoryRepo = new InMemoryCategoryRepository();
    const catalogueRepo = new InMemoryCatalogueRepository();
    const inventoryRepo = new InMemoryInventoryRepository();
    const reservationRepo = new InMemoryInventoryReservationRepository();
    checkoutRepo = new InMemoryCheckoutOrderRepository();
    riderRepo = new InMemoryRiderManagementRepository();
    dispatchRepo = new InMemoryDeliveryDispatchRepository(checkoutRepo);
    const phase7Repo = new InMemoryPhase7CourierRepository(codRepo, checkoutRepo);
    phase8Repo = new InMemoryPhase8CustomerRepository(userRepo);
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

    config = moduleRef.get(AppEnvConfig);
    notifService = moduleRef.get(CustomerNotificationsService);
    pushAdapter = moduleRef.get(MockNotificationAdapter);

    // Seed 3 distinct sellers for mixed multi-seller order (Food Mode A + Grocery Mode B + Fashion Mode D)
    await sellerRepo.updateSellerTenant('seller-a', {
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      verificationStatus: 'APPROVED',
      isActive: true,
      city: 'Ballari',
      pincode: '583101',
    });
    await sellerRepo.createSellerTenant({
      id: 'seller-food',
      code: 'P11-FOOD',
      legalName: 'Bellari Kitchen',
      displayName: 'Bellari Kitchen',
      ownerName: 'Chef One',
      primaryPhoneE164: '+919110000010',
      contactEmail: 'food@deliverycaptain.local',
      businessType: SellerBusinessType.RESTAURANT,
      businessCategory: BusinessCategory.FOOD,
      preferredCategories: [BusinessCategory.FOOD],
      businessAddressLine1: 'Station Rd',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      countryCode: 'IN',
      businessDescription: 'Hot meals',
      gstinNumber: null,
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      submittedAt: new Date(),
      createdByUserId: 'usr-seller-food',
    });
    await sellerRepo.updateSellerTenant('seller-food', {
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      verificationStatus: 'APPROVED',
      isActive: true,
    });
    await sellerRepo.createSellerTenant({
      id: 'seller-fashion',
      code: 'P11-FASH',
      legalName: 'Deccan Apparel',
      displayName: 'Deccan Apparel',
      ownerName: 'Tailor One',
      primaryPhoneE164: '+919110000011',
      contactEmail: 'fashion@deliverycaptain.local',
      businessType: SellerBusinessType.FASHION_STORE,
      businessCategory: BusinessCategory.FASHION,
      preferredCategories: [BusinessCategory.FASHION],
      businessAddressLine1: 'Main Rd',
      city: 'Bengaluru',
      stateCode: 'KA',
      pincode: '560001',
      countryCode: 'IN',
      businessDescription: 'Fashion apparel',
      gstinNumber: null,
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      submittedAt: new Date(),
      createdByUserId: 'usr-seller-fashion',
    });
    await sellerRepo.updateSellerTenant('seller-fashion', {
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      verificationStatus: 'APPROVED',
      isActive: true,
    });

    const catFood = await categoryRepo.createCategory({
      parentId: null,
      slug: 'p11-hot-meals',
      name: 'Hot Meals',
      marketplaceVertical: BusinessCategory.FOOD,
      description: 'Food',
      displayOrder: 1,
      isActive: true,
      requiresProductApproval: true,
      attributes: [],
    });
    const catGroc = await categoryRepo.createCategory({
      parentId: null,
      slug: 'p11-staples',
      name: 'Staples',
      marketplaceVertical: BusinessCategory.GROCERY,
      description: 'Grocery',
      displayOrder: 2,
      isActive: true,
      requiresProductApproval: true,
      attributes: [],
    });
    const catFash = await categoryRepo.createCategory({
      parentId: null,
      slug: 'p11-shirts',
      name: 'Shirts',
      marketplaceVertical: BusinessCategory.FASHION,
      description: 'Fashion',
      displayOrder: 3,
      isActive: true,
      requiresProductApproval: true,
      attributes: [],
    });

    const brFood = await branchRepo.createBranch({
      sellerId: 'seller-food',
      branchCode: 'F-1',
      name: 'Kitchen 1',
      contactName: 'Chef',
      contactPhoneE164: '+919110000010',
      addressLine1: 'Station Rd',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      countryCode: 'IN',
      latitude: 15.1394,
      longitude: 76.9214,
      serviceRadiusMeters: 5000,
      servicePincodes: ['583101'],
      pickupInstructions: 'Counter',
      supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
      operatingHours: [],
    });
    foodSellerBranchId = brFood.id;

    const brGroc = await branchRepo.createBranch({
      sellerId: 'seller-a',
      branchCode: 'G-1',
      name: 'Grocery 1',
      contactName: 'Grocer',
      contactPhoneE164: '+919110000012',
      addressLine1: 'Gandhi Nagar',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      countryCode: 'IN',
      latitude: 15.1394,
      longitude: 76.9214,
      serviceRadiusMeters: 5000,
      servicePincodes: ['583101'],
      pickupInstructions: 'Desk',
      supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
      operatingHours: [],
    });
    groceryBranchId = brGroc.id;

    const brFash = await branchRepo.createBranch({
      sellerId: 'seller-fashion',
      branchCode: 'FA-1',
      name: 'Apparel Hub',
      contactName: 'Tailor',
      contactPhoneE164: '+919110000011',
      addressLine1: 'MG Rd',
      city: 'Bengaluru',
      stateCode: 'KA',
      pincode: '560001',
      countryCode: 'IN',
      latitude: 12.9716,
      longitude: 77.5946,
      serviceRadiusMeters: null,
      servicePincodes: [],
      pickupInstructions: 'Gate 2',
      supportedFulfilmentModes: [FulfilmentMode.THIRD_PARTY_SHIPPING],
      operatingHours: [],
    });
    fashionBranchId = brFash.id;

    const makeProduct = async (
      sellerId: string,
      branchId: string,
      categoryId: string,
      name: string,
      slug: string,
      priceMinor: bigint,
      sku: string,
    ) => {
      const p = await catalogueRepo.createProduct({
        sellerId,
        categoryId,
        subcategoryId: null,
        name,
        slug,
        description: name,
        brand: 'DC',
        sku,
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: priceMinor,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Standard',
          sku: `${sku}-V1`,
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: priceMinor,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct(sellerId, p.id, { status: ProductStatus.APPROVED });
      await inventoryRepo.createInventory({
        sellerId,
        branchId,
        productId: p.id,
        variantId: p.variants[0]!.id,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '100',
        reservedQuantity: '0',
        lowStockThreshold: '5',
        allowNegativeStock: false,
      });
      return p;
    };

    const pFood = await makeProduct('seller-food', brFood.id, catFood.id, 'Masala Dosa', 'p11-dosa', 12000n, 'P11-F1');
    foodProdId = pFood.id;
    foodVarId = pFood.variants[0]!.id;

    const pGroc = await makeProduct('seller-a', brGroc.id, catGroc.id, 'Sona Masoori Rice', 'p11-rice', 35000n, 'P11-G1');
    groceryProdId = pGroc.id;
    groceryVarId = pGroc.variants[0]!.id;

    const pFash = await makeProduct('seller-fashion', brFash.id, catFash.id, 'Cotton Kurta', 'p11-kurta', 80000n, 'P11-FA1');
    fashionProdId = pFash.id;
    fashionVarId = pFash.variants[0]!.id;

    // Seed approved riders (distinct riderProfile.id !== user.id)
    const r1 = await riderRepo.createRiderProfile({
      userId: rider1UserId,
      riderCode: 'P11-RDR-01',
      fullName: 'P11 Rider One',
      phoneE164: '+919110000001',
      phoneVerified: true,
      email: 'p11.rider1@deliverycaptain.local',
      addressLine1: '1 Rider Ln',
      serviceCity: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      emergencyContactName: 'Kin One',
      emergencyContactPhoneE164: '+919110000090',
      vehicleType: RiderVehicleType.MOTORCYCLE,
      vehicleRegistration: 'KA34AB1234',
      drivingLicenceNumberMasked: 'KA34****1234',
      onboardingStatus: RiderOnboardingStatus.APPROVED,
      supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY, FulfilmentMode.LOCAL_STORE_DELIVERY],
      maxConcurrentJobs: 4,
      submittedAt: new Date(),
      initialServicePincodes: ['583101'],
    });
    await riderRepo.updateRiderProfile(r1.id, { dutyStatus: RiderDutyStatus.ONLINE, isActive: true });
    rider1ProfileId = r1.id;
    expect(rider1ProfileId).not.toBe(rider1UserId);

    const dualRider = await riderRepo.createRiderProfile({
      userId: dualRoleUserId,
      riderCode: 'P11-RDR-DUAL',
      fullName: 'P11 Dual Role Rider',
      phoneE164: '+919110000002',
      phoneVerified: true,
      email: 'p11.dual@deliverycaptain.local',
      addressLine1: '2 Rider Ln',
      serviceCity: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      emergencyContactName: 'Kin Two',
      emergencyContactPhoneE164: '+919110000091',
      vehicleType: RiderVehicleType.MOTORCYCLE,
      vehicleRegistration: 'KA34AB5678',
      drivingLicenceNumberMasked: 'KA34****5678',
      onboardingStatus: RiderOnboardingStatus.APPROVED,
      supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY, FulfilmentMode.LOCAL_STORE_DELIVERY],
      maxConcurrentJobs: 4,
      submittedAt: new Date(),
      initialServicePincodes: ['583101'],
    });
    await riderRepo.updateRiderProfile(dualRider.id, { dutyStatus: RiderDutyStatus.ONLINE, isActive: true });
    expect(dualRider.id).not.toBe(dualRoleUserId);

    // Default courier providers (MOCK_EXPRESS_AIR, MOCK_SURFACE_LOGISTICS) are pre-seeded by InMemoryPhase7CourierRepository

    // Enable MFA for admins
    superAdminNoMfaToken = await loginAs('superadmin.dev@deliverycaptain.local');
    superAdminMfaToken = (await enableMfaAndRelogin('superadmin.dev@deliverycaptain.local')).token;
    financeMfaToken = (await enableMfaAndRelogin('finance.maker@deliverycaptain.local')).token;
    dualRoleToken = (await enableMfaAndRelogin('p11.dual@deliverycaptain.local')).token;
    rider1Token = await loginAs('p11.rider1@deliverycaptain.local');
    customerToken = await loginAs('customer.1@deliverycaptain.local');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/dc/v1/auth/me',
      headers: { authorization: `Bearer ${customerToken}` },
    });
    customerUserId = JSON.parse(meRes.body).data.principal.sub as string;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('1. [DEF-003, DEF-004, DEF-013] Enforces port 5176 CORS, blocks MFA overwrite without MFA & rejects alg:none JWT', async () => {
    // Port 5176 CORS preflight for customer-web
    const corsRes = await app.inject({
      method: 'OPTIONS',
      url: '/api/dc/v1/storefront/home',
      headers: {
        origin: 'http://127.0.0.1:5176',
        'access-control-request-method': 'GET',
      },
    });
    expect(corsRes.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5176');

    // DEF-004: Admin with MFA already enabled CANNOT overwrite MFA secret using non-MFA token
    const overwriteRes = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/auth/admin/mfa/setup',
      headers: { authorization: `Bearer ${superAdminNoMfaToken}` },
    });
    expect(overwriteRes.statusCode).toBe(403);
    expect(JSON.parse(overwriteRes.body).error.code).toBe('MFA_ALREADY_ENABLED');

    // DEF-013: Forged alg:none token rejected
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'attacker', roles: [RoleCode.SUPER_ADMIN], permissions: [] }),
    ).toString('base64url');
    const forged = await app.inject({
      method: 'GET',
      url: '/api/dc/v1/auth/me',
      headers: { authorization: `Bearer ${header}.${payload}.` },
    });
    expect(forged.statusCode).toBe(401);
  });

  it('2. [Multi-Seller + Reliability] Mixed Food(Mode A) + Grocery(Mode B) + Fashion(Mode D) checkout splits accurately with idempotency', async () => {
    const body = {
      idempotencyKey: 'p11-mixed-checkout-001',
      paymentMethod: PaymentMethodType.COD,
      deliveryAddress: {
        recipientName: 'Priya QA',
        phoneE164: '+919110000099',
        addressLine1: '12 Parvathi Nagar',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
      },
      items: [
        { sellerId: 'seller-food', branchId: foodSellerBranchId, productId: foodProdId, variantId: foodVarId, quantity: '2' },
        { sellerId: 'seller-a', branchId: groceryBranchId, productId: groceryProdId, variantId: groceryVarId, quantity: '1' },
        { sellerId: 'seller-fashion', branchId: fashionBranchId, productId: fashionProdId, variantId: fashionVarId, quantity: '1' },
      ],
    };

    const res1 = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/customer/checkout',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: body,
    });
    expect(res1.statusCode).toBe(201);
    const d1 = JSON.parse(res1.body).data;
    expect(d1.duplicatePrevented).toBe(false);
    expect(d1.orderGroup.separateDeliveriesCount).toBe(3);

    mixedOrderGroupId = d1.orderGroup.id;
    const foodDel = d1.orderGroup.deliveries.find((x: { fulfilmentMode: FulfilmentMode }) => x.fulfilmentMode === FulfilmentMode.INSTANT_DELIVERY);
    const grocDel = d1.orderGroup.deliveries.find((x: { fulfilmentMode: FulfilmentMode }) => x.fulfilmentMode === FulfilmentMode.LOCAL_STORE_DELIVERY);
    const fashDel = d1.orderGroup.deliveries.find((x: { fulfilmentMode: FulfilmentMode }) => x.fulfilmentMode === FulfilmentMode.THIRD_PARTY_SHIPPING);
    expect(foodDel).toBeDefined();
    expect(grocDel).toBeDefined();
    expect(fashDel).toBeDefined();
    mixedSoFoodId = foodDel.sellerOrderId;
    mixedSoGroceryId = grocDel.sellerOrderId;
    mixedSoFashionId = fashDel.sellerOrderId;
    mixedAwb = fashDel.carrierShipment.awbNumber;

    // Duplicate retry MUST return same orderGroupId without double-charging or double-reserving
    const res2 = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/customer/checkout',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: body,
    });
    expect(res2.statusCode).toBe(201);
    const d2 = JSON.parse(res2.body).data;
    expect(d2.duplicatePrevented).toBe(true);
    expect(d2.orderGroup.id).toBe(mixedOrderGroupId);
  });

  it('3. [DEF-001, DEF-002] Prevents N× shortage inflation across multi-collection handover & blocks dual-role self-verification', async () => {
    // Seed 2 local delivery jobs & COD collections assigned to rider1 (50000 paise each = 100000 total)
    const og = await checkoutRepo.findOrderGroupById(mixedOrderGroupId);
    expect(og).not.toBeNull();

    const makeCollectedCod = async (suffix: string, amountMinor: bigint, riderProfileId: string) => {
      const jobId = crypto.randomUUID();
      const job = await dispatchRepo.createDeliveryJob({
        orderGroupId: mixedOrderGroupId,
        fulfilmentGroupId: crypto.randomUUID(),
        sellerOrderId: mixedSoFoodId,
        sellerId: 'seller-food',
        branchId: foodSellerBranchId,
        idempotencyKey: `p11-job-${suffix}`,
        jobType: 'INSTANT_FOOD' as never,
        status: DeliveryJobStatus.DELIVERED,
        priority: 1,
        deliveryFeeMinor: 3500n,
        codAmountDueMinor: amountMinor,
        otpRequired: true,
        pickupAddressJson: { city: 'Ballari', pincode: '583101' },
        dropAddressJson: { city: 'Ballari', pincode: '583101' },
        deliveryInstructions: null,
        packageSummaryJson: {},
        pickupLatitude: null,
        pickupLongitude: null,
        dropLatitude: null,
        dropLongitude: null,
      });
      await dispatchRepo.updateDeliveryJobOptimistic(job.id, job.version, {
        riderProfileId,
        deliveryOtpVerifiedAt: new Date(),
        deliveryOtpConsumed: true,
        deliveredAt: new Date(),
      });
      const cod = await codRepo.createLocalCod({
        orderGroupId: mixedOrderGroupId,
        fulfilmentGroupId: jobId,
        deliveryJobId: job.id,
        riderId: riderProfileId,
        expectedAmountMinor: amountMinor,
        deliveryFeeMinor: 3500n,
        collectedAmountMinor: 0n,
        verifiedAmountMinor: 0n,
        shortageAmountMinor: 0n,
        status: LocalCodStatus.COD_AMOUNT_DUE,
        handoverBatchId: null,
        allocations: [
          { sellerOrderId: mixedSoFoodId, sellerId: 'seller-food', itemSubtotalMinor: amountMinor - 3500n, commissionMinor: 0n },
        ],
        collectIdempotencyKey: null,
        cancelled: false,
      });
      return { jobId: job.id, codId: cod.id };
    };

    const j1 = await makeCollectedCod('a', 50000n, rider1ProfileId);
    const j2 = await makeCollectedCod('b', 50000n, rider1ProfileId);

    // Rider 1 collects both CODs via API
    for (const [idx, j] of [j1, j2].entries()) {
      const col = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/cod/collections/${j.jobId}/collect`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: {
          collectedAmountMinor: '50000',
          exceptionType: CodCollectionExceptionType.NONE,
          allowPartialByPolicy: false,
          idempotencyKey: `p11-col-${idx}`,
        },
      });
      expect(col.statusCode).toBe(200);
    }

    // Rider 1 submits single handover batch with 2 collections (declared = 100000 paise)
    const hbRes = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/rider/cod/handovers',
      headers: { authorization: `Bearer ${rider1Token}` },
      payload: {
        collectionIds: [j1.codId, j2.codId],
        depositReference: 'DEP-P11-001',
        idempotencyKey: 'p11-hb-001',
      },
    });
    expect(hbRes.statusCode).toBe(201);
    const batchId = JSON.parse(hbRes.body).data.batch.id as string;

    // Ops verifies with ₹100 shortage (90000 verified out of 100000 declared)
    const verifyRes = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/admin/finance/handovers/${batchId}/verify`,
      headers: { authorization: `Bearer ${superAdminMfaToken}` },
      payload: {
        verifiedTotalMinor: '90000',
        releaseReserveImmediately: false,
        verificationNote: 'Short by Rs 100',
      },
    });
    expect(verifyRes.statusCode).toBe(200);
    const verifiedBatch = JSON.parse(verifyRes.body).data.batch;
    expect(verifiedBatch.shortageTotalMinor).toBe('10000');

    // DEF-001 assertion: SUM(shortageAmountMinor) across both collections MUST equal 10000n (NOT 20000n!)
    const c1 = await phase6Repo.findCodById(j1.codId);
    const c2 = await phase6Repo.findCodById(j2.codId);
    expect((c1?.shortageAmountMinor ?? 0n) + (c2?.shortageAmountMinor ?? 0n)).toBe(10000n);

    // Ledger must remain strictly balanced (zero drift)
    const summary = await ledgerRepo.getGlobalBalanceSummary();
    expect(summary.netDriftMinor).toBe(0n);

    // DEF-002: Dual-role user with distinct RiderProfile.id !== User.id submits handover and CANNOT self-verify
    const dualRider = (await riderRepo.findRiderByUserId(dualRoleUserId))!;
    const jd = await makeCollectedCod('dual', 20000n, dualRider.id);
    const colDual = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/rider/cod/collections/${jd.jobId}/collect`,
      headers: { authorization: `Bearer ${dualRoleToken}` },
      payload: {
        collectedAmountMinor: '20000',
        exceptionType: CodCollectionExceptionType.NONE,
        allowPartialByPolicy: false,
        idempotencyKey: 'p11-col-dual',
      },
    });
    expect(colDual.statusCode).toBe(200);

    const hbDual = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/rider/cod/handovers',
      headers: { authorization: `Bearer ${dualRoleToken}` },
      payload: {
        collectionIds: [jd.codId],
        depositReference: 'DEP-DUAL',
        idempotencyKey: 'p11-hb-dual',
      },
    });
    expect(hbDual.statusCode).toBe(201);
    const dualBatchId = JSON.parse(hbDual.body).data.batch.id as string;

    const selfVerify = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/admin/finance/handovers/${dualBatchId}/verify`,
      headers: { authorization: `Bearer ${dualRoleToken}` },
      payload: {
        verifiedTotalMinor: '20000',
        releaseReserveImmediately: false,
      },
    });
    expect(selfVerify.statusCode).toBe(403);
    expect(JSON.parse(selfVerify.body).error.code).toBe('SELF_VERIFICATION_FORBIDDEN');
  });

  it('4. [DEF-006, DEF-005] Blocks cross-order refund mismatch & neutralizes CSV formula injection', async () => {
    // Second order group for cross-order refund test
    const co2 = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/customer/checkout',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        idempotencyKey: 'p11-csv-formula-order',
        paymentMethod: PaymentMethodType.COD,
        deliveryAddress: {
          recipientName: 'Formula Test',
          phoneE164: '+919110000098',
          addressLine1: 'Line 1',
          city: '=cmd|"/C calc"!A0',
          stateCode: 'KA',
          pincode: '560001',
          countryCode: 'IN',
        },
        items: [
          { sellerId: 'seller-fashion', branchId: fashionBranchId, productId: fashionProdId, variantId: fashionVarId, quantity: '1' },
        ],
      },
    });
    expect(co2.statusCode).toBe(201);
    const og2 = JSON.parse(co2.body).data.orderGroup;

    // DEF-006: Attempting to attach mixedSoFoodId (from mixedOrderGroupId) to og2.id MUST fail
    const mismatchRefund = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/admin/finance/refunds',
      headers: { authorization: `Bearer ${financeMfaToken}` },
      payload: {
        orderGroupId: og2.id,
        sellerOrderId: mixedSoFoodId,
        amountMinor: '1000',
        reason: 'Cross-order mismatch test',
        isCodRefundException: true,
        idempotencyKey: 'p11-ref-mismatch',
      },
    });
    expect(mismatchRefund.statusCode).toBe(400);
    expect(JSON.parse(mismatchRefund.body).error.code).toBe('REFUND_ORDER_MISMATCH');

    // DEF-005: Business CSV export MUST neutralize leading '=' formula injection
    const csvRes = await app.inject({
      method: 'GET',
      url: '/api/dc/v1/admin/platform/reports/export.csv?type=business',
      headers: { authorization: `Bearer ${superAdminMfaToken}` },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain("'=cmd|");
    expect(csvRes.body).not.toMatch(/,=cmd\|/);
  });

  it('5. [DEF-008] Verifies courier webhook HMAC over exact non-canonical raw wire bytes', async () => {
    const rawNonCanonicalBody = `{\n  "eventId" :  "p11-wh-raw-01",\n  "eventType": "TRACKING_UPDATE",\n  "awbNumber": "${mixedAwb}",\n  "providerStatus": "IN_TRANSIT",\n  "eventTimestamp": "${new Date().toISOString()}"\n}`;
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = computeHmacSha256Hex(`${ts}.${rawNonCanonicalBody}`, config.DC_WEBHOOK_HMAC_SECRET);

    // Note: JSON.stringify(JSON.parse(rawNonCanonicalBody)) !== rawNonCanonicalBody!
    // Without rawBody capture in bootstrap.ts, HMAC verification fails with 401 INVALID_WEBHOOK_SIGNATURE!
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
      headers: {
        'content-type': 'application/json',
        'x-dc-timestamp': ts,
        'x-dc-signature': sig,
      },
      payload: rawNonCanonicalBody,
    });
    expect(okRes.statusCode).toBe(200);
    // Signature MUST pass (either PROCESSED or FAILED due to Phase 4 vs Phase 7 provider code mismatch — never 401!)
    expect(JSON.parse(okRes.body).data.webhookEventId).toBeTruthy();

    // Tampered body with same signature MUST fail with 401
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
      headers: {
        'content-type': 'application/json',
        'x-dc-timestamp': ts,
        'x-dc-signature': sig,
      },
      payload: rawNonCanonicalBody.replace('IN_TRANSIT', 'DELIVERED'),
    });
    expect(badRes.statusCode).toBe(401);
  });

  it('6. [DEF-010, DEF-011] Push failure preserves in-app notification & hub checks real order deliveryPincode', async () => {
    // Register device token and simulate transient push adapter outage
    await phase8Repo.upsertDeviceToken({
      customerUserId,
      deviceId: 'p11-dev-1',
      platform: CustomerDevicePlatform.ANDROID,
      pushToken: 'mock-fcm-token-p11',
      appVersion: '0.1.0',
    });

    const origSendPush = pushAdapter.sendPush.bind(pushAdapter);
    pushAdapter.sendPush = async () => {
      throw new Error('SIMULATED_FCM_OUTAGE');
    };
    try {
      const saved = await notifService.emitNotification({
        customerUserId,
        category: CustomerNotificationCategory.ORDER_CONFIRMATION,
        title: 'Push Outage Fallback Test',
        body: 'In-app notification must still persist.',
        orderGroupId: mixedOrderGroupId,
      });
      expect(saved.id).toBeTruthy();
      expect(saved.pushDispatched).toBe(false);
    } finally {
      pushAdapter.sendPush = origSendPush;
    }

    // DEF-011: Hub only serves 570001 (NOT order's 583101) -> inbound consignment MUST be rejected
    const createHub = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/hubs',
      headers: { authorization: `Bearer ${superAdminMfaToken}` },
      payload: {
        hubCode: 'HUB-P11-MYS',
        name: 'Mysuru Hub',
        addressLine1: 'Ring Rd',
        city: 'Mysuru',
        stateCode: 'KA',
        pincode: '570001',
        contactName: 'Lead',
        contactPhoneE164: '+919110000050',
        servicePincodes: ['570001'],
        eligibleCategories: [BusinessCategory.FASHION],
        allowPerishables: false,
      },
    });
    expect(createHub.statusCode).toBe(201);
    mixedHubId = JSON.parse(createHub.body).data.hub.id as string;

    await app.inject({
      method: 'PATCH',
      url: `/api/dc/v1/hubs/${mixedHubId}/status`,
      headers: { authorization: `Bearer ${superAdminMfaToken}` },
      payload: { status: HubStatus.ACTIVE, reason: 'QA test active' },
    });

    const badPinRes = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/hubs/consignments',
      headers: { authorization: `Bearer ${superAdminMfaToken}` },
      payload: {
        hubId: mixedHubId,
        orderGroupId: mixedOrderGroupId,
        sellerOrderId: mixedSoFashionId,
        sellerId: 'seller-fashion',
        category: BusinessCategory.FASHION,
        isPerishable: false,
        items: [{ productId: fashionProdId, variantId: fashionVarId, productName: 'Kurta', expectedQty: 1 }],
      },
    });
    expect(badPinRes.statusCode).toBe(400);
    expect(JSON.parse(badPinRes.body).error.code).toBe('INELIGIBLE_FOR_HUB_FULFILMENT');

    // Mismatched sellerOrderId / sellerId MUST be rejected
    const badSellerRes = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/hubs/consignments',
      headers: { authorization: `Bearer ${superAdminMfaToken}` },
      payload: {
        hubId: mixedHubId,
        orderGroupId: mixedOrderGroupId,
        sellerOrderId: mixedSoGroceryId,
        sellerId: 'seller-fashion',
        category: BusinessCategory.FASHION,
        isPerishable: false,
        items: [{ productId: fashionProdId, variantId: fashionVarId, productName: 'Kurta', expectedQty: 1 }],
      },
    });
    expect(badSellerRes.statusCode).toBe(400);
    expect(JSON.parse(badSellerRes.body).error.code).toBe('ORDER_SELLER_MISMATCH');

    expect(mixedSoGroceryId).toBeTruthy();
  });
});
