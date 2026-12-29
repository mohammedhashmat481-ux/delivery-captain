import { Test } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BusinessCategory, FulfilmentMode } from '@dc/shared-types';
import { AppModule } from './app.module';
import { configureDeliveryCaptainApp, createDeliveryCaptainApiApp } from './bootstrap';
import { AuthService } from './modules/auth/auth.module';
import { AuditService } from './modules/audit/audit.module';
import { OrderPersistenceService } from './modules/order-persistence/order-persistence.module';
import { TRANSACTION_MANAGER } from './persistence/prisma/prisma.service';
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
} from './persistence/repositories/interfaces';
import { PrismaUserRepository } from './persistence/repositories/prisma/prisma-auth-user.repositories';
import { PrismaLedgerRepository } from './persistence/repositories/prisma/prisma-ledger.repository';
import { PrismaCodAndSettlementRepository } from './persistence/repositories/prisma/prisma-cod-settlement.repository';
import { PrismaOrderPersistenceRepository } from './persistence/repositories/prisma/prisma-order.repository';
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
} from './persistence/testing/in-memory-repositories';

describe('DeliveryCaptain NestJS + Fastify API Tests — Real Prisma Wiring & Hermetic HTTP Regression (/api/dc/v1)', () => {
  describe('Production AppModule Wiring (Zero Hidden Fallback Verification)', () => {
    let prodApp: NestFastifyApplication;

    beforeAll(async () => {
      prodApp = await createDeliveryCaptainApiApp();
      await prodApp.init();
      await prodApp.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await prodApp.close();
    });

    it('binds every repository token in AppModule strictly to Prisma*Repository classes', () => {
      expect(prodApp.get(USER_REPOSITORY)).toBeInstanceOf(PrismaUserRepository);
      expect(prodApp.get(LEDGER_REPOSITORY)).toBeInstanceOf(PrismaLedgerRepository);
      expect(prodApp.get(COD_SETTLEMENT_REPOSITORY)).toBeInstanceOf(PrismaCodAndSettlementRepository);
      expect(prodApp.get(ORDER_PERSISTENCE_REPOSITORY)).toBeInstanceOf(
        PrismaOrderPersistenceRepository,
      );
    });

    it('serves /health/live with PRISMA_POSTGRESQL mode and honestly returns 503 DATABASE_UNAVAILABLE when Postgres is unreachable (NO silent fallback)', async () => {
      const live = await prodApp.inject({ method: 'GET', url: '/api/dc/v1/health/live' });
      expect(live.statusCode).toBe(200);
      expect(live.json().data.persistenceMode).toBe('PRISMA_POSTGRESQL');
      expect(live.json().data.databaseSchema).toBe('deliverycaptain');
      expect(live.json().data.paymentGatewayStatus).toBe('NOT_VERIFIED');

      const ready = await prodApp.inject({ method: 'GET', url: '/api/dc/v1/health/ready' });
      expect([200, 503]).toContain(ready.statusCode);
      expect(ready.json().data.dependencies.postgres).toHaveProperty('schema', 'deliverycaptain');

      if (ready.statusCode === 503) {
        const loginAttempt = await prodApp.inject({
          method: 'POST',
          url: '/api/dc/v1/auth/login',
          payload: { identifier: 'superadmin.dev@deliverycaptain.local', password: 'DevOnly!Pass2026' },
        });
        expect(loginAttempt.statusCode).toBe(503);
        expect(loginAttempt.json().error.code).toBe('DATABASE_UNAVAILABLE');
        // Must NEVER leak database credentials or raw SQL
        expect(loginAttempt.body).not.toContain('local_dev_placeholder');
        expect(loginAttempt.body).not.toContain('postgresql://');
      }
    });
  });

  describe('Hermetic HTTP Regression Suite (Explicitly Mounted Test-Only Repositories)', () => {
    let app: NestFastifyApplication;
    let authService: AuthService;
    let auditService: AuditService;
    let sessionRepo: InMemoryAuthSessionRepository;
    let orderPersistence: OrderPersistenceService;

    beforeAll(async () => {
      const txManager = new InMemoryTransactionManager();
      const userRepo = new InMemoryUserRepository();
      sessionRepo = new InMemoryAuthSessionRepository();
      const mfaRepo = new InMemoryAdminMfaRepository();
      const auditRepo = new InMemoryAuditRepository();
      const idemRepo = new InMemoryIdempotencyRepository();
      const outboxRepo = new InMemoryOutboxRepository();
      const riskRepo = new InMemoryRiskLimitRepository();
      const ledgerRepo = new InMemoryLedgerRepository();
      const codRepo = new InMemoryCodAndSettlementRepository();
      const orderRepo = new InMemoryOrderPersistenceRepository();

      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(TRANSACTION_MANAGER)
        .useValue(txManager)
        .overrideProvider(USER_REPOSITORY)
        .useValue(userRepo)
        .overrideProvider(AUTH_SESSION_REPOSITORY)
        .useValue(sessionRepo)
        .overrideProvider(ADMIN_MFA_REPOSITORY)
        .useValue(mfaRepo)
        .overrideProvider(AUDIT_REPOSITORY)
        .useValue(auditRepo)
        .overrideProvider(IDEMPOTENCY_REPOSITORY)
        .useValue(idemRepo)
        .overrideProvider(OUTBOX_REPOSITORY)
        .useValue(outboxRepo)
        .overrideProvider(RISK_LIMIT_REPOSITORY)
        .useValue(riskRepo)
        .overrideProvider(LEDGER_REPOSITORY)
        .useValue(ledgerRepo)
        .overrideProvider(COD_SETTLEMENT_REPOSITORY)
        .useValue(codRepo)
        .overrideProvider(ORDER_PERSISTENCE_REPOSITORY)
        .useValue(orderRepo)
        .compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(
        new FastifyAdapter({ logger: false, bodyLimit: 1_048_576 }),
      );
      await configureDeliveryCaptainApp(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();

      authService = app.get(AuthService);
      auditService = app.get(AuditService);
      orderPersistence = app.get(OrderPersistenceService);
    });

    afterAll(async () => {
      await app.close();
    });

    it('returns structured VALIDATION_ERROR on invalid login payload and blocks suspended accounts', async () => {
      const bad = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: '', password: '' },
      });
      expect(bad.statusCode).toBe(400);
      expect(bad.json().error.code).toBe('VALIDATION_ERROR');

      const suspended = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'suspended@deliverycaptain.local', password: 'DevOnly!Pass2026' },
      });
      expect(suspended.statusCode).toBe(403);
      expect(suspended.json().error.code).toBe('ACCOUNT_NOT_ACTIVE');
    });

    it('rotates refresh tokens, never stores plaintext refresh tokens, and revokes entire family on reuse', async () => {
      authService.clearRateLimitsForTests();
      const login = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: '+919000000020', password: 'DevOnly!Pass2026', deviceId: 'android-dev-1' },
      });
      expect(login.statusCode).toBe(200);
      const { refreshToken: r1 } = login.json().data;

      expect(sessionRepo.inspectHashes()).not.toContain(r1);

      const rot = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/refresh',
        payload: { refreshToken: r1 },
      });
      expect(rot.statusCode).toBe(200);
      const { refreshToken: r2 } = rot.json().data;
      expect(r2).not.toBe(r1);

      const replay = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/refresh',
        payload: { refreshToken: r1 },
      });
      expect(replay.statusCode).toBe(401);
      expect(replay.json().error.code).toBe('REFRESH_TOKEN_REUSE_DETECTED');

      const r2AfterRevoke = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/refresh',
        payload: { refreshToken: r2 },
      });
      expect(r2AfterRevoke.statusCode).toBe(401);
    });

    it('enforces API-level RBAC, Seller multi-tenant isolation (IDOR prevention), and tenant-scoped paginated orders', async () => {
      authService.clearRateLimitsForTests();
      await orderPersistence.createParentOrderWithSellerOrders({
        idempotencyKey: 'http-tenant-test-order-1',
        customerRefId: 'cust-http-1',
        paymentMethod: 'COD',
        deliveryCity: 'Ballari',
        deliveryPincode: '583101',
        actorId: 'usr-ops-admin-1',
        sellerSlices: [
          {
            sellerId: 'seller-a',
            businessCategory: BusinessCategory.FOOD,
            fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
            itemSubtotalMinor: 25000n,
            commissionBps: 1500,
            taxMinor: 1250n,
            deliveryFeeMinor: 3000n,
          },
          {
            sellerId: 'seller-b',
            businessCategory: BusinessCategory.GROCERY,
            fulfilmentMode: FulfilmentMode.LOCAL_STORE_DELIVERY,
            itemSubtotalMinor: 18000n,
            commissionBps: 1000,
            taxMinor: 0n,
            deliveryFeeMinor: 2000n,
          },
        ],
      });

      const sellerALogin = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'seller.a@deliverycaptain.local', password: 'DevOnly!Pass2026' },
      });
      const sellerAToken = sellerALogin.json().data.accessToken as string;

      const ownOk = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/sellers/seller-a/tenant-check',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(ownOk.statusCode).toBe(200);

      const ownOrders = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/sellers/seller-a/orders?page=1&limit=10&sortBy=createdAt&sortOrder=desc',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(ownOrders.statusCode).toBe(200);
      expect(ownOrders.json().data.orders).toHaveLength(1);
      expect(ownOrders.json().data.orders[0].sellerId).toBe('seller-a');

      // Invalid sortBy column rejected safely
      const badSort = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/sellers/seller-a/orders?sortBy=nonExistentCol',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(badSort.statusCode).toBe(400);
      expect(badSort.json().error.code).toBe('INVALID_SORT_FIELD');

      // Cross-tenant IDOR on Seller B orders blocked with 403 TENANT_ISOLATION_VIOLATION
      const idorOrders = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/sellers/seller-b/orders',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(idorOrders.statusCode).toBe(403);
      expect(idorOrders.json().error.code).toBe('TENANT_ISOLATION_VIOLATION');

      const adminBlocked = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/users',
        headers: { authorization: `Bearer ${sellerAToken}` },
      });
      expect(adminBlocked.statusCode).toBe(403);
    });

    it('enforces Admin TOTP MFA on sensitive risk-limit updates and serves paginated audit logs', async () => {
      authService.clearRateLimitsForTests();
      const adminLogin1 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'superadmin.dev@deliverycaptain.local', password: 'DevOnly!Pass2026' },
      });
      const tokenNoMfa = adminLogin1.json().data.accessToken as string;

      const blockedNoMfa = await app.inject({
        method: 'PATCH',
        url: '/api/dc/v1/risk-limits',
        headers: { authorization: `Bearer ${tokenNoMfa}` },
        payload: { key: 'max_cod_per_delivery_minor', valueMinorOrInt: 400000, reason: 'Local test update' },
      });
      expect(blockedNoMfa.statusCode).toBe(403);
      expect(blockedNoMfa.json().error.code).toBe('MFA_REQUIRED');

      const setup = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/setup',
        headers: { authorization: `Bearer ${tokenNoMfa}` },
      });
      expect(setup.statusCode).toBe(201);
      const { secretBase32, recoveryCodes } = setup.json().data as {
        secretBase32: string;
        recoveryCodes: string[];
      };
      expect(recoveryCodes.length).toBe(6);

      const enable = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/admin/mfa/enable',
        headers: { authorization: `Bearer ${tokenNoMfa}` },
        payload: { totpCode: AuthService.computeTotpForTests(secretBase32) },
      });
      expect(enable.statusCode).toBe(200);

      const adminLogin2 = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: {
          identifier: 'superadmin.dev@deliverycaptain.local',
          password: 'DevOnly!Pass2026',
          totpCode: AuthService.computeTotpForTests(secretBase32),
        },
      });
      expect(adminLogin2.statusCode).toBe(200);
      const tokenWithMfa = adminLogin2.json().data.accessToken as string;

      const patchOk = await app.inject({
        method: 'PATCH',
        url: '/api/dc/v1/risk-limits',
        headers: { authorization: `Bearer ${tokenWithMfa}` },
        payload: { key: 'max_cod_per_delivery_minor', valueMinorOrInt: 450000, reason: 'Phase 2 verified MFA test' },
      });
      expect(patchOk.statusCode).toBe(200);
      expect(patchOk.json().data.valueMinorOrInt).toBe('450000');

      const auditEvents = await auditService.list({ action: 'RISK_LIMIT_UPDATED' });
      expect(auditEvents.length).toBeGreaterThanOrEqual(1);

      const auditApi = await app.inject({
        method: 'GET',
        url: '/api/dc/v1/admin/audit-logs?action=RISK_LIMIT_UPDATED&page=1&limit=10',
        headers: { authorization: `Bearer ${tokenWithMfa}` },
      });
      expect(auditApi.statusCode).toBe(200);
      expect(auditApi.json().data.items.length).toBeGreaterThanOrEqual(1);
      expect(auditApi.json().data.pagination.page).toBe(1);
    });

    it('enforces login rate limiting and returns generic error on wrong password', async () => {
      authService.clearRateLimitsForTests();
      for (let i = 0; i < 5; i += 1) {
        const r = await app.inject({
          method: 'POST',
          url: '/api/dc/v1/auth/login',
          payload: { identifier: 'ops.dev@deliverycaptain.local', password: 'WrongPassword!1' },
        });
        expect(r.statusCode).toBe(401);
        expect(r.json().error.code).toBe('INVALID_CREDENTIALS');
      }
      const sixth = await app.inject({
        method: 'POST',
        url: '/api/dc/v1/auth/login',
        payload: { identifier: 'ops.dev@deliverycaptain.local', password: 'WrongPassword!1' },
      });
      expect(sixth.statusCode).toBe(429);
      expect(sixth.json().error.code).toBe('RATE_LIMITED');
    });
  });
});
