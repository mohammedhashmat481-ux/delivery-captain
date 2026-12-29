import crypto from 'crypto';
import { ConflictException } from '@nestjs/common';
import {
  CodCollectionExceptionType,
  LedgerAccountType,
  LocalCodStatus,
  SellerSettlementStatus,
  SettlementPaymentMethod,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../common/pagination';
import {
  PersistedCashHandoverBatch,
  PersistedLedgerAccount,
  PersistedLedgerTransaction,
  PersistedLocalCodCollection,
  PersistedSellerPayable,
  PersistedSellerSettlement,
} from '../repositories/interfaces';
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
} from '../repositories/phase6.interfaces';
import {
  InMemoryCodAndSettlementRepository,
  InMemoryLedgerRepository,
} from './in-memory-repositories';

interface CodExtra {
  collectionReference: string | null;
  exceptionType: CodCollectionExceptionType;
  exceptionNote: string | null;
  disputeEscalated: boolean;
  disputeEscalationNote: string | null;
  collectedAt: string | null;
  verifiedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

interface HandoverExtra {
  idempotencyKey: string | null;
  depositReference: string | null;
  evidenceObjectKey: string | null;
  escalationStatus: string | null;
  escalationNote: string | null;
  verifiedAt: string | null;
  version: number;
  createdAt: string;
}

interface PayableExtra {
  deductionsMinor: bigint;
  eligibleAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SettlementExtra {
  paymentMethod: SettlementPaymentMethod;
  approvedAt: string | null;
  initiatedAt: string | null;
  confirmedAt: string | null;
  confirmedByAdminId: string | null;
  supportingDocRef: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  reversalLedgerTransactionId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * TEST-ONLY In-Memory Phase 6 Finance Repository.
 * Wraps the shared InMemoryCodAndSettlementRepository & InMemoryLedgerRepository so that
 * Phase 1B–6 workflows share one consistent financial state in hermetic tests.
 * NEVER bound in production AppModule.
 */
export class InMemoryPhase6FinanceRepository implements IPhase6FinanceRepository {
  private readonly codExtras = new Map<string, CodExtra>();
  private readonly handoverExtras = new Map<string, HandoverExtra>();
  private readonly handoverByIdemKey = new Map<string, string>();
  private readonly payableExtras = new Map<string, PayableExtra>();
  private readonly settlementExtras = new Map<string, SettlementExtra>();
  private readonly refundsById = new Map<string, PersistedPhase6Refund>();
  private readonly refundsByIdemKey = new Map<string, PersistedPhase6Refund>();
  private readonly adjustmentsById = new Map<string, PersistedSellerAdjustment>();
  private readonly adjustmentsByIdemKey = new Map<string, PersistedSellerAdjustment>();

  constructor(
    private readonly codRepo: InMemoryCodAndSettlementRepository,
    private readonly ledgerRepo: InMemoryLedgerRepository,
  ) {}

  private ensureCodExtra(id: string): CodExtra {
    let extra = this.codExtras.get(id);
    if (!extra) {
      const now = new Date().toISOString();
      extra = {
        collectionReference: null,
        exceptionType: CodCollectionExceptionType.NONE,
        exceptionNote: null,
        disputeEscalated: false,
        disputeEscalationNote: null,
        collectedAt: null,
        verifiedAt: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.codExtras.set(id, extra);
    }
    return extra;
  }

  private mergeCod(base: PersistedLocalCodCollection): PersistedPhase6CodCollection {
    const extra = this.ensureCodExtra(base.id);
    return {
      id: base.id,
      orderGroupId: base.orderGroupId,
      fulfilmentGroupId: base.fulfilmentGroupId,
      deliveryJobId: base.deliveryJobId,
      riderId: base.riderId,
      idempotencyKey: base.collectIdempotencyKey,
      collectionReference: extra.collectionReference,
      expectedAmountMinor: base.expectedAmountMinor,
      deliveryFeeMinor: base.deliveryFeeMinor,
      collectedAmountMinor: base.collectedAmountMinor,
      verifiedAmountMinor: base.verifiedAmountMinor,
      shortageAmountMinor: base.shortageAmountMinor,
      exceptionType: extra.exceptionType,
      exceptionNote: extra.exceptionNote,
      disputeEscalated: extra.disputeEscalated,
      disputeEscalationNote: extra.disputeEscalationNote,
      allocations: [...base.allocations],
      cancelled: base.cancelled,
      status: base.status,
      handoverBatchId: base.handoverBatchId,
      collectedAt: extra.collectedAt,
      verifiedAt: extra.verifiedAt,
      version: extra.version,
      createdAt: extra.createdAt,
      updatedAt: extra.updatedAt,
    };
  }

  private ensureHandoverExtra(id: string): HandoverExtra {
    let extra = this.handoverExtras.get(id);
    if (!extra) {
      extra = {
        idempotencyKey: null,
        depositReference: null,
        evidenceObjectKey: null,
        escalationStatus: null,
        escalationNote: null,
        verifiedAt: null,
        version: 1,
        createdAt: new Date().toISOString(),
      };
      this.handoverExtras.set(id, extra);
    }
    return extra;
  }

  private mergeHandover(base: PersistedCashHandoverBatch): PersistedPhase6HandoverBatch {
    const extra = this.ensureHandoverExtra(base.id);
    return {
      ...base,
      idempotencyKey: extra.idempotencyKey,
      depositReference: extra.depositReference,
      evidenceObjectKey: extra.evidenceObjectKey,
      escalationStatus: extra.escalationStatus,
      escalationNote: extra.escalationNote,
      verifiedAt: extra.verifiedAt,
      version: extra.version,
      createdAt: extra.createdAt,
    };
  }

  private ensurePayableExtra(id: string): PayableExtra {
    let extra = this.payableExtras.get(id);
    if (!extra) {
      const now = new Date().toISOString();
      extra = {
        deductionsMinor: 0n,
        eligibleAt: null,
        createdAt: now,
        updatedAt: now,
      };
      this.payableExtras.set(id, extra);
    }
    return extra;
  }

  private mergePayable(base: PersistedSellerPayable): PersistedPhase6Payable {
    const extra = this.ensurePayableExtra(base.id);
    return {
      ...base,
      deductionsMinor: extra.deductionsMinor,
      eligibleAt: extra.eligibleAt,
      createdAt: extra.createdAt,
      updatedAt: extra.updatedAt,
    };
  }

  private ensureSettlementExtra(id: string): SettlementExtra {
    let extra = this.settlementExtras.get(id);
    if (!extra) {
      const now = new Date().toISOString();
      extra = {
        paymentMethod: SettlementPaymentMethod.MOCK_BANK_TRANSFER,
        approvedAt: null,
        initiatedAt: null,
        confirmedAt: null,
        confirmedByAdminId: null,
        supportingDocRef: null,
        reversedAt: null,
        reversalReason: null,
        reversalLedgerTransactionId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.settlementExtras.set(id, extra);
    }
    return extra;
  }

  private mergeSettlement(base: PersistedSellerSettlement): PersistedPhase6Settlement {
    const extra = this.ensureSettlementExtra(base.id);
    return {
      ...base,
      paymentMethod: extra.paymentMethod,
      approvedAt: extra.approvedAt,
      initiatedAt: extra.initiatedAt,
      confirmedAt: extra.confirmedAt,
      confirmedByAdminId: extra.confirmedByAdminId,
      supportingDocRef: extra.supportingDocRef,
      reversedAt: extra.reversedAt,
      reversalReason: extra.reversalReason,
      reversalLedgerTransactionId: extra.reversalLedgerTransactionId,
      version: extra.version,
      createdAt: extra.createdAt,
      updatedAt: extra.updatedAt,
    };
  }

  /* ============================================================================
   * COD Collections
   * ============================================================================ */

  async findCodByDeliveryJobId(
    deliveryJobId: string,
  ): Promise<PersistedPhase6CodCollection | null> {
    const row = await this.codRepo.findLocalCodByJobId(deliveryJobId);
    return row ? this.mergeCod(row) : null;
  }

  async findCodById(id: string): Promise<PersistedPhase6CodCollection | null> {
    const row = await this.codRepo.findLocalCodById(id);
    return row ? this.mergeCod(row) : null;
  }

  async findCodByIdempotencyKey(key: string): Promise<PersistedPhase6CodCollection | null> {
    const row = await this.codRepo.findLocalCodByCollectKey(key);
    return row ? this.mergeCod(row) : null;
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
  ): Promise<PaginatedResult<PersistedPhase6CodCollection>> {
    const jobSet = filter.deliveryJobIds ? new Set(filter.deliveryJobIds) : null;
    const all = this.codRepo.inspectLocalCods().map((c) => this.mergeCod(c));
    const filtered = all.filter((c) => {
      if (filter.riderId && jobSet) {
        if (c.riderId !== filter.riderId && !jobSet.has(c.deliveryJobId)) return false;
      } else if (filter.riderId && c.riderId !== filter.riderId) {
        return false;
      } else if (jobSet && !jobSet.has(c.deliveryJobId)) {
        return false;
      }
      if (filter.status && c.status !== filter.status) return false;
      if (filter.orderGroupId && c.orderGroupId !== filter.orderGroupId) return false;
      if (filter.exceptionOnly) {
        const isEx =
          c.exceptionType !== CodCollectionExceptionType.NONE ||
          c.status === LocalCodStatus.CASH_SHORTAGE_DISPUTE ||
          c.status === LocalCodStatus.CASH_NOT_HANDED_OVER ||
          c.status === LocalCodStatus.CASH_HANDOVER_REJECTED ||
          c.disputeEscalated;
        if (!isEx) return false;
      }
      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hay = `${c.deliveryJobId} ${c.orderGroupId} ${c.collectionReference ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (pagination.sortBy === 'expectedAmountMinor') {
        const diff = a.expectedAmountMinor - b.expectedAmountMinor;
        return pagination.sortOrder === 'asc' ? Number(diff) : Number(-diff);
      }
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });

    const pageItems = filtered.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, filtered.length, pagination);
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
  ): Promise<PersistedPhase6CodCollection> {
    const base = await this.codRepo.findLocalCodById(id);
    if (!base) {
      throw new ConflictException({ code: 'COD_NOT_FOUND', message: 'COD collection not found.' });
    }
    const extra = this.ensureCodExtra(id);
    if (extra.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_COD_MODIFICATION',
        message: 'COD collection was modified concurrently. Refresh and retry.',
      });
    }

    const updatedBase = await this.codRepo.updateLocalCod(id, {
      ...(patch.riderId !== undefined ? { riderId: patch.riderId } : {}),
      ...(patch.idempotencyKey !== undefined ? { collectIdempotencyKey: patch.idempotencyKey } : {}),
      ...(patch.collectedAmountMinor !== undefined
        ? { collectedAmountMinor: patch.collectedAmountMinor }
        : {}),
      ...(patch.verifiedAmountMinor !== undefined
        ? { verifiedAmountMinor: patch.verifiedAmountMinor }
        : {}),
      ...(patch.shortageAmountMinor !== undefined
        ? { shortageAmountMinor: patch.shortageAmountMinor }
        : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.handoverBatchId !== undefined ? { handoverBatchId: patch.handoverBatchId } : {}),
    });

    if (patch.collectionReference !== undefined) extra.collectionReference = patch.collectionReference;
    if (patch.exceptionType !== undefined) extra.exceptionType = patch.exceptionType;
    if (patch.exceptionNote !== undefined) extra.exceptionNote = patch.exceptionNote;
    if (patch.disputeEscalated !== undefined) extra.disputeEscalated = patch.disputeEscalated;
    if (patch.disputeEscalationNote !== undefined) {
      extra.disputeEscalationNote = patch.disputeEscalationNote;
    }
    if (patch.collectedAt !== undefined) {
      extra.collectedAt = patch.collectedAt ? patch.collectedAt.toISOString() : null;
    }
    if (patch.verifiedAt !== undefined) {
      extra.verifiedAt = patch.verifiedAt ? patch.verifiedAt.toISOString() : null;
    }
    extra.version += 1;
    extra.updatedAt = new Date().toISOString();

    return this.mergeCod(updatedBase);
  }

  /* ============================================================================
   * Cash Handover Batches
   * ============================================================================ */

  async findHandoverById(id: string): Promise<PersistedPhase6HandoverBatch | null> {
    const base = await this.codRepo.findHandoverBatchById(id);
    return base ? this.mergeHandover(base) : null;
  }

  async findHandoverByIdempotencyKey(key: string): Promise<PersistedPhase6HandoverBatch | null> {
    const id = this.handoverByIdemKey.get(key);
    if (!id) return null;
    return this.findHandoverById(id);
  }

  async createHandoverBatch(input: {
    batchCode: string;
    idempotencyKey: string;
    riderId: string;
    collectionIds: string[];
    declaredTotalMinor: bigint;
    depositReference: string | null;
    evidenceObjectKey: string | null;
  }): Promise<PersistedPhase6HandoverBatch> {
    const base = await this.codRepo.createHandoverBatch({
      batchCode: input.batchCode,
      riderId: input.riderId,
      collectionIds: [...input.collectionIds],
      declaredTotalMinor: input.declaredTotalMinor,
      verifiedTotalMinor: null,
      shortageTotalMinor: 0n,
      status: 'SUBMITTED',
      rejectionReason: null,
      verifiedByAdminId: null,
    });
    const extra: HandoverExtra = {
      idempotencyKey: input.idempotencyKey,
      depositReference: input.depositReference,
      evidenceObjectKey: input.evidenceObjectKey,
      escalationStatus: null,
      escalationNote: null,
      verifiedAt: null,
      version: 1,
      createdAt: new Date().toISOString(),
    };
    this.handoverExtras.set(base.id, extra);
    this.handoverByIdemKey.set(input.idempotencyKey, base.id);
    return this.mergeHandover(base);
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
  ): Promise<PersistedPhase6HandoverBatch> {
    const base = await this.codRepo.findHandoverBatchById(id);
    if (!base) {
      throw new ConflictException({ code: 'BATCH_NOT_FOUND', message: 'Handover batch not found.' });
    }
    const extra = this.ensureHandoverExtra(id);
    if (extra.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_HANDOVER_MODIFICATION',
        message: 'Cash handover batch was modified concurrently. Refresh and retry.',
      });
    }

    const updatedBase = await this.codRepo.updateHandoverBatch(id, {
      ...(patch.verifiedTotalMinor !== undefined
        ? { verifiedTotalMinor: patch.verifiedTotalMinor }
        : {}),
      ...(patch.shortageTotalMinor !== undefined
        ? { shortageTotalMinor: patch.shortageTotalMinor }
        : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
      ...(patch.verifiedByAdminId !== undefined
        ? { verifiedByAdminId: patch.verifiedByAdminId }
        : {}),
    });

    if (patch.escalationStatus !== undefined) extra.escalationStatus = patch.escalationStatus;
    if (patch.escalationNote !== undefined) extra.escalationNote = patch.escalationNote;
    if (patch.verifiedAt !== undefined) {
      extra.verifiedAt = patch.verifiedAt ? patch.verifiedAt.toISOString() : null;
    }
    extra.version += 1;

    return this.mergeHandover(updatedBase);
  }

  async listHandoverBatches(
    filter: {
      riderId?: string;
      status?: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'declaredTotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase6HandoverBatch>> {
    const all = this.codRepo.inspectHandoverBatches().map((b) => this.mergeHandover(b));
    const filtered = all.filter((b) => {
      if (filter.riderId && b.riderId !== filter.riderId) return false;
      if (filter.status && b.status !== filter.status) return false;
      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hay = `${b.batchCode} ${b.riderId} ${b.depositReference ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    filtered.sort((a, b) => {
      if (pagination.sortBy === 'declaredTotalMinor') {
        const diff = a.declaredTotalMinor - b.declaredTotalMinor;
        return pagination.sortOrder === 'asc' ? Number(diff) : Number(-diff);
      }
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const pageItems = filtered.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, filtered.length, pagination);
  }

  /* ============================================================================
   * Ledger Queries
   * ============================================================================ */

  async listLedgerAccounts(filter: {
    accountType?: LedgerAccountType;
    ownerId?: string;
  }): Promise<PersistedLedgerAccount[]> {
    return this.ledgerRepo
      .inspectAccounts()
      .filter((a) => {
        if (filter.accountType && a.accountType !== filter.accountType) return false;
        if (filter.ownerId && a.ownerId !== filter.ownerId) return false;
        return true;
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  async listLedgerTransactions(
    filter: { txType?: string; referenceType?: string; referenceId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'txType'>,
  ): Promise<PaginatedResult<PersistedLedgerTransaction>> {
    const all = this.ledgerRepo.inspectTransactions().filter((t) => {
      if (filter.txType && t.txType !== filter.txType) return false;
      if (filter.referenceType && t.referenceType !== filter.referenceType) return false;
      if (filter.referenceId && t.referenceId !== filter.referenceId) return false;
      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hay = `${t.idempotencyKey} ${t.referenceId} ${t.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    all.sort((a, b) => {
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const pageItems = all.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, all.length, pagination);
  }

  /* ============================================================================
   * Seller Payables & Adjustments
   * ============================================================================ */

  async findPayableBySellerOrderId(sellerOrderId: string): Promise<PersistedPhase6Payable | null> {
    const row = await this.codRepo.findPayableBySellerOrderId(sellerOrderId);
    return row ? this.mergePayable(row) : null;
  }

  async listSellerPayables(
    filter: {
      sellerId?: string;
      status?: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED';
      orderGroupId?: string;
    },
    pagination: PaginationParams<'createdAt' | 'netPayableMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase6Payable>> {
    const all = this.codRepo.inspectPayables().map((p) => this.mergePayable(p));
    const filtered = all.filter((p) => {
      if (filter.sellerId && p.sellerId !== filter.sellerId) return false;
      if (filter.status && p.status !== filter.status) return false;
      if (filter.orderGroupId && p.orderGroupId !== filter.orderGroupId) return false;
      return true;
    });
    filtered.sort((a, b) => {
      if (pagination.sortBy === 'netPayableMinor') {
        const diff = a.netPayableMinor - b.netPayableMinor;
        return pagination.sortOrder === 'asc' ? Number(diff) : Number(-diff);
      }
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const pageItems = filtered.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, filtered.length, pagination);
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
  ): Promise<PersistedPhase6Payable> {
    const extra = this.ensurePayableExtra(id);
    if (patch.deductionsMinor !== undefined) extra.deductionsMinor = patch.deductionsMinor;
    if (patch.eligibleAt !== undefined) {
      extra.eligibleAt = patch.eligibleAt ? patch.eligibleAt.toISOString() : null;
    }
    extra.updatedAt = new Date().toISOString();

    const updatedBase = await this.codRepo.updatePayable(id, {
      ...(patch.refundsDeductedMinor !== undefined
        ? { refundsDeductedMinor: patch.refundsDeductedMinor }
        : {}),
      ...(patch.netPayableMinor !== undefined ? { netPayableMinor: patch.netPayableMinor } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.reserveCleared !== undefined ? { reserveCleared: patch.reserveCleared } : {}),
      ...(patch.settlementId !== undefined ? { settlementId: patch.settlementId } : {}),
    });
    return this.mergePayable(updatedBase);
  }

  async findAdjustmentByIdempotencyKey(key: string): Promise<PersistedSellerAdjustment | null> {
    return this.adjustmentsByIdemKey.get(key) ?? null;
  }

  async createSellerAdjustment(
    input: Omit<PersistedSellerAdjustment, 'id' | 'createdAt'>,
  ): Promise<PersistedSellerAdjustment> {
    const created: PersistedSellerAdjustment = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.adjustmentsById.set(created.id, created);
    this.adjustmentsByIdemKey.set(created.idempotencyKey, created);
    return created;
  }

  async listSellerAdjustments(filter: {
    sellerId?: string;
    sellerOrderId?: string;
  }): Promise<PersistedSellerAdjustment[]> {
    return Array.from(this.adjustmentsById.values())
      .filter((a) => {
        if (filter.sellerId && a.sellerId !== filter.sellerId) return false;
        if (filter.sellerOrderId && a.sellerOrderId !== filter.sellerOrderId) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /* ============================================================================
   * Seller Settlements
   * ============================================================================ */

  async findSettlementById(id: string): Promise<PersistedPhase6Settlement | null> {
    const base = await this.codRepo.findSettlementById(id);
    return base ? this.mergeSettlement(base) : null;
  }

  async findSettlementByIdempotencyKey(key: string): Promise<PersistedPhase6Settlement | null> {
    const base = await this.codRepo.findSettlementByIdempotencyKey(key);
    return base ? this.mergeSettlement(base) : null;
  }

  async createSettlementRecord(input: {
    batchCode: string;
    sellerId: string;
    idempotencyKey: string;
    paymentMethod: SettlementPaymentMethod;
    payableIds: string[];
    totalNetMinor: bigint;
    createdByAdminId: string;
    supportingDocRef: string | null;
  }): Promise<PersistedPhase6Settlement> {
    const base = await this.codRepo.createSettlement({
      batchCode: input.batchCode,
      sellerId: input.sellerId,
      idempotencyKey: input.idempotencyKey,
      payableIds: [...input.payableIds],
      totalNetMinor: input.totalNetMinor,
      status: SellerSettlementStatus.PENDING_APPROVAL,
      createdByAdminId: input.createdByAdminId,
      approvedByAdminId: null,
      payoutProviderRef: null,
      ledgerTransactionId: null,
      failureReason: null,
    });
    const now = new Date().toISOString();
    this.settlementExtras.set(base.id, {
      paymentMethod: input.paymentMethod,
      approvedAt: null,
      initiatedAt: null,
      confirmedAt: null,
      confirmedByAdminId: null,
      supportingDocRef: input.supportingDocRef,
      reversedAt: null,
      reversalReason: null,
      reversalLedgerTransactionId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    return this.mergeSettlement(base);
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
  ): Promise<PersistedPhase6Settlement> {
    const base = await this.codRepo.findSettlementById(id);
    if (!base) {
      throw new ConflictException({
        code: 'SETTLEMENT_NOT_FOUND',
        message: 'Settlement not found.',
      });
    }
    const extra = this.ensureSettlementExtra(id);
    if (extra.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_SETTLEMENT_MODIFICATION',
        message: 'Settlement batch was modified concurrently. Refresh and retry.',
      });
    }

    const updatedBase = await this.codRepo.updateSettlement(id, {
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.approvedByAdminId !== undefined
        ? { approvedByAdminId: patch.approvedByAdminId }
        : {}),
      ...(patch.payoutProviderRef !== undefined
        ? { payoutProviderRef: patch.payoutProviderRef }
        : {}),
      ...(patch.ledgerTransactionId !== undefined
        ? { ledgerTransactionId: patch.ledgerTransactionId }
        : {}),
      ...(patch.failureReason !== undefined ? { failureReason: patch.failureReason } : {}),
    });

    if (patch.approvedAt !== undefined) {
      extra.approvedAt = patch.approvedAt ? patch.approvedAt.toISOString() : null;
    }
    if (patch.initiatedAt !== undefined) {
      extra.initiatedAt = patch.initiatedAt ? patch.initiatedAt.toISOString() : null;
    }
    if (patch.confirmedAt !== undefined) {
      extra.confirmedAt = patch.confirmedAt ? patch.confirmedAt.toISOString() : null;
    }
    if (patch.confirmedByAdminId !== undefined) extra.confirmedByAdminId = patch.confirmedByAdminId;
    if (patch.supportingDocRef !== undefined) extra.supportingDocRef = patch.supportingDocRef;
    if (patch.reversedAt !== undefined) {
      extra.reversedAt = patch.reversedAt ? patch.reversedAt.toISOString() : null;
    }
    if (patch.reversalReason !== undefined) extra.reversalReason = patch.reversalReason;
    if (patch.reversalLedgerTransactionId !== undefined) {
      extra.reversalLedgerTransactionId = patch.reversalLedgerTransactionId;
    }
    extra.version += 1;
    extra.updatedAt = new Date().toISOString();

    return this.mergeSettlement(updatedBase);
  }

  async listSellerSettlements(
    filter: { sellerId?: string; status?: SellerSettlementStatus; search?: string },
    pagination: PaginationParams<'createdAt' | 'totalNetMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase6Settlement>> {
    const all = this.codRepo.inspectSettlements().map((s) => this.mergeSettlement(s));
    const filtered = all.filter((s) => {
      if (filter.sellerId && s.sellerId !== filter.sellerId) return false;
      if (filter.status && s.status !== filter.status) return false;
      if (filter.search) {
        const q = filter.search.toLowerCase();
        const hay = `${s.batchCode} ${s.sellerId} ${s.payoutProviderRef ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    filtered.sort((a, b) => {
      if (pagination.sortBy === 'totalNetMinor') {
        const diff = a.totalNetMinor - b.totalNetMinor;
        return pagination.sortOrder === 'asc' ? Number(diff) : Number(-diff);
      }
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const pageItems = filtered.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, filtered.length, pagination);
  }

  /* ============================================================================
   * Refunds
   * ============================================================================ */

  async findRefundById(id: string): Promise<PersistedPhase6Refund | null> {
    return this.refundsById.get(id) ?? null;
  }

  async findRefundByIdempotencyKey(key: string): Promise<PersistedPhase6Refund | null> {
    return this.refundsByIdemKey.get(key) ?? null;
  }

  async createRefundRecord(input: {
    orderGroupId: string;
    sellerOrderId: string | null;
    paymentRecordId: string | null;
    idempotencyKey: string;
    amountMinor: bigint;
    reason: string;
    isCodRefundException: boolean;
    requestedByActorId: string;
  }): Promise<PersistedPhase6Refund> {
    const now = new Date().toISOString();
    const created: PersistedPhase6Refund = {
      id: crypto.randomUUID(),
      orderGroupId: input.orderGroupId,
      sellerOrderId: input.sellerOrderId,
      paymentRecordId: input.paymentRecordId,
      idempotencyKey: input.idempotencyKey,
      amountMinor: input.amountMinor,
      reason: input.reason,
      status: 'REQUESTED',
      isCodRefundException: input.isCodRefundException,
      providerRefundRef: null,
      rejectionReason: null,
      requestedByActorId: input.requestedByActorId,
      approvedByAdminId: null,
      completedByAdminId: null,
      ledgerTransactionId: null,
      processedAt: null,
      completedAt: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.refundsById.set(created.id, created);
    this.refundsByIdemKey.set(created.idempotencyKey, created);
    return created;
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
  ): Promise<PersistedPhase6Refund> {
    const existing = this.refundsById.get(id);
    if (!existing) {
      throw new ConflictException({ code: 'REFUND_NOT_FOUND', message: 'Refund not found.' });
    }
    if (existing.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONCURRENT_REFUND_MODIFICATION',
        message: 'Refund record was modified concurrently. Refresh and retry.',
      });
    }
    const updated: PersistedPhase6Refund = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.providerRefundRef !== undefined
        ? { providerRefundRef: patch.providerRefundRef }
        : {}),
      ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
      ...(patch.approvedByAdminId !== undefined
        ? { approvedByAdminId: patch.approvedByAdminId }
        : {}),
      ...(patch.completedByAdminId !== undefined
        ? { completedByAdminId: patch.completedByAdminId }
        : {}),
      ...(patch.ledgerTransactionId !== undefined
        ? { ledgerTransactionId: patch.ledgerTransactionId }
        : {}),
      ...(patch.processedAt !== undefined
        ? { processedAt: patch.processedAt ? patch.processedAt.toISOString() : null }
        : {}),
      ...(patch.completedAt !== undefined
        ? { completedAt: patch.completedAt ? patch.completedAt.toISOString() : null }
        : {}),
      version: existing.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.refundsById.set(id, updated);
    this.refundsByIdemKey.set(updated.idempotencyKey, updated);
    return updated;
  }

  async listRefunds(
    filter: { orderGroupId?: string; sellerOrderId?: string; status?: RefundLifecycleStatus },
    pagination: PaginationParams<'createdAt' | 'amountMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedPhase6Refund>> {
    const all = Array.from(this.refundsById.values()).filter((r) => {
      if (filter.orderGroupId && r.orderGroupId !== filter.orderGroupId) return false;
      if (filter.sellerOrderId && r.sellerOrderId !== filter.sellerOrderId) return false;
      if (filter.status && r.status !== filter.status) return false;
      return true;
    });
    all.sort((a, b) => {
      if (pagination.sortBy === 'amountMinor') {
        const diff = a.amountMinor - b.amountMinor;
        return pagination.sortOrder === 'asc' ? Number(diff) : Number(-diff);
      }
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const pageItems = all.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, all.length, pagination);
  }

  /* ============================================================================
   * Reconciliation Aggregates
   * ============================================================================ */

  async getReconciliationAggregates(): Promise<ReconciliationAggregates> {
    const cods = this.codRepo
      .inspectLocalCods()
      .filter((c) => !c.cancelled)
      .map((c) => this.mergeCod(c));
    const batches = this.codRepo.inspectHandoverBatches().map((b) => this.mergeHandover(b));
    const payables = this.codRepo.inspectPayables().map((p) => this.mergePayable(p));
    const completedRefunds = Array.from(this.refundsById.values()).filter(
      (r) => r.status === 'COMPLETED',
    );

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
        c.status === LocalCodStatus.CASH_COLLECTED_BY_RIDER ||
        c.status === LocalCodStatus.CASH_HANDED_OVER_PENDING_VERIFY ||
        c.status === LocalCodStatus.CASH_HANDOVER_REJECTED
      ) {
        totalRiderHeldUnverifiedMinor += c.collectedAmountMinor;
      }
      if (
        c.status === LocalCodStatus.CASH_SHORTAGE_DISPUTE ||
        c.status === LocalCodStatus.CASH_NOT_HANDED_OVER ||
        c.exceptionType !== CodCollectionExceptionType.NONE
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

    const totalRefundsCompletedMinor = completedRefunds.reduce((s, r) => s + r.amountMinor, 0n);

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
