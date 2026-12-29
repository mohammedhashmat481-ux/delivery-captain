import { Test } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AccountStatus,
  BusinessCategory,
  CodCollectionExceptionType,
  DeliveryProofMethod,
  FulfilmentMode,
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
  SellerSettlementStatus,
  SettlementPaymentMethod,
} from '@dc/shared-types';
import { AppModule } from '../app.module';
import { configureDeliveryCaptainApp, createDeliveryCaptainApiApp } from '../bootstrap';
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
import { PrismaPhase6FinanceRepository } from '../persistence/repositories/prisma/prisma-phase6-finance.repository';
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
import { hashPassword } from '../common/password';

const BALLARI_ADDRESS = {
  recipientName: 'Synthetic Customer Phase6',
  phoneE164: '+919000000030',
  addressLine1: '18 Station Road',
  city: 'Ballari',
  stateCode: 'KA',
  pincode: '583101',
  countryCode: 'IN',
};

describe('Phase 6 COD Management, Cash Handover, Reconciliation, Double-Entry Ledger, Settlements & Fraud Security Matrix', () => {
  describe('Production AppModule Wiring Check (21 Prisma Repositories Total)', () => {
    let prodApp: NestFastifyApplication;

    beforeAll(async () => {
      prodApp = await createDeliveryCaptainApiApp();
      await prodApp.init();
      await prodApp.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await prodApp.close();
    });

    it('binds PHASE6_FINANCE_REPOSITORY strictly to PrismaPhase6FinanceRepository with zero silent fallback', () => {
      expect(prodApp.get(PHASE6_FINANCE_REPOSITORY)).toBeInstanceOf(PrismaPhase6FinanceRepository);
    });
  });

  describe('End-to-End Multi-Seller COD, Handover, Verification, Reconciliation, Ledger, Refunds & Maker-Checker Settlements', () => {
    let app: NestFastifyApplication;
    let userRepo: InMemoryUserRepository;
    let auditRepo: InMemoryAuditRepository;
    let sellerRepo: InMemorySellerOnboardingRepository;
    let branchRepo: InMemoryBranchRepository;
    let categoryRepo: InMemoryCategoryRepository;
    let catalogueRepo: InMemoryCatalogueRepository;
    let inventoryRepo: InMemoryInventoryRepository;
    let riderRepo: InMemoryRiderManagementRepository;

    let customerToken = '';
    let sellerAToken = '';
    let sellerBToken = '';
    let rider1Token = '';
    let rider2Token = '';
    let rider3Token = '';
    let opsTokenNoMfa = '';
    let opsTokenMfa = '';
    let financeMakerTokenMfa = '';
    let financeCheckerTokenMfa = '';

    let branchAId = '';
    let branchBId = '';
    let branchCId = '';
    let prodAId = '';
    let varAId = '';
    let prodBId = '';
    let varBId = '';
    let prodCId = '';
    let varCId = '';

    let rider1ProfileId = '';
    let rider2ProfileId = '';
    let rider3ProfileId = '';

    // Order & COD tracking across tests
    let multiOrderGroupId = '';
    let sellerOrderAId = '';
    let sellerOrderBId = '';
    let jobAId = '';
    let jobBId = '';
    let jobCId = '';
    let codAId = '';
    let codBId = '';
    let codAExpectedMinor = '';
    let codBExpectedMinor = '';
    let codCExpectedMinor = '';
    let handoverBatchAId = '';
    let handoverBatchBId = '';
    let settlementAId = '';

    let ipCounter = 10;
    const nextIp = () => `10.60.0.${(ipCounter += 1)}`;

    async function loginAs(identifier: string, password: string, totpCode?: string): Promise<string> {
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        remoteAddress: nextIp(),
        payload: { identifier, password, ...(totpCode ? { totpCode } : {}) },
      });
      expect(res.statusCode).toBe(200);
      return JSON.parse(res.body).data.accessToken as string;
    }

    async function enableMfaAndRelogin(identifier: string, password: string): Promise<string> {
      const baseTok = await loginAs(identifier, password);
      const setup = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/setup',
        headers: { authorization: `Bearer ${baseTok}` },
      });
      expect(setup.statusCode).toBe(201);
      const secret = JSON.parse(setup.body).data.secretBase32 as string;
      const code = generateTotpCode(secret);
      const verify = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/enable',
        headers: { authorization: `Bearer ${baseTok}` },
        payload: { totpCode: code },
      });
      expect(verify.statusCode).toBe(200);
      return loginAs(identifier, password, generateTotpCode(secret));
    }

    beforeAll(async () => {
      userRepo = new InMemoryUserRepository();
      await userRepo.seedSyntheticTestUsers();
      auditRepo = new InMemoryAuditRepository();
      const codRepo = new InMemoryCodAndSettlementRepository();
      const ledgerRepo = new InMemoryLedgerRepository();
      const phase6Repo = new InMemoryPhase6FinanceRepository(codRepo, ledgerRepo);

      sellerRepo = new InMemorySellerOnboardingRepository();
      branchRepo = new InMemoryBranchRepository();
      const staffRepo = new InMemorySellerStaffRepository();
      categoryRepo = new InMemoryCategoryRepository();
      catalogueRepo = new InMemoryCatalogueRepository();
      inventoryRepo = new InMemoryInventoryRepository();
      const reservationRepo = new InMemoryInventoryReservationRepository();
      const checkoutRepo = new InMemoryCheckoutOrderRepository();
      riderRepo = new InMemoryRiderManagementRepository();
      const dispatchRepo = new InMemoryDeliveryDispatchRepository(checkoutRepo);

      // Seed 3rd seller & 3rd rider for true 3-seller (₹500 / ₹300 / ₹200) + 3-rider multi-seller test
      const sellerCPass = await hashPassword('LocalDevOnly!SellerC1');
      await userRepo.create({
        email: 'seller.c@deliverycaptain.local',
        phoneE164: '+919000000013',
        fullName: 'Seller C Owner',
        passwordHash: sellerCPass,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.SELLER_OWNER,
        sellerId: 'seller-c',
      });
      const rider3Pass = await hashPassword('LocalDevOnly!Rider3');
      const rider3User = await userRepo.create({
        email: 'rider.3@deliverycaptain.local',
        phoneE164: '+919000000022',
        fullName: 'Rider Three',
        passwordHash: rider3Pass,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.RIDER,
      });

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
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      // Seed Seller C tenant
      await sellerRepo.createSellerTenant({
        id: 'seller-c',
        code: 'SEL-C-003',
        displayName: 'Ballari Dairy & Bakery',
        legalName: 'Ballari Dairy & Bakery',
        ownerName: 'Seller C Owner',
        primaryPhoneE164: '+919000000013',
        contactEmail: 'seller.c@deliverycaptain.local',
        businessType: SellerBusinessType.KIRANA_LOCAL_STORE,
        businessCategory: BusinessCategory.GROCERY,
        preferredCategories: [BusinessCategory.GROCERY],
        businessAddressLine1: '12 Dairy Lane',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        businessDescription: 'Synthetic dairy seller C for Phase 6',
        gstinNumber: null,
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        submittedAt: new Date(),
        createdByUserId: 'usr-seller-c',
      });
      await sellerRepo.updateSellerTenant('seller-c', {
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        verificationStatus: 'APPROVED',
        isActive: true,
      });

      // Seed active branches for Seller A (Food), Seller B (Grocery), Seller C (Grocery)
      const brA = await branchRepo.createBranch({
        sellerId: 'seller-a',
        branchCode: 'BR-A1',
        name: 'Restaurant A Kitchen',
        contactPhone: '+919000000010',
        addressLine1: '10 Food Street',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1394,
        longitude: 76.9214,
        pickupInstructions: 'Counter 1',
        serviceRadiusMeters: 8000,
        servicePincodes: ['583101'],
        supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
        isPrimary: true,
        operatingHours: [],
      });
      branchAId = brA.id;

      const brB = await branchRepo.createBranch({
        sellerId: 'seller-b',
        branchCode: 'BR-B1',
        name: 'Grocery Store B',
        contactPhone: '+919000000011',
        addressLine1: '20 Market Road',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1401,
        longitude: 76.922,
        pickupInstructions: 'Packing desk',
        serviceRadiusMeters: 8000,
        servicePincodes: ['583101'],
        supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
        isPrimary: true,
        operatingHours: [],
      });
      branchBId = brB.id;

      const brC = await branchRepo.createBranch({
        sellerId: 'seller-c',
        branchCode: 'BR-C1',
        name: 'Dairy Store C',
        contactPhone: '+919000000013',
        addressLine1: '30 Milk Colony',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.141,
        longitude: 76.923,
        pickupInstructions: 'Front counter',
        serviceRadiusMeters: 8000,
        servicePincodes: ['583101'],
        supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
        isPrimary: true,
        operatingHours: [],
      });
      branchCId = brC.id;

      // Categories
      const cats = await categoryRepo.listCategories({ isActive: true });
      const foodCat = cats.find((c) => c.marketplaceVertical === BusinessCategory.FOOD)!;
      const grocCat = cats.find((c) => c.marketplaceVertical === BusinessCategory.GROCERY)!;

      // Products: Seller A = ₹500 (50000 paise), Seller B = ₹300 (30000 paise), Seller C = ₹200 (20000 paise)
      const seedProductAndStock = async (params: {
        sellerId: string;
        branchId: string;
        categoryId: string;
        name: string;
        slug: string;
        sku: string;
        priceMinor: bigint;
        unitType: InventoryUnitType;
      }) => {
        const prod = await catalogueRepo.createProduct({
          sellerId: params.sellerId,
          categoryId: params.categoryId,
          subcategoryId: null,
          name: params.name,
          slug: params.slug,
          description: params.name,
          brand: null,
          sku: params.sku,
          barcode: null,
          taxClassificationCode: null,
          hasVariants: true,
          baseSellingPriceMinor: params.priceMinor,
          comparisonPriceMinor: null,
          isAvailable: true,
          attributes: [],
          defaultVariant: {
            name: 'Standard',
            sku: `${params.sku}-STD`,
            sellingPriceMinor: params.priceMinor,
            comparisonPriceMinor: null,
            unitType: params.unitType,
          },
        });
        await catalogueRepo.updateProduct(params.sellerId, prod.id, {
          status: ProductStatus.APPROVED,
          approvedAt: new Date(),
        });
        const variantId = prod.variants[0]!.id;
        await inventoryRepo.createInventory({
          sellerId: params.sellerId,
          branchId: params.branchId,
          productId: prod.id,
          variantId,
          unitType: params.unitType,
          availableQuantity: '20.000',
          reservedQuantity: '0.000',
          lowStockThreshold: '2.000',
          allowNegativeStock: false,
        });
        return { productId: prod.id, variantId };
      };

      const itemA = await seedProductAndStock({
        sellerId: 'seller-a',
        branchId: branchAId,
        categoryId: foodCat.id,
        name: 'Family Thali Combo',
        slug: 'family-thali-combo',
        sku: 'THALI-500',
        priceMinor: 50000n,
        unitType: InventoryUnitType.PIECE,
      });
      prodAId = itemA.productId;
      varAId = itemA.variantId;

      const itemB = await seedProductAndStock({
        sellerId: 'seller-b',
        branchId: branchBId,
        categoryId: grocCat.id,
        name: 'Organic Grocery Pack',
        slug: 'organic-grocery-pack',
        sku: 'GROC-300',
        priceMinor: 30000n,
        unitType: InventoryUnitType.PACKET,
      });
      prodBId = itemB.productId;
      varBId = itemB.variantId;

      const itemC = await seedProductAndStock({
        sellerId: 'seller-c',
        branchId: branchCId,
        categoryId: grocCat.id,
        name: 'Fresh Milk & Bread Basket',
        slug: 'fresh-milk-bread-basket',
        sku: 'DAIRY-200',
        priceMinor: 20000n,
        unitType: InventoryUnitType.SET,
      });
      prodCId = itemC.productId;
      varCId = itemC.variantId;

      // Seed 3 Approved Online Riders
      await riderRepo.updateRiderProfile('rider-profile-1', {
        dutyStatus: RiderDutyStatus.ONLINE,
        onboardingStatus: RiderOnboardingStatus.APPROVED,
      });
      await riderRepo.upsertServiceArea({
        riderProfileId: 'rider-profile-1',
        city: 'Ballari',
        pincodes: ['583101'],
        branchIds: [branchAId, branchBId, branchCId],
        serviceRadiusMeters: 10000,
        isActive: true,
      });
      rider1ProfileId = 'rider-profile-1';

      const seedExtraRider = async (userId: string, code: string, name: string, phone: string) => {
        const rp = await riderRepo.createRiderProfile({
          userId,
          riderCode: code,
          fullName: name,
          phoneE164: phone,
          email: null,
          addressLine1: 'Ballari Rider Hub',
          serviceCity: 'Ballari',
          stateCode: 'KA',
          pincode: '583101',
          emergencyContactName: 'Emergency Contact',
          emergencyContactPhoneE164: '+919000000099',
          vehicleType: RiderVehicleType.MOTORCYCLE,
          vehicleRegistration: 'KA34XY0001',
          drivingLicenceNumberMasked: 'KA34****0001',
          onboardingStatus: RiderOnboardingStatus.APPROVED,
          supportedFulfilmentModes: [
            FulfilmentMode.INSTANT_DELIVERY,
            FulfilmentMode.LOCAL_STORE_DELIVERY,
          ],
          maxConcurrentJobs: 2,
          initialServicePincodes: ['583101'],
          submittedAt: new Date(),
        });
        await riderRepo.updateRiderProfile(rp.id, {
          onboardingStatus: RiderOnboardingStatus.APPROVED,
          verificationStatus: 'APPROVED',
          dutyStatus: RiderDutyStatus.ONLINE,
          phoneVerified: true,
        });
        await riderRepo.upsertServiceArea({
          riderProfileId: rp.id,
          city: 'Ballari',
          pincodes: ['583101'],
          branchIds: [branchAId, branchBId, branchCId],
          serviceRadiusMeters: 10000,
          isActive: true,
        });
        return rp.id;
      };

      rider2ProfileId = await seedExtraRider('usr-rider-2', 'DC-RDR-P6-2', 'Rider Two', '+919000000021');
      rider3ProfileId = await seedExtraRider(rider3User.id, 'DC-RDR-P6-3', 'Rider Three', '+919000000022');

      // Authenticate actors (all synthetic test accounts share DevOnly!Pass2026)
      customerToken = await loginAs('+919000000030', 'DevOnly!Pass2026');
      sellerAToken = await loginAs('seller.a@deliverycaptain.local', 'DevOnly!Pass2026');
      sellerBToken = await loginAs('seller.b@deliverycaptain.local', 'DevOnly!Pass2026');
      rider1Token = await loginAs('+919000000020', 'DevOnly!Pass2026');
      rider2Token = await loginAs('+919000000021', 'DevOnly!Pass2026');
      rider3Token = await loginAs('+919000000022', 'LocalDevOnly!Rider3');

      opsTokenNoMfa = await loginAs('ops.dev@deliverycaptain.local', 'DevOnly!Pass2026');
      opsTokenMfa = await enableMfaAndRelogin('ops.dev@deliverycaptain.local', 'DevOnly!Pass2026');
      financeMakerTokenMfa = await enableMfaAndRelogin(
        'finance.maker@deliverycaptain.local',
        'DevOnly!Pass2026',
      );
      financeCheckerTokenMfa = await enableMfaAndRelogin(
        'finance.checker@deliverycaptain.local',
        'DevOnly!Pass2026',
      );
    });

    afterAll(async () => {
      await app.close();
    });

    it('1-2. Places 3-seller (₹500 / ₹300 / ₹200) unified COD checkout, assigns 3 separate riders, delivers with OTP — delivery alone NEVER verifies cash or makes payables eligible', async () => {
      const checkoutRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customerToken}` },
        payload: {
          paymentMethod: PaymentMethodType.COD,
          deliveryAddress: BALLARI_ADDRESS,
          idempotencyKey: 'p6-multi-seller-cod-order-1',
          items: [
            { sellerId: 'seller-a', branchId: branchAId, productId: prodAId, variantId: varAId, quantity: '1' },
            { sellerId: 'seller-b', branchId: branchBId, productId: prodBId, variantId: varBId, quantity: '1' },
            { sellerId: 'seller-c', branchId: branchCId, productId: prodCId, variantId: varCId, quantity: '1' },
          ],
        },
      });
      expect(checkoutRes.statusCode).toBe(201);
      const data = JSON.parse(checkoutRes.body).data;
      multiOrderGroupId = data.orderGroup.id;
      expect(data.orderGroup.itemsSubtotalMinor).toBe('100000'); // ₹1,000 items subtotal
      expect(data.orderGroup.deliveries).toHaveLength(3);

      const dA = data.orderGroup.deliveries.find((s: { sellerId: string }) => s.sellerId === 'seller-a');
      const dB = data.orderGroup.deliveries.find((s: { sellerId: string }) => s.sellerId === 'seller-b');
      const dC = data.orderGroup.deliveries.find((s: { sellerId: string }) => s.sellerId === 'seller-c');
      sellerOrderAId = dA.sellerOrderId;
      sellerOrderBId = dB.sellerOrderId;
      expect(dC.sellerOrderId).toBeTruthy();

      jobAId = dA.localDeliveryJobId;
      jobBId = dB.localDeliveryJobId;
      jobCId = dC.localDeliveryJobId;

      // Assign 3 separate riders to 3 separate delivery jobs & execute pickup + OTP + POD
      const executeDelivery = async (jobId: string, riderProfileId: string, riderTok: string) => {
        const assign = await app.inject({
          method: 'POST',
          url: `/api/dc/v1/admin/dispatch/${jobId}/assign`,
          headers: { authorization: `Bearer ${opsTokenMfa}` },
          payload: { mode: 'MANUAL', riderProfileId, reason: 'Phase 6 isolated multi-seller test' },
        });
        expect(assign.statusCode).toBe(200);

        const acc = await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${jobId}/accept`,
          headers: { authorization: `Bearer ${riderTok}` },
        });
        expect(acc.statusCode).toBe(200);

        const pick = await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${jobId}/pickup`,
          headers: { authorization: `Bearer ${riderTok}` },
        });
        expect(pick.statusCode).toBe(200);
        const otp = JSON.parse(pick.body).data.devMockDeliveryOtpForLocalTest as string;

        const arr = await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${jobId}/arrived`,
          headers: { authorization: `Bearer ${riderTok}` },
        });
        expect(arr.statusCode).toBe(200);

        const otpRes = await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${jobId}/verify-otp`,
          headers: { authorization: `Bearer ${riderTok}` },
          payload: { otpCode: otp },
        });
        expect(otpRes.statusCode).toBe(200);

        const pod = await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${jobId}/proof`,
          headers: { authorization: `Bearer ${riderTok}` },
          payload: { proofMethod: DeliveryProofMethod.CUSTOMER_OTP, recipientName: 'Customer One' },
        });
        expect(pod.statusCode).toBe(200);
      };

      await executeDelivery(jobAId, rider1ProfileId, rider1Token);
      await executeDelivery(jobBId, rider2ProfileId, rider2Token);
      await executeDelivery(jobCId, rider3ProfileId, rider3Token);

      // Verify each rider sees ONLY their own COD due (NOT ₹1,000!) and status is still COD_AMOUNT_DUE
      const r1Cols = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/rider/cod/collections',
        headers: { authorization: `Bearer ${rider1Token}` },
      });
      expect(r1Cols.statusCode).toBe(200);
      const r1Items = JSON.parse(r1Cols.body).data.items;
      expect(r1Items).toHaveLength(1);
      expect(r1Items[0].deliveryJobId).toBe(jobAId);
      expect(r1Items[0].status).toBe(LocalCodStatus.COD_AMOUNT_DUE);
      expect(r1Items[0].allocations).toBeUndefined(); // No seller commission leakage to rider!
      codAId = r1Items[0].id;
      codAExpectedMinor = r1Items[0].expectedAmountMinor;

      const r2Cols = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/rider/cod/collections',
        headers: { authorization: `Bearer ${rider2Token}` },
      });
      const r2Items = JSON.parse(r2Cols.body).data.items;
      expect(r2Items).toHaveLength(1);
      expect(r2Items[0].deliveryJobId).toBe(jobBId);
      codBId = r2Items[0].id;
      codBExpectedMinor = r2Items[0].expectedAmountMinor;

      const r3Cols = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/rider/cod/collections',
        headers: { authorization: `Bearer ${rider3Token}` },
      });
      const r3Items = JSON.parse(r3Cols.body).data.items;
      expect(r3Items).toHaveLength(1);
      expect(r3Items[0].deliveryJobId).toBe(jobCId);
      expect(r3Items[0].id).toBeTruthy();
      codCExpectedMinor = r3Items[0].expectedAmountMinor;

      // Verify none of the 3 seller payables are ELIGIBLE yet (still PENDING_VERIFICATION)
      const payRes = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/finance/payables',
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
      });
      expect(payRes.statusCode).toBe(200);
      const payables = JSON.parse(payRes.body).data.items;
      expect(payables.every((p: { status: string }) => p.status === 'PENDING_VERIFICATION')).toBe(true);
    });

    it('3-5. Enforces rider ownership, amount tampering block, idempotent offline retry, partial collection exception, and non-income summary', async () => {
      // Cross-rider attack: Rider 2 attempts to collect COD for Rider 1's deliveryJob
      const wrongRider = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/cod/collections/${jobAId}/collect`,
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: {
          collectedAmountMinor: codAExpectedMinor,
          exceptionType: CodCollectionExceptionType.NONE,
          idempotencyKey: 'fraud-cross-rider-1',
        },
      });
      expect(wrongRider.statusCode).toBe(403);

      // Overpayment / tampered amount rejected
      const overpay = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/cod/collections/${jobAId}/collect`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: {
          collectedAmountMinor: (BigInt(codAExpectedMinor) + 100n).toString(),
          exceptionType: CodCollectionExceptionType.NONE,
          idempotencyKey: 'fraud-overpay-1',
        },
      });
      expect(overpay.statusCode).toBe(400);

      // Rider 1 collects exact full COD for Job A
      const colA = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/cod/collections/${jobAId}/collect`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: {
          collectedAmountMinor: codAExpectedMinor,
          exceptionType: CodCollectionExceptionType.NONE,
          idempotencyKey: 'rider1-collect-jobA',
        },
      });
      expect(colA.statusCode).toBe(200);
      expect(JSON.parse(colA.body).data.collection.status).toBe(LocalCodStatus.CASH_COLLECTED_BY_RIDER);
      expect(JSON.parse(colA.body).data.duplicatePrevented).toBe(false);

      // Offline retry with SAME idempotency key succeeds cleanly without double-posting
      const retryColA = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/cod/collections/${jobAId}/collect`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: {
          collectedAmountMinor: codAExpectedMinor,
          exceptionType: CodCollectionExceptionType.NONE,
          idempotencyKey: 'rider1-collect-jobA',
        },
      });
      expect(retryColA.statusCode).toBe(200);
      expect(JSON.parse(retryColA.body).data.duplicatePrevented).toBe(true);

      // Duplicate attempt with NEW key rejected (409)
      const dupColA = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/cod/collections/${jobAId}/collect`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: {
          collectedAmountMinor: codAExpectedMinor,
          exceptionType: CodCollectionExceptionType.NONE,
          idempotencyKey: 'rider1-collect-jobA-duplicate',
        },
      });
      expect(dupColA.statusCode).toBe(409);

      // Rider 2 collects full COD for Job B
      const colB = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/cod/collections/${jobBId}/collect`,
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: {
          collectedAmountMinor: codBExpectedMinor,
          exceptionType: CodCollectionExceptionType.NONE,
          idempotencyKey: 'rider2-collect-jobB',
        },
      });
      expect(colB.statusCode).toBe(200);

      // Rider 3 reports Partial COD Collection Exception (policy enabled + mandatory reason)
      const partialMinor = (BigInt(codCExpectedMinor) - 5000n).toString();
      const colC = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/cod/collections/${jobCId}/collect`,
        headers: { authorization: `Bearer ${rider3Token}` },
        payload: {
          collectedAmountMinor: partialMinor,
          exceptionType: CodCollectionExceptionType.PARTIAL_COLLECTION,
          exceptionNote: 'Customer short by Rs 50, approved by support desk',
          allowPartialByPolicy: true,
          idempotencyKey: 'rider3-partial-jobC',
        },
      });
      expect(colC.statusCode).toBe(200);
      const colCData = JSON.parse(colC.body).data.collection;
      expect(colCData.shortageAmountMinor).toBe('5000');
      expect(colCData.exceptionType).toBe(CodCollectionExceptionType.PARTIAL_COLLECTION);

      // Verify Rider 1 COD summary distinguishes cash custody and explicitly sets isRiderIncome: false
      const sum1 = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/rider/cod/summary',
        headers: { authorization: `Bearer ${rider1Token}` },
      });
      expect(sum1.statusCode).toBe(200);
      const s1Data = JSON.parse(sum1.body).data;
      expect(s1Data.isRiderIncome).toBe(false);
      expect(s1Data.cashHeldByRiderMinor).toBe(codAExpectedMinor);
      expect(s1Data.cashVerifiedByOpsMinor).toBe('0');
    });

    it('6-9. Handles handover isolation, rejection+resubmit, shortage dispute+escalation, exact Ops verification with MFA & reconciliation balance', async () => {
      // Cross-rider handover inclusion blocked (Rider 2 trying to include Rider 1's codAId)
      const crossHandover = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/cod/handovers',
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: {
          collectionIds: [codAId],
          idempotencyKey: 'cross-handover-attack',
        },
      });
      expect(crossHandover.statusCode).toBe(403);

      // Rider 1 submits handover batch for Job A with private receipt evidence
      const hb1 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/cod/handovers',
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: {
          collectionIds: [codAId],
          depositReference: 'OPS-DESK-A1',
          evidenceFileName: 'receipt.jpg',
          evidenceMimeType: 'image/jpeg',
          evidenceBase64: Buffer.from('mock-receipt-bytes').toString('base64'),
          idempotencyKey: 'hb-rider1-attempt1',
        },
      });
      expect(hb1.statusCode).toBe(201);
      const hb1Id = JSON.parse(hb1.body).data.batch.id;
      expect(JSON.parse(hb1.body).data.batch.evidenceObjectKey).toContain('cod_receipt/');

      // Rider CANNOT verify their own handover (403)
      const riderVerify = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/handovers/${hb1Id}/verify`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: { verifiedTotalMinor: codAExpectedMinor },
      });
      expect(riderVerify.statusCode).toBe(403);

      // Ops Admin WITHOUT MFA CANNOT verify handover (403 MFA_REQUIRED)
      const noMfaVerify = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/handovers/${hb1Id}/verify`,
        headers: { authorization: `Bearer ${opsTokenNoMfa}` },
        payload: { verifiedTotalMinor: codAExpectedMinor },
      });
      expect(noMfaVerify.statusCode).toBe(403);

      // Ops Admin REJECTS Rider 1's first handover (returns collection to CASH_HANDOVER_REJECTED)
      const rej = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/handovers/${hb1Id}/reject`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: { reason: 'Deposit slip reference unclear, please resubmit.' },
      });
      expect(rej.statusCode).toBe(200);
      expect(JSON.parse(rej.body).data.batch.status).toBe('REJECTED');

      // Rider 1 resubmits handover cleanly -> Ops Admin verifies exact physical cash (leaving reserve ON_HOLD_RESERVE first)
      const hb1Resub = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/cod/handovers',
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: {
          collectionIds: [codAId],
          depositReference: 'OPS-DESK-A1-RESUB',
          idempotencyKey: 'hb-rider1-attempt2',
        },
      });
      expect(hb1Resub.statusCode).toBe(201);
      handoverBatchAId = JSON.parse(hb1Resub.body).data.batch.id;

      const verA = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/handovers/${handoverBatchAId}/verify`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          verifiedTotalMinor: codAExpectedMinor,
          releaseReserveImmediately: false,
          verificationNote: 'Physical cash verified at Bellari Ops Desk',
        },
      });
      expect(verA.statusCode).toBe(200);
      expect(JSON.parse(verA.body).data.batch.status).toBe('VERIFIED');

      // Rider 2 submits handover for Job B -> Ops Admin verifies with SHORTAGE (Rs 50 short) -> SHORTAGE_DISPUTED & escalated!
      const hb2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/cod/handovers',
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: {
          collectionIds: [codBId],
          depositReference: 'OPS-DESK-B1',
          idempotencyKey: 'hb-rider2-attempt1',
        },
      });
      expect(hb2.statusCode).toBe(201);
      handoverBatchBId = JSON.parse(hb2.body).data.batch.id;

      const shortVerified = (BigInt(codBExpectedMinor) - 5000n).toString();
      const verBShort = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/handovers/${handoverBatchBId}/verify`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: { verifiedTotalMinor: shortVerified, releaseReserveImmediately: true },
      });
      expect(verBShort.statusCode).toBe(200);
      expect(JSON.parse(verBShort.body).data.batch.status).toBe('SHORTAGE_DISPUTED');
      expect(JSON.parse(verBShort.body).data.batch.shortageTotalMinor).toBe('5000');

      const escB = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/handovers/${handoverBatchBId}/escalate`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          escalationStatus: 'UNDER_INVESTIGATION',
          escalationNote: 'Rider 2 short by Rs 50 at cash desk',
        },
      });
      expect(escB.statusCode).toBe(200);
      expect(JSON.parse(escB.body).data.batch.escalationStatus).toBe('UNDER_INVESTIGATION');

      // Reconciliation endpoint reports balanced global ledger (netDriftMinor === '0')
      const recon = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/finance/reconciliation',
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
      });
      expect(recon.statusCode).toBe(200);
      const reconData = JSON.parse(recon.body).data;
      expect(reconData.ledgerBalanced).toBe(true);
      expect(reconData.ledgerNetDriftMinor).toBe('0');
      expect(reconData.verifiedHandoversCount).toBe(1);
      expect(reconData.rejectedHandoversCount).toBe(1);
      expect(reconData.unresolvedDisputesCount).toBeGreaterThanOrEqual(2);
    });

    it('10-12. Executes reserve release, financial adjustment, two-stage refund (with over-refund block) & ledger inspection', async () => {
      // Cannot settle Seller A payable while ON_HOLD_RESERVE
      const earlySettle = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/finance/settlements',
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
        payload: {
          sellerId: 'seller-a',
          sellerOrderIds: [sellerOrderAId],
          idempotencyKey: 'early-settle-blocked',
        },
      });
      expect(earlySettle.statusCode).toBe(403);

      // Finance Admin releases reserve on Seller A payable -> ELIGIBLE
      const rel = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/payables/${sellerOrderAId}/release-reserve`,
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
        payload: { note: 'Return window elapsed' },
      });
      expect(rel.statusCode).toBe(200);
      expect(JSON.parse(rel.body).data.payable.status).toBe('ELIGIBLE');

      // Financial DEBIT adjustment of Rs 10 (1000 paise) on Seller A payable
      const adj = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/payables/${sellerOrderAId}/adjust`,
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
        payload: {
          adjustmentType: 'DEBIT',
          amountMinor: '1000',
          reason: 'Authorized packaging material deduction',
          idempotencyKey: 'adj-seller-a-1',
        },
      });
      expect(adj.statusCode).toBe(200);
      expect(JSON.parse(adj.body).data.payable.deductionsMinor).toBe('1000');

      // Over-refund blocked (> ₹500 gross)
      const overRefund = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/finance/refunds',
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
        payload: {
          orderGroupId: multiOrderGroupId,
          sellerOrderId: sellerOrderAId,
          amountMinor: '99999',
          reason: 'Excessive refund attempt',
          isCodRefundException: true,
          idempotencyKey: 'over-refund-attack',
        },
      });
      expect(overRefund.statusCode).toBe(400);

      // Valid partial COD refund exception (Rs 50 = 5000 paise): REQUESTED -> APPROVED -> COMPLETED
      const refCreate = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/finance/refunds',
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
        payload: {
          orderGroupId: multiOrderGroupId,
          sellerOrderId: sellerOrderAId,
          amountMinor: '5000',
          reason: 'Missing side dish in food order',
          isCodRefundException: true,
          idempotencyKey: 'ref-seller-a-50rs',
        },
      });
      expect(refCreate.statusCode).toBe(201);
      const refundId = JSON.parse(refCreate.body).data.refund.id;

      // Cannot complete refund BEFORE approval!
      const earlyComplete = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/refunds/${refundId}/complete`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: {},
      });
      expect(earlyComplete.statusCode).toBe(409);

      // Approve refund
      const refApprove = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/refunds/${refundId}/decide`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: { decision: 'APPROVE' },
      });
      expect(refApprove.statusCode).toBe(200);
      expect(JSON.parse(refApprove.body).data.refund.status).toBe('APPROVED');

      // Complete refund -> updates Seller A net payable & posts balanced ledger
      const refComplete = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/refunds/${refundId}/complete`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: { providerRefundRef: 'MOCK-REF-50RS' },
      });
      expect(refComplete.statusCode).toBe(200);
      expect(JSON.parse(refComplete.body).data.refund.status).toBe('COMPLETED');

      // Check global double-entry ledger remains strictly balanced (0 drift)
      const ledgerAccs = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/finance/ledger/accounts',
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
      });
      expect(ledgerAccs.statusCode).toBe(200);
      expect(JSON.parse(ledgerAccs.body).data.balanced).toBe(true);
      expect(JSON.parse(ledgerAccs.body).data.netDriftMinor).toBe('0');
    });

    it('13-16. Enforces Maker !== Checker, separate Initiate vs Confirm, Failed+Retry, Immutable Reversal, Tenant-Isolated Seller Portal & Audit Logs', async () => {
      // Seller attempting to create/approve their own settlement is BLOCKED (403)
      const sellerSelfSettle = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/finance/settlements',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          sellerId: 'seller-a',
          sellerOrderIds: [sellerOrderAId],
          idempotencyKey: 'seller-self-settle-attack',
        },
      });
      expect(sellerSelfSettle.statusCode).toBe(403);

      // Finance Maker creates settlement batch for Seller A
      const createSet = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/finance/settlements',
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
        payload: {
          sellerId: 'seller-a',
          sellerOrderIds: [sellerOrderAId],
          paymentMethod: SettlementPaymentMethod.MOCK_BANK_TRANSFER,
          supportingDocRef: 'SETTLE-DOC-A1',
          idempotencyKey: 'settle-seller-a-batch1',
        },
      });
      expect(createSet.statusCode).toBe(201);
      settlementAId = JSON.parse(createSet.body).data.settlement.id;
      expect(JSON.parse(createSet.body).data.settlement.status).toBe(
        SellerSettlementStatus.PENDING_APPROVAL,
      );

      // Concurrent/duplicate settlement attempt on the SAME payable blocked (409)
      const doubleSettle = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/finance/settlements',
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
        payload: {
          sellerId: 'seller-a',
          sellerOrderIds: [sellerOrderAId],
          idempotencyKey: 'settle-seller-a-concurrent-dup',
        },
      });
      expect(doubleSettle.statusCode).toBe(409);

      // MAKER self-approval BLOCKED (403 MAKER_CHECKER_VIOLATION)
      const selfApprove = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/settlements/${settlementAId}/approve`,
        headers: { authorization: `Bearer ${financeMakerTokenMfa}` },
      });
      expect(selfApprove.statusCode).toBe(403);

      // Distinct CHECKER approves settlement -> APPROVED (NOT yet paid!)
      const checkerApprove = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/settlements/${settlementAId}/approve`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
      });
      expect(checkerApprove.statusCode).toBe(200);
      expect(JSON.parse(checkerApprove.body).data.settlement.status).toBe(
        SellerSettlementStatus.APPROVED,
      );

      // Cannot confirm payment BEFORE initiating payment (409)
      const earlyConfirm = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/settlements/${settlementAId}/confirm-payment`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: { bankOrUtrReference: 'UTR-TOO-EARLY' },
      });
      expect(earlyConfirm.statusCode).toBe(409);

      // Simulate FAILED mock payout initiation -> FAILED -> Retry succeeds -> DISBURSING
      const failInit = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/settlements/${settlementAId}/initiate-payment`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: { forceMockFailure: true },
      });
      expect(failInit.statusCode).toBe(200);
      expect(JSON.parse(failInit.body).data.settlement.status).toBe(SellerSettlementStatus.FAILED);

      const retryInit = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/settlements/${settlementAId}/retry`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: { forceMockFailure: false },
      });
      expect(retryInit.statusCode).toBe(200);
      expect(JSON.parse(retryInit.body).data.settlement.status).toBe(
        SellerSettlementStatus.DISBURSING,
      );

      // Confirm payment with UTR reference -> COMPLETED + balanced ledger + payable SETTLED
      const confirm = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/settlements/${settlementAId}/confirm-payment`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: { bankOrUtrReference: 'UTR-HDFC-20261228-001' },
      });
      expect(confirm.statusCode).toBe(200);
      expect(JSON.parse(confirm.body).data.settlement.status).toBe(
        SellerSettlementStatus.COMPLETED,
      );
      expect(JSON.parse(confirm.body).data.settlement.payoutProviderRef).toBe(
        'UTR-HDFC-20261228-001',
      );

      // Completed settlement is IMMUTABLE (second confirm returns 409)
      const editCompleted = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/settlements/${settlementAId}/confirm-payment`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: { bankOrUtrReference: 'UTR-TAMPERED' },
      });
      expect(editCompleted.statusCode).toBe(409);

      // Seller A Read-Only Financial Portal sees ONLY Seller A's settled payout & CSV statement
      const sASum = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/finance/summary',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(sASum.statusCode).toBe(200);
      expect(JSON.parse(sASum.body).data.sellerId).toBe('seller-a');
      expect(BigInt(JSON.parse(sASum.body).data.settledPayableMinor) > 0n).toBe(true);

      const sACsv = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/finance/statement.csv',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(sACsv.statusCode).toBe(200);
      expect(sACsv.body).toContain(sellerOrderAId);
      expect(sACsv.body).not.toContain(sellerOrderBId); // Strict tenant isolation!

      // Seller B sees ZERO settled payouts and CANNOT see Seller A's data
      const sBSets = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/finance/settlements',
        headers: { authorization: `Bearer ${sellerBToken}` },
      });
      expect(sBSets.statusCode).toBe(200);
      expect(JSON.parse(sBSets.body).data.items).toHaveLength(0);

      // Controlled Settlement Reversal posts immutable reversal ledger entry & unlocks payable
      const revSet = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/finance/settlements/${settlementAId}/reverse`,
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
        payload: {
          reason: 'Bank returned funds due to closed beneficiary account',
          idempotencyKey: 'rev-settlement-a-1',
        },
      });
      expect(revSet.statusCode).toBe(200);
      expect(JSON.parse(revSet.body).data.settlement.status).toBe(SellerSettlementStatus.REVERSED);
      expect(JSON.parse(revSet.body).data.settlement.reversalLedgerTransactionId).toBeTruthy();

      // Global ledger remains strictly balanced (0 drift) after reversal
      const finalRecon = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/finance/reconciliation',
        headers: { authorization: `Bearer ${financeCheckerTokenMfa}` },
      });
      expect(JSON.parse(finalRecon.body).data.ledgerBalanced).toBe(true);
      expect(JSON.parse(finalRecon.body).data.ledgerNetDriftMinor).toBe('0');

      // Audit logs captured all critical financial events
      const auditActions = new Set((await auditRepo.list()).map((a) => a.action));
      expect(auditActions.has('COD_COLLECTED_BY_RIDER')).toBe(true);
      expect(auditActions.has('COD_HANDOVER_SUBMITTED')).toBe(true);
      expect(auditActions.has('COD_HANDOVER_REJECTED')).toBe(true);
      expect(auditActions.has('COD_HANDOVER_VERIFIED')).toBe(true);
      expect(auditActions.has('COD_HANDOVER_SHORTAGE_DISPUTED')).toBe(true);
      expect(auditActions.has('COD_HANDOVER_DISPUTE_ESCALATED')).toBe(true);
      expect(auditActions.has('SELLER_PAYABLE_RESERVE_RELEASED')).toBe(true);
      expect(auditActions.has('SELLER_PAYABLE_ADJUSTED')).toBe(true);
      expect(auditActions.has('REFUND_REQUESTED')).toBe(true);
      expect(auditActions.has('REFUND_APPROVED')).toBe(true);
      expect(auditActions.has('REFUND_COMPLETED')).toBe(true);
      expect(auditActions.has('SELLER_SETTLEMENT_CREATED')).toBe(true);
      expect(auditActions.has('SELLER_SETTLEMENT_APPROVED')).toBe(true);
      expect(auditActions.has('SELLER_SETTLEMENT_PAYMENT_FAILED')).toBe(true);
      expect(auditActions.has('SELLER_SETTLEMENT_PAYMENT_INITIATED')).toBe(true);
      expect(auditActions.has('SELLER_SETTLEMENT_COMPLETED')).toBe(true);
      expect(auditActions.has('SELLER_SETTLEMENT_REVERSED')).toBe(true);
    });
  });
});
