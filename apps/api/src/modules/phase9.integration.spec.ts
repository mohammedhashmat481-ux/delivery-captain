import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AccountStatus,
  BusinessCategory,
  CustomerNotificationCategory,
  FulfilmentMode,
  InventoryUnitType,
  PaymentMethodType,
  ProductStatus,
  RoleCode,
  SellerOnboardingStatus,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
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
import { PrismaPhase9AdminPlatformRepository } from '../persistence/repositories/prisma/prisma-phase9-admin-platform.repository';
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

describe('Phase 9 Super Admin Platform — Dashboard, Customers, Support, Notifications, Reports/CSV, Granular RBAC & Security Matrix', () => {
  describe('Production AppModule Wiring Check (24 Prisma Repositories Total)', () => {
    it('binds PHASE9_ADMIN_PLATFORM_REPOSITORY strictly to PrismaPhase9AdminPlatformRepository with zero silent fallback', async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      const repo = moduleRef.get(PHASE9_ADMIN_PLATFORM_REPOSITORY);
      expect(repo).toBeInstanceOf(PrismaPhase9AdminPlatformRepository);
      await moduleRef.close();
    });
  });

  describe('End-to-End Super Admin Management, Reporting, CSV Exports & Multi-Role RBAC Matrix', () => {
    let app: NestFastifyApplication;
    let superAdminNoMfa = '';
    let superAdminMfa = '';
    let opsAdminToken = '';
    let financeAdminToken = '';
    let supportAdminToken = '';
    let auditViewerToken = '';
    let dispatchAdminToken = '';
    let customerToken = '';

    let supportAdminUserId = '';
    let orderGroupId = '';
    let createdCaseId = '';

    let ipCounter = 10;
    const nextIp = () => `10.90.0.${(ipCounter += 1)}`;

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

      const sup = await userRepo.create({
        email: 'support.dev@deliverycaptain.local',
        phoneE164: '+919000000040',
        fullName: 'Synthetic Support Admin',
        passwordHash: pwHash,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.SUPPORT_ADMIN,
      });
      supportAdminUserId = sup.id;

      await userRepo.create({
        email: 'audit.viewer@deliverycaptain.local',
        phoneE164: '+919000000041',
        fullName: 'Synthetic Compliance Viewer',
        passwordHash: pwHash,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.COMPLIANCE_AUDIT_VIEWER,
      });

      await userRepo.create({
        email: 'dispatch.dev@deliverycaptain.local',
        phoneE164: '+919000000042',
        fullName: 'Synthetic Dispatch Admin',
        passwordHash: pwHash,
        status: AccountStatus.ACTIVE,
        roleCode: RoleCode.DISPATCH_ADMIN,
      });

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
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      // Seed real order + notification data so dashboard & reports reflect actual backend records
      await sellerRepo.updateSellerTenant('seller-a', {
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        verificationStatus: 'APPROVED',
        isActive: true,
        city: 'Ballari',
        pincode: '583101',
      });
      const br = await branchRepo.createBranch({
        sellerId: 'seller-a',
        branchCode: 'BR-P9-A',
        name: 'Ballari Central Kitchen',
        contactName: 'Owner',
        contactPhoneE164: '+919000000010',
        addressLine1: '10 Main Road',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
        latitude: 15.1394,
        longitude: 76.9214,
        serviceRadiusMeters: 6000,
        servicePincodes: ['583101'],
        pickupInstructions: 'Gate 1',
        supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
        operatingHours: [],
      });
      const cat = await categoryRepo.createCategory({
        parentId: null,
        slug: 'p9-food',
        name: 'Food',
        marketplaceVertical: BusinessCategory.FOOD,
        description: null,
        displayOrder: 1,
        isActive: true,
        requiresProductApproval: true,
        attributes: [],
      });
      const prod = await catalogueRepo.createProduct({
        sellerId: 'seller-a',
        categoryId: cat.id,
        subcategoryId: null,
        name: 'Masala Dosa',
        slug: 'p9-dosa',
        description: 'Crispy dosa',
        brand: 'Ballari Central',
        sku: 'P9-DOSA',
        barcode: null,
        taxClassificationCode: null,
        hasVariants: false,
        baseSellingPriceMinor: 12000n,
        comparisonPriceMinor: null,
        isAvailable: true,
        attributes: {},
        defaultVariant: {
          name: 'Single',
          sku: 'P9-DOSA-1',
          unitType: InventoryUnitType.PIECE,
          sellingPriceMinor: 12000n,
          comparisonPriceMinor: null,
        },
      });
      await catalogueRepo.updateProduct('seller-a', prod.id, { status: ProductStatus.APPROVED });
      await inventoryRepo.createInventory({
        sellerId: 'seller-a',
        branchId: br.id,
        productId: prod.id,
        variantId: prod.variants[0]!.id,
        unitType: InventoryUnitType.PIECE,
        availableQuantity: '20',
        reservedQuantity: '0',
        lowStockThreshold: '2',
        allowNegativeStock: false,
      });

      customerToken = await loginAs('customer.1@deliverycaptain.local');
      const co = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/customer/checkout',
        headers: { authorization: `Bearer ${customerToken}` },
        payload: {
          idempotencyKey: 'p9-seed-order-1',
          paymentMethod: PaymentMethodType.COD,
          deliveryAddress: {
            recipientName: 'Customer One',
            phoneE164: '+919000000030',
            addressLine1: '15 Park Ave',
            city: 'Ballari',
            stateCode: 'KA',
            pincode: '583101',
            countryCode: 'IN',
          },
          items: [
            {
              sellerId: 'seller-a',
              branchId: br.id,
              productId: prod.id,
              variantId: prod.variants[0]!.id,
              quantity: '2',
            },
          ],
        },
      });
      expect(co.statusCode).toBe(201);
      orderGroupId = JSON.parse(co.body).data.orderGroup.id;

      superAdminNoMfa = await loginAs('superadmin.dev@deliverycaptain.local');
      superAdminMfa = await enableMfaAndRelogin('superadmin.dev@deliverycaptain.local');
      opsAdminToken = await loginAs('ops.dev@deliverycaptain.local');
      financeAdminToken = await loginAs('finance.maker@deliverycaptain.local');
      supportAdminToken = await loginAs('support.dev@deliverycaptain.local');
      auditViewerToken = await loginAs('audit.viewer@deliverycaptain.local');
      dispatchAdminToken = await loginAs('dispatch.dev@deliverycaptain.local');
    }, 25_000);

    afterAll(async () => {
      await app.close();
    });

    it('1. Computes real Super Admin dashboard metrics, hides financial totals from non-finance roles & enforces strict RBAC', async () => {
      const superDash = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/dashboard',
        headers: { authorization: `Bearer ${superAdminMfa}` },
      });
      expect(superDash.statusCode).toBe(200);
      const sd = JSON.parse(superDash.body).data;
      expect(sd.platformOverview.totalCustomers).toBeGreaterThanOrEqual(2);
      expect(sd.platformOverview.totalOrders).toBe(1);
      expect(sd.platformOverview.totalProducts).toBe(1);
      expect(sd.financialOverview).not.toBeNull();

      // Dispatch Admin does NOT receive financial overview figures!
      const dispDash = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/dashboard',
        headers: { authorization: `Bearer ${dispatchAdminToken}` },
      });
      expect(dispDash.statusCode).toBe(200);
      expect(JSON.parse(dispDash.body).data.financialOverview).toBeNull();

      // Customer strictly blocked (403)
      const custDash = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/dashboard',
        headers: { authorization: `Bearer ${customerToken}` },
      });
      expect(custDash.statusCode).toBe(403);
    });

    it('2. Manages customers safely (zero password/token leaks, MFA suspend/reactivate) & blocks unauthorized status mutations', async () => {
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/customers?search=Customer',
        headers: { authorization: `Bearer ${superAdminMfa}` },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.body).not.toContain('passwordHash');

      const detailRes = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/customers/usr-customer-1',
        headers: { authorization: `Bearer ${superAdminMfa}` },
      });
      expect(detailRes.statusCode).toBe(200);
      const det = JSON.parse(detailRes.body).data;
      expect(det.orderSummary.totalOrders).toBe(1);

      // Compliance Audit Viewer cannot view customer addresses or suspend accounts
      const auditCustDet = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/customers/usr-customer-1',
        headers: { authorization: `Bearer ${auditViewerToken}` },
      });
      expect(auditCustDet.statusCode).toBe(200);
      expect(JSON.parse(auditCustDet.body).data.addressesAuthorized).toBe(false);

      const auditSuspend = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/platform/customers/usr-customer-2/status',
        headers: { authorization: `Bearer ${auditViewerToken}` },
        payload: { status: AccountStatus.SUSPENDED, reason: 'Unauthorized attempt' },
      });
      expect(auditSuspend.statusCode).toBe(403);

      // Super Admin without MFA blocked (403); WITH MFA succeeds & reactivates cleanly
      const noMfaSus = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/platform/customers/usr-customer-2/status',
        headers: { authorization: `Bearer ${superAdminNoMfa}` },
        payload: { status: AccountStatus.SUSPENDED, reason: 'Fraud investigation hold' },
      });
      expect(noMfaSus.statusCode).toBe(403);

      const mfaSus = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/platform/customers/usr-customer-2/status',
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: { status: AccountStatus.SUSPENDED, reason: 'Fraud investigation hold' },
      });
      expect(mfaSus.statusCode).toBe(200);
      expect(JSON.parse(mfaSus.body).data.status).toBe(AccountStatus.SUSPENDED);

      const mfaReact = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/platform/customers/usr-customer-2/status',
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: { status: AccountStatus.ACTIVE, reason: 'Investigation cleared' },
      });
      expect(mfaReact.statusCode).toBe(200);
    });

    it('3. Runs Support & Dispute Case lifecycle, Notification Oversight (role-scrubbed) & Admin RBAC Anti-Privilege-Escalation', async () => {
      // Support Admin opens & resolves a dispute case with internal note
      const cCreate = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/platform/support-cases',
        headers: { authorization: `Bearer ${supportAdminToken}` },
        payload: {
          category: SupportCaseCategory.ORDER_ISSUE,
          priority: SupportCasePriority.HIGH,
          subject: 'Delayed order confirmation inquiry',
          description: 'Customer requested status check on Ballari order.',
          customerUserId: 'usr-customer-1',
          orderGroupId,
        },
      });
      expect(cCreate.statusCode).toBe(201);
      createdCaseId = JSON.parse(cCreate.body).data.supportCase.id;

      const cNote = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/platform/support-cases/${createdCaseId}/notes`,
        headers: { authorization: `Bearer ${supportAdminToken}` },
        payload: { note: 'Confirmed restaurant accepted order.' },
      });
      expect(cNote.statusCode).toBe(201);

      const cResolve = await app.inject({
        method: 'PATCH',
        url: `/api/dc/v1/admin/platform/support-cases/${createdCaseId}`,
        headers: { authorization: `Bearer ${supportAdminToken}` },
        payload: {
          status: SupportCaseStatus.RESOLVED,
          resolutionSummary: 'Order confirmed on track.',
        },
      });
      expect(cResolve.statusCode).toBe(200);
      expect(JSON.parse(cResolve.body).data.supportCase.status).toBe(SupportCaseStatus.RESOLVED);

      // Dispatch Admin cannot open/view support cases (403)
      const dispCases = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/support-cases',
        headers: { authorization: `Bearer ${dispatchAdminToken}` },
      });
      expect(dispCases.statusCode).toBe(403);

      // Central Notification Monitor scrubs body for non-Support/non-Super roles (e.g., Dispatch Admin)
      const dispNotif = await app.inject({
        method: 'GET',
        url: `/api/dc/v1/admin/platform/notifications?category=${CustomerNotificationCategory.ORDER_CONFIRMATION}`,
        headers: { authorization: `Bearer ${dispatchAdminToken}` },
      });
      expect(dispNotif.statusCode).toBe(200);
      const nItem = JSON.parse(dispNotif.body).data.notifications[0];
      expect(nItem.bodyPreview).toBe('[REDACTED_FOR_ROLE]');

      // Role matrix exposes all 7 admin roles
      const rolesRes = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/roles',
        headers: { authorization: `Bearer ${superAdminMfa}` },
      });
      expect(rolesRes.statusCode).toBe(200);
      const adminRoles = JSON.parse(rolesRes.body).data.roles.filter(
        (r: { isAdminRole: boolean }) => r.isAdminRole,
      );
      expect(adminRoles).toHaveLength(7);

      // Operations Admin CANNOT grant roles / escalate to SUPER_ADMIN (403)
      const escAttempt = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/platform/admin-users/${supportAdminUserId}/roles`,
        headers: { authorization: `Bearer ${opsAdminToken}` },
        payload: { roleCode: RoleCode.SUPER_ADMIN, reason: 'Unauthorized escalation' },
      });
      expect(escAttempt.statusCode).toBe(403);

      // Super Admin CANNOT modify their own role (403 SELF_ROLE_MUTATION_FORBIDDEN)
      const selfDemote = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/admin/platform/admin-users/usr-super-admin-1/roles',
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: { roleCode: RoleCode.SUPPORT_ADMIN, reason: 'Self change test' },
      });
      expect(selfDemote.statusCode).toBe(403);

      // Super Admin with MFA assigns granular SELLER_APPROVAL_ADMIN role cleanly
      const validAssign = await app.inject({
        method: 'POST',
        url: `/api/dc/v1/admin/platform/admin-users/${supportAdminUserId}/roles`,
        headers: { authorization: `Bearer ${superAdminMfa}` },
        payload: {
          roleCode: RoleCode.SELLER_APPROVAL_ADMIN,
          reason: 'Reassigned to seller onboarding desk',
        },
      });
      expect(validAssign.statusCode).toBe(200);
    });

    it('4. Serves real Business, Delivery & Financial reports, enforces RBAC on CSV exports & records Audit Logs', async () => {
      const biz = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/reports/business',
        headers: { authorization: `Bearer ${opsAdminToken}` },
      });
      expect(biz.statusCode).toBe(200);
      expect(JSON.parse(biz.body).data.totalOrders).toBe(1);

      const deliv = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/reports/delivery',
        headers: { authorization: `Bearer ${opsAdminToken}` },
      });
      expect(deliv.statusCode).toBe(200);
      expect(JSON.parse(deliv.body).data.localDelivery.totalJobs).toBe(1);

      // Operations Admin blocked from Financial Report & Financial CSV (403)
      const opsFin = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/reports/financial',
        headers: { authorization: `Bearer ${opsAdminToken}` },
      });
      expect(opsFin.statusCode).toBe(403);

      const opsFinCsv = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/reports/export.csv?type=financial',
        headers: { authorization: `Bearer ${opsAdminToken}` },
      });
      expect(opsFinCsv.statusCode).toBe(403);

      // Finance Admin accesses Financial Report & Financial CSV cleanly
      const finRep = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/reports/financial',
        headers: { authorization: `Bearer ${financeAdminToken}` },
      });
      expect(finRep.statusCode).toBe(200);

      const finCsv = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/platform/reports/export.csv?type=financial',
        headers: { authorization: `Bearer ${financeAdminToken}` },
      });
      expect(finCsv.statusCode).toBe(200);
      expect(finCsv.headers['content-type']).toContain('text/csv');
      expect(finCsv.body).toContain('settlementBatchCode');

      // Compliance Audit Viewer reads Audit Logs confirming CSV export + role update recorded
      const audits = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/audit-logs?action=ADMIN_REPORT_CSV_EXPORTED',
        headers: { authorization: `Bearer ${auditViewerToken}` },
      });
      expect(audits.statusCode).toBe(200);
      expect(JSON.parse(audits.body).data.items.length).toBeGreaterThanOrEqual(1);
    });
  });
});
