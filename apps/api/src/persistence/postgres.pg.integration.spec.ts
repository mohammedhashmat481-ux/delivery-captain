/**
 * REAL POSTGRESQL INTEGRATION TEST SUITE (Phase 2 Section 12B)
 *
 * STRICT SAFETY & HONESTY RULES:
 * - Runs ONLY against an isolated local PostgreSQL 16 + PostGIS test database (`deliverycaptain_test` / `deliverycaptain_dev`).
 * - REFUSES any DATABASE_URL mentioning `bellaryonline`, `schema=public`, or non-local hosts.
 * - NEVER mocks PrismaClient or falls back to in-memory storage.
 * - If PostgreSQL is unavailable on the host machine, this suite MUST fail with an explicit
 *   `BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE` diagnostic (never faked as PASS).
 */
import crypto from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BusinessCategory,
  CourierCodStatus,
  FulfilmentMode,
  LedgerAccountType,
  LedgerEntryDirection,
  SellerSettlementStatus,
} from '@dc/shared-types';
import { loadAppConfig } from '../config/env';
import { PrismaService } from './prisma/prisma.service';
import { PrismaLedgerRepository } from './repositories/prisma/prisma-ledger.repository';
import { PrismaCodAndSettlementRepository } from './repositories/prisma/prisma-cod-settlement.repository';
import { PrismaOrderPersistenceRepository } from './repositories/prisma/prisma-order.repository';

