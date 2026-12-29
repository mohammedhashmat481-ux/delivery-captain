import { Test } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BusinessCategory,
  FulfilmentMode,
  InventoryMovementType,
  InventoryUnitType,
  ProductStatus,
  SellerBusinessType,
  SellerDocumentType,
  SellerOnboardingStatus,
  SellerStaffRole,
} from '@dc/shared-types';
import { AppModule } from '../app.module';
import { configureDeliveryCaptainApp, createDeliveryCaptainApiApp } from '../bootstrap';
import { AuthService } from './auth/auth.module';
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
  PrismaBranchRepository,
  PrismaSellerOnboardingRepository,
  PrismaSellerStaffRepository,
} from '../persistence/repositories/prisma/prisma-seller-branch-staff.repositories';
import {
  PrismaCatalogueRepository,
  PrismaCategoryRepository,
  PrismaInventoryRepository,
} from '../persistence/repositories/prisma/prisma-catalogue-inventory.repositories';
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

describe('Phase 3 Seller Onboarding, Branches, Staff, Categories, Catalogue, Inventory & Security Matrix', () => {
  describe('Production AppModule Wiring Check (Phase 3 Prisma Repositories)', () => {
    let prodApp: NestFastifyApplication;

    beforeAll(async () => {
      prodApp = await createDeliveryCaptainApiApp();
      await prodApp.init();
      await prodApp.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await prodApp.close();
    });

    it('binds all 6 Phase 3 repository tokens strictly to Prisma*Repository classes with zero silent fallback', () => {
      expect(prodApp.get(SELLER_ONBOARDING_REPOSITORY)).toBeInstanceOf(
        PrismaSellerOnboardingRepository,
      );
      expect(prodApp.get(BRANCH_REPOSITORY)).toBeInstanceOf(PrismaBranchRepository);
      expect(prodApp.get(SELLER_STAFF_REPOSITORY)).toBeInstanceOf(PrismaSellerStaffRepository);
      expect(prodApp.get(CATEGORY_REPOSITORY)).toBeInstanceOf(PrismaCategoryRepository);
      expect(prodApp.get(CATALOGUE_REPOSITORY)).toBeInstanceOf(PrismaCatalogueRepository);
      expect(prodApp.get(INVENTORY_REPOSITORY)).toBeInstanceOf(PrismaInventoryRepository);
    });
  });

  describe('End-to-End Phase 3 Workflows & Full 12-Attack Security / Tenant Isolation Matrix', () => {
    let app: NestFastifyApplication;
    let authService: AuthService;
    let adminMfaToken: string;
    let sellerAToken: string;
    let sellerBToken: string;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(TRANSACTION_MANAGER)
        .useValue(new InMemoryTransactionManager())
        .overrideProvider(USER_REPOSITORY)
        .useValue(new InMemoryUserRepository())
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
        .useValue(new InMemoryLedgerRepository())
        .overrideProvider(COD_SETTLEMENT_REPOSITORY)
        .useValue(new InMemoryCodAndSettlementRepository())
        .overrideProvider(ORDER_PERSISTENCE_REPOSITORY)
        .useValue(new InMemoryOrderPersistenceRepository())
        .overrideProvider(SELLER_ONBOARDING_REPOSITORY)
        .useValue(new InMemorySellerOnboardingRepository())
        .overrideProvider(BRANCH_REPOSITORY)
        .useValue(new InMemoryBranchRepository())
        .overrideProvider(SELLER_STAFF_REPOSITORY)
        .useValue(new InMemorySellerStaffRepository())
        .overrideProvider(CATEGORY_REPOSITORY)
        .useValue(new InMemoryCategoryRepository())
        .overrideProvider(CATALOGUE_REPOSITORY)
        .useValue(new InMemoryCatalogueRepository())
        .overrideProvider(INVENTORY_REPOSITORY)
        .useValue(new InMemoryInventoryRepository())
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(
        new FastifyAdapter({ logger: false, bodyLimit: 1_048_576 }),
      );
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
      authService = app.get(AuthService);

      // Login Super Admin, set up & verify TOTP MFA
      const adminInit = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'superadmin.dev@deliverycaptain.local', password: 'DevOnly!Pass2026' },
      });
      const initToken = adminInit.json().data.accessToken as string;
      const mfaSetup = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/setup',
        headers: { authorization: `Bearer ${initToken}` },
      });
      const secretBase32 = mfaSetup.json().data.secretBase32 as string;
      await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/enable',
        headers: { authorization: `Bearer ${initToken}` },
        payload: { totpCode: AuthService.computeTotpForTests(secretBase32) },
      });
      const adminMfaLogin = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: {
          identifier: 'superadmin.dev@deliverycaptain.local',
          password: 'DevOnly!Pass2026',
          totpCode: AuthService.computeTotpForTests(secretBase32),
        },
      });
      adminMfaToken = adminMfaLogin.json().data.accessToken as string;

      const sALogin = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'seller.a@deliverycaptain.local', password: 'DevOnly!Pass2026' },
      });
      sellerAToken = sALogin.json().data.accessToken as string;

      const sBLogin = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'seller.b@deliverycaptain.local', password: 'DevOnly!Pass2026' },
      });
      sellerBToken = sBLogin.json().data.accessToken as string;
    });

    afterAll(async () => {
      await app.close();
    });

    it('A. Seller Onboarding Lifecycle: register (GST optional), duplicate block, private docs, request-info, reject, approve, suspend, reactivate, invalid transitions & verified-field lock', async () => {
      authService.clearRateLimitsForTests();
      const regPayload = {
        businessName: 'Ballari Fresh Mart',
        ownerName: 'Ramesh Kumar',
        primaryPhoneE164: '+919876500111',
        email: 'fresh.mart@deliverycaptain.local',
        password: 'StrongSeller!2026',
        businessType: SellerBusinessType.KIRANA_LOCAL_STORE,
        primaryCategory: BusinessCategory.GROCERY,
        preferredCategories: [BusinessCategory.GROCERY, BusinessCategory.VEGETABLES_FRUITS],
        businessAddressLine1: '12 Gandhi Nagar, Ballari',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        submitImmediately: false,
      };

      const reg = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/onboarding',
        payload: regPayload,
      });
      expect(reg.statusCode).toBe(201);
      const sellerId = reg.json().data.seller.id as string;
      expect(reg.json().data.seller.onboardingStatus).toBe(SellerOnboardingStatus.DRAFT);

      // Duplicate registration rejected
      const dup = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/onboarding',
        payload: regPayload,
      });
      expect(dup.statusCode).toBe(409);
      expect(dup.json().error.code).toBe('DUPLICATE_SELLER_REGISTRATION');

      // Login as newly registered seller
      const login = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'fresh.mart@deliverycaptain.local', password: 'StrongSeller!2026' },
      });
      const newSellerToken = login.json().data.accessToken as string;

      // Submitting before uploading required documents fails cleanly
      const prematureSubmit = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/onboarding/submit',
        headers: { authorization: `Bearer ${newSellerToken}` },
      });
      expect(prematureSubmit.statusCode).toBe(400);
      expect(prematureSubmit.json().error.code).toBe('REQUIRED_DOCUMENTS_MISSING');

      // Upload required private PAN & Address proof (NO GST required!)
      const doc1 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/onboarding/documents',
        headers: { authorization: `Bearer ${newSellerToken}` },
        payload: { documentType: SellerDocumentType.PAN_CARD, documentNumberMasked: 'ABCDE1234F', mimeType: 'application/pdf', fileSizeBytes: 120000 },
      });
      expect(doc1.statusCode).toBe(201);
      expect(doc1.json().data.document.storageBucket).toBe('dc-private-kyc');
      expect(doc1.json().data.document.isPublic).toBe(false);

      await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/onboarding/documents',
        headers: { authorization: `Bearer ${newSellerToken}` },
        payload: { documentType: SellerDocumentType.ADDRESS_PROOF, mimeType: 'image/jpeg', fileSizeBytes: 95000 },
      });

      // Submit for review -> SUBMITTED
      const submitOk = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/onboarding/submit',
        headers: { authorization: `Bearer ${newSellerToken}` },
      });
      expect(submitOk.statusCode).toBe(200);
      expect(submitOk.json().data.profile.onboardingStatus).toBe(SellerOnboardingStatus.SUBMITTED);

      // Admin requests additional information with internalNote (must NEVER leak to seller!)
      const reqInfo = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/sellers/${sellerId}/request-information`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: {
          reason: 'Please re-verify shop signboard',
          internalNote: 'SECRET_ADMIN_RISK_NOTE_DO_NOT_LEAK',
        },
      });
      expect(reqInfo.statusCode).toBe(200);
      expect(reqInfo.json().data.seller.onboardingStatus).toBe(
        SellerOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED,
      );

      // Seller checks onboarding status: sees feedback, NEVER sees internalAdminNotes!
      const statusCheck = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/onboarding/status',
        headers: { authorization: `Bearer ${newSellerToken}` },
      });
      expect(statusCheck.statusCode).toBe(200);
      expect(statusCheck.body).not.toContain('SECRET_ADMIN_RISK_NOTE_DO_NOT_LEAK');

      // Admin rejects -> seller resubmits -> Admin approves -> suspends -> reactivates
      const rej = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/sellers/${sellerId}/reject`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { reason: 'Blurry address document uploaded' },
      });
      expect(rej.statusCode).toBe(200);
      expect(rej.json().data.seller.onboardingStatus).toBe(SellerOnboardingStatus.REJECTED);

      // Invalid transition: cannot reactivate a REJECTED seller directly
      const invalidTrans = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/sellers/${sellerId}/reactivate`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { reason: 'Invalid transition attempt' },
      });
      expect(invalidTrans.statusCode).toBe(409);
      expect(invalidTrans.json().error.code).toBe('INVALID_ONBOARDING_TRANSITION');

      // Resubmit -> Approve
      await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/onboarding/submit',
        headers: { authorization: `Bearer ${newSellerToken}` },
      });
      const approved = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/sellers/${sellerId}/approve`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { reason: 'All KYC documents verified' },
      });
      expect(approved.statusCode).toBe(200);
      expect(approved.json().data.seller.onboardingStatus).toBe(SellerOnboardingStatus.APPROVED);

      // Verified-field lock: editing legalName after approval blocked without requestReverification=true
      const lockedEdit = await app.inject({
        method: 'PATCH',
        url: '/api/dc/v1/seller/profile',
        headers: { authorization: `Bearer ${newSellerToken}` },
        payload: { legalName: 'Changed Legal Entity Name' },
      });
      expect(lockedEdit.statusCode).toBe(403);
      expect(lockedEdit.json().error.code).toBe('VERIFIED_FIELD_LOCKED');

      // Suspend -> seller blocked from operational endpoints -> Reactivate
      const susp = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/sellers/${sellerId}/suspend`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { reason: 'Temporary compliance hold' },
      });
      expect(susp.statusCode).toBe(200);

      const suspendedBlocked = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/branches',
        headers: { authorization: `Bearer ${newSellerToken}` },
        payload: {
          branchCode: 'SUSP-BR',
          name: 'Blocked Branch',
          addressLine1: '12 Main Rd',
          city: 'Ballari',
          pincode: '583101',
          latitude: 15.14,
          longitude: 76.92,
          servicePincodes: ['583101'],
          supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
        },
      });
      // Security hardening: seller suspension immediately revokes existing access JWTs (401 TOKEN_REVOKED)
      expect(suspendedBlocked.statusCode).toBe(401);
      expect(suspendedBlocked.json().error.code).toBe('TOKEN_REVOKED');

      const reactivated = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/sellers/${sellerId}/reactivate`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { reason: 'Compliance hold cleared' },
      });
      expect(reactivated.statusCode).toBe(200);
      expect(reactivated.json().data.seller.onboardingStatus).toBe(SellerOnboardingStatus.APPROVED);
    });

    it('B, C, D & E. Branches, Categories, Products, Variants, Pricing History, Admin Review & Fractional/Concurrent Inventory', async () => {
      authService.clearRateLimitsForTests();
      // 1. Admin creates global subcategory under Food; Seller blocked from creating global category
      const sellerCatDenied = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/categories',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: { slug: 'hack-cat', name: 'Hack Cat', marketplaceVertical: BusinessCategory.FOOD },
      });
      expect(sellerCatDenied.statusCode).toBe(403);

      const adminSubCat = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/categories',
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: {
          parentId: 'cat-food',
          slug: 'biryani-specials',
          name: 'Biryani Specials',
          marketplaceVertical: BusinessCategory.FOOD,
          displayOrder: 1,
          isActive: true,
          requiresProductApproval: true,
          attributes: [
            { attributeKey: 'portion', label: 'Portion Size', valueType: 'ENUM', isVariantAxis: true, isRequired: false, allowedValues: ['Half', 'Full'] },
          ],
        },
      });
      expect(adminSubCat.statusCode).toBe(201);
      const subCatId = adminSubCat.json().data.category.id as string;

      // 2. Seller A creates Branch 1 & Branch 2 (invalid operating hours rejected)
      const badHours = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/branches',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          branchCode: 'BAD-HR',
          name: 'Bad Hours',
          addressLine1: '101 Station Rd',
          city: 'Ballari',
          pincode: '583101',
          latitude: 15.14,
          longitude: 76.92,
          servicePincodes: ['583101'],
          supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
          operatingHours: [{ dayOfWeek: 1, isClosed: false, openTimeMinutes: 1000, closeTimeMinutes: 600 }],
        },
      });
      expect(badHours.statusCode).toBe(400);

      const br1 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/branches',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          branchCode: 'REST-A-1',
          name: 'Restaurant A Central',
          addressLine1: '101 Station Rd',
          city: 'Ballari',
          pincode: '583101',
          latitude: 15.1394,
          longitude: 76.9214,
          serviceRadiusMeters: 5000,
          servicePincodes: ['583101'],
          supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
          operatingHours: [{ dayOfWeek: 1, isClosed: false, openTimeMinutes: 540, closeTimeMinutes: 1320 }],
        },
      });
      expect(br1.statusCode).toBe(201);
      const branchA1Id = br1.json().data.branch.id as string;

      const br2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/branches',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          branchCode: 'REST-A-2',
          name: 'Restaurant A East',
          addressLine1: '202 Parvathi Nagar',
          city: 'Ballari',
          pincode: '583103',
          latitude: 15.15,
          longitude: 76.93,
          servicePincodes: ['583103'],
          supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
        },
      });
      expect(br2.statusCode).toBe(201);
      const branchA2Id = br2.json().data.branch.id as string;

      // Deactivate & reactivate branch
      const deact = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/branches/${branchA2Id}/deactivate`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(deact.statusCode).toBe(200);
      expect(deact.json().data.branch.isActive).toBe(false);
      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/branches/${branchA2Id}/activate`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });

      // 3. Product creation, pricing validation, variants, image upload, admin rejection/approval & archive
      const badPrice = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/products',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          categoryId: 'cat-food',
          name: 'Bad Price Dish',
          sku: 'BAD-P1',
          baseSellingPriceMinor: '30000',
          comparisonPriceMinor: '20000',
        },
      });
      expect(badPrice.statusCode).toBe(400);

      const prod = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/products',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          categoryId: 'cat-food',
          subcategoryId: subCatId,
          name: 'Hyderabadi Dum Biryani',
          sku: 'BIRYANI-001',
          baseSellingPriceMinor: '25000',
          comparisonPriceMinor: '30000',
          unitType: InventoryUnitType.KILOGRAM,
          hasVariants: false,
        },
      });
      expect(prod.statusCode).toBe(201);
      const prodId = prod.json().data.product.id as string;
      expect(prod.json().data.product.status).toBe(ProductStatus.DRAFT);

      // Add a variant
      const vRes = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/products/${prodId}/variants`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          name: 'Family Pack (1.5 kg)',
          sku: 'BIRYANI-001-FAM',
          attributes: { portion: 'Full' },
          sellingPriceMinor: '48000',
          comparisonPriceMinor: '55000',
          unitType: InventoryUnitType.KILOGRAM,
        },
      });
      expect(vRes.statusCode).toBe(201);
      const variantId = vRes.json().data.variant.id as string;

      // Update product price -> records price history
      await app.inject({
        method: 'PATCH',
        url: `/api/dc/v1/seller/products/${prodId}`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: { baseSellingPriceMinor: '26000', priceChangeReason: 'Festival update' },
      });
      const detail = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/seller/products/${prodId}`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(detail.json().data.priceHistory.length).toBeGreaterThanOrEqual(3);

      // Attach product image (initially isApprovedPublic: false)
      const img = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/products/${prodId}/images`,
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: { mimeType: 'image/webp', fileSizeBytes: 80000, isPrimary: true },
      });
      expect(img.statusCode).toBe(201);
      expect(img.json().data.image.isApprovedPublic).toBe(false);

      // Submit -> Admin Reject -> Resubmit -> Admin Approve -> ACTIVE & image public!
      const sub1 = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/products/${prodId}/submit`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(sub1.json().data.product.status).toBe(ProductStatus.PENDING_REVIEW);

      const rejProd = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/products/${prodId}/reject`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { reason: 'Add ingredient allergy details' },
      });
      expect(rejProd.json().data.product.status).toBe(ProductStatus.REJECTED);

      await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/products/${prodId}/submit`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      const appProd = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/products/${prodId}/approve`,
        headers: { authorization: `Bearer ${adminMfaToken}` },
        payload: { activateImmediately: true },
      });
      expect(appProd.json().data.product.status).toBe(ProductStatus.ACTIVE);
      expect(appProd.json().data.product.images[0].isApprovedPublic).toBe(true);

      // 4. Fractional Inventory, Negative Stock Block, Optimistic Concurrency & Audit Trail
      const initInv = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/inventory/adjustments',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          branchId: branchA1Id,
          variantId,
          movementType: InventoryMovementType.INITIAL_STOCK,
          quantityDelta: '1.5',
          lowStockThreshold: '1',
          reason: 'Morning prep batch',
          idempotencyKey: 'inv-init-1',
        },
      });
      expect(initInv.statusCode).toBe(201);
      expect(initInv.json().data.inventory.availableQuantity).toBe('1.5');
      expect(initInv.json().data.inventory.stockState).toBe('IN_STOCK');

      // Deduct 0.75 kg -> exact 0.75 (LOW_STOCK)
      const adj2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/inventory/adjustments',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          branchId: branchA1Id,
          variantId,
          movementType: InventoryMovementType.MANUAL_ADJUSTMENT,
          quantityDelta: '-0.75',
          reason: 'Counter sale adjustment',
          expectedVersion: 1,
        },
      });
      expect(adj2.statusCode).toBe(201);
      expect(adj2.json().data.inventory.availableQuantity).toBe('0.75');
      expect(adj2.json().data.inventory.stockState).toBe('LOW_STOCK');
      expect(adj2.json().data.inventory.version).toBe(2);

      // Stale optimistic concurrency version rejected (409)
      const stale = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/inventory/adjustments',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          branchId: branchA1Id,
          variantId,
          movementType: InventoryMovementType.RESTOCK,
          quantityDelta: '5',
          reason: 'Stale version write',
          expectedVersion: 1,
        },
      });
      expect(stale.statusCode).toBe(409);
      expect(stale.json().error.code).toBe('INVENTORY_CONCURRENCY_CONFLICT');

      // Negative stock prevented (400)
      const neg = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/inventory/adjustments',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          branchId: branchA1Id,
          variantId,
          movementType: InventoryMovementType.DAMAGE_WRITE_OFF,
          quantityDelta: '-5',
          reason: 'Excess write-off',
        },
      });
      expect(neg.statusCode).toBe(400);
      expect(neg.json().error.code).toBe('NEGATIVE_INVENTORY_FORBIDDEN');

      // Dashboard reflects real live counts (no fake order stats)
      const dash = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/seller/dashboard',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(dash.statusCode).toBe(200);
      expect(dash.json().data.metrics.activeBranches).toBe(2);
      expect(dash.json().data.metrics.activeProducts).toBe(1);
      expect(dash.json().data.metrics.lowStockItems).toBe(1);

      // 5. FULL SECURITY & CROSS-TENANT / BRANCH-ACCESS ATTACK MATRIX
      // Seller B tries to edit Seller A's branch, product, variant price, and inventory -> ALL denied (404)!
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/dc/v1/seller/branches/${branchA1Id}`,
            headers: { authorization: `Bearer ${sellerBToken}` },
            payload: { name: 'Hijacked Branch' },
          })
        ).statusCode,
      ).toBe(404);

      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/dc/v1/seller/products/${prodId}`,
            headers: { authorization: `Bearer ${sellerBToken}` },
            payload: { baseSellingPriceMinor: '100' },
          })
        ).statusCode,
      ).toBe(404);

      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `/api/dc/v1/seller/products/${prodId}/variants/${variantId}`,
            headers: { authorization: `Bearer ${sellerBToken}` },
            payload: { sellingPriceMinor: '100' },
          })
        ).statusCode,
      ).toBe(404);

      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/dc/v1/seller/inventory/adjustments',
            headers: { authorization: `Bearer ${sellerBToken}` },
            payload: {
              branchId: branchA1Id,
              variantId,
              movementType: InventoryMovementType.RESTOCK,
              quantityDelta: '100',
              reason: 'Cross-tenant inventory tamper',
            },
          })
        ).statusCode,
      ).toBe(404);

      // Seller A attempts to access Seller B's private documents or approve own application -> 403 FORBIDDEN!
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/api/dc/v1/admin/sellers/seller-b/documents/doc-1/access',
            headers: { authorization: `Bearer ${sellerAToken}` },
          })
        ).statusCode,
      ).toBe(403);

      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/dc/v1/admin/sellers/seller-a/approve',
            headers: { authorization: `Bearer ${sellerAToken}` },
            payload: { reason: 'Self approval attempt' },
          })
        ).statusCode,
      ).toBe(403);

      // Seller A creates a Branch Manager assigned ONLY to branchA1Id and a Catalogue Manager
      await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/staff',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          email: 'bm.a1@deliverycaptain.local',
          fullName: 'Branch 1 Manager',
          password: 'StaffPass!2026',
          staffRole: SellerStaffRole.BRANCH_MANAGER,
          branchIds: [branchA1Id],
        },
      });
      await app.inject({
        method: 'POST',
        url: '/api/dc/v1/seller/staff',
        headers: { authorization: `Bearer ${sellerAToken}` },
        payload: {
          email: 'cat.mgr@deliverycaptain.local',
          fullName: 'Catalogue Manager',
          password: 'StaffPass!2026',
          staffRole: SellerStaffRole.CATALOGUE_MANAGER,
          branchIds: [],
        },
      });

      const bmLogin = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'bm.a1@deliverycaptain.local', password: 'StaffPass!2026' },
      });
      const bmToken = bmLogin.json().data.accessToken as string;

      // Branch Manager can view Branch 1, DENIED on Branch 2 (403 BRANCH_ACCESS_DENIED)!
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `/api/dc/v1/seller/branches/${branchA1Id}`,
            headers: { authorization: `Bearer ${bmToken}` },
          })
        ).statusCode,
      ).toBe(200);
      const bmDenied = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/seller/branches/${branchA2Id}`,
        headers: { authorization: `Bearer ${bmToken}` },
      });
      expect(bmDenied.statusCode).toBe(403);
      expect(bmDenied.json().error.code).toBe('BRANCH_ACCESS_DENIED');

      // Catalogue Manager denied admin product approval (403) and staff creation (403)
      const cmLogin = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'cat.mgr@deliverycaptain.local', password: 'StaffPass!2026' },
      });
      const cmToken = cmLogin.json().data.accessToken as string;
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/dc/v1/admin/products/${prodId}/approve`,
            headers: { authorization: `Bearer ${cmToken}` },
            payload: {},
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/dc/v1/seller/staff',
            headers: { authorization: `Bearer ${cmToken}` },
            payload: {
              email: 'esc@deliverycaptain.local',
              fullName: 'Escalated',
              password: 'StaffPass!2026',
              staffRole: SellerStaffRole.SELLER_OWNER,
              branchIds: [],
            },
          })
        ).statusCode,
      ).toBe(403);

      // Archive product & verify terminal state prevents invalid transitions
      const arch = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/products/${prodId}/archive`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(arch.json().data.product.status).toBe(ProductStatus.ARCHIVED);
      const resubmitArchived = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/seller/products/${prodId}/submit`,
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(resubmitArchived.statusCode).toBe(409);
    });
  });
});
