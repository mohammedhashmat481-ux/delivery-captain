import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  CodCollectionExceptionType,
  LocalCodStatus,
  SellerSettlementStatus,
  SettlementPaymentMethod,
} from '@dc/shared-types';
import { PrismaService } from './prisma/prisma.service';
import { PrismaPhase6FinanceRepository } from './repositories/prisma/prisma-phase6-finance.repository';

function createMockPrisma() {
  const now = new Date('2026-12-28T12:00:00Z');
  const mockClient = {
    codCollection: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
    },
    cashHandoverBatch: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    sellerPayable: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
    },
    sellerSettlement: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    refundRecord: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    sellerFinancialAdjustment: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    ledgerAccount: {
      findMany: vi.fn(),
    },
    ledgerTransaction: {
      findMany: vi.fn(),
      count: vi.fn(),
    },
  };

  const prismaService = {
    resolveClient: vi.fn(() => mockClient),
  } as unknown as PrismaService;

  return { mockClient, prismaService, now };
}

describe('Phase 6 PrismaPhase6FinanceRepository — Mock-Prisma Unit Verification', () => {
  it('enforces optimistic concurrency lock on CodCollection, CashHandoverBatch, SellerSettlement & RefundRecord', async () => {
    const { mockClient, prismaService } = createMockPrisma();
    const repo = new PrismaPhase6FinanceRepository(prismaService);

    mockClient.codCollection.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.updateCodWithOptimisticLock('cod-1', 1, { status: LocalCodStatus.CASH_COLLECTED_BY_RIDER }),
    ).rejects.toBeInstanceOf(ConflictException);

    mockClient.cashHandoverBatch.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.updateHandoverWithOptimisticLock('hb-1', 1, { status: 'VERIFIED' }),
    ).rejects.toBeInstanceOf(ConflictException);

    mockClient.sellerSettlement.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.updateSettlementWithOptimisticLock('set-1', 1, { status: SellerSettlementStatus.APPROVED }),
    ).rejects.toBeInstanceOf(ConflictException);

    mockClient.refundRecord.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.updateRefundWithOptimisticLock('ref-1', 1, { status: 'APPROVED' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('persists SellerSettlement & SellerFinancialAdjustment with exact BigInt paise and maps all fields cleanly', async () => {
    const { mockClient, prismaService, now } = createMockPrisma();
    const repo = new PrismaPhase6FinanceRepository(prismaService);

    mockClient.sellerSettlement.create.mockResolvedValue({
      id: 'set-1',
      batchCode: 'SET-001',
      sellerId: 'seller-a',
      idempotencyKey: 'idem-set-1',
      paymentMethod: SettlementPaymentMethod.MOCK_BANK_TRANSFER,
      totalNetMinor: 45000n,
      status: SellerSettlementStatus.PENDING_APPROVAL,
      createdByAdminId: 'usr-finance-maker-1',
      approvedByAdminId: null,
      approvedAt: null,
      initiatedAt: null,
      confirmedAt: null,
      confirmedByAdminId: null,
      payoutProviderRef: null,
      supportingDocRef: 'DOC-1',
      ledgerTransactionId: null,
      reversedAt: null,
      reversalReason: null,
      reversalLedgerTransactionId: null,
      failureReason: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      payables: [{ id: 'pay-1' }],
    });

    const created = await repo.createSettlementRecord({
      batchCode: 'SET-001',
      sellerId: 'seller-a',
      idempotencyKey: 'idem-set-1',
      paymentMethod: SettlementPaymentMethod.MOCK_BANK_TRANSFER,
      payableIds: ['pay-1'],
      totalNetMinor: 45000n,
      createdByAdminId: 'usr-finance-maker-1',
      supportingDocRef: 'DOC-1',
    });
    expect(created.totalNetMinor).toBe(45000n);
    expect(created.version).toBe(1);
    expect(created.payableIds).toEqual(['pay-1']);

    mockClient.sellerFinancialAdjustment.create.mockResolvedValue({
      id: 'adj-1',
      sellerId: 'seller-a',
      sellerOrderId: 'so-1',
      adjustmentType: 'DEBIT',
      amountMinor: 2500n,
      reason: 'Packaging fee adjustment',
      idempotencyKey: 'adj-key-1',
      ledgerTransactionId: 'ltx-1',
      approvedByAdminId: 'usr-finance-maker-1',
      createdAt: now,
    });

    const adj = await repo.createSellerAdjustment({
      sellerId: 'seller-a',
      sellerOrderId: 'so-1',
      adjustmentType: 'DEBIT',
      amountMinor: 2500n,
      reason: 'Packaging fee adjustment',
      idempotencyKey: 'adj-key-1',
      ledgerTransactionId: 'ltx-1',
      approvedByAdminId: 'usr-finance-maker-1',
    });
    expect(adj.amountMinor).toBe(2500n);
    expect(adj.adjustmentType).toBe('DEBIT');
  });

  it('computes integer BigInt paise reconciliation aggregates accurately across collections, handovers, payables & refunds', async () => {
    const { mockClient, prismaService } = createMockPrisma();
    const repo = new PrismaPhase6FinanceRepository(prismaService);

    mockClient.codCollection.findMany.mockResolvedValue([
      {
        expectedAmountMinor: 50000n,
        collectedAmountMinor: 50000n,
        verifiedAmountMinor: 50000n,
        shortageAmountMinor: 0n,
        status: LocalCodStatus.SELLER_PAYABLE_ELIGIBLE,
        exceptionType: CodCollectionExceptionType.NONE,
      },
      {
        expectedAmountMinor: 30000n,
        collectedAmountMinor: 30000n,
        verifiedAmountMinor: 0n,
        shortageAmountMinor: 0n,
        status: LocalCodStatus.CASH_COLLECTED_BY_RIDER,
        exceptionType: CodCollectionExceptionType.NONE,
      },
      {
        expectedAmountMinor: 20000n,
        collectedAmountMinor: 15000n,
        verifiedAmountMinor: 0n,
        shortageAmountMinor: 5000n,
        status: LocalCodStatus.CASH_SHORTAGE_DISPUTE,
        exceptionType: CodCollectionExceptionType.PARTIAL_COLLECTION,
      },
    ]);
    mockClient.cashHandoverBatch.findMany.mockResolvedValue([
      { status: 'VERIFIED', declaredTotalMinor: 50000n },
      { status: 'SUBMITTED', declaredTotalMinor: 30000n },
      { status: 'REJECTED', declaredTotalMinor: 10000n },
    ]);
    mockClient.sellerPayable.findMany.mockResolvedValue([
      { status: 'ELIGIBLE', netPayableMinor: 45000n },
      { status: 'ON_HOLD_RESERVE', netPayableMinor: 27000n },
      { status: 'SETTLED', netPayableMinor: 18000n },
    ]);
    mockClient.refundRecord.findMany.mockResolvedValue([{ amountMinor: 5000n }]);

    const agg = await repo.getReconciliationAggregates();
    expect(agg.totalCodOrdersCount).toBe(3);
    expect(agg.totalExpectedCodMinor).toBe(100000n);
    expect(agg.totalRiderCollectedMinor).toBe(95000n);
    expect(agg.totalOpsVerifiedMinor).toBe(50000n);
    expect(agg.totalRiderHeldUnverifiedMinor).toBe(30000n);
    expect(agg.totalShortageDisputedMinor).toBe(5000n);
    expect(agg.unresolvedDisputesCount).toBe(1);
    expect(agg.pendingHandoversCount).toBe(1);
    expect(agg.verifiedHandoversCount).toBe(1);
    expect(agg.rejectedHandoversCount).toBe(1);
    expect(agg.eligiblePayablesMinor).toBe(45000n);
    expect(agg.pendingPayablesMinor).toBe(27000n);
    expect(agg.settledPayablesMinor).toBe(18000n);
    expect(agg.totalRefundsCompletedMinor).toBe(5000n);
  });
});
