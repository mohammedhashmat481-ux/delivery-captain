import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CodCollectionExceptionType,
  LedgerAccountType,
  LedgerEntryDirection,
  LocalCodStatus,
  SellerSettlementStatus,
  SettlementPaymentMethod,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import {
  PersistedLedgerAccount,
  PersistedLedgerTransaction,
  PersistenceTx,
  SellerAllocationData,
} from '../interfaces';
import {
  IPhase6FinanceRepository,
  PersistedPhase6CodCollection,
  PersistedPhase6HandoverBatch,
  PersistedPhase6Payable,
  PersistedPhase6Refund,
  PersistedPhase6Settlement,
  PersistedSellerAdjustment,
  ReconciliationAggregates,
  RefundLifecycleStatus,
} from '../phase6.interfaces';

function deserializeAllocations(raw: Prisma.JsonValue): SellerAllocationData[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Array<Record<string, unknown>>).map((a) => ({
    sellerOrderId: String(a.sellerOrderId ?? ''),
    sellerId: String(a.sellerId ?? ''),
    itemSubtotalMinor: BigInt(String(a.itemSubtotalMinor ?? '0')),
    commissionMinor: BigInt(String(a.commissionMinor ?? '0')),
  }));
}

function mapCod(
  row: Prisma.CodCollectionGetPayload<Record<string, never>>,
): PersistedPhase6CodCollection {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    fulfilmentGroupId: row.fulfilmentGroupId,
    deliveryJobId: row.deliveryJobId,
    riderId: row.riderId,
    idempotencyKey: row.idempotencyKey,
    collectionReference: row.collectionReference,
    expectedAmountMinor: row.expectedAmountMinor,
    deliveryFeeMinor: row.deliveryFeeMinor,
    collectedAmountMinor: row.collectedAmountMinor,
    verifiedAmountMinor: row.verifiedAmountMinor,
    shortageAmountMinor: row.shortageAmountMinor,
    exceptionType: row.exceptionType as CodCollectionExceptionType,
    exceptionNote: row.exceptionNote,
    disputeEscalated: row.disputeEscalated,
    disputeEscalationNote: row.disputeEscalationNote,
    allocations: deserializeAllocations(row.allocationsJson),
    cancelled: row.cancelled,
    status: row.status as LocalCodStatus,
    handoverBatchId: row.handoverBatchId,
    collectedAt: row.collectedAt ? row.collectedAt.toISOString() : null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapHandover(
  row: Prisma.CashHandoverBatchGetPayload<{ include: { collections: { select: { id: true } } } }>,
): PersistedPhase6HandoverBatch {
  return {
    id: row.id,
    batchCode: row.batchCode,
    idempotencyKey: row.idempotencyKey,
    riderId: row.riderId,
    collectionIds: row.collections.map((c) => c.id),
    declaredTotalMinor: row.declaredTotalMinor,
    verifiedTotalMinor: row.verifiedTotalMinor,
    shortageTotalMinor: row.shortageTotalMinor,
    status: row.status,
    depositReference: row.depositReference,
    evidenceObjectKey: row.evidenceObjectKey,
    rejectionReason: row.rejectionReason,
    escalationStatus: row.escalationStatus,
    escalationNote: row.escalationNote,
    verifiedByAdminId: row.verifiedByAdminId,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapPayable(
  row: Prisma.SellerPayableGetPayload<Record<string, never>>,
): PersistedPhase6Payable {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    grossMinor: row.grossAmountMinor,
    commissionMinor: row.commissionMinor,
    deductionsMinor: row.deductionsMinor,
    refundsDeductedMinor: row.refundsDeductedMinor,
    netPayableMinor: row.netPayableMinor,
    status: row.status,
    reserveCleared: row.reserveCleared,
    settlementId: row.settlementId,
    eligibleAt: row.eligibleAt ? row.eligibleAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapSettlement(
  row: Prisma.SellerSettlementGetPayload<{ include: { payables: { select: { id: true } } } }>,
): PersistedPhase6Settlement {
  return {
    id: row.id,
    batchCode: row.batchCode,
    sellerId: row.sellerId,
    idempotencyKey: row.idempotencyKey,
    paymentMethod: row.paymentMethod as SettlementPaymentMethod,
    payableIds: row.payables.map((p) => p.id),
    totalNetMinor: row.totalNetMinor,
    status: row.status as SellerSettlementStatus,
    createdByAdminId: row.createdByAdminId,
    approvedByAdminId: row.approvedByAdminId,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    initiatedAt: row.initiatedAt ? row.initiatedAt.toISOString() : null,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    confirmedByAdminId: row.confirmedByAdminId,
    payoutProviderRef: row.payoutProviderRef,
    supportingDocRef: row.supportingDocRef,
    ledgerTransactionId: row.ledgerTransactionId,
    reversedAt: row.reversedAt ? row.reversedAt.toISOString() : null,
    reversalReason: row.reversalReason,
    reversalLedgerTransactionId: row.reversalLedgerTransactionId,
    failureReason: row.failureReason,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapRefund(
  row: Prisma.RefundRecordGetPayload<Record<string, never>>,
): PersistedPhase6Refund {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    paymentRecordId: row.paymentRecordId,
    idempotencyKey: row.idempotencyKey,
    amountMinor: row.amountMinor,
    reason: row.reason,
    status: row.status as RefundLifecycleStatus,
    isCodRefundException: row.isCodRefundException,
    providerRefundRef: row.providerRefundRef,
    rejectionReason: row.rejectionReason,
    requestedByActorId: row.requestedByActorId,
    approvedByAdminId: row.approvedByAdminId,
    completedByAdminId: row.completedByAdminId,
    ledgerTransactionId: row.ledgerTransactionId,
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapAdjustment(
  row: Prisma.SellerFinancialAdjustmentGetPayload<Record<string, never>>,
): PersistedSellerAdjustment {
  return {
    id: row.id,
    sellerId: row.sellerId,
    sellerOrderId: row.sellerOrderId,
    adjustmentType: row.adjustmentType as 'CREDIT' | 'DEBIT',
    amountMinor: row.amountMinor,
    reason: row.reason,
    idempotencyKey: row.idempotencyKey,
    ledgerTransactionId: row.ledgerTransactionId,
    approvedByAdminId: row.approvedByAdminId,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class PrismaPhase6FinanceRepository implements IPhase6FinanceRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /* ============================================================================
   * COD Collections
   * ============================================================================ */

  async findCodByDeliveryJobId(
    deliveryJobId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6CodCollection | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.codCollection.findUnique({ where: { deliveryJobId } });
    return row ? mapCod(row) : null;
  }

  async findCodById(id: string, tx?: PersistenceTx): Promise<PersistedPhase6CodCollection | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.codCollection.findUnique({ where: { id } });
    return row ? mapCod(row) : null;
  }

  async findCodByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6CodCollection | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.codCollection.findUnique({ where: { idempotencyKey: key } });
    return row ? mapCod(row) : null;
  }

  async listCodCollections(
    filter: {
      riderId?: string;
      deliveryJobIds?: string[];
      status?: LocalCodStatus;
      exceptionOnly?: boolean;
      orderGroupId?: string;
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'expectedAmountMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6CodCollection>> {
    const db = this.prisma.resolveClient(tx);
    const andClauses: Prisma.CodCollectionWhereInput[] = [];

    if (filter.riderId && filter.deliveryJobIds && filter.deliveryJobIds.length > 0) {
      andClauses.push({
        OR: [{ riderId: filter.riderId }, { deliveryJobId: { in: filter.deliveryJobIds } }],
      });
    } else if (filter.riderId) {
      andClauses.push({ riderId: filter.riderId });
    } else if (filter.deliveryJobIds) {
      andClauses.push({ deliveryJobId: { in: filter.deliveryJobIds } });
    }

    if (filter.status) andClauses.push({ status: filter.status });
    if (filter.orderGroupId) andClauses.push({ orderGroupId: filter.orderGroupId });
    if (filter.exceptionOnly) {
      andClauses.push({
        OR: [
          { exceptionType: { not: 'NONE' } },
          {
            status: {
              in: ['CASH_SHORTAGE_DISPUTE', 'CASH_NOT_HANDED_OVER', 'CASH_HANDOVER_REJECTED'],
            },
          },
          { disputeEscalated: true },
        ],
      });
    }
    if (filter.search) {
      andClauses.push({
        OR: [
          { deliveryJobId: { contains: filter.search, mode: 'insensitive' } },
          { orderGroupId: { contains: filter.search, mode: 'insensitive' } },
          { collectionReference: { contains: filter.search, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.CodCollectionWhereInput = andClauses.length > 0 ? { AND: andClauses } : {};
    const [rows, total] = await Promise.all([
      db.codCollection.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.codCollection.count({ where }),
    ]);

    return buildPaginatedResult(rows.map(mapCod), total, pagination);
  }

  async updateCodWithOptimisticLock(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      riderId: string | null;
      idempotencyKey: string | null;
      collectionReference: string | null;
      collectedAmountMinor: bigint;
      verifiedAmountMinor: bigint;
      shortageAmountMinor: bigint;
      exceptionType: CodCollectionExceptionType;
      exceptionNote: string | null;
      disputeEscalated: boolean;
      disputeEscalationNote: string | null;
      status: LocalCodStatus;
      handoverBatchId: string | null;
      collectedAt: Date | null;
      verifiedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6CodCollection> {
    const db = this.prisma.resolveClient(tx);
    const updated = await db.codCollection.updateMany({
      where: { id, version: expectedVersion },
      data: {
        ...patch,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: 'CONCURRENT_COD_MODIFICATION',
        message: 'COD collection was modified concurrently. Refresh and retry.',
      });
    }
    const row = await db.codCollection.findUniqueOrThrow({ where: { id } });
    return mapCod(row);
  }

  /* ============================================================================
   * Cash Handover Batches
   * ============================================================================ */

  async findHandoverById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6HandoverBatch | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.cashHandoverBatch.findUnique({
      where: { id },
      include: { collections: { select: { id: true } } },
    });
    return row ? mapHandover(row) : null;
  }

  async findHandoverByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6HandoverBatch | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.cashHandoverBatch.findUnique({
      where: { idempotencyKey: key },
      include: { collections: { select: { id: true } } },
    });
    return row ? mapHandover(row) : null;
  }

  async createHandoverBatch(
    input: {
      batchCode: string;
      idempotencyKey: string;
      riderId: string;
      collectionIds: string[];
      declaredTotalMinor: bigint;
      depositReference: string | null;
      evidenceObjectKey: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6HandoverBatch> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.cashHandoverBatch.create({
      data: {
        batchCode: input.batchCode,
        idempotencyKey: input.idempotencyKey,
        riderId: input.riderId,
        declaredTotalMinor: input.declaredTotalMinor,
        shortageTotalMinor: 0n,
        status: 'SUBMITTED',
        depositReference: input.depositReference,
        evidenceObjectKey: input.evidenceObjectKey,
      },
      include: { collections: { select: { id: true } } },
    });
    return {
      ...mapHandover(row),
      collectionIds: [...input.collectionIds],
    };
  }

  async updateHandoverWithOptimisticLock(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      verifiedTotalMinor: bigint | null;
      shortageTotalMinor: bigint;
      status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
      rejectionReason: string | null;
      escalationStatus: string | null;
      escalationNote: string | null;
      verifiedByAdminId: string | null;
      verifiedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6HandoverBatch> {
    const db = this.prisma.resolveClient(tx);
    const updated = await db.cashHandoverBatch.updateMany({
      where: { id, version: expectedVersion },
      data: {
        ...patch,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: 'CONCURRENT_HANDOVER_MODIFICATION',
        message: 'Cash handover batch was modified concurrently. Refresh and retry.',
      });
    }
    const row = await db.cashHandoverBatch.findUniqueOrThrow({
      where: { id },
      include: { collections: { select: { id: true } } },
    });
    return mapHandover(row);
  }

  async listHandoverBatches(
    filter: {
      riderId?: string;
      status?: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'declaredTotalMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6HandoverBatch>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.CashHandoverBatchWhereInput = {
      ...(filter.riderId ? { riderId: filter.riderId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.search
        ? {
            OR: [
              { batchCode: { contains: filter.search, mode: 'insensitive' } },
              { riderId: { contains: filter.search, mode: 'insensitive' } },
              { depositReference: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      db.cashHandoverBatch.findMany({
        where,
        include: { collections: { select: { id: true } } },
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.cashHandoverBatch.count({ where }),
    ]);

    return buildPaginatedResult(rows.map(mapHandover), total, pagination);
  }

  /* ============================================================================
   * Ledger Queries
   * ============================================================================ */

  async listLedgerAccounts(
    filter: { accountType?: LedgerAccountType; ownerId?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerAccount[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.ledgerAccount.findMany({
      where: {
        ...(filter.accountType ? { accountType: filter.accountType } : {}),
        ...(filter.ownerId ? { ownerId: filter.ownerId } : {}),
      },
      orderBy: { code: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      accountType: r.accountType as LedgerAccountType,
      ownerId: r.ownerId,
      currencyCode: 'INR',
      balanceMinor: r.cachedBalanceMinor,
      version: r.version,
    }));
  }

  async listLedgerTransactions(
    filter: { txType?: string; referenceType?: string; referenceId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'txType'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedLedgerTransaction>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.LedgerTransactionWhereInput = {
      ...(filter.txType ? { txType: filter.txType } : {}),
      ...(filter.referenceType ? { referenceType: filter.referenceType } : {}),
      ...(filter.referenceId ? { referenceId: filter.referenceId } : {}),
      ...(filter.search
        ? {
            OR: [
              { idempotencyKey: { contains: filter.search, mode: 'insensitive' } },
              { referenceId: { contains: filter.search, mode: 'insensitive' } },
              { description: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      db.ledgerTransaction.findMany({
        where,
        include: { entries: true },
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.ledgerTransaction.count({ where }),
    ]);

    const items: PersistedLedgerTransaction[] = rows.map((row) => ({
      id: row.id,
      idempotencyKey: row.idempotencyKey,
      txType: row.txType,
      referenceType: row.referenceType,
      referenceId: row.referenceId,
      description: row.description,
      reversesTransactionId: row.reversesTransactionId,
      createdByActorId: row.createdByActorId,
      createdAt: row.createdAt.toISOString(),
      entries: row.entries.map((e) => ({
        id: e.id,
        transactionId: e.transactionId,
        accountId: e.accountId,
        direction: e.direction as LedgerEntryDirection,
        amountMinor: e.amountMinor,
      })),
    }));

    return buildPaginatedResult(items, total, pagination);
  }

  /* ============================================================================
   * Seller Payables & Financial Adjustments
   * ============================================================================ */

  async findPayableBySellerOrderId(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Payable | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerPayable.findUnique({ where: { sellerOrderId } });
    return row ? mapPayable(row) : null;
  }

  async listSellerPayables(
    filter: {
      sellerId?: string;
      status?: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED';
      orderGroupId?: string;
    },
    pagination: PaginationParams<'createdAt' | 'netPayableMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6Payable>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.SellerPayableWhereInput = {
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.orderGroupId ? { orderGroupId: filter.orderGroupId } : {}),
    };
    const [rows, total] = await Promise.all([
      db.sellerPayable.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.sellerPayable.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapPayable), total, pagination);
  }

  async updatePayableAmounts(
    id: string,
    patch: Partial<{
      deductionsMinor: bigint;
      refundsDeductedMinor: bigint;
      netPayableMinor: bigint;
      status: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED';
      reserveCleared: boolean;
      settlementId: string | null;
      eligibleAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Payable> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerPayable.update({
      where: { id },
      data: patch,
    });
    return mapPayable(row);
  }

  async findAdjustmentByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerAdjustment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerFinancialAdjustment.findUnique({ where: { idempotencyKey: key } });
    return row ? mapAdjustment(row) : null;
  }

  async createSellerAdjustment(
    input: Omit<PersistedSellerAdjustment, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerAdjustment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerFinancialAdjustment.create({
      data: {
        sellerId: input.sellerId,
        sellerOrderId: input.sellerOrderId,
        adjustmentType: input.adjustmentType,
        amountMinor: input.amountMinor,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        ledgerTransactionId: input.ledgerTransactionId,
        approvedByAdminId: input.approvedByAdminId,
      },
    });
    return mapAdjustment(row);
  }

  async listSellerAdjustments(
    filter: { sellerId?: string; sellerOrderId?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerAdjustment[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.sellerFinancialAdjustment.findMany({
      where: {
        ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
        ...(filter.sellerOrderId ? { sellerOrderId: filter.sellerOrderId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapAdjustment);
  }

  /* ============================================================================
   * Seller Settlements
   * ============================================================================ */

  async findSettlementById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Settlement | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerSettlement.findUnique({
      where: { id },
      include: { payables: { select: { id: true } } },
    });
    return row ? mapSettlement(row) : null;
  }

  async findSettlementByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Settlement | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerSettlement.findUnique({
      where: { idempotencyKey: key },
      include: { payables: { select: { id: true } } },
    });
    return row ? mapSettlement(row) : null;
  }

  async createSettlementRecord(
    input: {
      batchCode: string;
      sellerId: string;
      idempotencyKey: string;
      paymentMethod: SettlementPaymentMethod;
      payableIds: string[];
      totalNetMinor: bigint;
      createdByAdminId: string;
      supportingDocRef: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Settlement> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerSettlement.create({
      data: {
        batchCode: input.batchCode,
        sellerId: input.sellerId,
        idempotencyKey: input.idempotencyKey,
        paymentMethod: input.paymentMethod,
        totalNetMinor: input.totalNetMinor,
        status: 'PENDING_APPROVAL',
        createdByAdminId: input.createdByAdminId,
        supportingDocRef: input.supportingDocRef,
      },
      include: { payables: { select: { id: true } } },
    });
    return {
      ...mapSettlement(row),
      payableIds: [...input.payableIds],
    };
  }

  async updateSettlementWithOptimisticLock(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      status: SellerSettlementStatus;
      approvedByAdminId: string | null;
      approvedAt: Date | null;
      initiatedAt: Date | null;
      confirmedAt: Date | null;
      confirmedByAdminId: string | null;
      payoutProviderRef: string | null;
      supportingDocRef: string | null;
      ledgerTransactionId: string | null;
      reversedAt: Date | null;
      reversalReason: string | null;
      reversalLedgerTransactionId: string | null;
      failureReason: string | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Settlement> {
    const db = this.prisma.resolveClient(tx);
    const updated = await db.sellerSettlement.updateMany({
      where: { id, version: expectedVersion },
      data: {
        ...patch,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: 'CONCURRENT_SETTLEMENT_MODIFICATION',
        message: 'Settlement batch was modified concurrently. Refresh and retry.',
      });
    }
    const row = await db.sellerSettlement.findUniqueOrThrow({
      where: { id },
      include: { payables: { select: { id: true } } },
    });
    return mapSettlement(row);
  }

  async listSellerSettlements(
    filter: { sellerId?: string; status?: SellerSettlementStatus; search?: string },
    pagination: PaginationParams<'createdAt' | 'totalNetMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6Settlement>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.SellerSettlementWhereInput = {
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.search
        ? {
            OR: [
              { batchCode: { contains: filter.search, mode: 'insensitive' } },
              { sellerId: { contains: filter.search, mode: 'insensitive' } },
              { payoutProviderRef: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      db.sellerSettlement.findMany({
        where,
        include: { payables: { select: { id: true } } },
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.sellerSettlement.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapSettlement), total, pagination);
  }

  /* ============================================================================
   * Refunds
   * ============================================================================ */

  async findRefundById(id: string, tx?: PersistenceTx): Promise<PersistedPhase6Refund | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.refundRecord.findUnique({ where: { id } });
    return row ? mapRefund(row) : null;
  }

  async findRefundByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Refund | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.refundRecord.findUnique({ where: { idempotencyKey: key } });
    return row ? mapRefund(row) : null;
  }

  async createRefundRecord(
    input: {
      orderGroupId: string;
      sellerOrderId: string | null;
      paymentRecordId: string | null;
      idempotencyKey: string;
      amountMinor: bigint;
      reason: string;
      isCodRefundException: boolean;
      requestedByActorId: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Refund> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.refundRecord.create({
      data: {
        orderGroupId: input.orderGroupId,
        sellerOrderId: input.sellerOrderId,
        paymentRecordId: input.paymentRecordId,
        idempotencyKey: input.idempotencyKey,
        amountMinor: input.amountMinor,
        reason: input.reason,
        status: 'REQUESTED',
        isCodRefundException: input.isCodRefundException,
        requestedByActorId: input.requestedByActorId,
      },
    });
    return mapRefund(row);
  }

  async updateRefundWithOptimisticLock(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      status: RefundLifecycleStatus;
      providerRefundRef: string | null;
      rejectionReason: string | null;
      approvedByAdminId: string | null;
      completedByAdminId: string | null;
      ledgerTransactionId: string | null;
      processedAt: Date | null;
      completedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Refund> {
    const db = this.prisma.resolveClient(tx);
    const updated = await db.refundRecord.updateMany({
      where: { id, version: expectedVersion },
      data: {
        ...patch,
        version: { increment: 1 },
      },
    });
    if (updated.count === 0) {
      throw new ConflictException({
        code: 'CONCURRENT_REFUND_MODIFICATION',
        message: 'Refund record was modified concurrently. Refresh and retry.',
      });
    }
    const row = await db.refundRecord.findUniqueOrThrow({ where: { id } });
    return mapRefund(row);
  }

  async listRefunds(
    filter: { orderGroupId?: string; sellerOrderId?: string; status?: RefundLifecycleStatus },
    pagination: PaginationParams<'createdAt' | 'amountMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6Refund>> {
    const db = this.prisma.resolveClient(tx);
    const where: Prisma.RefundRecordWhereInput = {
      ...(filter.orderGroupId ? { orderGroupId: filter.orderGroupId } : {}),
      ...(filter.sellerOrderId ? { sellerOrderId: filter.sellerOrderId } : {}),
      ...(filter.status ? { status: filter.status } : {}),
    };
    const [rows, total] = await Promise.all([
      db.refundRecord.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.refundRecord.count({ where }),
    ]);
    return buildPaginatedResult(rows.map(mapRefund), total, pagination);
  }

  /* ============================================================================
   * Reconciliation Aggregates
   * ============================================================================ */

  async getReconciliationAggregates(tx?: PersistenceTx): Promise<ReconciliationAggregates> {
    const db = this.prisma.resolveClient(tx);
    const [cods, batches, payables, refunds] = await Promise.all([
      db.codCollection.findMany({ where: { cancelled: false } }),
      db.cashHandoverBatch.findMany(),
      db.sellerPayable.findMany(),
      db.refundRecord.findMany({ where: { status: 'COMPLETED' } }),
    ]);

    let totalExpectedCodMinor = 0n;
    let totalRiderCollectedMinor = 0n;
    let totalOpsVerifiedMinor = 0n;
    let totalRiderHeldUnverifiedMinor = 0n;
    let totalShortageDisputedMinor = 0n;
    let unresolvedDisputesCount = 0;

    for (const c of cods) {
      totalExpectedCodMinor += c.expectedAmountMinor;
      totalRiderCollectedMinor += c.collectedAmountMinor;
      totalOpsVerifiedMinor += c.verifiedAmountMinor;
      if (
        c.status === 'CASH_COLLECTED_BY_RIDER' ||
        c.status === 'CASH_HANDED_OVER_PENDING_VERIFY' ||
        c.status === 'CASH_HANDOVER_REJECTED'
      ) {
        totalRiderHeldUnverifiedMinor += c.collectedAmountMinor;
      }
      if (
        c.status === 'CASH_SHORTAGE_DISPUTE' ||
        c.status === 'CASH_NOT_HANDED_OVER' ||
        c.exceptionType !== 'NONE'
      ) {
        totalShortageDisputedMinor += c.shortageAmountMinor;
        unresolvedDisputesCount += 1;
      }
    }

    let totalHandoverSubmittedMinor = 0n;
    let pendingHandoversCount = 0;
    let verifiedHandoversCount = 0;
    let rejectedHandoversCount = 0;

    for (const b of batches) {
      if (b.status === 'SUBMITTED') {
        totalHandoverSubmittedMinor += b.declaredTotalMinor;
        pendingHandoversCount += 1;
      } else if (b.status === 'VERIFIED') {
        totalHandoverSubmittedMinor += b.declaredTotalMinor;
        verifiedHandoversCount += 1;
      } else if (b.status === 'SHORTAGE_DISPUTED') {
        totalHandoverSubmittedMinor += b.declaredTotalMinor;
      } else if (b.status === 'REJECTED') {
        rejectedHandoversCount += 1;
      }
    }

    let eligiblePayablesMinor = 0n;
    let pendingPayablesMinor = 0n;
    let settledPayablesMinor = 0n;

    for (const p of payables) {
      if (p.status === 'ELIGIBLE') eligiblePayablesMinor += p.netPayableMinor;
      else if (p.status === 'PENDING_VERIFICATION' || p.status === 'ON_HOLD_RESERVE') {
        pendingPayablesMinor += p.netPayableMinor;
      } else if (p.status === 'SETTLED') settledPayablesMinor += p.netPayableMinor;
    }

    const totalRefundsCompletedMinor = refunds.reduce((s, r) => s + r.amountMinor, 0n);

    return {
      totalCodOrdersCount: cods.length,
      totalExpectedCodMinor,
      totalRiderCollectedMinor,
      totalHandoverSubmittedMinor,
      totalOpsVerifiedMinor,
      totalRiderHeldUnverifiedMinor,
      totalShortageDisputedMinor,
      unresolvedDisputesCount,
      pendingHandoversCount,
      verifiedHandoversCount,
      rejectedHandoversCount,
      eligiblePayablesMinor,
      pendingPayablesMinor,
      settledPayablesMinor,
      totalRefundsCompletedMinor,
    };
  }
}
