import {
  CodCollectionExceptionType,
  LedgerAccountType,
  LocalCodStatus,
  SellerSettlementStatus,
  SettlementPaymentMethod,
} from '@dc/shared-types';
import { PaginatedResult, PaginationParams } from '../../common/pagination';
import {
  PersistedLedgerAccount,
  PersistedLedgerTransaction,
  PersistedSellerPayable,
  PersistenceTx,
  SellerAllocationData,
} from './interfaces';

/* ============================================================================
 * Phase 6 Extended Financial Record Shapes (Integer BigInt Paise ONLY)
 * ============================================================================ */

export interface PersistedPhase6CodCollection {
  id: string;
  orderGroupId: string;
  fulfilmentGroupId: string;
  deliveryJobId: string;
  riderId: string | null;
  idempotencyKey: string | null;
  collectionReference: string | null;
  expectedAmountMinor: bigint;
  deliveryFeeMinor: bigint;
  collectedAmountMinor: bigint;
  verifiedAmountMinor: bigint;
  shortageAmountMinor: bigint;
  exceptionType: CodCollectionExceptionType;
  exceptionNote: string | null;
  disputeEscalated: boolean;
  disputeEscalationNote: string | null;
  allocations: SellerAllocationData[];
  cancelled: boolean;
  status: LocalCodStatus;
  handoverBatchId: string | null;
  collectedAt: string | null;
  verifiedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedPhase6HandoverBatch {
  id: string;
  batchCode: string;
  idempotencyKey: string | null;
  riderId: string;
  collectionIds: string[];
  declaredTotalMinor: bigint;
  verifiedTotalMinor: bigint | null;
  shortageTotalMinor: bigint;
  status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
  depositReference: string | null;
  evidenceObjectKey: string | null;
  rejectionReason: string | null;
  escalationStatus: string | null;
  escalationNote: string | null;
  verifiedByAdminId: string | null;
  verifiedAt: string | null;
  version: number;
  createdAt: string;
}

export interface PersistedPhase6Settlement {
  id: string;
  batchCode: string;
  sellerId: string;
  idempotencyKey: string;
  paymentMethod: SettlementPaymentMethod;
  payableIds: string[];
  totalNetMinor: bigint;
  status: SellerSettlementStatus;
  createdByAdminId: string;
  approvedByAdminId: string | null;
  approvedAt: string | null;
  initiatedAt: string | null;
  confirmedAt: string | null;
  confirmedByAdminId: string | null;
  payoutProviderRef: string | null;
  supportingDocRef: string | null;
  ledgerTransactionId: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  reversalLedgerTransactionId: string | null;
  failureReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export type RefundLifecycleStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'REJECTED';

export interface PersistedPhase6Refund {
  id: string;
  orderGroupId: string;
  sellerOrderId: string | null;
  paymentRecordId: string | null;
  idempotencyKey: string;
  amountMinor: bigint;
  reason: string;
  status: RefundLifecycleStatus;
  isCodRefundException: boolean;
  providerRefundRef: string | null;
  rejectionReason: string | null;
  requestedByActorId: string;
  approvedByAdminId: string | null;
  completedByAdminId: string | null;
  ledgerTransactionId: string | null;
  processedAt: string | null;
  completedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedSellerAdjustment {
  id: string;
  sellerId: string;
  sellerOrderId: string;
  adjustmentType: 'CREDIT' | 'DEBIT';
  amountMinor: bigint;
  reason: string;
  idempotencyKey: string;
  ledgerTransactionId: string | null;
  approvedByAdminId: string;
  createdAt: string;
}

export interface PersistedPhase6Payable extends PersistedSellerPayable {
  deductionsMinor: bigint;
  eligibleAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationAggregates {
  totalCodOrdersCount: number;
  totalExpectedCodMinor: bigint;
  totalRiderCollectedMinor: bigint;
  totalHandoverSubmittedMinor: bigint;
  totalOpsVerifiedMinor: bigint;
  totalRiderHeldUnverifiedMinor: bigint;
  totalShortageDisputedMinor: bigint;
  unresolvedDisputesCount: number;
  pendingHandoversCount: number;
  verifiedHandoversCount: number;
  rejectedHandoversCount: number;
  eligiblePayablesMinor: bigint;
  pendingPayablesMinor: bigint;
  settledPayablesMinor: bigint;
  totalRefundsCompletedMinor: bigint;
}

/* ============================================================================
 * Repository #21: PHASE6_FINANCE_REPOSITORY
 * ============================================================================ */

export interface IPhase6FinanceRepository {
  // COD Collections
  findCodByDeliveryJobId(
    deliveryJobId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6CodCollection | null>;
  findCodById(id: string, tx?: PersistenceTx): Promise<PersistedPhase6CodCollection | null>;
  findCodByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6CodCollection | null>;
  listCodCollections(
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
  ): Promise<PaginatedResult<PersistedPhase6CodCollection>>;
  updateCodWithOptimisticLock(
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
  ): Promise<PersistedPhase6CodCollection>;

  // Cash Handover Batches
  findHandoverById(id: string, tx?: PersistenceTx): Promise<PersistedPhase6HandoverBatch | null>;
  findHandoverByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6HandoverBatch | null>;
  createHandoverBatch(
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
  ): Promise<PersistedPhase6HandoverBatch>;
  updateHandoverWithOptimisticLock(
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
  ): Promise<PersistedPhase6HandoverBatch>;
  listHandoverBatches(
    filter: {
      riderId?: string;
      status?: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'declaredTotalMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6HandoverBatch>>;

  // Ledger Queries
  listLedgerAccounts(
    filter: { accountType?: LedgerAccountType; ownerId?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerAccount[]>;
  listLedgerTransactions(
    filter: { txType?: string; referenceType?: string; referenceId?: string; search?: string },
    pagination: PaginationParams<'createdAt' | 'txType'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedLedgerTransaction>>;

  // Seller Payables & Adjustments
  findPayableBySellerOrderId(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Payable | null>;
  listSellerPayables(
    filter: {
      sellerId?: string;
      status?: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED';
      orderGroupId?: string;
    },
    pagination: PaginationParams<'createdAt' | 'netPayableMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6Payable>>;
  updatePayableAmounts(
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
  ): Promise<PersistedPhase6Payable>;
  findAdjustmentByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerAdjustment | null>;
  createSellerAdjustment(
    input: Omit<PersistedSellerAdjustment, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerAdjustment>;
  listSellerAdjustments(
    filter: { sellerId?: string; sellerOrderId?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerAdjustment[]>;

  // Seller Settlements (Multi-Stage Maker-Checker-Initiate-Confirm-Reverse)
  findSettlementById(id: string, tx?: PersistenceTx): Promise<PersistedPhase6Settlement | null>;
  findSettlementByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Settlement | null>;
  createSettlementRecord(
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
  ): Promise<PersistedPhase6Settlement>;
  updateSettlementWithOptimisticLock(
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
  ): Promise<PersistedPhase6Settlement>;
  listSellerSettlements(
    filter: { sellerId?: string; status?: SellerSettlementStatus; search?: string },
    pagination: PaginationParams<'createdAt' | 'totalNetMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6Settlement>>;

  // Refunds
  findRefundById(id: string, tx?: PersistenceTx): Promise<PersistedPhase6Refund | null>;
  findRefundByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedPhase6Refund | null>;
  createRefundRecord(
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
  ): Promise<PersistedPhase6Refund>;
  updateRefundWithOptimisticLock(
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
  ): Promise<PersistedPhase6Refund>;
  listRefunds(
    filter: { orderGroupId?: string; sellerOrderId?: string; status?: RefundLifecycleStatus },
    pagination: PaginationParams<'createdAt' | 'amountMinor' | 'status'>,
    tx?: PersistenceTx,
  ): Promise<PaginatedResult<PersistedPhase6Refund>>;

  // Reconciliation Aggregates
  getReconciliationAggregates(tx?: PersistenceTx): Promise<ReconciliationAggregates>;
}

export const PHASE6_FINANCE_REPOSITORY = Symbol('DC_PHASE6_FINANCE_REPOSITORY');
