import crypto from 'crypto';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BusinessCategory,
  CourierCodStatus,
  CourierNormalizedStatus,
  CourierPickupStatus,
  CourierRemittanceVerificationStatus,
  CourierWebhookStatus,
  FulfilmentMode,
  InventoryUnitType,
  PaymentMethodType,
  ProductStatus,
} from '@dc/shared-types';
import { AppModule } from '../app.module';
import { configureDeliveryCaptainApp, createDeliveryCaptainApiApp } from '../bootstrap';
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
import { PrismaPhase7CourierRepository } from '../persistence/repositories/prisma/prisma-phase7-courier.repository';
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

const BENGALURU_ADDRESS = {
  recipientName: 'Synthetic Mode D Customer',
  phoneE164: '+919000000030',
  addressLine1: '100 Indiranagar 100ft Rd',
  city: 'Bengaluru',
  stateCode: 'KA',
  pincode: '560038',
  countryCode: 'IN',
};

describe('Phase 7 Third-Party Courier Logistics, Multi-Provider Booking, Webhooks, RTO & Multi-Remittance COD', () => {
  describe('Production AppModule Wiring Check (22 Prisma Repositories Total)', () => {
    let prodApp: NestFastifyApplication;

    beforeAll(async () => {
      prodApp = await createDeliveryCaptainApiApp();
      await prodApp.init();
      await prodApp.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await prodApp.close();
    });

    it('binds PHASE7_COURIER_REPOSITORY strictly to PrismaPhase7CourierRepository with zero silent fallback', () => {
      expect(prodApp.get(PHASE7_COURIER_REPOSITORY)).toBeInstanceOf(PrismaPhase7CourierRepository);
    });
  });

  describe('End-to-End Mode D Shipping, Webhooks Security, RTO & Multi-Remittance COD Reconciliation Matrix', () => {
    let app: NestFastifyApplication;
    let webhookSecret = '';
    let phase7Repo: InMemoryPhase7CourierRepository;
    let phase6Repo: InMemoryPhase6FinanceRepository;

    let customer1Token = '';
    let customer2Token = '';
    let sellerAToken = '';
    let sellerBToken = '';
    let opsTokenNoMfa = '';
    let opsTokenMfa = '';
    let financeTokenNoMfa = '';
    let financeTokenMfa = '';

    let branchAId = '';
    let branchBId = '';
    let fashionProdId = '';
    let fashionVarId = '';
    let elecProdId = '';
    let elecVarId = '';

    let orderGroupId = '';
    let sellerOrderAId = '';
    let shipmentAId = '';
    let shipmentAAwb = '';
    let shipmentBId = '';
    let shipmentBAwb = '';
    let parcelAId = '';

    let ipCounter = 10;
    const nextIp = () => `10.70.0.${(ipCounter += 1)}`;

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
      expect(setup.statusCode).toBe(201);
      const secret = JSON.parse(setup.body).data.secretBase32 as string;
      const enable = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/enable',
        headers: { authorization: `Bearer ${base}` },
        payload: { totpCode: generateTotpCode(secret) },
      });
      expect(enable.statusCode).toBe(200);
      return loginAs(identifier, generateTotpCode(secret));
    }

    function signWebhook(bodyObj: Record<string, unknown>, timestampSec?: number) {
      const raw = JSON.stringify(bodyObj);
      const ts = String(timestampSec ?? Math.floor(Date.now() / 1000));
      const sig = crypto.createHmac('sha256', webhookSecret).update(`${ts}.${raw}`).digest('hex');
      return { raw, ts, sig };
    }

    beforeAll(async () => {
      const userRepo = new InMemoryUserRepository();
      await userRepo.seedSyntheticTestUsers();
      const auditRepo = new InMemoryAuditRepository();
      const codRepo = new InMemoryCodAndSettlementRepository();
      const ledgerRepo = new InMemoryLedgerRepository();
      phase6Repo = new InMemoryPhase6FinanceRepository(codRepo, ledgerRepo);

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
      phase7Repo = new InMemoryPhase7CourierRepository(codRepo, checkoutRepo);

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
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      webhookSecret = app.get(AppEnvConfig).DC_WEBHOOK_HMAC_SECRET;

      // Seed Mode D Branches (Fashion for Seller A, Electronics for Seller B)
      const brA = await branchRepo.createBranch({
        sellerId: 'seller-a',
        branchCode: 'BR-FASH-A',
        name: 'Ballari Fashion Dispatch',
        contactPhone: '+919000000010',
        addressLine1: '10 Cloth Bazaar',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1394,
        longitude: 76.9214,
        pickupInstructions: 'Dispatch bay A',
        serviceRadiusMeters: 10000,
        servicePincodes: ['583101', '560038'],
        supportedFulfilmentModes: [FulfilmentMode.THIRD_PARTY_SHIPPING],
        isPrimary: true,
        operatingHours: [],
      });
      branchAId = brA.id;

      const brB = await branchRepo.createBranch({
        sellerId: 'seller-b',
        branchCode: 'BR-ELEC-B',
        name: 'Ballari Electronics Hub',
        contactPhone: '+919000000011',
        addressLine1: '20 Tech Plaza',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1401,
        longitude: 76.922,
        pickupInstructions: 'Dispatch bay B',
        serviceRadiusMeters: 10000,
        servicePincodes: ['583101', '560038'],
        supportedFulfilmentModes: [FulfilmentMode.THIRD_PARTY_SHIPPING],
        isPrimary: true,
        operatingHours: [],
      });
      branchBId = brB.id;

      const cats = await categoryRepo.listCategories({ isActive: true });
      const fashionCat =
        cats.find((c) => c.marketplaceVertical === BusinessCategory.FASHION) ??
        (await categoryRepo.createCategory({
          parentId: null,
          slug: 'p7-fashion',
          name: 'Fashion',
          marketplaceVertical: BusinessCategory.FASHION,
          description: null,
          displayOrder: 10,
          isActive: true,
          requiresProductApproval: false,
          attributes: [],
        }));
      const elecCat =
        cats.find((c) => c.marketplaceVertical === BusinessCategory.ELECTRONICS) ??
        (await categoryRepo.createCategory({
          parentId: null,
          slug: 'p7-electronics',
          name: 'Electronics',
          marketplaceVertical: BusinessCategory.ELECTRONICS,
          description: null,
          displayOrder: 11,
          isActive: true,
          requiresProductApproval: false,
          attributes: [],
        }));

      // Product A: ₹1,955.00 + ₹45.00 shipping = ₹2,000.00 (200000 paise) COD shipment for multi-remittance test!
      const pA = await catalogueRepo.createProduct({
        sellerId: 'seller-a',
        categoryId: fashionCat.id,
        subcategoryId: null,
        name: 'Handloom Silk Jacket',
        slug: 'handloom-silk-jacket',
        description: 'Apparel',
        brand: 'Ballari Looms',
        sku: 'FASH-1955',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: true,
        baseSellingPriceMinor: 195500n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: [],
        defaultVariant: {
          name: 'Large',
          sku: 'FASH-1955-L',
          sellingPriceMinor: 195500n,
          comparisonPriceMinor: null,
          unitType: InventoryUnitType.PIECE,
        },
      });
      await catalogueRepo.updateProduct('seller-a', pA.id, {
        status: ProductStatus.APPROVED,
        approvedAt: new Date(),
      });
      fashionProdId = pA.id;
      fashionVarId = pA.variants[0]!.id;
      await inventoryRepo.createInventory({
        sellerId: 'seller-a',
        branchId: branchAId,
        productId: pA.id,
        variantId: fashionVarId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '20.000',
        reservedQuantity: '0.000',
        lowStockThreshold: '2.000',
        allowNegativeStock: false,
      });

      // Product B: ₹800.00 Electronics for Seller B (used for RTO + tenant-isolation tests)
      const pB = await catalogueRepo.createProduct({
        sellerId: 'seller-b',
        categoryId: elecCat.id,
        subcategoryId: null,
        name: 'Wireless Earbuds Pro',
        slug: 'wireless-earbuds-pro',
        description: 'Electronics',
        brand: 'SoundDC',
        sku: 'ELEC-800',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: true,
        baseSellingPriceMinor: 80000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: [],
        defaultVariant: {
          name: 'Black',
          sku: 'ELEC-800-BLK',
          sellingPriceMinor: 80000n,
          comparisonPriceMinor: null,
          unitType: InventoryUnitType.PIECE,
        },
      });
      await catalogueRepo.updateProduct('seller-b', pB.id, {
        status: ProductStatus.APPROVED,
        approvedAt: new Date(),
      });
      elecProdId = pB.id;
      elecVarId = pB.variants[0]!.id;
      await inventoryRepo.createInventory({
        sellerId: 'seller-b',
        branchId: branchBId,
        productId: pB.id,
        variantId: elecVarId,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '20.000',
        reservedQuantity: '0.000',
        lowStockThreshold: '2.000',
        allowNegativeStock: false,
      });

      // Authenticate all actors
      customer1Token = await loginAs('+919000000030');
      customer2Token = await loginAs('customer.2@deliverycaptain.local');
      sellerAToken = await loginAs('seller.a@deliverycaptain.local');
      sellerBToken = await loginAs('seller.b@deliverycaptain.local');
      opsTokenNoMfa = await loginAs('ops.dev@deliverycaptain.local');
      opsTokenMfa = await enableMfaAndRelogin('ops.dev@deliverycaptain.local');
      financeTokenNoMfa = await loginAs('finance.maker@deliverycaptain.local');
      financeTokenMfa = await enableMfaAndRelogin('finance.maker@deliverycaptain.local');
    });

    afterAll(async () => {
      await app.close();
    });

    it('1. Enforces provider configuration RBAC/MFA, secret protection, health checks & serviceability/expired-quote validation', async () => {
      // Seller cannot create/modify courier providers (403)
      const sellerCfg = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/providers',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: { code: 'HACK_COURIER', name: 'Hack', adapterType: 'MOCK_EXPRESS_AIR' },
      });
      expect(sellerCfg.statusCode).toBe(403);

      // Ops Admin without MFA blocked (403)
      const noMfaCfg = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/providers',
        headers: { authorization: `Bearer ${opsTokenNoMfa}` },
        payload: { code: 'MOCK_FAST_PARCEL', name: 'Mock Fast Parcel', adapterType: 'MOCK_EXPRESS_AIR' },
      });
      expect(noMfaCfg.statusCode).toBe(403);

      // Ops Admin WITH MFA registers new provider & updates config version (no plaintext secrets exposed)
      const created = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/providers',
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          code: 'MOCK_FAST_PARCEL',
          name: 'Mock Fast Parcel',
          adapterType: 'MOCK_EXPRESS_AIR',
          credentialRef: 'ENV_MOCK_FAST_CRED_REF',
        },
      });
      expect(created.statusCode).toBe(201);
      const provData = JSON.parse(created.body).data.provider;
      expect(provData.credentialRef).toBe('ENV_MOCK_FAST_CRED_REF');
      expect(provData.configVersion).toBe(1);

      const patched = await app.inject({
        method: 'PATCH',
        url: '/api/dc/v1/admin/couriers/providers/MOCK_FAST_PARCEL',
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: { maxWeightGrams: 12000 },
      });
      expect(patched.statusCode).toBe(200);
      expect(JSON.parse(patched.body).data.provider.configVersion).toBe(2);

      // Health check & integration log recorded
      const hc = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/providers/MOCK_EXPRESS_AIR/health-check',
        headers: { authorization: `Bearer ${opsTokenMfa}` },
      });
      expect(hc.statusCode).toBe(200);
      expect(JSON.parse(hc.body).data.healthy).toBe(true);

      // Serviceability quote for valid route returns mock quotes; 999001 route is NOT serviceable
      const validQ = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/quotes',
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          pickupPincode: '583101',
          dropPincode: '560038',
          weightGrams: 800,
          lengthCm: 25,
          widthCm: 20,
          heightCm: 10,
          declaredValueMinor: '195500',
          isCod: true,
          codAmountMinor: '200000',
        },
      });
      expect(validQ.statusCode).toBe(201);
      expect(JSON.parse(validQ.body).data.isMockQuotes).toBe(true);
      expect(JSON.parse(validQ.body).data.serviceableCount).toBeGreaterThanOrEqual(2);

      const unservQ = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/quotes',
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          pickupPincode: '583101',
          dropPincode: '999001',
          weightGrams: 800,
          lengthCm: 25,
          widthCm: 20,
          heightCm: 10,
          declaredValueMinor: '50000',
          isCod: false,
          codAmountMinor: '0',
        },
      });
      expect(unservQ.statusCode).toBe(201);
      expect(JSON.parse(unservQ.body).data.serviceableCount).toBe(0);
    });

    it('2. Creates multi-seller Mode D checkout, enforces parcel & label tenant isolation, timeout recovery, pickup lifecycle & cancellation', async () => {
      // Unified multi-seller Mode D COD checkout (Seller A Fashion + Seller B Electronics)
      const checkout = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          paymentMethod: PaymentMethodType.COD,
          deliveryAddress: BENGALURU_ADDRESS,
          idempotencyKey: 'p7-mode-d-multi-seller-1',
          items: [
            { sellerId: 'seller-a', branchId: branchAId, productId: fashionProdId, variantId: fashionVarId, quantity: '1' },
            { sellerId: 'seller-b', branchId: branchBId, productId: elecProdId, variantId: elecVarId, quantity: '1' },
          ],
        },
      });
      expect(checkout.statusCode).toBe(201);
      const cg = JSON.parse(checkout.body).data.orderGroup;
      orderGroupId = cg.id;
      const dA = cg.deliveries.find((d: { sellerId: string }) => d.sellerId === 'seller-a');
      const dB = cg.deliveries.find((d: { sellerId: string }) => d.sellerId === 'seller-b');
      sellerOrderAId = dA.sellerOrderId;
      expect(dB.sellerOrderId).toBeTruthy();
      shipmentAId = dA.carrierShipment.id;
      shipmentBId = dB.carrierShipment.id;

      // Align shipment A carrierCode to MOCK_EXPRESS_AIR & shipment B to MOCK_SURFACE_LOGISTICS for multi-provider webhooks!
      const sA = (await phase7Repo.findShipmentById(shipmentAId))!;
      const sB = (await phase7Repo.findShipmentById(shipmentBId))!;
      const updA = await phase7Repo.updateShipmentOptimistic(sA.id, sA.version, {
        carrierCode: 'MOCK_EXPRESS_AIR',
      });
      const updB = await phase7Repo.updateShipmentOptimistic(sB.id, sB.version, {
        carrierCode: 'MOCK_SURFACE_LOGISTICS',
      });
      shipmentAAwb = updA.awbNumber;
      shipmentBAwb = updB.awbNumber;

      // Seller A prepares parcel; Seller B CANNOT tamper with Seller A's parcel (403)
      const pA = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/shipping/parcels',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          sellerOrderId: sellerOrderAId,
          weightGrams: 750,
          lengthCm: 30,
          widthCm: 20,
          heightCm: 8,
          packageCount: 1,
          declaredValueMinor: '195500',
          itemDescription: 'Handloom Silk Jacket',
          shipmentCategory: 'FASHION',
          confirmPacked: true,
        },
      });
      expect(pA.statusCode).toBe(201);
      parcelAId = JSON.parse(pA.body).data.parcel.id;
      expect(parcelAId).toBeTruthy();

      const crossParcel = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/shipping/parcels',
        headers: { authorization: `Bearer ${sellerBToken}` },
        payload: {
          sellerOrderId: sellerOrderAId,
          weightGrams: 500,
          lengthCm: 10,
          widthCm: 10,
          heightCm: 10,
          packageCount: 1,
          declaredValueMinor: '10000',
          itemDescription: 'Tampered',
          shipmentCategory: 'FASHION',
          confirmPacked: true,
        },
      });
      expect(crossParcel.statusCode).toBe(403);

      // Private shipping label stored in dc-private-kyc; Seller B blocked from Seller A's label & shipment (403)
      const lblA = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/seller/shipping/shipments/${shipmentAId}/label`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(lblA.statusCode).toBe(200);
      expect(JSON.parse(lblA.body).data.bucket).toBe('dc-private-kyc');
      expect(JSON.parse(lblA.body).data.isPublic).toBe(false);

      const crossLbl = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/seller/shipping/shipments/${shipmentAId}/label`,
        headers: { authorization: `Bearer ${sellerBToken}` },
      });
      expect(crossLbl.statusCode).toBe(403);

      const crossShip = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/seller/shipping/shipments/${shipmentAId}`,
        headers: { authorization: `Bearer ${sellerBToken}` },
      });
      expect(crossShip.statusCode).toBe(403);

      // Duplicate shipment booking for SellerOrder A blocked (409)
      const dupBook = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/shipments',
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          sellerOrderId: sellerOrderAId,
          providerCode: 'MOCK_EXPRESS_AIR',
          serviceCode: 'EXPRESS_AIR',
          idempotencyKey: 'dup-book-seller-order-a',
        },
      });
      expect(dupBook.statusCode).toBe(409);

      // Pickup failure, successful pickup scheduling & cancellation
      const winStart = new Date(Date.now() + 3600_000).toISOString();
      const winEnd = new Date(Date.now() + 7200_000).toISOString();
      const failPkp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/shipping/shipments/${shipmentAId}/pickups`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          scheduledWindowStart: winStart,
          scheduledWindowEnd: winEnd,
          idempotencyKey: 'pkp-fail-a1',
          simulateFailure: true,
        },
      });
      expect(failPkp.statusCode).toBe(201);
      expect(JSON.parse(failPkp.body).data.pickup.status).toBe(CourierPickupStatus.PICKUP_FAILED);

      const okPkp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/shipping/shipments/${shipmentAId}/pickups`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          scheduledWindowStart: winStart,
          scheduledWindowEnd: winEnd,
          idempotencyKey: 'pkp-ok-a2',
          simulateFailure: false,
        },
      });
      expect(okPkp.statusCode).toBe(201);
      const pickupId = JSON.parse(okPkp.body).data.pickup.id;
      expect(JSON.parse(okPkp.body).data.pickup.status).toBe(CourierPickupStatus.PICKUP_SCHEDULED);

      const cancelPkp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/shipping/pickups/${pickupId}/cancel`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: { reason: 'Seller rescheduled dispatch slot' },
      });
      expect(cancelPkp.statusCode).toBe(200);
      expect(JSON.parse(cancelPkp.body).data.pickup.status).toBe(
        CourierPickupStatus.PICKUP_CANCELLED,
      );

      // Test Shipment Cancellation + Rebooking with Expired Quote Block + Timeout Recovery (zero duplicate booking!)
      const checkout2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/checkout',
        headers: { authorization: `Bearer ${customer1Token}` },
        payload: {
          paymentMethod: PaymentMethodType.ONLINE,
          deliveryAddress: BENGALURU_ADDRESS,
          idempotencyKey: 'p7-timeout-recovery-order-2',
          items: [
            { sellerId: 'seller-b', branchId: branchBId, productId: elecProdId, variantId: elecVarId, quantity: '1' },
          ],
        },
      });
      expect(checkout2.statusCode).toBe(201);
      const d2 = JSON.parse(checkout2.body).data.orderGroup.deliveries[0];

      // Cancel initial Phase 4 mock shipment so we can exercise Phase 7 booking + expired quote + timeout recovery cleanly!
      const cancelInit = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/shipments/${d2.carrierShipment.id}/cancel`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: { reason: 'Switching courier provider for testing' },
      });
      expect(cancelInit.statusCode).toBe(200);

      // Expired quote rejected (400 QUOTE_EXPIRED)
      const expiredQuote = await phase7Repo.createRateQuote({
        quoteCode: 'QT-EXPIRED-1',
        providerCode: 'MOCK_EXPRESS_AIR',
        serviceCode: 'EXPRESS_AIR',
        sellerId: 'seller-b',
        branchId: branchBId,
        pickupPincode: '583101',
        dropPincode: '560038',
        weightGrams: 500,
        lengthCm: 20,
        widthCm: 15,
        heightCm: 10,
        declaredValueMinor: 80000n,
        isCod: false,
        codAmountMinor: 0n,
        serviceable: true,
        codAvailable: true,
        estimatedChargeMinor: 6500n,
        estimatedDaysMin: 2,
        estimatedDaysMax: 3,
        failureReason: null,
        isMockQuote: true,
        providerQuoteRef: 'QEXP',
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        consumedByShipmentId: null,
      });

      const expBook = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/shipments',
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          sellerOrderId: d2.sellerOrderId,
          providerCode: 'MOCK_EXPRESS_AIR',
          serviceCode: 'EXPRESS_AIR',
          quoteId: expiredQuote.id,
          idempotencyKey: 'book-expired-quote-1',
        },
      });
      expect(expBook.statusCode).toBe(400);

      // Simulate provider timeout AFTER booking -> enters BOOKING_TIMEOUT_RECOVERY -> recover exact AWB with ZERO duplicate!
      const timedOutBook = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/shipments',
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          sellerOrderId: d2.sellerOrderId,
          providerCode: 'MOCK_EXPRESS_AIR',
          serviceCode: 'EXPRESS_AIR',
          idempotencyKey: 'book-timeout-rec-key-1',
          simulateProviderTimeoutAfterBooking: true,
        },
      });
      expect(timedOutBook.statusCode).toBe(201);
      const tData = JSON.parse(timedOutBook.body).data;
      expect(tData.timeoutRecoveryRequired).toBe(true);
      expect(tData.shipment.bookingState).toBe('BOOKING_TIMEOUT_RECOVERY');

      const recRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/shipments/${tData.shipment.id}/recover`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
      });
      expect(recRes.statusCode).toBe(200);
      expect(JSON.parse(recRes.body).data.recoveredWithoutDuplicate).toBe(true);
      expect(JSON.parse(recRes.body).data.shipment.bookingState).toBe('BOOKED');
      expect(JSON.parse(recRes.body).data.shipment.awbNumber).toMatch(/^MXAIR/);
    });

    it('3. Enforces hardened webhook security (HMAC, timestamp replay, dedup, failed+retry), prevents DELIVERED rollback, tracks RTO (zero auto-refund) & isolates customer tracking', async () => {
      const nowIso = new Date().toISOString();

      // 3a. Forged signature rejected (401)
      const forged = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
        headers: {
          'x-dc-signature': '0'.repeat(64),
          'x-dc-timestamp': String(Math.floor(Date.now() / 1000)),
        },
        payload: {
          eventId: 'wh-forged-1',
          eventType: 'TRACKING_UPDATE',
          awbNumber: shipmentAAwb,
          providerStatus: 'IN_TRANSIT',
          eventTimestamp: nowIso,
        },
      });
      expect(forged.statusCode).toBe(401);

      // 3b. Expired timestamp (>300s old) rejected (401)
      const expiredPayload = {
        eventId: 'wh-expired-1',
        eventType: 'TRACKING_UPDATE',
        awbNumber: shipmentAAwb,
        providerStatus: 'IN_TRANSIT',
        eventTimestamp: nowIso,
      };
      const expSigned = signWebhook(expiredPayload, Math.floor(Date.now() / 1000) - 600);
      const expiredRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
        headers: {
          'content-type': 'application/json',
          'x-dc-signature': expSigned.sig,
          'x-dc-timestamp': expSigned.ts,
        },
        payload: expSigned.raw,
      });
      expect(expiredRes.statusCode).toBe(401);

      // 3c. Valid signed webhook IN_TRANSIT -> DELIVERED (COD Shipment A)
      const transitBody = {
        eventId: 'wh-a-transit-1',
        eventType: 'TRACKING_UPDATE',
        awbNumber: shipmentAAwb,
        providerStatus: 'IN_TRANSIT',
        eventTimestamp: new Date(Date.now() - 5000).toISOString(),
        locationText: 'Bengaluru Sort Hub',
      };
      const tSign = signWebhook(transitBody);
      const tRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
        headers: {
          'content-type': 'application/json',
          'x-dc-signature': tSign.sig,
          'x-dc-timestamp': tSign.ts,
        },
        payload: tSign.raw,
      });
      expect(tRes.statusCode).toBe(200);
      expect(JSON.parse(tRes.body).data.status).toBe(CourierWebhookStatus.PROCESSED);

      // Duplicate webhook replay returns DUPLICATE cleanly
      const dupRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
        headers: {
          'content-type': 'application/json',
          'x-dc-signature': tSign.sig,
          'x-dc-timestamp': tSign.ts,
        },
        payload: tSign.raw,
      });
      expect(dupRes.statusCode).toBe(200);
      expect(JSON.parse(dupRes.body).data.duplicateIgnored).toBe(true);

      // Deliver Shipment A via signed webhook
      const delivBody = {
        eventId: 'wh-a-delivered-2',
        eventType: 'DELIVERY_UPDATE',
        awbNumber: shipmentAAwb,
        providerStatus: 'DELIVERED',
        eventTimestamp: new Date().toISOString(),
        locationText: 'Bengaluru Indiranagar',
        codCollectedMinor: '200000',
      };
      const dSign = signWebhook(delivBody);
      const dRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
        headers: {
          'content-type': 'application/json',
          'x-dc-signature': dSign.sig,
          'x-dc-timestamp': dSign.ts,
        },
        payload: dSign.raw,
      });
      expect(dRes.statusCode).toBe(200);
      expect(JSON.parse(dRes.body).data.status).toBe(CourierWebhookStatus.PROCESSED);

      // Out-of-order old PICKED_UP event AFTER DELIVERED MUST NOT roll back DELIVERED!
      const rollbackBody = {
        eventId: 'wh-a-old-pickup-3',
        eventType: 'TRACKING_UPDATE',
        awbNumber: shipmentAAwb,
        providerStatus: 'PICKED_UP',
        eventTimestamp: new Date(Date.now() - 60_000).toISOString(),
      };
      const rSign = signWebhook(rollbackBody);
      await app.inject({
        method: 'POST',
        url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
        headers: {
          'content-type': 'application/json',
          'x-dc-signature': rSign.sig,
          'x-dc-timestamp': rSign.ts,
        },
        payload: rSign.raw,
      });

      const shipADetail = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/admin/couriers/shipments/${shipmentAId}`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
      });
      expect(JSON.parse(shipADetail.body).data.shipment.normalizedStatus).toBe(
        CourierNormalizedStatus.DELIVERED,
      );

      // 3d. Failed webhook processing -> unauthorized retry blocked (403) -> Ops Admin MFA retry succeeds!
      const failWhBody = {
        eventId: 'wh-b-rto-fail-1',
        eventType: 'RTO_UPDATE',
        awbNumber: shipmentBAwb,
        providerStatus: 'RTO_INITIATED',
        eventTimestamp: new Date().toISOString(),
        description: 'Customer refused delivery — initiating RTO',
        forceProcessingFailure: true,
      };
      const fSign = signWebhook(failWhBody);
      const fRes = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/webhooks/couriers/MOCK_SURFACE_LOGISTICS',
        headers: {
          'content-type': 'application/json',
          'x-dc-signature': fSign.sig,
          'x-dc-timestamp': fSign.ts,
        },
        payload: fSign.raw,
      });
      expect(fRes.statusCode).toBe(200);
      const failedWhId = JSON.parse(fRes.body).data.webhookEventId;
      expect(JSON.parse(fRes.body).data.status).toBe(CourierWebhookStatus.FAILED);

      // Seller cannot retry failed webhooks (403)
      const unauthRetry = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/webhooks/${failedWhId}/retry`,
        headers: { authorization: `Bearer ${sellerBToken}` },
      });
      expect(unauthRetry.statusCode).toBe(403);

      // Ops Admin MFA retry succeeds -> Shipment B moves to RTO_INITIATED + Exception logged + ZERO auto-refund!
      const okRetry = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/webhooks/${failedWhId}/retry`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
      });
      expect(okRetry.statusCode).toBe(200);
      expect(JSON.parse(okRetry.body).data.status).toBe(CourierWebhookStatus.PROCESSED);

      // Complete RTO lifecycle -> RETURNED_TO_SELLER; verify ZERO auto-refunds created!
      const rtoRet = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/shipments/${shipmentBId}/tracking-events`,
        headers: { authorization: `Bearer ${opsTokenMfa}` },
        payload: {
          providerEventRef: 'rto-delivered-b2',
          providerStatus: 'RTO_DELIVERED',
          description: 'Returned safely to Seller B branch',
        },
      });
      expect(rtoRet.statusCode).toBe(201);
      expect(JSON.parse(rtoRet.body).data.shipment.normalizedStatus).toBe(
        CourierNormalizedStatus.RETURNED_TO_SELLER,
      );

      const refundsAfterRto = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/finance/refunds',
        headers: { authorization: `Bearer ${financeTokenMfa}` },
      });
      expect(JSON.parse(refundsAfterRto.body).data.items).toHaveLength(0); // RTO NEVER auto-refunds!

      // 3e. Customer Tracking Data Foundation (Phase 8 handoff) + cross-customer isolation
      const c1Track = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/customer/orders/${orderGroupId}/shipments`,
        headers: { authorization: `Bearer ${customer1Token}` },
      });
      expect(c1Track.statusCode).toBe(200);
      expect(JSON.parse(c1Track.body).data.shipments).toHaveLength(2);

      const c2Track = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/customer/orders/${orderGroupId}/shipments`,
        headers: { authorization: `Bearer ${customer2Token}` },
      });
      expect(c2Track.statusCode).toBe(403);
    });

    it('4. Reconciles MULTIPLE partial courier COD remittances (₹1000 + ₹700 + ₹300 = ₹2000), enforces MFA/RBAC/excess/duplicate/reversal & Phase 6 ledger zero-drift', async () => {
      // Delivery webhook alone did NOT make Seller A's payable eligible!
      const payBefore = await phase6Repo.findPayableBySellerOrderId(sellerOrderAId);
      expect(payBefore?.status).toBe('PENDING_VERIFICATION');

      // Seller cannot create/verify courier remittances (403)
      const sellerRemit = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/cod/remittances',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          carrierShipmentId: shipmentAId,
          providerRemittanceRef: 'FAKE-REM-1',
          idempotencyKey: 'fake-rem-1',
          remittedGrossMinor: '100000',
        },
      });
      expect(sellerRemit.statusCode).toBe(403);

      // Remittance #1 (₹1,000 = 100000 paise) via signed webhook -> REPORTED (UNVERIFIED!)
      const whRem1 = {
        eventId: 'wh-remit-a-1',
        eventType: 'COD_REMITTANCE_REPORT',
        awbNumber: shipmentAAwb,
        providerStatus: 'REMITTED_PARTIAL',
        eventTimestamp: new Date().toISOString(),
        remittanceRef: 'REM-AIR-PART1',
        remittedGrossMinor: '100000',
        deductionsMinor: '500',
        bankUtr: 'UTR-AIR-P1',
      };
      const w1Sign = signWebhook(whRem1);
      const w1Res = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/webhooks/couriers/MOCK_EXPRESS_AIR',
        headers: {
          'content-type': 'application/json',
          'x-dc-signature': w1Sign.sig,
          'x-dc-timestamp': w1Sign.ts,
        },
        payload: w1Sign.raw,
      });
      expect(w1Res.statusCode).toBe(200);

      const remList1 = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/admin/couriers/cod/remittances?carrierShipmentId=${shipmentAId}`,
        headers: { authorization: `Bearer ${financeTokenMfa}` },
      });
      const r1 = JSON.parse(remList1.body).data.items[0];
      expect(r1.remittanceStatus).toBe(CourierRemittanceVerificationStatus.REPORTED);

      // Finance WITHOUT MFA cannot verify remittance (403)
      const noMfaVer = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/cod/remittances/${r1.id}/verify`,
        headers: { authorization: `Bearer ${financeTokenNoMfa}` },
        payload: { bankUtr: 'UTR-AIR-P1' },
      });
      expect(noMfaVer.statusCode).toBe(403);

      // Finance WITH MFA verifies Remittance #1 (₹1,000) -> COURIER_PARTIALLY_REMITTED, outstanding ₹1,000
      const ver1 = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/cod/remittances/${r1.id}/verify`,
        headers: { authorization: `Bearer ${financeTokenMfa}` },
        payload: { bankUtr: 'UTR-AIR-P1-CONFIRMED', releaseReserveOnFullReconcile: true },
      });
      expect(ver1.statusCode).toBe(200);
      expect(JSON.parse(ver1.body).data.account.status).toBe(
        CourierCodStatus.COURIER_PARTIALLY_REMITTED,
      );
      expect(JSON.parse(ver1.body).data.account.outstandingMinor).toBe('100000');

      // Duplicate providerRemittanceRef rejected (409)
      const dupRef = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/cod/remittances',
        headers: { authorization: `Bearer ${financeTokenMfa}` },
        payload: {
          carrierShipmentId: shipmentAId,
          providerRemittanceRef: 'REM-AIR-PART1',
          idempotencyKey: 'rem-dup-ref-attempt',
          remittedGrossMinor: '50000',
        },
      });
      expect(dupRef.statusCode).toBe(409);

      // Remittance #2 (₹700 = 70000 paise) reported & verified -> outstanding ₹300 (MULTIPLE partial remittances work!)
      const rep2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/cod/remittances',
        headers: { authorization: `Bearer ${financeTokenMfa}` },
        payload: {
          carrierShipmentId: shipmentAId,
          providerRemittanceRef: 'REM-AIR-PART2',
          idempotencyKey: 'rem-part-2-key',
          remittedGrossMinor: '70000',
          deductionsMinor: '0',
        },
      });
      expect(rep2.statusCode).toBe(201);
      const r2Id = JSON.parse(rep2.body).data.remittance.id;

      const ver2 = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/cod/remittances/${r2Id}/verify`,
        headers: { authorization: `Bearer ${financeTokenMfa}` },
        payload: { bankUtr: 'UTR-AIR-P2-CONFIRMED', releaseReserveOnFullReconcile: true },
      });
      expect(ver2.statusCode).toBe(200);
      expect(JSON.parse(ver2.body).data.account.outstandingMinor).toBe('30000');

      // Excess remittance (₹500 > ₹300 remaining) BLOCKED (400 EXCESS_REMITTANCE_BLOCKED)
      const excess = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/cod/remittances',
        headers: { authorization: `Bearer ${financeTokenMfa}` },
        payload: {
          carrierShipmentId: shipmentAId,
          providerRemittanceRef: 'REM-AIR-EXCESS',
          idempotencyKey: 'rem-excess-key',
          remittedGrossMinor: '50000',
        },
      });
      expect(excess.statusCode).toBe(400);

      // Final Remittance #3 (₹300 = 30000 paise) -> COURIER_REMITTANCE_RECONCILED, outstanding ₹0, SellerPayable ELIGIBLE!
      const rep3 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/couriers/cod/remittances',
        headers: { authorization: `Bearer ${financeTokenMfa}` },
        payload: {
          carrierShipmentId: shipmentAId,
          providerRemittanceRef: 'REM-AIR-PART3',
          idempotencyKey: 'rem-part-3-key',
          remittedGrossMinor: '30000',
          deductionsMinor: '0',
        },
      });
      expect(rep3.statusCode).toBe(201);
      const r3Id = JSON.parse(rep3.body).data.remittance.id;

      const ver3 = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/cod/remittances/${r3Id}/verify`,
        headers: { authorization: `Bearer ${financeTokenMfa}` },
        payload: { bankUtr: 'UTR-AIR-P3-CONFIRMED', releaseReserveOnFullReconcile: true },
      });
      expect(ver3.statusCode).toBe(200);
      expect(JSON.parse(ver3.body).data.account.status).toBe(
        CourierCodStatus.COURIER_REMITTANCE_RECONCILED,
      );
      expect(JSON.parse(ver3.body).data.account.outstandingMinor).toBe('0');

      const payAfter = await phase6Repo.findPayableBySellerOrderId(sellerOrderAId);
      expect(payAfter?.status).toBe('ELIGIBLE');

      // Seller A sees ONLY Seller A's courier COD; Seller B does NOT see Seller A's courier COD!
      const sACod = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/shipping/cod',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(sACod.statusCode).toBe(200);
      expect(JSON.parse(sACod.body).data.items.every((a: { sellerId: string }) => a.sellerId === 'seller-a')).toBe(true);

      const sBCod = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/shipping/cod',
        headers: { authorization: `Bearer ${sellerBToken}` },
      });
      expect(sBCod.statusCode).toBe(200);
      expect(JSON.parse(sBCod.body).data.items.every((a: { sellerId: string }) => a.sellerId === 'seller-b')).toBe(true);

      // Controlled Reversal of Remittance #3 posts immutable Phase 6 reversal entry & keeps global ledger drift = 0!
      const rev3 = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/couriers/cod/remittances/${r3Id}/reverse`,
        headers: { authorization: `Bearer ${financeTokenMfa}` },
        payload: {
          reason: 'Courier bank transfer bounced back',
          idempotencyKey: 'rev-courier-remit-3',
        },
      });
      expect(rev3.statusCode).toBe(200);
      expect(JSON.parse(rev3.body).data.remittance.remittanceStatus).toBe(
        CourierRemittanceVerificationStatus.REVERSED,
      );

      // Verify global Phase 6 double-entry ledger balance remains STRICTLY ZERO DRIFT!
      const recon = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/couriers/cod/reconciliation',
        headers: { authorization: `Bearer ${financeTokenMfa}` },
      });
      expect(recon.statusCode).toBe(200);
      const reconData = JSON.parse(recon.body).data;
      expect(reconData.ledgerBalanced).toBe(true);
      expect(reconData.ledgerNetDriftMinor).toBe('0');
    });
  });
});
