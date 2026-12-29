import crypto from 'crypto';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AccountStatus,
  BusinessCategory,
  CodCollectionExceptionType,
  CourierCodStatus,
  CourierRemittanceVerificationStatus,
  DeliveryJobStatus,
  DeliveryProofMethod,
  FulfilmentMode,
  InventoryUnitType,
  LedgerAccountType,
  LedgerEntryDirection,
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
import { hashPassword } from '../common/password';
import { generateTotpCode } from '../common/totp';
import { loadAppConfig } from '../config/env';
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
import { MockMinioStorageAdapter } from './storage/storage.module';
import { CourierTrackingWebhookCodService } from './courier-logistics/courier-tracking-webhook-cod.service';
import { FinancialLedgerService } from './financial-foundation/ledger.service';

describe('Phase 12 Staging Preparation, Environment Guards & End-to-End Integration Suite', () => {
  let app: NestFastifyApplication;
  let userRepo: InMemoryUserRepository;
  let codRepo: InMemoryCodAndSettlementRepository;
  let ledgerService: FinancialLedgerService;
  let phase6Repo: InMemoryPhase6FinanceRepository;
  let phase7Repo: InMemoryPhase7CourierRepository;
  let courierService: CourierTrackingWebhookCodService;
  let storage: MockMinioStorageAdapter;
  let riderRepo: InMemoryRiderManagementRepository;
  let checkoutRepo: InMemoryCheckoutOrderRepository;

  let opsMfaToken = '';
  let financeMfaToken = '';
  let customerToken = '';
  let sellerAToken = '';
  let sellerARefresh = '';
  let sellerBToken = '';
  let riderToken = '';
  let riderProfileId = '';
  let groceryProdId = '';
  let groceryVarId = '';
  let groceryBranchId = '';
  let fashionProdId = '';
  let fashionVarId = '';
  let fashionBranchId = '';

  let ipCounter = 1;
  const nextIp = () => `10.120.0.${(ipCounter += 1)}`;

  const validStagingEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    DC_APP_ENV: 'staging',
    DC_RISK_LIMITS_ENV: 'STAGING_APPROVED',
    DC_CORS_ORIGINS:
      'https://staging-customer.deliverycaptain.example,https://staging-seller.deliverycaptain.example',
    DC_JWT_ACCESS_SECRET: 's'.repeat(48),
    DC_MFA_ENCRYPTION_KEY: 'cd'.repeat(32),
    DC_WEBHOOK_HMAC_SECRET: 'w'.repeat(40),
    DC_REDIS_LIVE_PASSWORD: 'strong_redis_live_staging_pass',
    DC_REDIS_QUEUE_PASSWORD: 'strong_redis_queue_staging_pass',
    DC_MINIO_APP_SECRET_KEY: 'strong_minio_staging_secret_key',
    DATABASE_URL:
      'postgresql://dc_app_staging:pass@dc-staging-postgres:5432/deliverycaptain_staging?schema=deliverycaptain',
  };

  async function loginRaw(identifier: string, password = 'DevOnly!Pass2026', totpCode?: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/auth/login',
      remoteAddress: nextIp(),
      payload: { identifier, password, ...(totpCode ? { totpCode } : {}) },
    });
    return res;
  }

  async function enableMfaAndRelogin(identifier: string): Promise<string> {
    const baseRes = await loginRaw(identifier);
    expect(baseRes.statusCode).toBe(200);
    const baseToken = JSON.parse(baseRes.body).data.accessToken as string;

    const setup = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/auth/admin/mfa/setup',
      headers: { authorization: `Bearer ${baseToken}` },
    });
    expect(setup.statusCode).toBe(201);
    const secret = JSON.parse(setup.body).data.secretBase32 as string;

    const enable = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/auth/admin/mfa/enable',
      headers: { authorization: `Bearer ${baseToken}` },
      payload: { totpCode: generateTotpCode(secret) },
    });
    expect(enable.statusCode).toBe(200);

    const mfaRes = await loginRaw(identifier, 'DevOnly!Pass2026', generateTotpCode(secret));
    expect(mfaRes.statusCode).toBe(200);
    return JSON.parse(mfaRes.body).data.accessToken as string;
  }

  beforeAll(async () => {
    userRepo = new InMemoryUserRepository();
    await userRepo.seedSyntheticTestUsers();
    const pwHash = await hashPassword('DevOnly!Pass2026');

    const rUser = await userRepo.create({
      email: 'p12.rider@deliverycaptain.local',
      phoneE164: '+919120000001',
      fullName: 'P12 Rider',
      passwordHash: pwHash,
      status: AccountStatus.ACTIVE,
      roleCode: RoleCode.RIDER,
    });
    await userRepo.create({
      id: 'usr-p12-fashion',
      email: 'p12.fashion@deliverycaptain.local',
      phoneE164: '+919120000011',
      fullName: 'P12 Fashion Seller',
      passwordHash: pwHash,
      status: AccountStatus.ACTIVE,
      roleCode: RoleCode.SELLER_OWNER,
      sellerId: 'seller-fashion',
    });

    const auditRepo = new InMemoryAuditRepository();
    codRepo = new InMemoryCodAndSettlementRepository();
    const ledgerRepo = new InMemoryLedgerRepository();
    phase6Repo = new InMemoryPhase6FinanceRepository(codRepo, ledgerRepo);
    const sellerRepo = new InMemorySellerOnboardingRepository();
    const branchRepo = new InMemoryBranchRepository();
    const categoryRepo = new InMemoryCategoryRepository();
    const catalogueRepo = new InMemoryCatalogueRepository();
    const inventoryRepo = new InMemoryInventoryRepository();
    checkoutRepo = new InMemoryCheckoutOrderRepository();
    riderRepo = new InMemoryRiderManagementRepository();
    const dispatchRepo = new InMemoryDeliveryDispatchRepository(checkoutRepo);
    phase7Repo = new InMemoryPhase7CourierRepository(codRepo, checkoutRepo);
    const phase8Repo = new InMemoryPhase8CustomerRepository(userRepo);
    const phase9Repo = new InMemoryPhase9AdminPlatformRepository(userRepo, phase8Repo);

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TRANSACTION_MANAGER).useValue(new InMemoryTransactionManager())
      .overrideProvider(USER_REPOSITORY).useValue(userRepo)
      .overrideProvider(AUTH_SESSION_REPOSITORY).useValue(new InMemoryAuthSessionRepository())
      .overrideProvider(ADMIN_MFA_REPOSITORY).useValue(new InMemoryAdminMfaRepository())
      .overrideProvider(AUDIT_REPOSITORY).useValue(auditRepo)
      .overrideProvider(IDEMPOTENCY_REPOSITORY).useValue(new InMemoryIdempotencyRepository())
      .overrideProvider(OUTBOX_REPOSITORY).useValue(new InMemoryOutboxRepository())
      .overrideProvider(RISK_LIMIT_REPOSITORY).useValue(new InMemoryRiskLimitRepository())
      .overrideProvider(LEDGER_REPOSITORY).useValue(ledgerRepo)
      .overrideProvider(COD_SETTLEMENT_REPOSITORY).useValue(codRepo)
      .overrideProvider(ORDER_PERSISTENCE_REPOSITORY).useValue(new InMemoryOrderPersistenceRepository())
      .overrideProvider(SELLER_ONBOARDING_REPOSITORY).useValue(sellerRepo)
      .overrideProvider(BRANCH_REPOSITORY).useValue(branchRepo)
      .overrideProvider(SELLER_STAFF_REPOSITORY).useValue(new InMemorySellerStaffRepository())
      .overrideProvider(CATEGORY_REPOSITORY).useValue(categoryRepo)
      .overrideProvider(CATALOGUE_REPOSITORY).useValue(catalogueRepo)
      .overrideProvider(INVENTORY_REPOSITORY).useValue(inventoryRepo)
      .overrideProvider(CHECKOUT_ORDER_REPOSITORY).useValue(checkoutRepo)
      .overrideProvider(INVENTORY_RESERVATION_REPOSITORY).useValue(new InMemoryInventoryReservationRepository())
      .overrideProvider(RIDER_MANAGEMENT_REPOSITORY).useValue(riderRepo)
      .overrideProvider(DELIVERY_DISPATCH_REPOSITORY).useValue(dispatchRepo)
      .overrideProvider(PHASE6_FINANCE_REPOSITORY).useValue(phase6Repo)
      .overrideProvider(PHASE7_COURIER_REPOSITORY).useValue(phase7Repo)
      .overrideProvider(PHASE8_CUSTOMER_REPOSITORY).useValue(phase8Repo)
      .overrideProvider(PHASE9_ADMIN_PLATFORM_REPOSITORY).useValue(phase9Repo)
      .overrideProvider(PHASE10_HUB_REPOSITORY).useValue(new InMemoryPhase10HubRepository())
      .compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ logger: false }));
    await configureDeliveryCaptainApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    storage = app.get(MockMinioStorageAdapter);
    ledgerService = app.get(FinancialLedgerService);
    courierService = app.get(CourierTrackingWebhookCodService);

    await sellerRepo.updateSellerTenant('seller-a', {
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      verificationStatus: 'APPROVED',
      isActive: true,
      city: 'Ballari',
      pincode: '583101',
    });
    await sellerRepo.createSellerTenant({
      id: 'seller-fashion',
      code: 'P12-FASH',
      legalName: 'Deccan Apparel',
      displayName: 'Deccan Apparel',
      ownerName: 'Tailor One',
      primaryPhoneE164: '+919120000011',
      contactEmail: 'p12.fashion@deliverycaptain.local',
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
      createdByUserId: 'usr-p12-fashion',
    });
    await sellerRepo.updateSellerTenant('seller-fashion', {
      onboardingStatus: SellerOnboardingStatus.APPROVED,
      verificationStatus: 'APPROVED',
      isActive: true,
    });

    const catGroc = await categoryRepo.createCategory({
      parentId: null,
      slug: 'p12-staples',
      name: 'Staples',
      marketplaceVertical: BusinessCategory.GROCERY,
      description: 'Grocery',
      displayOrder: 1,
      isActive: true,
      requiresProductApproval: true,
      attributes: [],
    });
    const catFash = await categoryRepo.createCategory({
      parentId: null,
      slug: 'p12-shirts',
      name: 'Shirts',
      marketplaceVertical: BusinessCategory.FASHION,
      description: 'Fashion',
      displayOrder: 2,
      isActive: true,
      requiresProductApproval: true,
      attributes: [],
    });

    const brGroc = await branchRepo.createBranch({
      sellerId: 'seller-a',
      branchCode: 'P12-G1',
      name: 'Grocery P12',
      contactName: 'Grocer',
      contactPhoneE164: '+919120000012',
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
      branchCode: 'P12-FA1',
      name: 'Apparel P12',
      contactName: 'Tailor',
      contactPhoneE164: '+919120000011',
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

    const pGroc = await makeProduct('seller-a', brGroc.id, catGroc.id, 'Sona Masoori Rice', 'p12-rice', 35000n, 'P12-G1');
    groceryProdId = pGroc.id;
    groceryVarId = pGroc.variants[0]!.id;

    const pFash = await makeProduct('seller-fashion', brFash.id, catFash.id, 'Cotton Kurta', 'p12-kurta', 80000n, 'P12-FA1');
    fashionProdId = pFash.id;
    fashionVarId = pFash.variants[0]!.id;

    const r = await riderRepo.createRiderProfile({
      userId: rUser.id,
      riderCode: 'P12-RDR-01',
      fullName: 'P12 Rider',
      phoneE164: '+919120000001',
      phoneVerified: true,
      email: 'p12.rider@deliverycaptain.local',
      addressLine1: '1 Rider Ln',
      serviceCity: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      emergencyContactName: 'Kin One',
      emergencyContactPhoneE164: '+919120000090',
      vehicleType: RiderVehicleType.MOTORCYCLE,
      vehicleRegistration: 'KA34AB1234',
      drivingLicenceNumberMasked: 'KA34****1234',
      onboardingStatus: RiderOnboardingStatus.APPROVED,
      supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY, FulfilmentMode.LOCAL_STORE_DELIVERY],
      maxConcurrentJobs: 4,
      submittedAt: new Date(),
      initialServicePincodes: ['583101'],
    });
    await riderRepo.updateRiderProfile(r.id, { dutyStatus: RiderDutyStatus.ONLINE, isActive: true });
    riderProfileId = r.id;

    opsMfaToken = await enableMfaAndRelogin('ops.dev@deliverycaptain.local');
    financeMfaToken = await enableMfaAndRelogin('finance.checker@deliverycaptain.local');

    const sellerARes = await loginRaw('seller.a@deliverycaptain.local');
    expect(sellerARes.statusCode).toBe(200);
    const sellerAData = JSON.parse(sellerARes.body).data;
    sellerAToken = sellerAData.accessToken;
    sellerARefresh = sellerAData.refreshToken;

    const sellerBRes = await loginRaw('p12.fashion@deliverycaptain.local');
    expect(sellerBRes.statusCode).toBe(200);
    sellerBToken = JSON.parse(sellerBRes.body).data.accessToken;

    const riderRes = await loginRaw('p12.rider@deliverycaptain.local');
    expect(riderRes.statusCode).toBe(200);
    riderToken = JSON.parse(riderRes.body).data.accessToken;

    const custReg = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/customer/auth/register',
      remoteAddress: nextIp(),
      payload: {
        fullName: 'Staging Customer',
        email: 'p12.customer@deliverycaptain.local',
        phoneE164: '+919120000050',
        password: 'DevOnly!Pass2026',
      },
    });
    expect(custReg.statusCode).toBe(201);
    const custLogin = await loginRaw('p12.customer@deliverycaptain.local');
    expect(custLogin.statusCode).toBe(200);
    customerToken = JSON.parse(custLogin.body).data.accessToken;

    const addrRes = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/customer/addresses',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        label: 'Home',
        recipientName: 'Staging Customer',
        phoneE164: '+919120000050',
        addressLine1: '12 Gandhinagar Main',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        isDefault: true,
      },
    });
    expect(addrRes.statusCode).toBe(201);
    const addrData = JSON.parse(addrRes.body).data;
    expect(addrData.address?.id ?? addrData.id).toBeTruthy();
  });

  afterAll(async () => {
    await app.close();
  });

  it('validates staging/production environment guards strictly and blocks unsafe configs', () => {
    const valid = loadAppConfig(validStagingEnv);
    expect(valid.DC_APP_ENV).toBe('staging');
    expect(valid.DC_RISK_LIMITS_ENV).toBe('STAGING_APPROVED');

    expect(() => loadAppConfig({ ...validStagingEnv, DC_CORS_ORIGINS: '*' })).toThrow(/Wildcard/);
    expect(() => loadAppConfig({ ...validStagingEnv, DC_MFA_ENCRYPTION_KEY: '0'.repeat(64) })).toThrow(/MFA encryption key/);
    expect(() => loadAppConfig({ ...validStagingEnv, DC_REDIS_QUEUE_PASSWORD: '' })).toThrow(/DC_REDIS_QUEUE_PASSWORD/);
    expect(() => loadAppConfig({ ...validStagingEnv, DC_MINIO_APP_SECRET_KEY: 'local_dev_minio_secret_only' })).toThrow(/MinIO secret/);
    expect(() => loadAppConfig({ ...validStagingEnv, DATABASE_URL: 'postgresql://u:p@h:5432/dc?schema=public' })).toThrow(/schema=public/);
    expect(() => loadAppConfig({ ...validStagingEnv, DATABASE_URL: 'postgresql://u:p@h:5432/bellaryonline?schema=deliverycaptain' })).toThrow(/bellaryonline/);
    expect(() => loadAppConfig({ ...validStagingEnv, DC_APP_ENV: 'production' })).toThrow(/PRODUCTION_OWNER_APPROVED/);
  });

  it('exposes accurate health probes, queue status, security headers, and strict CORS', async () => {
    const live = await app.inject({ method: 'GET', url: '/api/dc/v1/health/live' });
    expect(live.statusCode).toBe(200);
    expect(live.headers['cross-origin-resource-policy']).toBe('same-site');
    expect(live.headers['referrer-policy']).toBe('no-referrer');
    const liveData = JSON.parse(live.body).data;
    expect(liveData.status).toBe('ALIVE');
    expect(liveData.appEnv).toBe('local');
    expect(liveData.paymentGatewayStatus).toBe('NOT_VERIFIED');
    expect(liveData.adapters.payment).toBe('mock');

    const startup = await app.inject({ method: 'GET', url: '/api/dc/v1/health/startup' });
    expect(startup.statusCode).toBe(200);
    expect(JSON.parse(startup.body).data.status).toBe('STARTED');

    const ready = await app.inject({ method: 'GET', url: '/api/dc/v1/health/ready' });
    expect(ready.statusCode).toBe(503);
    const readyData = JSON.parse(ready.body).data;
    expect(readyData.status).toBe('DEGRADED');
    expect(readyData.queue).toBeDefined();
    expect(readyData.queue.queues['outbox-dispatch']).toBeDefined();

    const goodCors = await app.inject({
      method: 'OPTIONS',
      url: '/api/dc/v1/health/live',
      headers: { origin: 'http://127.0.0.1:5176', 'access-control-request-method': 'GET' },
    });
    expect(goodCors.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5176');

    const badCors = await app.inject({
      method: 'OPTIONS',
      url: '/api/dc/v1/health/live',
      headers: { origin: 'https://evil.attacker.example', 'access-control-request-method': 'GET' },
    });
    expect(badCors.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('enforces MinIO storage bucket isolation, MIME/size restrictions, and traversal blocks', () => {
    const kyc = storage.prepareUpload({
      purpose: 'RIDER_KYC',
      ownerId: '../evil/rider-1',
      mimeType: 'application/pdf',
      fileSizeBytes: 250_000,
    });
    expect(kyc.bucket).toBe('dc-private-kyc');
    expect(kyc.isPublicBucket).toBe(false);
    expect(kyc.objectKey).not.toContain('..');

    const signed = storage.generatePrivateReadAccess({
      bucket: kyc.bucket,
      objectKey: kyc.objectKey,
      actorId: 'ops-p12',
    });
    expect(signed.signedReadUrl).toContain('mock_read_sig=');
    expect(signed.expiresInSeconds).toBe(120);

    expect(() => storage.prepareUpload({ purpose: 'RIDER_KYC', ownerId: 'r1', mimeType: 'text/html', fileSizeBytes: 100 })).toThrow();
    expect(() => storage.prepareUpload({ purpose: 'PRODUCT_IMAGE', ownerId: 'p1', mimeType: 'application/pdf', fileSizeBytes: 100 })).toThrow();
    expect(() => storage.prepareUpload({ purpose: 'PRODUCT_IMAGE', ownerId: 'p1', mimeType: 'image/png', fileSizeBytes: 10 * 1024 * 1024 })).toThrow();
    expect(() => storage.generatePrivateReadAccess({ bucket: 'dc-public-media', objectKey: 'x/y.png', actorId: 'a1' })).toThrow();
    expect(() => storage.generatePrivateReadAccess({ bucket: 'dc-private-kyc', objectKey: '../../etc/passwd', actorId: 'a1' })).toThrow();
  });

  it('enforces OPEN-009 strict Zod validation, OPEN-010 unknown login rejection, and logout revocation', async () => {
    const unknownLogin = await loginRaw('nobody.here@dc.test', 'WrongPassword!1');
    expect(unknownLogin.statusCode).toBe(401);

    const badReserve = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/admin/finance/payables/fake-so/release-reserve',
      headers: { authorization: `Bearer ${financeMfaToken}` },
      payload: { injectedField: true },
    });
    expect(badReserve.statusCode).toBe(400);

    const badRefundComplete = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/admin/finance/refunds/fake-ref/complete',
      headers: { authorization: `Bearer ${financeMfaToken}` },
      payload: { unexpected: 'evil' },
    });
    expect(badRefundComplete.statusCode).toBe(400);

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/auth/logout',
      headers: { authorization: `Bearer ${sellerAToken}` },
      payload: { refreshToken: sellerARefresh },
    });
    expect(logoutRes.statusCode).toBe(200);
    // OPEN-004 verified end-to-end: logged-out access JWT is immediately rejected
    const replayAccess = await app.inject({
      method: 'GET',
      url: '/api/dc/v1/auth/me',
      headers: { authorization: `Bearer ${sellerAToken}` },
    });
    expect(replayAccess.statusCode).toBe(401);
    expect(JSON.parse(replayAccess.body).error.code).toBe('TOKEN_REVOKED');
    const replayRefresh = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/auth/refresh',
      payload: { refreshToken: sellerARefresh },
    });
    expect(replayRefresh.statusCode).toBe(401);

    // Re-authenticate sellerA for subsequent end-to-end workflow test
    const sellerARelogin = await loginRaw('seller.a@deliverycaptain.local');
    expect(sellerARelogin.statusCode).toBe(200);
    sellerAToken = JSON.parse(sellerARelogin.body).data.accessToken;
    sellerARefresh = JSON.parse(sellerARelogin.body).data.refreshToken;
  });

  it('runs end-to-end Workflows 1–4 (multi-seller COD, seller prep, rider delivery, ops reconcile) and verifies OPEN-001 & OPEN-002', async () => {
    const checkout = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/customer/checkout',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        paymentMethod: PaymentMethodType.COD,
        idempotencyKey: `p12-e2e-${crypto.randomUUID()}`,
        deliveryAddress: {
          recipientName: 'Staging Customer',
          phoneE164: '+919120000050',
          addressLine1: '12 Gandhinagar Main',
          city: 'Ballari',
          stateCode: 'KA',
          pincode: '583101',
          countryCode: 'IN',
        },
        items: [
          {
            sellerId: 'seller-a',
            branchId: groceryBranchId,
            productId: groceryProdId,
            variantId: groceryVarId,
            quantity: '1',
          },
          {
            sellerId: 'seller-fashion',
            branchId: fashionBranchId,
            productId: fashionProdId,
            variantId: fashionVarId,
            quantity: '1',
          },
        ],
      },
    });
    expect(checkout.statusCode).toBe(201);
    const orderData = JSON.parse(checkout.body).data;
    const orderGroupId = orderData.orderGroup.id as string;
    const deliveries = orderData.orderGroup.deliveries as Array<{
      sellerOrderId: string;
      fulfilmentMode: FulfilmentMode;
      localDeliveryJobId?: string;
      carrierShipment?: { id: string };
    }>;
    expect(deliveries).toHaveLength(2);
    const localDel = deliveries.find((d) => d.fulfilmentMode === FulfilmentMode.LOCAL_STORE_DELIVERY)!;
    const courierDel = deliveries.find((d) => d.fulfilmentMode === FulfilmentMode.THIRD_PARTY_SHIPPING)!;
    const localSo = { id: localDel.sellerOrderId };
    const courierSo = { id: courierDel.sellerOrderId };
    const jobId = localDel.localDeliveryJobId!;

    for (const action of ['accept', 'preparing', 'packed', 'ready']) {
      const r = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/orders/${localSo.id}/${action}`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: action === 'accept' ? { prepMinutes: 15 } : {},
      });
      expect(r.statusCode).toBe(200);
    }

    const idor = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/seller/orders/${localSo.id}/cancel`,
      headers: { authorization: `Bearer ${sellerBToken}` },
      payload: { reason: 'evil cross-tenant' },
    });
    expect([403, 404]).toContain(idor.statusCode);

    // Workflow 3: Assign rider -> accept -> pickup -> arrive -> verify OTP -> proof
    const assign = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/admin/dispatch/${jobId}/assign`,
      headers: { authorization: `Bearer ${opsMfaToken}` },
      payload: { mode: 'MANUAL', riderProfileId, idempotencyKey: 'p12-assign-1' },
    });
    expect(assign.statusCode).toBe(200);

    const acc = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/rider/delivery-jobs/${jobId}/accept`,
      headers: { authorization: `Bearer ${riderToken}` },
    });
    expect(acc.statusCode).toBe(200);
    expect(acc.json().data.job.status).toBe(DeliveryJobStatus.ACCEPTED);

    const pickupRes = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/rider/delivery-jobs/${jobId}/pickup`,
      headers: { authorization: `Bearer ${riderToken}` },
    });
    expect(pickupRes.statusCode).toBe(200);
    const validOtp = pickupRes.json().data.devMockDeliveryOtpForLocalTest as string;

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/dc/v1/rider/delivery-jobs/${jobId}/arrived`,
          headers: { authorization: `Bearer ${riderToken}` },
        })
      ).statusCode,
    ).toBe(200);

    const verifyOtp = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/rider/delivery-jobs/${jobId}/verify-otp`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: { otpCode: validOtp },
    });
    expect(verifyOtp.statusCode).toBe(200);

    const podRes = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/rider/delivery-jobs/${jobId}/proof`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: {
        proofMethod: DeliveryProofMethod.PHOTO_AND_OTP,
        recipientName: 'Staging Customer',
        photoMimeType: 'image/jpeg',
        photoFileSizeBytes: 120_000,
        deliveryNotes: 'Delivered in staging test',
      },
    });
    expect(podRes.statusCode).toBe(200);

    const cod = (await codRepo.findLocalCodByJobId(jobId))!;
    const collected = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/rider/cod/collections/${jobId}/collect`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: {
        collectedAmountMinor: cod.expectedAmountMinor.toString(),
        exceptionType: CodCollectionExceptionType.NONE,
        idempotencyKey: 'p12-collect-1',
      },
    });
    expect(collected.statusCode).toBe(200);
    expect(JSON.parse(collected.body).data.collection.status).toBe(LocalCodStatus.CASH_COLLECTED_BY_RIDER);

    // OPEN-002: refund completed while payable is PENDING_VERIFICATION debits clearing, not SELLER_PAYABLE
    const refCreate = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/admin/finance/refunds',
      headers: { authorization: `Bearer ${financeMfaToken}` },
      payload: {
        orderGroupId,
        sellerOrderId: localSo.id,
        amountMinor: '5000',
        reason: 'Missing minor item',
        isCodRefundException: true,
        idempotencyKey: 'p12-ref-1',
      },
    });
    expect(refCreate.statusCode).toBe(201);
    const refJson = JSON.parse(refCreate.body).data;
    const refId = (refJson.refund?.id ?? refJson.id) as string;
    await app.inject({
      method: 'POST',
      url: `/api/dc/v1/admin/finance/refunds/${refId}/decide`,
      headers: { authorization: `Bearer ${financeMfaToken}` },
      payload: { decision: 'APPROVE' },
    });
    const refComplete = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/admin/finance/refunds/${refId}/complete`,
      headers: { authorization: `Bearer ${financeMfaToken}` },
      payload: { providerRefundRef: 'MOCK_REF_P12' },
    });
    expect(refComplete.statusCode).toBe(200);

    const handover = await app.inject({
      method: 'POST',
      url: '/api/dc/v1/rider/cod/handovers',
      headers: { authorization: `Bearer ${riderToken}` },
      payload: {
        collectionIds: [cod.id],
        depositReference: 'OPS-DESK-P12',
        idempotencyKey: 'p12-ho-1',
      },
    });
    expect(handover.statusCode).toBe(201);
    const batchId = JSON.parse(handover.body).data.batch.id as string;

    const verify = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/admin/finance/handovers/${batchId}/verify`,
      headers: { authorization: `Bearer ${opsMfaToken}` },
      payload: {
        verifiedTotalMinor: cod.expectedAmountMinor.toString(),
        releaseReserveImmediately: true,
        verificationNote: 'Physical cash verified in staging test',
      },
    });
    expect(verify.statusCode).toBe(200);
    expect((await ledgerService.verifyGlobalBalanceInvariant()).netDriftMinor).toBe(0n);

    // OPEN-001: reversing a VERIFIED courier remittance downgrades ELIGIBLE SellerPayable
    const courierCod = (await codRepo.findCourierCodByShipmentId(courierDel.carrierShipment!.id))!;
    const payable = (await phase6Repo.findPayableBySellerOrderId(courierSo.id))!;
    await phase6Repo.updatePayableAmounts(payable.id, {
      status: 'ELIGIBLE',
      reserveCleared: true,
      eligibleAt: new Date(),
    });
    const remitTx = await ledgerService.postTransaction({
      idempotencyKey: 'p12-remit-tx',
      txType: 'COURIER_REMITTANCE',
      referenceType: 'CourierCodAccount',
      referenceId: courierCod.id,
      description: 'Mock courier remittance',
      createdByActorId: 'fin-p12',
      entries: [
        {
          accountId: (await ledgerService.getOrCreateAccount(LedgerAccountType.COMPANY_CASH_OR_BANK, null)).id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: courierCod.expectedCodMinor,
        },
        {
          accountId: (await ledgerService.getOrCreateAccount(LedgerAccountType.PLATFORM_COLLECTION_CLEARING, null)).id,
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: courierCod.expectedCodMinor,
        },
      ],
    });
    const remitCreated = await phase7Repo.createCourierRemittanceRecord({
      carrierShipmentId: courierCod.carrierShipmentId,
      courierCodAccountId: courierCod.id,
      providerRemittanceRef: 'REM-P12-001',
      idempotencyKey: 'rem-p12-001',
      bankUtr: 'UTR-P12-001',
      remittedGrossMinor: courierCod.expectedCodMinor,
      deductionsMinor: 0n,
      bankCreditMinor: courierCod.expectedCodMinor,
      evidenceRef: 'ev-p12',
      remittedAt: new Date(),
    });
    const remit = await phase7Repo.updateRemittanceOptimistic(remitCreated.id, remitCreated.version, {
      remittanceStatus: CourierRemittanceVerificationStatus.VERIFIED,
      ledgerTransactionId: remitTx.transaction.id,
      verifiedByAdminId: 'fin-p12',
      verifiedAt: new Date(),
    });
    await codRepo.updateCourierCod(courierCod.id, {
      totalRemittedGrossMinor: courierCod.expectedCodMinor,
      totalBankCreditMinor: courierCod.expectedCodMinor,
      outstandingMinor: 0n,
      status: CourierCodStatus.COURIER_RECONCILED,
    });

    await courierService.reverseCourierRemittance(
      { sub: 'fin-p12', roles: [RoleCode.FINANCE_ADMIN], permissions: [], sessionId: 's1', mfaVerified: true },
      remit.id,
      { reason: 'Bank chargeback simulation', idempotencyKey: 'rev-p12-1' },
    );

    const updatedPayable = (await phase6Repo.findPayableBySellerOrderId(courierSo.id))!;
    expect(updatedPayable.status).toBe('ON_HOLD_RESERVE');
    expect(updatedPayable.reserveCleared).toBe(false);
    expect((await ledgerService.verifyGlobalBalanceInvariant()).netDriftMinor).toBe(0n);

    const riderForbidden = await app.inject({
      method: 'POST',
      url: `/api/dc/v1/admin/finance/handovers/${batchId}/verify`,
      headers: { authorization: `Bearer ${riderToken}` },
      payload: { verifiedTotalMinor: '100', releaseReserveImmediately: false },
    });
    expect(riderForbidden.statusCode).toBe(403);
  });
});
