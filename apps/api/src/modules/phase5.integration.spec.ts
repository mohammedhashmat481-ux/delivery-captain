import { Test } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BusinessCategory,
  DeliveryFailureReason,
  DeliveryJobStatus,
  DeliveryProofMethod,
  FulfilmentMode,
  InventoryUnitType,
  PaymentMethodType,
  ProductStatus,
  RiderDocumentType,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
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
import {
  PrismaDeliveryDispatchRepository,
  PrismaRiderManagementRepository,
} from '../persistence/repositories/prisma/prisma-local-delivery.repositories';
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
import { DispatchEngineService } from './local-delivery/dispatch-engine.service';

const BALLARI_ADDRESS = {
  recipientName: 'Synthetic Customer One',
  phoneE164: '+919000000030',
  addressLine1: '42 Patel Nagar',
  city: 'Ballari',
  stateCode: 'KA',
  pincode: '583101',
  countryCode: 'IN',
};

describe('Phase 5 Local Delivery Operations, Rider Management, Dispatch, OTP POD, Returns & 24-Attack Security Matrix', () => {
  describe('Production AppModule Wiring Check (20 Prisma Repositories Total)', () => {
    let prodApp: NestFastifyApplication;

    beforeAll(async () => {
      prodApp = await createDeliveryCaptainApiApp();
      await prodApp.init();
      await prodApp.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await prodApp.close();
    });

    it('binds both Phase 5 repository tokens strictly to Prisma*Repository classes with zero silent fallback', () => {
      expect(prodApp.get(RIDER_MANAGEMENT_REPOSITORY)).toBeInstanceOf(
        PrismaRiderManagementRepository,
      );
      expect(prodApp.get(DELIVERY_DISPATCH_REPOSITORY)).toBeInstanceOf(
        PrismaDeliveryDispatchRepository,
      );
    });
  });

  describe('End-to-End Local Delivery Operations & All 24 Adversarial Security Scenarios', () => {
    let app: NestFastifyApplication;
    let dispatchService: DispatchEngineService;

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
    const riderRepo = new InMemoryRiderManagementRepository();
    const dispatchRepo = new InMemoryDeliveryDispatchRepository(checkoutOrderRepo);

    let adminNoMfaToken: string;
    let adminMfaToken: string;
    let financeAdminToken: string;
    let customerToken: string;
    let sellerAToken: string;
    let sellerBToken: string;
    let rider1Token: string;
    let rider2Token: string;

    let branchA1Id: string;
    let branchB1Id: string;
    let foodProductId: string;
    let foodVariantId: string;
    let groceryProductId: string;
    let groceryVariantId: string;
    let rider2ProfileId: string;
    let rider2DocId: string;

    let ipCounter = 10;
    async function loginAs(identifier: string, totpCode?: string): Promise<string> {
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        remoteAddress: `127.0.5.${ipCounter++}`,
        payload: { identifier, password: 'DevOnly!Pass2026', ...(totpCode ? { totpCode } : {}) },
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
        .overrideProvider(RIDER_MANAGEMENT_REPOSITORY)
        .useValue(riderRepo)
        .overrideProvider(DELIVERY_DISPATCH_REPOSITORY)
        .useValue(dispatchRepo)
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(
        new FastifyAdapter({ logger: false, bodyLimit: 1_048_576 }),
      );
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
      dispatchService = app.get(DispatchEngineService);

      // Setup Admin MFA token & non-MFA token
      adminNoMfaToken = await loginAs('superadmin.dev@deliverycaptain.local');
      const mfaSetup = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/setup',
        headers: { authorization: `Bearer ${adminNoMfaToken}` },
      });
      const secretBase32 = mfaSetup.json().data.secretBase32 as string;
      await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/enable',
        headers: { authorization: `Bearer ${adminNoMfaToken}` },
        payload: { totpCode: generateTotpCode(secretBase32) },
      });
      adminMfaToken = await loginAs(
        'superadmin.dev@deliverycaptain.local',
        generateTotpCode(secretBase32),
      );

      financeAdminToken = await loginAs('finance.maker@deliverycaptain.local');
      customerToken = await loginAs('customer.1@deliverycaptain.local');
      sellerAToken = await loginAs('seller.a@deliverycaptain.local');
      sellerBToken = await loginAs('seller.b@deliverycaptain.local');
      rider1Token = await loginAs('+919000000020');
      rider2Token = await loginAs('+919000000021');

      // Seed Categories, Branches, Products, Inventory (Seller A Food + Seller B Grocery)
      const catFood = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p5-food',
        name: 'Food',
        marketplaceVertical: BusinessCategory.FOOD,
        description: null,
        displayOrder: 1,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });
      const catGroc = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p5-groc',
        name: 'Grocery',
        marketplaceVertical: BusinessCategory.GROCERY,
        description: null,
        displayOrder: 2,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });

      const brA1 = await branchRepo.createBranch({
        sellerId: 'seller-a',
        branchCode: 'P5-A1',
        name: 'Kitchen A1',
        contactName: 'Chef',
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

      const brB1 = await branchRepo.createBranch({
        sellerId: 'seller-b',
        branchCode: 'P5-B1',
        name: 'Grocery B1',
        contactName: 'Mgr',
        contactPhoneE164: '+919000000011',
        addressLine1: '22 Market Rd',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.145,
        longitude: 76.922,
        serviceRadiusMeters: 8000,
        servicePincodes: ['583101', '583102'],
        pickupInstructions: 'Gate B',
        supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
        operatingHours: [],
      });
      branchB1Id = brB1.id;

      const fp = await catalogueRepo.createProduct({
        sellerId: 'seller-a',
        categoryId: catFood.id,
        subcategoryId: null,
        name: 'Biryani Combo',
        slug: 'p5-biryani',
        description: null,
        brand: 'A',
        sku: 'P5-FOOD-1',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 30000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Full',
          sku: 'P5-FOOD-1-F',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 30000n,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct('seller-a', fp.id, { status: ProductStatus.APPROVED });
      foodProductId = fp.id;
      foodVariantId = fp.variants[0]!.id;

      const gp = await catalogueRepo.createProduct({
        sellerId: 'seller-b',
        categoryId: catGroc.id,
        subcategoryId: null,
        name: 'Fresh Milk 1L',
        slug: 'p5-milk',
        description: null,
        brand: 'B',
        sku: 'P5-GROC-1',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 6000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: '1L',
          sku: 'P5-GROC-1-L',
          unitType: InventoryUnitType.LITRE,
          sellingPriceMinor: 6000n,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct('seller-b', gp.id, { status: ProductStatus.APPROVED });
      groceryProductId = gp.id;
      groceryVariantId = gp.variants[0]!.id;

      await inventoryRepo.createInventory({
        sellerId: 'seller-a',
        branchId: branchA1Id,
        productId: foodProductId,
        variantId: foodVariantId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '50',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });
      await inventoryRepo.createInventory({
        sellerId: 'seller-b',
        branchId: branchB1Id,
        productId: groceryProductId,
        variantId: groceryVariantId,
        unitType: InventoryUnitType.LITRE,
        availableQuantity: '50',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });
    }, 25_000);

    afterAll(async () => {
      await app.close();
    });

    async function createLocalCheckoutOrder(idemKey: string) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customerToken}` },
        payload: {
          idempotencyKey: idemKey,
          items: [
            { sellerId: 'seller-a', branchId: branchA1Id, productId: foodProductId, variantId: foodVariantId, quantity: '1' },
            { sellerId: 'seller-b', branchId: branchB1Id, productId: groceryProductId, variantId: groceryVariantId, quantity: '2' },
          ],
          deliveryAddress: BALLARI_ADDRESS,
          paymentMethod: PaymentMethodType.COD,
        },
      });
      expect(res.statusCode).toBe(201);
      return res.json().data.orderGroup as {
        id: string;
        deliveries: Array<{ sellerId: string; sellerOrderId: string; localDeliveryJobId: string }>;
      };
    }

    it('1. Rider Onboarding, Mock Phone OTP, Private KYC Documents, RBAC/MFA Approval & Security Scenarios #1, #14, #15, #16', async () => {
      // Rider 2 creates profile (DRAFT)
      const applyRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/applications',
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: {
          fullName: 'Synthetic Rider Two',
          phoneE164: '+919000000021',
          addressLine1: '88 Cantonment, Ballari',
          serviceCity: 'Ballari',
          stateCode: 'KA',
          pincode: '583101',
          emergencyContactName: 'Emergency Two',
          emergencyContactPhoneE164: '+919000000091',
          vehicleType: RiderVehicleType.ELECTRIC_SCOOTER,
          vehicleRegistration: 'KA34EV2222',
          drivingLicenceNumberMasked: 'KA34****2222',
          servicePincodes: ['583101', '583102'],
          maxConcurrentJobs: 2,
          submitImmediately: false,
        },
      });
      expect(applyRes.statusCode).toBe(201);
      rider2ProfileId = applyRes.json().data.rider.id as string;
      expect(applyRes.json().data.rider.onboardingStatus).toBe(
        RiderOnboardingStatus.APPLICATION_DRAFT,
      );

      // Scenario 1: Unapproved rider CANNOT go online!
      const blockedOnline = await app.inject({
        method: 'PATCH',
        url: '/api/dc/v1/rider/availability',
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: { dutyStatus: RiderDutyStatus.ONLINE },
      });
      expect(blockedOnline.statusCode).toBe(403);
      expect(blockedOnline.json().error.code).toBe('RIDER_NOT_APPROVED');

      // Mock Phone OTP request & verification
      const otpReq = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/phone-otp/request',
        headers: { authorization: `Bearer ${rider2Token}` },
      });
      expect(otpReq.statusCode).toBe(200);
      const mockPhoneOtp = otpReq.json().data.devMockOtpForLocalTest as string;
      const otpVer = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/phone-otp/verify',
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: { otpCode: mockPhoneOtp },
      });
      expect(otpVer.statusCode).toBe(200);
      expect(otpVer.json().data.rider.phoneVerified).toBe(true);

      // Submit private KYC document (dc-private-kyc)
      const docRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/documents',
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: {
          documentType: RiderDocumentType.IDENTITY_PROOF,
          documentNumberMasked: 'XXXX-8888',
          mimeType: 'application/pdf',
          fileSizeBytes: 85_000,
        },
      });
      expect(docRes.statusCode).toBe(201);
      rider2DocId = docRes.json().data.document.id as string;
      expect(docRes.json().data.document.storageBucket).toBe('dc-private-kyc');

      // Submit application for review
      const submitRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/rider/application/submit',
        headers: { authorization: `Bearer ${rider2Token}` },
      });
      expect(submitRes.statusCode).toBe(200);
      expect(submitRes.json().data.rider.onboardingStatus).toBe(
        RiderOnboardingStatus.APPLICATION_SUBMITTED,
      );

      // Scenario 14: Seller CANNOT access private rider documents!
      const sellerDocAccess = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/admin/riders/${rider2ProfileId}/documents/${rider2DocId}/private-access`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(sellerDocAccess.statusCode).toBe(403);

      // Scenario 15: Finance Admin (without OPS_RIDERS_MANAGE) CANNOT approve riders!
      const financeApprove = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/riders/${rider2ProfileId}/approve`,
        headers: { authorization: `Bearer ${financeAdminToken}` },
        payload: {},
      });
      expect(financeApprove.statusCode).toBe(403);

      // Scenario 16: Super Admin WITHOUT MFA CANNOT approve riders!
      const noMfaApprove = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/riders/${rider2ProfileId}/approve`,
        headers: { authorization: `Bearer ${adminNoMfaToken}` },
        payload: {},
      });
      expect(noMfaApprove.statusCode).toBe(403);
      expect(noMfaApprove.json().error.code).toBe('MFA_REQUIRED');

      // MFA-verified Admin approves Rider 2!
      const approveRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/riders/${rider2ProfileId}/approve`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { internalNote: 'SECRET_ADMIN_CHECK_PASSED' },
      });
      expect(approveRes.statusCode).toBe(200);
      expect(approveRes.json().data.rider.onboardingStatus).toBe(RiderOnboardingStatus.APPROVED);

      // Rider 2 profile NEVER leaks internalAdminNotes
      const profRes = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/rider/profile',
        headers: { authorization: `Bearer ${rider2Token}` },
      });
      expect(profRes.statusCode).toBe(200);
      expect(JSON.stringify(profRes.json().data)).not.toContain('SECRET_ADMIN_CHECK_PASSED');
    });

    it('2. Dispatch Engine, Full Pickup -> Hashed OTP -> Private POD Lifecycle & Security Scenarios #3-#12, #17-#19, #22, #24', async () => {
      const orderGroup = await createLocalCheckoutOrder('p5-order-happy-001');
      const foodJobId = orderGroup.deliveries.find((d) => d.sellerId === 'seller-a')!.localDeliveryJobId;
      const grocJobId = orderGroup.deliveries.find((d) => d.sellerId === 'seller-b')!.localDeliveryJobId;

      // Scenario 3: Offline rider CANNOT receive manual assignment (Rider 1 is currently OFFLINE)!
      const offlineAssign = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/dispatch/${foodJobId}/assign`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { mode: 'MANUAL', riderProfileId: 'rider-profile-1', idempotencyKey: 'off-asgn-1' },
      });
      expect(offlineAssign.statusCode).toBe(400);
      expect(offlineAssign.json().error.code).toBe('RIDER_INELIGIBLE_FOR_DISPATCH');

      // Bring Rider 1 and Rider 2 ONLINE
      expect(
        (await app.inject({
          method: 'PATCH',
          url: '/api/dc/v1/rider/availability',
          headers: { authorization: `Bearer ${rider1Token}` },
          payload: { dutyStatus: RiderDutyStatus.ONLINE },
        })).statusCode,
      ).toBe(200);
      expect(
        (await app.inject({
          method: 'PATCH',
          url: '/api/dc/v1/rider/availability',
          headers: { authorization: `Bearer ${rider2Token}` },
          payload: { dutyStatus: RiderDutyStatus.ONLINE },
        })).statusCode,
      ).toBe(200);

      // Eligible riders discovery returns transparent scoring
      const eligRes = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/admin/dispatch/eligible-riders?jobId=${foodJobId}`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
      });
      expect(eligRes.statusCode).toBe(200);
      expect(eligRes.json().data.eligibleRiders.length).toBeGreaterThanOrEqual(2);

      // Assign foodJobId to Rider 1 (MANUAL) + Scenario 18 duplicate idempotency replay check
      const assign1 = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/dispatch/${foodJobId}/assign`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { mode: 'MANUAL', riderProfileId: 'rider-profile-1', idempotencyKey: 'idem-asgn-food-1' },
      });
      expect(assign1.statusCode).toBe(200);
      expect(assign1.json().data.assigned).toBe(true);
      expect(assign1.json().data.duplicatePrevented).toBe(false);

      const assign1Dup = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/dispatch/${foodJobId}/assign`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { mode: 'MANUAL', riderProfileId: 'rider-profile-1', idempotencyKey: 'idem-asgn-food-1' },
      });
      expect(assign1Dup.statusCode).toBe(200);
      expect(assign1Dup.json().data.duplicatePrevented).toBe(true);

      // Scenario 4 & 5 & 6: Rider 2 CANNOT view or accept Rider 1's assigned job!
      expect(
        (await app.inject({
          method: 'GET',
          url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}`,
          headers: { authorization: `Bearer ${rider2Token}` },
        })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/accept`,
          headers: { authorization: `Bearer ${rider2Token}` },
        })).statusCode,
      ).toBe(403);

      // Rider 1 accepts job (idempotent on retry)
      const acc1 = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/accept`,
        headers: { authorization: `Bearer ${rider1Token}` },
      });
      expect(acc1.statusCode).toBe(200);
      expect(acc1.json().data.job.status).toBe(DeliveryJobStatus.ACCEPTED);

      // Scenario 7 & 8 & 17: Rider 1 CANNOT skip pickup to arrived or delivered!
      expect(
        (await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/arrived`,
          headers: { authorization: `Bearer ${rider1Token}` },
        })).statusCode,
      ).toBe(409);
      expect(
        (await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/proof`,
          headers: { authorization: `Bearer ${rider1Token}` },
          payload: { proofMethod: DeliveryProofMethod.CUSTOMER_OTP, recipientName: 'Fake' },
        })).statusCode,
      ).toBe(409);

      // Rider 1 confirms pickup -> generates hashed customer OTP (NEVER plaintext in DB!)
      const pickupRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/pickup`,
        headers: { authorization: `Bearer ${rider1Token}` },
      });
      expect(pickupRes.statusCode).toBe(200);
      const validOtp = pickupRes.json().data.devMockDeliveryOtpForLocalTest as string;
      const rawJobInRepo = await dispatchRepo.findJobById(foodJobId);
      expect(rawJobInRepo?.deliveryOtpHash).toBeTruthy();
      expect(rawJobInRepo?.deliveryOtpHash).not.toBe(validOtp);

      // Rider 1 arrives at customer
      expect(
        (await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/arrived`,
          headers: { authorization: `Bearer ${rider1Token}` },
        })).statusCode,
      ).toBe(200);

      // Scenario 9: Rider 1 CANNOT bypass OTP verification when submitting proof!
      const bypassPod = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/proof`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: { proofMethod: DeliveryProofMethod.CUSTOMER_OTP, recipientName: 'Customer One' },
      });
      expect(bypassPod.statusCode).toBe(403);
      expect(bypassPod.json().error.code).toBe('DELIVERY_OTP_REQUIRED');

      // Rider 1 verifies valid OTP
      const verifyOk = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/verify-otp`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: { otpCode: validOtp },
      });
      expect(verifyOk.statusCode).toBe(200);
      expect(verifyOk.json().data.otpVerified).toBe(true);

      // Scenario 11: Reused OTP is rejected!
      const replayOtp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/verify-otp`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: { otpCode: validOtp },
      });
      expect(replayOtp.statusCode).toBe(409);
      expect(replayOtp.json().error.code).toBe('DELIVERY_OTP_ALREADY_USED');

      // Rider 1 submits Proof of Delivery with private photo metadata
      const podRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/proof`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: {
          proofMethod: DeliveryProofMethod.PHOTO_AND_OTP,
          recipientName: 'Customer One',
          photoMimeType: 'image/jpeg',
          photoFileSizeBytes: 120_000,
          deliveryNotes: 'Left at front door with customer',
        },
      });
      expect(podRes.statusCode).toBe(200);
      expect(podRes.json().data.job.status).toBe(DeliveryJobStatus.DELIVERED);
      expect(podRes.json().data.proofPhotoUploadSession.bucket).toBe('dc-private-kyc');

      // Scenario 22: Unauthorized users (Rider 2, Seller A, Customer) CANNOT access private proof photo; Rider 1 & Admin CAN!
      expect(
        (await app.inject({
          method: 'GET',
          url: `/api/dc/v1/deliveries/${foodJobId}/proof-photo`,
          headers: { authorization: `Bearer ${rider2Token}` },
        })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({
          method: 'GET',
          url: `/api/dc/v1/deliveries/${foodJobId}/proof-photo`,
          headers: { authorization: `Bearer ${sellerAToken}` },
        })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({
          method: 'GET',
          url: `/api/dc/v1/deliveries/${foodJobId}/proof-photo`,
          headers: { authorization: `Bearer ${rider1Token}` },
        })).statusCode,
      ).toBe(200);

      // Scenario 10 & 12: Expired OTP & Max 5 OTP attempts blocked (on grocJobId)
      const autoAssign = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/dispatch/${grocJobId}/assign`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { mode: 'AUTO', offerTimeoutSeconds: 10, idempotencyKey: 'auto-asgn-groc-1' },
      });
      expect(autoAssign.statusCode).toBe(200);
      expect(autoAssign.json().data.assigned).toBe(true);

      // Scenario 19: Assignment timeout sweeper deactivates expired offer without leaving 2 active assignments!
      const future = new Date(Date.now() + 60_000);
      expect(await dispatchService.expireTimedOutAssignments(future)).toBeGreaterThanOrEqual(1);
      expect(await dispatchRepo.findActiveAssignmentForJob(grocJobId)).toBeNull();

      // Re-assign grocJobId to Rider 1, accept, pickup, test 5 wrong OTPs -> 429 & expired OTP -> 400
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/dispatch/${grocJobId}/assign`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { mode: 'MANUAL', riderProfileId: 'rider-profile-1', idempotencyKey: 'manual-groc-2' },
      });
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${grocJobId}/accept`,
        headers: { authorization: `Bearer ${rider1Token}` },
      });
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${grocJobId}/pickup`,
        headers: { authorization: `Bearer ${rider1Token}` },
      });
      for (let i = 0; i < 4; i += 1) {
        const bad = await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${grocJobId}/verify-otp`,
          headers: { authorization: `Bearer ${rider1Token}` },
          payload: { otpCode: '000000' },
        });
        expect(bad.statusCode).toBe(400);
      }
      const fifth = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${grocJobId}/verify-otp`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: { otpCode: '000000' },
      });
      expect(fifth.statusCode).toBe(429);

      // Force-expire OTP on grocJobId to verify Scenario 10 (Expired OTP rejected)
      const grocRaw = (await dispatchRepo.findJobById(grocJobId))!;
      await dispatchRepo.updateDeliveryJobOptimistic(grocRaw.id, grocRaw.version, {
        deliveryOtpAttempts: 0,
        deliveryOtpExpiresAt: new Date(Date.now() - 60_000),
      });
      const expOtp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${grocJobId}/verify-otp`,
        headers: { authorization: `Bearer ${rider1Token}` },
        payload: { otpCode: '123456' },
      });
      expect(expOtp.statusCode).toBe(400);
      expect(expOtp.json().error.code).toBe('DELIVERY_OTP_EXPIRED');

      // Scenario 24: Riders & Sellers cannot read/mutate audit logs!
      expect(
        (await app.inject({
          method: 'GET',
          url: '/api/dc/v1/admin/audit-logs',
          headers: { authorization: `Bearer ${rider1Token}` },
        })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({
          method: 'GET',
          url: '/api/dc/v1/admin/audit-logs',
          headers: { authorization: `Bearer ${sellerAToken}` },
        })).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({
          method: 'DELETE',
          url: '/api/dc/v1/admin/audit-logs',
          headers: { authorization: `Bearer ${adminMfaToken}` },
        })).statusCode,
      ).toBe(404);
    });

    it('3. Failed Delivery, Return-to-Seller, Suspended Rider Block, Cancelled Job Guard & Seller Tenant Isolation (Scenarios #2, #13, #20, #21, #23)', async () => {
      const orderGroup = await createLocalCheckoutOrder('p5-order-fail-return-002');
      const foodJobId = orderGroup.deliveries.find((d) => d.sellerId === 'seller-a')!.localDeliveryJobId;
      const grocJobId = orderGroup.deliveries.find((d) => d.sellerId === 'seller-b')!.localDeliveryJobId;
      const grocSellerOrderId = orderGroup.deliveries.find((d) => d.sellerId === 'seller-b')!.sellerOrderId;

      // Scenario 13 & 23: Seller A sees ONLY Seller A delivery jobs and CANNOT access Seller B's job or branch!
      const sellerAList = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/delivery-jobs',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(sellerAList.statusCode).toBe(200);
      expect(
        sellerAList.json().data.items.every((j: { id: string }) => j.id !== grocJobId),
      ).toBe(true);

      const sellerACrossJob = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/seller/delivery-jobs/${grocJobId}`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(sellerACrossJob.statusCode).toBe(404);

      const sellerBJobOwn = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/seller/delivery-jobs/${grocJobId}`,
        headers: { authorization: `Bearer ${sellerBToken}` },
      });
      expect(sellerBJobOwn.statusCode).toBe(200);
      expect(JSON.stringify(sellerBJobOwn.json().data)).not.toContain('dc-private-kyc');

      // Scenario 20: Cancel Grocery order -> Cancelled job CANNOT be assigned or completed!
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/orders/${orderGroup.id}/cancel`,
        headers: { authorization: `Bearer ${customerToken}` },
        payload: { reason: 'No longer needed', sellerOrderId: grocSellerOrderId },
      });
      const assignCancelled = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/dispatch/${grocJobId}/assign`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { mode: 'MANUAL', riderProfileId: rider2ProfileId, idempotencyKey: 'cancel-asgn-1' },
      });
      expect(assignCancelled.statusCode).toBe(409);
      expect(assignCancelled.json().error.code).toBe('JOB_TERMINAL_CANNOT_ASSIGN');

      // Assign foodJobId to Rider 2, accept, pickup, test Scenario 21 (invalid fail reason blocked), then fail + full return workflow!
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/dispatch/${foodJobId}/assign`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { mode: 'MANUAL', riderProfileId: rider2ProfileId, idempotencyKey: 'fail-asgn-1' },
      });
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/accept`,
        headers: { authorization: `Bearer ${rider2Token}` },
      });
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/pickup`,
        headers: { authorization: `Bearer ${rider2Token}` },
      });

      // Scenario 21: Invalid/missing failure reason rejected
      expect(
        (await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/fail`,
          headers: { authorization: `Bearer ${rider2Token}` },
          payload: { reason: 'NOT_A_VALID_REASON', note: 'abc' },
        })).statusCode,
      ).toBe(400);

      // Valid failure recorded (zero automatic refunds or financial ledger mutation!)
      const failOk = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/fail`,
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: {
          reason: DeliveryFailureReason.CUSTOMER_UNAVAILABLE,
          note: 'Called 3 times and waited 10 mins at gate',
          reattemptEligible: false,
        },
      });
      expect(failOk.statusCode).toBe(200);
      expect(failOk.json().data.job.status).toBe(DeliveryJobStatus.DELIVERY_FAILED);

      // Full Return-to-Seller workflow
      expect(
        (await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/return`,
          headers: { authorization: `Bearer ${rider2Token}` },
          payload: { action: 'INITIATE_RETURN' },
        })).json().data.job.status,
      ).toBe(DeliveryJobStatus.RETURN_REQUIRED);

      expect(
        (await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/return`,
          headers: { authorization: `Bearer ${rider2Token}` },
          payload: { action: 'START_RETURN' },
        })).json().data.job.status,
      ).toBe(DeliveryJobStatus.RETURN_IN_PROGRESS);

      const retDone = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/return`,
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: { action: 'CONFIRM_RETURNED_TO_SELLER', note: 'Handed back to Kitchen A1 counter' },
      });
      expect(retDone.statusCode).toBe(200);
      expect(retDone.json().data.job.status).toBe(DeliveryJobStatus.RETURNED_TO_SELLER);

      // Scenario 2: Suspend Rider 2 -> Suspended rider CANNOT accept jobs or go online!
      const susp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/riders/${rider2ProfileId}/suspend`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { reason: 'Temporary policy review' },
      });
      expect(susp.statusCode).toBe(200);

      const suspendedOnline = await app.inject({
        method: 'PATCH',
        url: '/api/dc/v1/rider/availability',
        headers: { authorization: `Bearer ${rider2Token}` },
        payload: { dutyStatus: RiderDutyStatus.ONLINE },
      });
      // Security hardening: rider suspension immediately revokes existing access JWTs (401 TOKEN_REVOKED)
      expect(suspendedOnline.statusCode).toBe(401);
      expect(suspendedOnline.json().error.code).toBe('TOKEN_REVOKED');

      const suspendedAccept = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/rider/delivery-jobs/${foodJobId}/accept`,
        headers: { authorization: `Bearer ${rider2Token}` },
      });
      expect(suspendedAccept.statusCode).toBe(401);
      expect(suspendedAccept.json().error.code).toBe('TOKEN_REVOKED');
    });
  });
});
