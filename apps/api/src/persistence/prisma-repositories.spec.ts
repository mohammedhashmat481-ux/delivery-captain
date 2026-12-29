import { describe, expect, it, vi } from 'vitest';
import {
  AccountStatus,
  BusinessCategory,
  CourierCodStatus,
  FulfilmentMode,
  LedgerAccountType,
  LedgerEntryDirection,
  RoleCode,
} from '@dc/shared-types';
import { AppEnvConfig, loadAppConfig } from '../config/env';
import { parsePaginationQuery } from '../common/pagination';
import { mapPrismaErrorToHttp, sanitizeDatabaseTarget } from './prisma/prisma-error.mapper';
import { PrismaService } from './prisma/prisma.service';
import {
  PrismaAdminMfaRepository,
  PrismaAuthSessionRepository,
  PrismaUserRepository,
} from './repositories/prisma/prisma-auth-user.repositories';
import {
  PrismaAuditRepository,
  PrismaIdempotencyRepository,
  PrismaOutboxRepository,
  PrismaRiskLimitRepository,
} from './repositories/prisma/prisma-governance.repositories';
import { PrismaLedgerRepository } from './repositories/prisma/prisma-ledger.repository';
import { PrismaCodAndSettlementRepository } from './repositories/prisma/prisma-cod-settlement.repository';
import { PrismaOrderPersistenceRepository } from './repositories/prisma/prisma-order.repository';
import { OrderPersistenceService } from '../modules/order-persistence/order-persistence.module';
import { AuditService } from '../modules/audit/audit.module';
import { OutboxService } from '../modules/outbox/outbox.module';
import {
  InMemoryAuditRepository,
  InMemoryOrderPersistenceRepository,
  InMemoryOutboxRepository,
  InMemoryTransactionManager,
} from './testing/in-memory-repositories';

function createMockPrismaService(mockClient: Record<string, unknown>): PrismaService {
  return {
    client: mockClient,
    resolveClient: (tx?: unknown) => tx ?? mockClient,
    runInTransaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(mockClient),
    getTargetSummary: () => ({
      host: '127.0.0.1',
      port: '55432',
      database: 'deliverycaptain_dev',
      schema: 'deliverycaptain',
    }),
  } as unknown as PrismaService;
}