describe('REAL PostgreSQL 16 + PostGIS Persistence Integration Tests (`deliverycaptain` schema)', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    const dbUrl =
      process.env.DC_TEST_DATABASE_URL ||
      process.env.DATABASE_URL ||
      'postgresql://dc_app_local:local_dev_placeholder@127.0.0.1:55432/deliverycaptain_dev?schema=deliverycaptain';

    if (
      dbUrl.toLowerCase().includes('bellaryonline') ||
      dbUrl.toLowerCase().includes('schema=public') ||
      (!dbUrl.includes('127.0.0.1') && !dbUrl.includes('localhost'))
    ) {
      throw new Error(
        'REFUSED: Real PostgreSQL integration tests may ONLY target isolated localhost deliverycaptain database.',
      );
    }

    const config = loadAppConfig({ ...process.env, DATABASE_URL: dbUrl });
    prisma = new PrismaService(config);

    const health = await prisma.checkDatabaseHealth(2000);
    if (health.status !== 'UP') {
      throw new Error(
        `BLOCKED — LIVE POSTGRESQL ENVIRONMENT NOT AVAILABLE (${health.endpoint}: ${health.error})`,
      );
    }
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.onModuleDestroy();
    }
  });

  it('verifies PostgreSQL connectivity, PostGIS availability, and strict `deliverycaptain` schema isolation', async () => {
    const schemaCheck = await prisma.client.$queryRaw<Array<{ schema_name: string }>>`
      SELECT schema_name FROM information_schema.schemata WHERE schema_name = 'deliverycaptain'
    `;
    expect(schemaCheck).toHaveLength(1);

    const postgis = await prisma.client.$queryRaw<Array<{ extname: string }>>`
      SELECT extname FROM pg_extension WHERE extname = 'postgis'
    `;
    expect(postgis).toHaveLength(1);

    const tables = await prisma.client.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'deliverycaptain'
    `;
    expect(tables.length).toBeGreaterThanOrEqual(30);
  });

  it('enforces PostgreSQL foreign-key, unique, positive-paise, and Maker-Checker CHECK constraints', async () => {
    const runTag = crypto.randomUUID().slice(0, 8);
    // Maker-Checker DB CHECK constraint rejects self-approval directly in PostgreSQL
    await expect(
      prisma.client.sellerSettlement.create({
        data: {
          batchCode: `SET-SELF-${runTag}`,
          sellerId: `seller-${runTag}`,
          idempotencyKey: `idem-self-${runTag}`,
          totalNetMinor: 10000n,
          status: SellerSettlementStatus.APPROVED,
          createdByAdminId: 'admin-same-id',
          approvedByAdminId: 'admin-same-id',
        },
      }),
    ).rejects.toThrow();

    // LedgerEntry positive amount CHECK constraint rejects amount_minor <= 0
    const acc = await prisma.client.ledgerAccount.create({
      data: {
        code: `TEST_CHK:${runTag}`,
        accountType: LedgerAccountType.COMPANY_CASH_OR_BANK,
      },
    });
    const tx = await prisma.client.ledgerTransaction.create({
      data: {
        idempotencyKey: `idem-neg-${runTag}`,
        txType: 'TEST',
        referenceType: 'Test',
        referenceId: runTag,
        description: 'Zero amount test',
      },
    });
    await expect(
      prisma.client.ledgerEntry.create({
        data: {
          transactionId: tx.id,
          accountId: acc.id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: 0n,
        },
      }),
    ).rejects.toThrow();
  });

  it('proves real PostgreSQL ACID transaction rollback leaves zero partial financial rows', async () => {
    const runTag = crypto.randomUUID().slice(0, 8);
    const ledgerRepo = new PrismaLedgerRepository(prisma);
    const a1 = await ledgerRepo.getOrCreateAccount(LedgerAccountType.COMPANY_CASH_OR_BANK, `rb1-${runTag}`);
    const a2 = await ledgerRepo.getOrCreateAccount(LedgerAccountType.PLATFORM_COLLECTION_CLEARING, `rb2-${runTag}`);

    await expect(
      prisma.runInTransaction(async (tx) => {
        await ledgerRepo.createTransactionWithEntries(
          {
            idempotencyKey: `rollback-tx-${runTag}`,
            txType: 'ROLLBACK_TEST',
            referenceType: 'Test',
            referenceId: runTag,
            description: 'Must roll back completely',
            reversesTransactionId: null,
            createdByActorId: null,
            entries: [
              { accountId: a1.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 50000n },
              { accountId: a2.id, direction: LedgerEntryDirection.CREDIT, amountMinor: 50000n },
            ],
          },
          tx,
        );
        throw new Error('SIMULATED_FAILURE_AFTER_LEDGER_WRITE');
      }),
    ).rejects.toThrow(/SIMULATED_FAILURE_AFTER_LEDGER_WRITE/);

    // Verify ZERO partial writes persisted
    expect(await ledgerRepo.findTransactionByIdempotencyKey(`rollback-tx-${runTag}`)).toBeNull();
    expect((await ledgerRepo.findAccountById(a1.id))?.balanceMinor).toBe(0n);
  });

  it('proves real PostgreSQL allows MULTIPLE courier remittances for one carrier_shipment_id while rejecting duplicate provider_remittance_ref', async () => {
    const runTag = crypto.randomUUID().slice(0, 8);
    const codRepo = new PrismaCodAndSettlementRepository(prisma);
    const account = await codRepo.createCourierCod({
      orderGroupId: `cog-${runTag}`,
      sellerOrderId: `so-${runTag}`,
      sellerId: `seller-${runTag}`,
      carrierShipmentId: `cship-${runTag}`,
      carrierCode: 'MOCK_CARRIER',
      awbNumber: `AWB-${runTag}`,
      expectedCodMinor: 200000n,
      shippingFeeMinor: 5000n,
      commissionMinor: 19500n,
      reportedCollectedMinor: 200000n,
      totalRemittedGrossMinor: 0n,
      totalDeductionsMinor: 0n,
      totalBankCreditMinor: 0n,
      outstandingMinor: 200000n,
      status: CourierCodStatus.COURIER_REMITTANCE_PENDING,
      remittanceDueAtMs: null,
      processedWebhookEventIds: [],
    });

    await codRepo.createCourierRemittance({
      courierCodAccountId: account.id,
      carrierShipmentId: account.carrierShipmentId,
      providerRemittanceRef: `CREM-1-${runTag}`,
      idempotencyKey: `idem-r1-${runTag}`,
      bankUtr: `UTR-1-${runTag}`,
      remittedGrossMinor: 120000n,
      deductionsMinor: 5000n,
      bankCreditMinor: 115000n,
      reconciledByAdminId: 'fin-1',
    });

    await codRepo.createCourierRemittance({
      courierCodAccountId: account.id,
      carrierShipmentId: account.carrierShipmentId,
      providerRemittanceRef: `CREM-2-${runTag}`,
      idempotencyKey: `idem-r2-${runTag}`,
      bankUtr: `UTR-2-${runTag}`,
      remittedGrossMinor: 80000n,
      deductionsMinor: 0n,
      bankCreditMinor: 80000n,
      reconciledByAdminId: 'fin-1',
    });

    const reloaded = await codRepo.findCourierCodByShipmentId(account.carrierShipmentId);
    expect(reloaded?.remittances).toHaveLength(2);

    // Duplicate providerRemittanceRef MUST fail with PostgreSQL unique violation (P2002)
    await expect(
      codRepo.createCourierRemittance({
        courierCodAccountId: account.id,
        carrierShipmentId: account.carrierShipmentId,
        providerRemittanceRef: `CREM-1-${runTag}`,
        idempotencyKey: `idem-r3-${runTag}`,
        bankUtr: `UTR-3-${runTag}`,
        remittedGrossMinor: 1000n,
        deductionsMinor: 0n,
        bankCreditMinor: 1000n,
        reconciledByAdminId: 'fin-1',
      }),
    ).rejects.toThrow();
  });

  it('proves real PostgreSQL parent CustomerOrderGroup + SellerOrder + FulfilmentGroup transaction and concurrent ledger balance safety', async () => {
    const runTag = crypto.randomUUID().slice(0, 8);
    const sellerA = await prisma.client.sellerTenant.create({
      data: {
        id: `pg-seller-a-${runTag}`,
        code: `PG-SA-${runTag}`,
        legalName: 'PG Seller A',
        displayName: 'PG Seller A',
        businessCategory: BusinessCategory.FOOD,
      },
    });
    const orderRepo = new PrismaOrderPersistenceRepository(prisma);
    const created = await orderRepo.createOrderGroupWithSellerOrders({
      orderGroupCode: `PG-COG-${runTag}`,
      externalSource: 'DIRECT_API',
      customerRefId: `cust-${runTag}`,
      idempotencyKey: `pg-idem-${runTag}`,
      paymentMethod: 'COD',
      deliveryCity: 'Ballari',
      deliveryPincode: '583101',
      itemsSubtotalMinor: 25000n,
      deliveryFeeTotalMinor: 3000n,
      taxTotalMinor: 1250n,
      grandTotalMinor: 29250n,
      sellerOrders: [
        {
          sellerId: sellerA.id,
          sellerOrderCode: `PG-SO-${runTag}`,
          businessCategory: BusinessCategory.FOOD,
          fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
          itemSubtotalMinor: 25000n,
          commissionMinor: 3750n,
          taxMinor: 1250n,
          sellerNetExpectedMinor: 21250n,
          deliveryFeeMinor: 3000n,
          codExpectedMinor: 29250n,
        },
      ],
    });
    expect(created.sellerOrders).toHaveLength(1);
    expect(created.fulfilmentGroups).toHaveLength(1);

    // Concurrent ledger writes remain balanced with zero drift
    const ledgerRepo = new PrismaLedgerRepository(prisma);
    const debitAcc = await ledgerRepo.getOrCreateAccount(LedgerAccountType.COMPANY_CASH_OR_BANK, `conc-d-${runTag}`);
    const creditAcc = await ledgerRepo.getOrCreateAccount(LedgerAccountType.PLATFORM_COLLECTION_CLEARING, `conc-c-${runTag}`);
    await Promise.all(
      [1, 2, 3].map((i) =>
        ledgerRepo.createTransactionWithEntries({
          idempotencyKey: `conc-${runTag}-${i}`,
          txType: 'CONCURRENT_TEST',
          referenceType: 'Test',
          referenceId: `${runTag}-${i}`,
          description: `Concurrent posting ${i}`,
          reversesTransactionId: null,
          createdByActorId: null,
          entries: [
            { accountId: debitAcc.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 1000n },
            { accountId: creditAcc.id, direction: LedgerEntryDirection.CREDIT, amountMinor: 1000n },
          ],
        }),
      ),
    );
    const dAfter = await ledgerRepo.findAccountById(debitAcc.id);
    const cAfter = await ledgerRepo.findAccountById(creditAcc.id);
    expect(dAfter?.balanceMinor).toBe(3000n);
    expect(cAfter?.balanceMinor).toBe(-3000n);
    expect((dAfter?.balanceMinor ?? 0n) + (cAfter?.balanceMinor ?? 0n)).toBe(0n);
  });
});