describe('Phase 2 Prisma Persistence Architecture, Error Mapping, Pagination & Mock-Prisma Repositories', () => {
  it('enforces PrismaService isolation guards against Bellary Online and public schema', () => {
    const bellaryCfg = new AppEnvConfig({
      ...loadAppConfig({}),
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/bellaryonline?schema=deliverycaptain',
    });
    expect(() => new PrismaService(bellaryCfg)).toThrow(/FATAL ISOLATION GUARD/);

    const publicSchemaCfg = new AppEnvConfig({
      ...loadAppConfig({}),
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:55432/deliverycaptain_dev?schema=public',
    });
    expect(() => new PrismaService(publicSchemaCfg)).toThrow(/FATAL SCHEMA GUARD/);

    const sanitized = sanitizeDatabaseTarget(
      'postgresql://dc_app_local:super_secret_pw@127.0.0.1:55432/deliverycaptain_dev?schema=deliverycaptain',
    );
    expect(sanitized).toEqual({
      host: '127.0.0.1',
      port: '55432',
      database: 'deliverycaptain_dev',
      schema: 'deliverycaptain',
    });
    expect(JSON.stringify(sanitized)).not.toContain('super_secret_pw');
  });

  it('maps Prisma errors safely without leaking SQL or credentials', () => {
    expect(mapPrismaErrorToHttp({ name: 'PrismaClientInitializationError' })).toEqual({
      statusCode: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database service is currently unavailable. Please try again later.',
    });
    expect(mapPrismaErrorToHttp({ code: 'P1001' })?.statusCode).toBe(503);
    expect(mapPrismaErrorToHttp({ code: 'P2002' })?.code).toBe('UNIQUE_CONSTRAINT_VIOLATION');
    expect(mapPrismaErrorToHttp({ code: 'P2003' })?.code).toBe('FOREIGN_KEY_VIOLATION');
    expect(mapPrismaErrorToHttp({ code: 'P2025' })?.code).toBe('RECORD_NOT_FOUND');
    expect(mapPrismaErrorToHttp({ code: 'P2034' })?.code).toBe('TRANSACTION_CONFLICT');
    expect(mapPrismaErrorToHttp(new Error('generic'))).toBeNull();
  });

  it('validates pagination limits and rejects non-allowlisted sortBy columns', () => {
    const ok = parsePaginationQuery(
      { page: '2', limit: '25', sortBy: 'fullName', sortOrder: 'asc' },
      ['createdAt', 'fullName', 'status'] as const,
      'createdAt',
    );
    expect(ok).toEqual({ page: 2, limit: 25, skip: 25, sortBy: 'fullName', sortOrder: 'asc' });

    expect(() =>
      parsePaginationQuery(
        { sortBy: 'passwordHash; DROP TABLE users;--' },
        ['createdAt', 'fullName'] as const,
        'createdAt',
      ),
    ).toThrow(/Unsupported sortBy field/);

    expect(() =>
      parsePaginationQuery({ limit: '500' }, ['createdAt'] as const, 'createdAt'),
    ).toThrow();
  });

  it('verifies PrismaUserRepository, PrismaAuthSessionRepository, and PrismaAdminMfaRepository queries', async () => {
    const now = new Date();
    const userFindMany = vi.fn().mockResolvedValue([
      {
        id: 'u1',
        email: 'seller.a@deliverycaptain.local',
        phoneE164: '+919000000010',
        fullName: 'Seller A',
        passwordHash: 'scrypt$hash',
        status: AccountStatus.ACTIVE,
        sellerId: 'seller-a',
        createdAt: now,
        userRoles: [{ role: { code: RoleCode.SELLER_OWNER } }],
      },
    ]);
    const userCount = vi.fn().mockResolvedValue(1);
    const sessionUpdate = vi.fn().mockResolvedValue({});
    const sessionCreate = vi.fn().mockImplementation(({ data }) => Promise.resolve({ ...data, rotatedToId: null, revokedAt: null, revokedReason: null }));
    const mfaUpsert = vi.fn().mockImplementation(({ create }) => Promise.resolve({ id: 'm1', ...create, lastVerifiedAt: null }));

    const mockPrisma = createMockPrismaService({
      user: { findMany: userFindMany, count: userCount },
      authSession: { update: sessionUpdate, create: sessionCreate },
      adminMfa: { upsert: mfaUpsert },
    });

    const userRepo = new PrismaUserRepository(mockPrisma);
    const page = await userRepo.listPaginated(
      { sellerId: 'seller-a' },
      { page: 1, limit: 10, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
    );
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.roles).toEqual([RoleCode.SELLER_OWNER]);
    expect(userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { sellerId: 'seller-a' },
        skip: 0,
        take: 10,
      }),
    );

    const sessionRepo = new PrismaAuthSessionRepository(mockPrisma);
    const rotated = await sessionRepo.rotateSession({
      oldSessionId: 'sess-1',
      revokedAt: now,
      nextSession: {
        id: 'sess-2',
        userId: 'u1',
        deviceId: 'dev-1',
        tokenFamilyId: 'fam-1',
        refreshTokenHash: 'sha256-next',
        mfaVerified: true,
        expiresAt: new Date(Date.now() + 3600_000),
        createdIp: '127.0.0.1',
      },
    });
    expect(sessionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'sess-1' },
        data: expect.objectContaining({ rotatedToId: 'sess-2', revokedReason: 'ROTATED' }),
      }),
    );
    expect(rotated.id).toBe('sess-2');

    const mfaRepo = new PrismaAdminMfaRepository(mockPrisma);
    const mfa = await mfaRepo.upsertSetup({
      userId: 'u1',
      totpSecretEnc: 'enc-secret',
      recoveryCodeHashes: ['h1', 'h2'],
    });
    expect(mfa.isEnabled).toBe(false);
    expect(mfaUpsert).toHaveBeenCalledOnce();
  });

  it('verifies PrismaAudit, PrismaIdempotency, PrismaOutbox, and PrismaRiskLimit repositories', async () => {
    const now = new Date();
    const auditCreate = vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'a1', ...data, createdAt: now }));
    const idemUpsert = vi.fn().mockImplementation(({ create }) => Promise.resolve(create));
    const outboxCreate = vi.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'o1', ...data, attempts: 0, lastError: null, publishedAt: null, createdAt: now }));
    const limitUpdate = vi.fn().mockResolvedValue({
      key: 'max_cod_per_delivery_minor',
      valueMinorOrInt: 400000n,
      unit: 'PAISE',
      description: 'LOCAL_DEV_TEST_ONLY',
      environment: 'LOCAL_DEV_TEST_ONLY',
      approvedForProduction: false,
      updatedByAdminId: 'admin-1',
      updatedAt: now,
    });

    const mockPrisma = createMockPrismaService({
      auditLog: { create: auditCreate },
      idempotencyRecord: { upsert: idemUpsert },
      outboxEvent: { create: outboxCreate },
      riskLimitConfig: { update: limitUpdate },
    });

    const auditRepo = new PrismaAuditRepository(mockPrisma);
    const ev = await auditRepo.create({
      actorId: 'admin-1',
      actorRole: 'SUPER_ADMIN',
      action: 'TEST_ACTION',
      resourceType: 'Test',
      resourceId: '1',
    });
    expect(ev.id).toBe('a1');

    const idemRepo = new PrismaIdempotencyRepository(mockPrisma);
    const idem = await idemRepo.upsert({
      key: 'k1',
      actorId: 'u1',
      endpoint: '/test',
      requestHash: 'abc',
      statusCode: 200,
      responseJson: { amount: 100n },
      expiresAt: now,
    });
    expect(idem.responseJson).toEqual({ amount: '100' });

    const outboxRepo = new PrismaOutboxRepository(mockPrisma);
    const ob = await outboxRepo.enqueue({
      aggregateType: 'Order',
      aggregateId: 'ord-1',
      eventType: 'ORDER_CREATED',
      payloadJson: { ok: true },
    });
    expect(ob.status).toBe('PENDING');

    const riskRepo = new PrismaRiskLimitRepository(mockPrisma);
    const updated = await riskRepo.updateValue('max_cod_per_delivery_minor', 400000n, 'admin-1');
    expect(updated.valueMinorOrInt).toBe(400000n);
  });

  it('verifies PrismaLedgerRepository posts balanced entries & updates accounts in deterministic lock order with version bump', async () => {
    const updateCalls: string[] = [];
    const now = new Date();
    const txCreate = vi.fn().mockImplementation(({ data }) =>
      Promise.resolve({
        id: 'ltx-1',
        ...data,
        createdAt: now,
        entries: data.entries.create.map((e: Record<string, unknown>, i: number) => ({
          id: `le-${i}`,
          transactionId: 'ltx-1',
          ...e,
        })),
      }),
    );
    const accountUpdate = vi.fn().mockImplementation(({ where }) => {
      updateCalls.push(where.id);
      return Promise.resolve({});
    });

    const mockPrisma = createMockPrismaService({
      ledgerTransaction: { create: txCreate },
      ledgerAccount: { update: accountUpdate },
    });

    const ledgerRepo = new PrismaLedgerRepository(mockPrisma);
    await ledgerRepo.createTransactionWithEntries({
      idempotencyKey: 'ltx-idem-1',
      txType: 'COD_VERIFIED',
      referenceType: 'CodCollection',
      referenceId: 'cod-1',
      description: 'Test balanced posting',
      reversesTransactionId: null,
      createdByActorId: 'admin-1',
      entries: [
        { accountId: 'acc-z', direction: LedgerEntryDirection.DEBIT, amountMinor: 25000n },
        { accountId: 'acc-a', direction: LedgerEntryDirection.CREDIT, amountMinor: 25000n },
      ],
    });

    // Deterministic sorted accountId order ('acc-a' before 'acc-z') prevents PostgreSQL deadlocks!
    expect(updateCalls).toEqual(['acc-a', 'acc-z']);
    expect(accountUpdate).toHaveBeenCalledWith({
      where: { id: 'acc-a' },
      data: { cachedBalanceMinor: { increment: -25000n }, version: { increment: 1 } },
    });
    expect(accountUpdate).toHaveBeenCalledWith({
      where: { id: 'acc-z' },
      data: { cachedBalanceMinor: { increment: 25000n }, version: { increment: 1 } },
    });
  });

  it('verifies PrismaCodAndSettlementRepository supports multiple courier remittances per shipment and PrismaOrderPersistenceRepository enforces tenant scope', async () => {
    const now = new Date();
    const remitCreate = vi.fn().mockImplementation(({ data }) =>
      Promise.resolve({ id: `rem-${data.providerRemittanceRef}`, ...data, createdAt: now }),
    );
    const sellerOrderFindMany = vi.fn().mockResolvedValue([
      {
        id: 'so-1',
        orderGroupId: 'cog-1',
        sellerId: 'seller-a',
        sellerBranchId: null,
        sellerOrderCode: 'SO-1',
        businessCategory: BusinessCategory.FOOD,
        itemSubtotalMinor: 25000n,
        commissionMinor: 3750n,
        taxMinor: 1250n,
        sellerNetExpectedMinor: 21250n,
        status: 'PENDING_ACCEPTANCE',
        createdAt: now,
      },
    ]);
    const sellerOrderCount = vi.fn().mockResolvedValue(1);

    const mockPrisma = createMockPrismaService({
      courierRemittanceTransaction: { create: remitCreate },
      sellerOrder: { findMany: sellerOrderFindMany, count: sellerOrderCount },
    });

    const codRepo = new PrismaCodAndSettlementRepository(mockPrisma);
    const r1 = await codRepo.createCourierRemittance({
      courierCodAccountId: 'cca-1',
      carrierShipmentId: 'cship-2000',
      providerRemittanceRef: 'REF-1',
      idempotencyKey: 'idem-1',
      bankUtr: 'UTR-1',
      remittedGrossMinor: 120000n,
      deductionsMinor: 5000n,
      bankCreditMinor: 115000n,
      reconciledByAdminId: 'fin-1',
    });
    const r2 = await codRepo.createCourierRemittance({
      courierCodAccountId: 'cca-1',
      carrierShipmentId: 'cship-2000',
      providerRemittanceRef: 'REF-2',
      idempotencyKey: 'idem-2',
      bankUtr: 'UTR-2',
      remittedGrossMinor: 80000n,
      deductionsMinor: 0n,
      bankCreditMinor: 80000n,
      reconciledByAdminId: 'fin-1',
    });
    expect(r1.carrierShipmentId).toBe('cship-2000');
    expect(r2.carrierShipmentId).toBe('cship-2000');
    expect(remitCreate).toHaveBeenCalledTimes(2);

    const orderRepo = new PrismaOrderPersistenceRepository(mockPrisma);
    const tenantPage = await orderRepo.listSellerOrdersPaginated(
      'seller-a',
      { status: 'PENDING_ACCEPTANCE' },
      { page: 1, limit: 20, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
    );
    expect(tenantPage.items).toHaveLength(1);
    expect(sellerOrderFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { sellerId: 'seller-a', status: 'PENDING_ACCEPTANCE' },
      }),
    );
  });

  it('verifies OrderPersistenceService recomputes BIGINT paise totals server-side, writes parent+children+outbox+audit in 1 tx, and replays idempotently', async () => {
    const orderRepo = new InMemoryOrderPersistenceRepository();
    const txManager = new InMemoryTransactionManager();
    const outboxRepo = new InMemoryOutboxRepository();
    const auditRepo = new InMemoryAuditRepository();
    const outbox = new OutboxService(outboxRepo);
    const audit = new AuditService(auditRepo);
    const svc = new OrderPersistenceService(orderRepo, txManager, outbox, audit);

    const first = await svc.createParentOrderWithSellerOrders({
      idempotencyKey: 'order-idem-100',
      customerRefId: 'cust-1',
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
          commissionBps: 1500, // 15% = 3750 paise
          taxMinor: 1250n,
          deliveryFeeMinor: 3000n,
        },
        {
          sellerId: 'seller-b',
          businessCategory: BusinessCategory.GROCERY,
          fulfilmentMode: FulfilmentMode.LOCAL_STORE_DELIVERY,
          itemSubtotalMinor: 18000n,
          commissionBps: 1000, // 10% = 1800 paise
          taxMinor: 0n,
          deliveryFeeMinor: 2000n,
        },
      ],
    });

    expect(first.duplicatePrevented).toBe(false);
    expect(txManager.transactionCount).toBe(1);
    expect(first.orderGroup.itemsSubtotalMinor).toBe(43000n);
    expect(first.orderGroup.deliveryFeeTotalMinor).toBe(5000n);
    expect(first.orderGroup.taxTotalMinor).toBe(1250n);
    expect(first.orderGroup.grandTotalMinor).toBe(49250n);
    expect(first.orderGroup.sellerOrders).toHaveLength(2);
    expect(first.orderGroup.fulfilmentGroups).toHaveLength(2);
    expect(first.orderGroup.sellerOrders[0]?.commissionMinor).toBe(3750n);
    expect(first.orderGroup.sellerOrders[0]?.sellerNetExpectedMinor).toBe(21250n);
    expect(await outbox.listPending()).toHaveLength(1);
    expect(await audit.list({ action: 'ORDER_GROUP_CREATED' })).toHaveLength(1);

    // Idempotent duplicate replay creates zero duplicate rows
    const replay = await svc.createParentOrderWithSellerOrders({
      idempotencyKey: 'order-idem-100',
      customerRefId: 'cust-1',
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
      ],
    });
    expect(replay.duplicatePrevented).toBe(true);
    expect(replay.orderGroup.id).toBe(first.orderGroup.id);

    // Tenant isolation check on seller order listing
    const sellerAOrders = await svc.listSellerOrdersForTenant('seller-a');
    expect(sellerAOrders.orders).toHaveLength(1);
    expect(sellerAOrders.orders[0]?.sellerId).toBe('seller-a');
    const sellerBOrders = await svc.listSellerOrdersForTenant('seller-b');
    expect(sellerBOrders.orders).toHaveLength(1);
    expect(sellerBOrders.orders[0]?.sellerId).toBe('seller-b');
  });

  it('verifies LedgerAccountType and CourierCodStatus contracts remain intact', () => {
    expect(LedgerAccountType.COMPANY_CASH_OR_BANK).toBe('COMPANY_CASH_OR_BANK');
    expect(CourierCodStatus.COURIER_PARTIALLY_REMITTED).toBe('COURIER_PARTIALLY_REMITTED');
  });
});
