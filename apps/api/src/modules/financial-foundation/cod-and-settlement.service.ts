import crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  assertNonNegativePaise,
  assertPositivePaise,
  CourierCodStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LocalCodStatus,
  SellerSettlementStatus,
} from '@dc/shared-types';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  COD_SETTLEMENT_REPOSITORY,
  ICodAndSettlementRepository,
  PersistedCashHandoverBatch,
  PersistedCourierCodAccount,
  PersistedCourierRemittanceTx,
  PersistedLocalCodCollection,
  PersistedSellerPayable,
  PersistedSellerSettlement,
  PersistenceTx,
  SellerAllocationData,
} from '../../persistence/repositories/interfaces';
import { AuditService } from '../audit/audit.module';
import { MockPayoutAdapter } from '../adapters/adapters.module';
import { RiskLimitsService } from '../risk-limits/risk-limits.module';
import { FinancialLedgerService } from './ledger.service';

export type SellerAllocationInput = SellerAllocationData;
export type LocalCodCollectionRecord = PersistedLocalCodCollection;
export type CashHandoverBatchRecord = PersistedCashHandoverBatch;
export type CourierRemittanceTxRecord = PersistedCourierRemittanceTx;
export type CourierCodAccountRecord = PersistedCourierCodAccount;
export type SellerPayableRecord = PersistedSellerPayable;
export type SellerSettlementRecord = PersistedSellerSettlement;

/**
 * Repository-Backed, Transaction-Safe Multi-Seller Local COD, Courier Partial Remittance
 * & Maker-Checker Seller Settlement Engine.
 *
 * All multi-table state changes execute inside PostgreSQL Serializable/ACID transactions
 * alongside their ledger postings and audit logs.
 */
@Injectable()
export class CodAndSettlementService {
  constructor(
    @Inject(COD_SETTLEMENT_REPOSITORY) private readonly repo: ICodAndSettlementRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(FinancialLedgerService) private readonly ledger: FinancialLedgerService,
    @Inject(RiskLimitsService) private readonly riskLimits: RiskLimitsService,
    @Inject(MockPayoutAdapter) private readonly payoutAdapter: MockPayoutAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /* ============================================================================
   * 1. LOCAL RIDER COD (6-STAGE LIFECYCLE + 5 EXCEPTIONS)
   * ============================================================================ */

  async registerLocalCodDue(input: {
    orderGroupId: string;
    fulfilmentGroupId: string;
    deliveryJobId: string;
    riderId: string | null;
    deliveryFeeMinor: bigint;
    allocations: SellerAllocationInput[];
  }): Promise<LocalCodCollectionRecord> {
    assertNonNegativePaise(input.deliveryFeeMinor, 'deliveryFeeMinor');
    let itemsSum = 0n;
    for (const a of input.allocations) {
      assertPositivePaise(a.itemSubtotalMinor, 'itemSubtotalMinor');
      itemsSum += a.itemSubtotalMinor;
    }
    const expectedAmountMinor = itemsSum + input.deliveryFeeMinor;

    return this.txManager.runInTransaction(async (tx) => {
      if (await this.repo.findLocalCodByJobId(input.deliveryJobId, tx)) {
        throw new ConflictException({
          code: 'DUPLICATE_DELIVERY_JOB_COD',
          message: `COD collection already registered for delivery job ${input.deliveryJobId}.`,
        });
      }

      const maxPerDelivery = await this.riskLimits.getLimitBigInt('max_cod_per_delivery_minor', tx);
      if (expectedAmountMinor > maxPerDelivery) {
        throw new BadRequestException({
          code: 'COD_DELIVERY_LIMIT_EXCEEDED',
          message: 'COD amount exceeds configured max_cod_per_delivery_minor limit.',
        });
      }

      const record = await this.repo.createLocalCod(
        {
          orderGroupId: input.orderGroupId,
          fulfilmentGroupId: input.fulfilmentGroupId,
          deliveryJobId: input.deliveryJobId,
          riderId: input.riderId,
          expectedAmountMinor,
          deliveryFeeMinor: input.deliveryFeeMinor,
          collectedAmountMinor: 0n,
          verifiedAmountMinor: 0n,
          shortageAmountMinor: 0n,
          status: LocalCodStatus.COD_AMOUNT_DUE,
          handoverBatchId: null,
          allocations: input.allocations,
          collectIdempotencyKey: null,
          cancelled: false,
        },
        tx,
      );

      for (const a of input.allocations) {
        await this.createPendingPayable(input.orderGroupId, a, tx);
      }

      return record;
    });
  }

  async cancelLocalCodBeforeCollection(
    deliveryJobId: string,
    cancelledSellerOrderId?: string,
  ): Promise<LocalCodCollectionRecord> {
    return this.txManager.runInTransaction(async (tx) => {
      const rec = await this.repo.findLocalCodByJobId(deliveryJobId, tx);
      if (!rec) throw new NotFoundException({ code: 'COD_NOT_FOUND', message: 'COD record not found.' });
      if (rec.status !== LocalCodStatus.COD_AMOUNT_DUE) {
        throw new ConflictException({
          code: 'COD_ALREADY_COLLECTED',
          message: 'Cannot cancel COD due after cash was collected; issue a refund instead.',
        });
      }

      if (!cancelledSellerOrderId) {
        for (const a of rec.allocations) {
          const p = await this.repo.findPayableBySellerOrderId(a.sellerOrderId, tx);
          if (p) await this.repo.updatePayable(p.id, { status: 'REVERSED' }, tx);
        }
        return this.repo.updateLocalCod(
          rec.id,
          { expectedAmountMinor: 0n, deliveryFeeMinor: 0n, cancelled: true },
          tx,
        );
      }

      const target = rec.allocations.find((a) => a.sellerOrderId === cancelledSellerOrderId);
      if (!target) {
        throw new NotFoundException({
          code: 'SELLER_ORDER_NOT_IN_JOB',
          message: 'SellerOrder not in this delivery.',
        });
      }

      const remainingAllocations = rec.allocations.filter(
        (a) => a.sellerOrderId !== cancelledSellerOrderId,
      );
      const nextExpected =
        remainingAllocations.length === 0 ? 0n : rec.expectedAmountMinor - target.itemSubtotalMinor;
      const nextDeliveryFee = remainingAllocations.length === 0 ? 0n : rec.deliveryFeeMinor;
      const isCancelled = remainingAllocations.length === 0;

      const payable = await this.repo.findPayableBySellerOrderId(cancelledSellerOrderId, tx);
      if (payable) await this.repo.updatePayable(payable.id, { status: 'REVERSED' }, tx);

      return this.repo.updateLocalCod(
        rec.id,
        {
          allocations: remainingAllocations,
          expectedAmountMinor: nextExpected,
          deliveryFeeMinor: nextDeliveryFee,
          cancelled: isCancelled,
        },
        tx,
      );
    });
  }

  async splitLocalCodJob(params: {
    originalDeliveryJobId: string;
    newDeliveryJobId: string;
    newRiderId: string;
    movedSellerOrderIds: string[];
    newDeliveryFeeMinor?: bigint;
  }): Promise<{ original: LocalCodCollectionRecord; splitJob: LocalCodCollectionRecord }> {
    return this.txManager.runInTransaction(async (tx) => {
      const orig = await this.repo.findLocalCodByJobId(params.originalDeliveryJobId, tx);
      if (!orig) {
        throw new NotFoundException({ code: 'COD_NOT_FOUND', message: 'Original job not found.' });
      }
      if (orig.status !== LocalCodStatus.COD_AMOUNT_DUE) {
        throw new ConflictException({
          code: 'CANNOT_SPLIT_AFTER_COLLECTION',
          message: 'Cannot split after collection.',
        });
      }

      const moveSet = new Set(params.movedSellerOrderIds);
      const moved = orig.allocations.filter((a) => moveSet.has(a.sellerOrderId));
      const remaining = orig.allocations.filter((a) => !moveSet.has(a.sellerOrderId));
      if (moved.length === 0 || remaining.length === 0) {
        throw new BadRequestException({
          code: 'INVALID_SPLIT',
          message: 'Split must leave at least 1 seller order on original job and move at least 1 to new job.',
        });
      }

      const remainingItems = remaining.reduce((s, a) => s + a.itemSubtotalMinor, 0n);
      const updatedOrig = await this.repo.updateLocalCod(
        orig.id,
        {
          allocations: remaining,
          expectedAmountMinor: remainingItems + orig.deliveryFeeMinor,
        },
        tx,
      );

      const splitFee = params.newDeliveryFeeMinor ?? 0n;
      const movedItems = moved.reduce((s, a) => s + a.itemSubtotalMinor, 0n);
      const splitJob = await this.repo.createLocalCod(
        {
          orderGroupId: orig.orderGroupId,
          fulfilmentGroupId: orig.fulfilmentGroupId,
          deliveryJobId: params.newDeliveryJobId,
          riderId: params.newRiderId,
          expectedAmountMinor: movedItems + splitFee,
          deliveryFeeMinor: splitFee,
          collectedAmountMinor: 0n,
          verifiedAmountMinor: 0n,
          shortageAmountMinor: 0n,
          status: LocalCodStatus.COD_AMOUNT_DUE,
          handoverBatchId: null,
          allocations: moved,
          collectIdempotencyKey: null,
          cancelled: false,
        },
        tx,
      );

      return { original: updatedOrig, splitJob };
    });
  }

  /**
   * Stage 2: Rider records COD collection after Delivery OTP verification.
   * Atomically updates CodCollection, posts Stage 2 unverified ledger entries, and records AuditLog.
   */
  async recordRiderCodCollection(input: {
    deliveryJobId: string;
    riderId: string;
    collectedAmountMinor: bigint;
    deliveryOtpVerified: boolean;
    idempotencyKey: string;
  }): Promise<{ record: LocalCodCollectionRecord; duplicatePrevented: boolean }> {
    return this.txManager.runInTransaction(
      async (tx) => {
        const replayed = await this.repo.findLocalCodByCollectKey(input.idempotencyKey, tx);
        if (replayed) {
          if (replayed.deliveryJobId !== input.deliveryJobId || replayed.riderId !== input.riderId) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_CONFLICT',
              message: 'Idempotency key already used for a different COD collection.',
            });
          }
          return { record: replayed, duplicatePrevented: true };
        }

        const rec = await this.repo.findLocalCodByJobId(input.deliveryJobId, tx);
        if (!rec) {
          throw new NotFoundException({ code: 'COD_NOT_FOUND', message: 'COD collection not found.' });
        }
        if (rec.cancelled) {
          throw new ConflictException({ code: 'COD_CANCELLED', message: 'Cannot collect COD on cancelled job.' });
        }
        if (rec.riderId !== input.riderId) {
          throw new ForbiddenException({
            code: 'RIDER_OWNERSHIP_MISMATCH',
            message: 'A rider may ONLY collect COD for their own assigned delivery job.',
          });
        }
        if (!input.deliveryOtpVerified) {
          throw new BadRequestException({
            code: 'DELIVERY_OTP_REQUIRED',
            message: 'Delivery OTP verification is required before completing COD collection.',
          });
        }
        if (rec.status !== LocalCodStatus.COD_AMOUNT_DUE) {
          throw new ConflictException({
            code: 'DUPLICATE_COD_COLLECTION',
            message: `COD already recorded for delivery job ${input.deliveryJobId}.`,
          });
        }
        if (input.collectedAmountMinor !== rec.expectedAmountMinor) {
          throw new BadRequestException({
            code: 'COD_AMOUNT_MISMATCH',
            message: `Collected amount (${input.collectedAmountMinor}) must match expected delivery COD (${rec.expectedAmountMinor}).`,
          });
        }

        const currentCashInHand = await this.ledger.getAccountBalance(
          LedgerAccountType.RIDER_CASH_IN_HAND,
          input.riderId,
          tx,
        );
        const maxRiderCash = await this.riskLimits.getLimitBigInt(
          'max_outstanding_cod_per_rider_minor',
          tx,
        );
        if (currentCashInHand + input.collectedAmountMinor > maxRiderCash) {
          throw new ForbiddenException({
            code: 'RIDER_COD_LIMIT_EXCEEDED',
            message: 'Rider outstanding COD cash limit exceeded. Hand over existing cash first.',
          });
        }

        const updated = await this.repo.updateLocalCod(
          rec.id,
          {
            collectedAmountMinor: input.collectedAmountMinor,
            status: LocalCodStatus.CASH_COLLECTED_BY_RIDER,
            collectIdempotencyKey: input.idempotencyKey,
          },
          tx,
        );

        const riderCashAcc = await this.ledger.getOrCreateAccount(
          LedgerAccountType.RIDER_CASH_IN_HAND,
          input.riderId,
          tx,
        );
        const unverifiedClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COD_UNVERIFIED_CLEARING,
          null,
          tx,
        );

        await this.ledger.postTransaction(
          {
            idempotencyKey: `cod_collect:${rec.id}`,
            txType: 'RIDER_COD_COLLECTED',
            referenceType: 'CodCollection',
            referenceId: rec.id,
            description: `Rider ${input.riderId} collected COD for job ${rec.deliveryJobId} (unverified)`,
            createdByActorId: input.riderId,
            entries: [
              {
                accountId: riderCashAcc.id,
                direction: LedgerEntryDirection.DEBIT,
                amountMinor: input.collectedAmountMinor,
              },
              {
                accountId: unverifiedClearing.id,
                direction: LedgerEntryDirection.CREDIT,
                amountMinor: input.collectedAmountMinor,
              },
            ],
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: input.riderId,
            actorRole: 'RIDER',
            action: 'COD_COLLECTED_BY_RIDER',
            resourceType: 'CodCollection',
            resourceId: rec.id,
            afterJson: {
              deliveryJobId: rec.deliveryJobId,
              amountMinor: input.collectedAmountMinor.toString(),
            },
          },
          tx,
        );

        return { record: updated, duplicatePrevented: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async submitRiderCashHandover(input: {
    riderId: string;
    collectionIds: string[];
    depositReference?: string;
  }): Promise<CashHandoverBatchRecord> {
    if (input.collectionIds.length === 0) {
      throw new BadRequestException({ code: 'EMPTY_HANDOVER', message: 'At least 1 COD collection required.' });
    }

    return this.txManager.runInTransaction(async (tx) => {
      let declaredTotalMinor = 0n;
      const items: LocalCodCollectionRecord[] = [];
      for (const id of input.collectionIds) {
        const rec = await this.repo.findLocalCodById(id, tx);
        if (!rec) throw new NotFoundException({ code: 'COD_NOT_FOUND', message: `Unknown COD ${id}` });
        if (rec.riderId !== input.riderId) {
          throw new ForbiddenException({
            code: 'RIDER_HANDOVER_ISOLATION_VIOLATION',
            message: 'Rider cannot include another rider COD collection in their handover batch.',
          });
        }
        if (
          rec.status !== LocalCodStatus.CASH_COLLECTED_BY_RIDER &&
          rec.status !== LocalCodStatus.CASH_HANDOVER_REJECTED &&
          rec.status !== LocalCodStatus.CASH_NOT_HANDED_OVER
        ) {
          throw new ConflictException({
            code: 'INVALID_COD_STATE_FOR_HANDOVER',
            message: `Collection ${id} is in status ${rec.status} and cannot be submitted.`,
          });
        }
        declaredTotalMinor += rec.collectedAmountMinor;
        items.push(rec);
      }

      const batch = await this.repo.createHandoverBatch(
        {
          batchCode: `CHB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          riderId: input.riderId,
          collectionIds: [...input.collectionIds],
          declaredTotalMinor,
          verifiedTotalMinor: null,
          shortageTotalMinor: 0n,
          status: 'SUBMITTED',
          rejectionReason: null,
          verifiedByAdminId: null,
        },
        tx,
      );

      for (const rec of items) {
        await this.repo.updateLocalCod(
          rec.id,
          {
            status: LocalCodStatus.CASH_HANDED_OVER_PENDING_VERIFY,
            handoverBatchId: batch.id,
          },
          tx,
        );
      }

      return batch;
    });
  }

  async rejectCashHandoverBatch(
    batchId: string,
    adminId: string,
    reason: string,
  ): Promise<CashHandoverBatchRecord> {
    return this.txManager.runInTransaction(async (tx) => {
      const batch = await this.repo.findHandoverBatchById(batchId, tx);
      if (!batch) throw new NotFoundException({ code: 'BATCH_NOT_FOUND', message: 'Handover batch not found.' });
      if (batch.status !== 'SUBMITTED') {
        throw new ConflictException({
          code: 'BATCH_NOT_SUBMITTED',
          message: 'Only SUBMITTED batches can be rejected.',
        });
      }

      for (const id of batch.collectionIds) {
        await this.repo.updateLocalCod(
          id,
          { status: LocalCodStatus.CASH_HANDOVER_REJECTED, handoverBatchId: null },
          tx,
        );
      }

      const updated = await this.repo.updateHandoverBatch(
        batch.id,
        { status: 'REJECTED', rejectionReason: reason, verifiedByAdminId: adminId },
        tx,
      );

      await this.audit.record(
        {
          actorId: adminId,
          actorRole: 'OPERATIONS_ADMIN',
          action: 'COD_HANDOVER_REJECTED',
          resourceType: 'CashHandoverBatch',
          resourceId: batch.id,
          afterJson: { reason },
        },
        tx,
      );

      return updated;
    });
  }

  async verifyCashHandoverBatch(input: {
    batchId: string;
    adminId: string;
    verifiedTotalMinor: bigint;
    releaseReserveImmediately?: boolean;
  }): Promise<CashHandoverBatchRecord> {
    assertNonNegativePaise(input.verifiedTotalMinor, 'verifiedTotalMinor');

    return this.txManager.runInTransaction(
      async (tx) => {
        const batch = await this.repo.findHandoverBatchById(input.batchId, tx);
        if (!batch) {
          throw new NotFoundException({ code: 'BATCH_NOT_FOUND', message: 'Handover batch not found.' });
        }
        if (batch.status !== 'SUBMITTED') {
          throw new ConflictException({ code: 'BATCH_ALREADY_PROCESSED', message: 'Batch already processed.' });
        }
        if (input.verifiedTotalMinor > batch.declaredTotalMinor) {
          throw new BadRequestException({
            code: 'OVERAGE_NOT_SUPPORTED',
            message: 'Verified cash cannot exceed declared batch total.',
          });
        }

        const shortage = batch.declaredTotalMinor - input.verifiedTotalMinor;
        const nextStatus = shortage > 0n ? 'SHORTAGE_DISPUTED' : 'VERIFIED';

        const companyCash = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COMPANY_CASH_OR_BANK,
          null,
          tx,
        );
        const riderCash = await this.ledger.getOrCreateAccount(
          LedgerAccountType.RIDER_CASH_IN_HAND,
          batch.riderId,
          tx,
        );
        const unverifiedClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COD_UNVERIFIED_CLEARING,
          null,
          tx,
        );
        const collectionClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
          null,
          tx,
        );

        const entries: Array<{ accountId: string; direction: LedgerEntryDirection; amountMinor: bigint }> =
          [];

        if (input.verifiedTotalMinor > 0n) {
          entries.push({
            accountId: companyCash.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: input.verifiedTotalMinor,
          });
        }
        if (shortage > 0n) {
          const shortageAcc = await this.ledger.getOrCreateAccount(
            LedgerAccountType.RIDER_CASH_SHORTAGE_RECEIVABLE,
            batch.riderId,
            tx,
          );
          entries.push({
            accountId: shortageAcc.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: shortage,
          });
        }

        entries.push({
          accountId: riderCash.id,
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: batch.declaredTotalMinor,
        });

        if (shortage === 0n) {
          entries.push(
            {
              accountId: unverifiedClearing.id,
              direction: LedgerEntryDirection.DEBIT,
              amountMinor: batch.declaredTotalMinor,
            },
            {
              accountId: collectionClearing.id,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: batch.declaredTotalMinor,
            },
          );
        }

        await this.ledger.postTransaction(
          {
            idempotencyKey: `cod_verify_batch:${batch.id}`,
            txType: shortage > 0n ? 'COD_HANDOVER_SHORTAGE' : 'COD_HANDOVER_VERIFIED',
            referenceType: 'CashHandoverBatch',
            referenceId: batch.id,
            description:
              shortage > 0n
                ? `Ops verified batch ${batch.batchCode} with shortage ${shortage.toString()} paise`
                : `Ops verified full cash handover batch ${batch.batchCode}`,
            createdByActorId: input.adminId,
            entries,
          },
          tx,
        );

        for (const id of batch.collectionIds) {
          const rec = (await this.repo.findLocalCodById(id, tx))!;
          if (shortage > 0n) {
            await this.repo.updateLocalCod(
              rec.id,
              {
                status: LocalCodStatus.CASH_SHORTAGE_DISPUTE,
                shortageAmountMinor: shortage,
              },
              tx,
            );
          } else {
            const verifiedRec = await this.repo.updateLocalCod(
              rec.id,
              {
                verifiedAmountMinor: rec.collectedAmountMinor,
                status: LocalCodStatus.CASH_VERIFIED_BY_OPS,
              },
              tx,
            );
            await this.allocateVerifiedCollectionToSellers(
              verifiedRec,
              input.adminId,
              Boolean(input.releaseReserveImmediately),
              tx,
            );
          }
        }

        const updatedBatch = await this.repo.updateHandoverBatch(
          batch.id,
          {
            verifiedTotalMinor: input.verifiedTotalMinor,
            shortageTotalMinor: shortage,
            verifiedByAdminId: input.adminId,
            status: nextStatus,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: input.adminId,
            actorRole: 'OPERATIONS_ADMIN',
            action: shortage > 0n ? 'COD_SHORTAGE_FLAGGED' : 'COD_HANDOVER_VERIFIED',
            resourceType: 'CashHandoverBatch',
            resourceId: batch.id,
            afterJson: {
              declaredTotalMinor: batch.declaredTotalMinor.toString(),
              verifiedTotalMinor: input.verifiedTotalMinor.toString(),
              shortageTotalMinor: shortage.toString(),
            },
          },
          tx,
        );

        return updatedBatch;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private async allocateVerifiedCollectionToSellers(
    rec: LocalCodCollectionRecord,
    adminId: string,
    releaseReserveImmediately: boolean,
    tx: PersistenceTx,
  ): Promise<void> {
    const collectionClearing = await this.ledger.getOrCreateAccount(
      LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
      null,
      tx,
    );
    const commissionRev = await this.ledger.getOrCreateAccount(
      LedgerAccountType.PLATFORM_COMMISSION_REV,
      null,
      tx,
    );
    const deliveryFeeRev = await this.ledger.getOrCreateAccount(
      LedgerAccountType.PLATFORM_DELIVERY_FEE_REV,
      null,
      tx,
    );

    const entries: Array<{ accountId: string; direction: LedgerEntryDirection; amountMinor: bigint }> =
      [
        {
          accountId: collectionClearing.id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: rec.verifiedAmountMinor,
        },
      ];

    let totalCommission = 0n;
    for (const a of rec.allocations) {
      const netSeller = a.itemSubtotalMinor - a.commissionMinor;
      totalCommission += a.commissionMinor;
      const sellerAcc = await this.ledger.getOrCreateAccount(
        LedgerAccountType.SELLER_PAYABLE,
        a.sellerId,
        tx,
      );
      entries.push({
        accountId: sellerAcc.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: netSeller,
      });

      const payable = (await this.repo.findPayableBySellerOrderId(a.sellerOrderId, tx))!;
      await this.repo.updatePayable(
        payable.id,
        {
          status: releaseReserveImmediately ? 'ELIGIBLE' : 'ON_HOLD_RESERVE',
          reserveCleared: releaseReserveImmediately,
        },
        tx,
      );
    }

    if (totalCommission > 0n) {
      entries.push({
        accountId: commissionRev.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: totalCommission,
      });
    }
    if (rec.deliveryFeeMinor > 0n) {
      entries.push({
        accountId: deliveryFeeRev.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: rec.deliveryFeeMinor,
      });
    }

    await this.ledger.postTransaction(
      {
        idempotencyKey: `cod_allocate:${rec.id}`,
        txType: 'COD_SELLER_ALLOCATION',
        referenceType: 'CodCollection',
        referenceId: rec.id,
        description: `Allocated Ops-verified COD collection ${rec.id} to seller payable accounts`,
        createdByActorId: adminId,
        entries,
      },
      tx,
    );

    if (releaseReserveImmediately) {
      await this.repo.updateLocalCod(
        rec.id,
        { status: LocalCodStatus.SELLER_PAYABLE_ELIGIBLE },
        tx,
      );
    }
  }

  /* ============================================================================
   * 2. THIRD-PARTY COURIER COD (7-STATE LIFECYCLE + MULTIPLE PARTIAL REMITTANCES)
   * ============================================================================ */

  async registerCourierCodExpected(input: {
    orderGroupId: string;
    sellerOrderId: string;
    sellerId: string;
    carrierShipmentId: string;
    carrierCode?: string;
    awbNumber: string;
    itemSubtotalMinor: bigint;
    shippingFeeMinor: bigint;
    commissionMinor: bigint;
  }): Promise<CourierCodAccountRecord> {
    const expectedCodMinor = input.itemSubtotalMinor + input.shippingFeeMinor;

    return this.txManager.runInTransaction(async (tx) => {
      if (await this.repo.findCourierCodByShipmentId(input.carrierShipmentId, tx)) {
        throw new ConflictException({
          code: 'DUPLICATE_CARRIER_SHIPMENT_COD',
          message: 'Courier COD account already exists for this shipment.',
        });
      }

      const acc = await this.repo.createCourierCod(
        {
          orderGroupId: input.orderGroupId,
          sellerOrderId: input.sellerOrderId,
          sellerId: input.sellerId,
          carrierShipmentId: input.carrierShipmentId,
          carrierCode: input.carrierCode ?? 'MOCK_CARRIER',
          awbNumber: input.awbNumber,
          expectedCodMinor,
          shippingFeeMinor: input.shippingFeeMinor,
          commissionMinor: input.commissionMinor,
          reportedCollectedMinor: 0n,
          totalRemittedGrossMinor: 0n,
          totalDeductionsMinor: 0n,
          totalBankCreditMinor: 0n,
          outstandingMinor: expectedCodMinor,
          status: CourierCodStatus.COURIER_COD_EXPECTED,
          remittanceDueAtMs: null,
          processedWebhookEventIds: [],
        },
        tx,
      );

      await this.createPendingPayable(
        input.orderGroupId,
        {
          sellerOrderId: input.sellerOrderId,
          sellerId: input.sellerId,
          itemSubtotalMinor: input.itemSubtotalMinor,
          commissionMinor: input.commissionMinor,
        },
        tx,
      );

      return acc;
    });
  }

  async recordCourierDeliveryWebhook(input: {
    carrierShipmentId: string;
    externalEventId: string;
    reportedCollectedMinor: bigint;
    remittanceCycleDays?: number;
  }): Promise<{ account: CourierCodAccountRecord; duplicateIgnored: boolean }> {
    return this.txManager.runInTransaction(async (tx) => {
      const acc = await this.repo.findCourierCodByShipmentId(input.carrierShipmentId, tx);
      if (!acc) {
        throw new NotFoundException({
          code: 'COURIER_COD_NOT_FOUND',
          message: 'Courier COD account not found.',
        });
      }

      if (acc.processedWebhookEventIds.includes(input.externalEventId)) {
        return { account: acc, duplicateIgnored: true };
      }

      const nextWebhookIds = [...acc.processedWebhookEventIds, input.externalEventId];
      if (acc.status === CourierCodStatus.COURIER_COD_EXPECTED) {
        const dueAtMs = Date.now() + (input.remittanceCycleDays ?? 5) * 86_400_000;
        const updated = await this.repo.updateCourierCod(
          acc.id,
          {
            reportedCollectedMinor: input.reportedCollectedMinor,
            status: CourierCodStatus.COURIER_REMITTANCE_PENDING,
            remittanceDueAtMs: dueAtMs,
            processedWebhookEventIds: nextWebhookIds,
          },
          tx,
        );

        const courierReceivable = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COURIER_COD_RECEIVABLE,
          acc.carrierShipmentId,
          tx,
        );
        const unverified = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COD_UNVERIFIED_CLEARING,
          null,
          tx,
        );
        await this.ledger.postTransaction(
          {
            idempotencyKey: `courier_deliv:${acc.carrierShipmentId}`,
            txType: 'COURIER_COD_REPORTED_COLLECTED',
            referenceType: 'CourierCodAccount',
            referenceId: acc.id,
            description: `Courier reported COD collected for ${acc.awbNumber} (awaiting bank remittance)`,
            entries: [
              {
                accountId: courierReceivable.id,
                direction: LedgerEntryDirection.DEBIT,
                amountMinor: input.reportedCollectedMinor,
              },
              {
                accountId: unverified.id,
                direction: LedgerEntryDirection.CREDIT,
                amountMinor: input.reportedCollectedMinor,
              },
            ],
          },
          tx,
        );

        return { account: updated, duplicateIgnored: false };
      }

      const updated = await this.repo.updateCourierCod(
        acc.id,
        { processedWebhookEventIds: nextWebhookIds },
        tx,
      );
      return { account: updated, duplicateIgnored: false };
    });
  }

  /**
   * Records a legitimate partial OR final courier bank remittance transaction atomically.
   * Supports MULTIPLE remittance transactions per carrierShipmentId!
   */
  async recordCourierRemittance(input: {
    carrierShipmentId: string;
    providerRemittanceRef: string;
    idempotencyKey: string;
    bankUtr: string;
    remittedGrossMinor: bigint;
    deductionsMinor: bigint;
    adminId: string;
    releaseReserveOnFullReconcile?: boolean;
  }): Promise<{
    account: CourierCodAccountRecord;
    tx: CourierRemittanceTxRecord;
    duplicatePrevented: boolean;
  }> {
    assertPositivePaise(input.remittedGrossMinor, 'remittedGrossMinor');
    assertNonNegativePaise(input.deductionsMinor, 'deductionsMinor');
    if (input.deductionsMinor > input.remittedGrossMinor) {
      throw new BadRequestException({
        code: 'INVALID_DEDUCTIONS',
        message: 'Courier deductions cannot exceed remitted gross amount.',
      });
    }

    return this.txManager.runInTransaction(
      async (tx) => {
        const acc = await this.repo.findCourierCodByShipmentId(input.carrierShipmentId, tx);
        if (!acc) {
          throw new NotFoundException({
            code: 'COURIER_COD_NOT_FOUND',
            message: 'Courier COD account not found.',
          });
        }

        const existingByIdem = await this.repo.findCourierRemittanceByIdempotencyKey(
          input.idempotencyKey,
          tx,
        );
        if (existingByIdem) {
          return { account: acc, tx: existingByIdem, duplicatePrevented: true };
        }

        if (await this.repo.existsCourierRemittanceByProviderRef(input.providerRemittanceRef, tx)) {
          throw new ConflictException({
            code: 'DUPLICATE_PROVIDER_REMITTANCE_REF',
            message: `Remittance ref ${input.providerRemittanceRef} already processed.`,
          });
        }

        if (input.remittedGrossMinor > acc.outstandingMinor) {
          throw new BadRequestException({
            code: 'REMITTANCE_EXCEEDS_OUTSTANDING',
            message: 'Remittance exceeds remaining outstanding courier COD balance.',
          });
        }

        const bankCreditMinor = input.remittedGrossMinor - input.deductionsMinor;
        const remitTx = await this.repo.createCourierRemittance(
          {
            courierCodAccountId: acc.id,
            carrierShipmentId: acc.carrierShipmentId,
            providerRemittanceRef: input.providerRemittanceRef,
            idempotencyKey: input.idempotencyKey,
            bankUtr: input.bankUtr,
            remittedGrossMinor: input.remittedGrossMinor,
            deductionsMinor: input.deductionsMinor,
            bankCreditMinor,
            reconciledByAdminId: input.adminId,
          },
          tx,
        );

        const nextGross = acc.totalRemittedGrossMinor + input.remittedGrossMinor;
        const nextDeductions = acc.totalDeductionsMinor + input.deductionsMinor;
        const nextBankCredit = acc.totalBankCreditMinor + bankCreditMinor;
        const nextOutstanding = acc.expectedCodMinor - nextGross;
        const nextStatus =
          nextOutstanding > 0n
            ? CourierCodStatus.COURIER_PARTIALLY_REMITTED
            : CourierCodStatus.COURIER_REMITTANCE_RECONCILED;

        const updatedAcc = await this.repo.updateCourierCod(
          acc.id,
          {
            totalRemittedGrossMinor: nextGross,
            totalDeductionsMinor: nextDeductions,
            totalBankCreditMinor: nextBankCredit,
            outstandingMinor: nextOutstanding,
            status: nextStatus,
          },
          tx,
        );

        const companyBank = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COMPANY_CASH_OR_BANK,
          null,
          tx,
        );
        const carrierExpense = await this.ledger.getOrCreateAccount(
          LedgerAccountType.PLATFORM_CARRIER_EXPENSE,
          null,
          tx,
        );
        const unverified = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COD_UNVERIFIED_CLEARING,
          null,
          tx,
        );
        const courierReceivable = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COURIER_COD_RECEIVABLE,
          acc.carrierShipmentId,
          tx,
        );
        const collectionClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
          null,
          tx,
        );

        const entries: Array<{ accountId: string; direction: LedgerEntryDirection; amountMinor: bigint }> =
          [];
        if (bankCreditMinor > 0n) {
          entries.push({
            accountId: companyBank.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: bankCreditMinor,
          });
        }
        if (input.deductionsMinor > 0n) {
          entries.push({
            accountId: carrierExpense.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: input.deductionsMinor,
          });
        }
        entries.push(
          {
            accountId: unverified.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: input.remittedGrossMinor,
          },
          {
            accountId: courierReceivable.id,
            direction: LedgerEntryDirection.CREDIT,
            amountMinor: input.remittedGrossMinor,
          },
          {
            accountId: collectionClearing.id,
            direction: LedgerEntryDirection.CREDIT,
            amountMinor: input.remittedGrossMinor,
          },
        );

        await this.ledger.postTransaction(
          {
            idempotencyKey: `courier_remit:${remitTx.id}`,
            txType: 'COURIER_COD_REMITTED',
            referenceType: 'CourierRemittanceTransaction',
            referenceId: remitTx.id,
            description: `Courier remittance ${remitTx.providerRemittanceRef} (UTR ${remitTx.bankUtr})`,
            createdByActorId: input.adminId,
            entries,
          },
          tx,
        );

        if (nextOutstanding === 0n) {
          const sellerAcc = await this.ledger.getOrCreateAccount(
            LedgerAccountType.SELLER_PAYABLE,
            acc.sellerId,
            tx,
          );
          const commissionRev = await this.ledger.getOrCreateAccount(
            LedgerAccountType.PLATFORM_COMMISSION_REV,
            null,
            tx,
          );
          const deliveryFeeRev = await this.ledger.getOrCreateAccount(
            LedgerAccountType.PLATFORM_DELIVERY_FEE_REV,
            null,
            tx,
          );

          const payable = (await this.repo.findPayableBySellerOrderId(acc.sellerOrderId, tx))!;
          const allocEntries: Array<{
            accountId: string;
            direction: LedgerEntryDirection;
            amountMinor: bigint;
          }> = [
            {
              accountId: collectionClearing.id,
              direction: LedgerEntryDirection.DEBIT,
              amountMinor: acc.expectedCodMinor,
            },
            {
              accountId: sellerAcc.id,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: payable.netPayableMinor,
            },
          ];
          if (acc.commissionMinor > 0n) {
            allocEntries.push({
              accountId: commissionRev.id,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: acc.commissionMinor,
            });
          }
          if (acc.shippingFeeMinor > 0n) {
            allocEntries.push({
              accountId: deliveryFeeRev.id,
              direction: LedgerEntryDirection.CREDIT,
              amountMinor: acc.shippingFeeMinor,
            });
          }

          await this.ledger.postTransaction(
            {
              idempotencyKey: `courier_alloc:${acc.id}`,
              txType: 'COURIER_COD_SELLER_ALLOCATION',
              referenceType: 'CourierCodAccount',
              referenceId: acc.id,
              description: `Allocated reconciled courier COD ${acc.awbNumber} to Seller ${acc.sellerId}`,
              createdByActorId: input.adminId,
              entries: allocEntries,
            },
            tx,
          );

          await this.repo.updatePayable(
            payable.id,
            {
              status: input.releaseReserveOnFullReconcile ? 'ELIGIBLE' : 'ON_HOLD_RESERVE',
              reserveCleared: Boolean(input.releaseReserveOnFullReconcile),
            },
            tx,
          );
        }

        await this.audit.record(
          {
            actorId: input.adminId,
            actorRole: 'FINANCE_ADMIN',
            action: 'COURIER_REMITTANCE_RECORDED',
            resourceType: 'CourierRemittanceTransaction',
            resourceId: remitTx.id,
            afterJson: {
              carrierShipmentId: acc.carrierShipmentId,
              providerRemittanceRef: remitTx.providerRemittanceRef,
              remittedGrossMinor: remitTx.remittedGrossMinor.toString(),
              outstandingMinor: nextOutstanding.toString(),
              status: nextStatus,
            },
          },
          tx,
        );

        return { account: updatedAcc, tx: remitTx, duplicatePrevented: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async flagDelayedCourierRemittance(
    carrierShipmentId: string,
    nowMs = Date.now(),
  ): Promise<CourierCodAccountRecord> {
    return this.txManager.runInTransaction(async (tx) => {
      const acc = await this.repo.findCourierCodByShipmentId(carrierShipmentId, tx);
      if (!acc) throw new NotFoundException({ code: 'COURIER_COD_NOT_FOUND', message: 'Not found.' });
      if (acc.outstandingMinor > 0n && acc.remittanceDueAtMs !== null && nowMs > acc.remittanceDueAtMs) {
        return this.repo.updateCourierCod(
          acc.id,
          { status: CourierCodStatus.COURIER_REMITTANCE_DISPUTED },
          tx,
        );
      }
      return acc;
    });
  }

  /* ============================================================================
   * 3. REFUNDS & MAKER-CHECKER SELLER SETTLEMENTS
   * ============================================================================ */

  async processPartialRefundAfterCollection(input: {
    sellerOrderId: string;
    refundAmountMinor: bigint;
    idempotencyKey: string;
    adminId: string;
  }): Promise<SellerPayableRecord> {
    assertPositivePaise(input.refundAmountMinor, 'refundAmountMinor');

    return this.txManager.runInTransaction(
      async (tx) => {
        const payable = await this.repo.findPayableBySellerOrderId(input.sellerOrderId, tx);
        if (!payable) {
          throw new NotFoundException({ code: 'PAYABLE_NOT_FOUND', message: 'Seller payable not found.' });
        }
        if (input.refundAmountMinor > payable.netPayableMinor) {
          throw new BadRequestException({
            code: 'REFUND_EXCEEDS_PAYABLE',
            message: 'Partial refund exceeds net seller payable.',
          });
        }

        const sellerAcc = await this.ledger.getOrCreateAccount(
          LedgerAccountType.SELLER_PAYABLE,
          payable.sellerId,
          tx,
        );
        const refundClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.REFUND_CLEARING,
          null,
          tx,
        );
        await this.ledger.postTransaction(
          {
            idempotencyKey: `refund:${input.idempotencyKey}`,
            txType: 'PARTIAL_REFUND_POST_COLLECTION',
            referenceType: 'SellerOrder',
            referenceId: input.sellerOrderId,
            description: `Partial refund for sellerOrder ${input.sellerOrderId}`,
            createdByActorId: input.adminId,
            entries: [
              {
                accountId: sellerAcc.id,
                direction: LedgerEntryDirection.DEBIT,
                amountMinor: input.refundAmountMinor,
              },
              {
                accountId: refundClearing.id,
                direction: LedgerEntryDirection.CREDIT,
                amountMinor: input.refundAmountMinor,
              },
            ],
          },
          tx,
        );

        const updated = await this.repo.updatePayable(
          payable.id,
          {
            refundsDeductedMinor: payable.refundsDeductedMinor + input.refundAmountMinor,
            netPayableMinor: payable.netPayableMinor - input.refundAmountMinor,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: input.adminId,
            actorRole: 'FINANCE_ADMIN',
            action: 'PARTIAL_REFUND_POSTED',
            resourceType: 'SellerPayable',
            resourceId: payable.id,
            afterJson: {
              refundAmountMinor: input.refundAmountMinor.toString(),
              remainingNetPayableMinor: updated.netPayableMinor.toString(),
            },
          },
          tx,
        );

        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async releasePayableReserve(sellerOrderId: string): Promise<SellerPayableRecord> {
    return this.txManager.runInTransaction(async (tx) => {
      const payable = await this.repo.findPayableBySellerOrderId(sellerOrderId, tx);
      if (!payable) throw new NotFoundException({ code: 'PAYABLE_NOT_FOUND', message: 'Payable not found.' });
      if (payable.status !== 'ON_HOLD_RESERVE') {
        throw new ConflictException({
          code: 'PAYABLE_NOT_IN_RESERVE',
          message: `Payable status is ${payable.status}; verified collection is required first.`,
        });
      }
      return this.repo.updatePayable(
        payable.id,
        { reserveCleared: true, status: 'ELIGIBLE' },
        tx,
      );
    });
  }

  /**
   * MAKER step: Finance Admin A drafts settlement strictly from ELIGIBLE verified payables.
   */
  async createSellerSettlementBatch(input: {
    sellerId: string;
    sellerOrderIds: string[];
    createdByAdminId: string;
    idempotencyKey: string;
  }): Promise<{ settlement: SellerSettlementRecord; duplicatePrevented: boolean }> {
    return this.txManager.runInTransaction(
      async (tx) => {
        const existing = await this.repo.findSettlementByIdempotencyKey(input.idempotencyKey, tx);
        if (existing) {
          return { settlement: existing, duplicatePrevented: true };
        }

        let totalNetMinor = 0n;
        const lockedPayables: SellerPayableRecord[] = [];
        for (const soId of input.sellerOrderIds) {
          const p = await this.repo.findPayableBySellerOrderId(soId, tx);
          if (!p || p.sellerId !== input.sellerId) {
            throw new NotFoundException({
              code: 'PAYABLE_NOT_FOUND',
              message: `Payable ${soId} not found for seller.`,
            });
          }
          if (p.status !== 'ELIGIBLE' || !p.reserveCleared) {
            throw new ForbiddenException({
              code: 'PAYABLE_NOT_ELIGIBLE',
              message: `SellerOrder ${soId} is in status ${p.status}; only verified, reserve-cleared payables can be settled.`,
            });
          }
          if (p.settlementId !== null) {
            throw new ConflictException({
              code: 'PAYABLE_ALREADY_IN_SETTLEMENT',
              message: `SellerOrder ${soId} is already assigned to settlement ${p.settlementId}.`,
            });
          }
          totalNetMinor += p.netPayableMinor;
          lockedPayables.push(p);
        }

        assertPositivePaise(totalNetMinor, 'totalNetMinor');

        const settlement = await this.repo.createSettlement(
          {
            batchCode: `SET-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
            sellerId: input.sellerId,
            idempotencyKey: input.idempotencyKey,
            payableIds: lockedPayables.map((p) => p.id),
            totalNetMinor,
            status: SellerSettlementStatus.PENDING_APPROVAL,
            createdByAdminId: input.createdByAdminId,
            approvedByAdminId: null,
            payoutProviderRef: null,
            ledgerTransactionId: null,
            failureReason: null,
          },
          tx,
        );

        for (const p of lockedPayables) {
          await this.repo.updatePayable(p.id, { settlementId: settlement.id }, tx);
        }

        await this.audit.record(
          {
            actorId: input.createdByAdminId,
            actorRole: 'FINANCE_ADMIN',
            action: 'SELLER_SETTLEMENT_CREATED',
            resourceType: 'SellerSettlement',
            resourceId: settlement.id,
            afterJson: {
              sellerId: settlement.sellerId,
              totalNetMinor: settlement.totalNetMinor.toString(),
            },
          },
          tx,
        );

        return { settlement, duplicatePrevented: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * CHECKER step: Distinct Admin approves settlement & executes MockPayoutAdapter.
   * Split into 2 atomic DB phases around external payout call so no DB locks are held across I/O:
   *   Tx1: Lock & transition PENDING_APPROVAL -> DISBURSING (enforcing Maker !== Checker).
   *   External: MockPayoutAdapter.disburse() with deterministic idempotency key.
   *   Tx2: Finalize COMPLETED + Ledger + Payables SETTLED + Audit, OR FAILED + release Payables + Audit.
   */
  async approveAndDisburseSettlement(input: {
    settlementId: string;
    approvedByAdminId: string;
    forceMockFailure?: boolean;
  }): Promise<SellerSettlementRecord> {
    const disbursing = await this.txManager.runInTransaction(
      async (tx) => {
        const s = await this.repo.findSettlementById(input.settlementId, tx);
        if (!s) throw new NotFoundException({ code: 'SETTLEMENT_NOT_FOUND', message: 'Settlement not found.' });
        if (s.status !== SellerSettlementStatus.PENDING_APPROVAL) {
          throw new ConflictException({
            code: 'SETTLEMENT_NOT_PENDING_APPROVAL',
            message: `Settlement status is ${s.status}.`,
          });
        }
        if (input.approvedByAdminId === s.createdByAdminId) {
          throw new ForbiddenException({
            code: 'MAKER_CHECKER_VIOLATION',
            message: 'An administrator cannot approve their own financial settlement batch.',
          });
        }
        return this.repo.updateSettlement(
          s.id,
          {
            approvedByAdminId: input.approvedByAdminId,
            status: SellerSettlementStatus.DISBURSING,
          },
          tx,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    const payoutResult = await this.payoutAdapter.disburse({
      settlementId: disbursing.id,
      beneficiaryId: disbursing.sellerId,
      amountMinor: disbursing.totalNetMinor,
      idempotencyKey: `payout:${disbursing.id}`,
      forceFail: input.forceMockFailure,
    });

    return this.txManager.runInTransaction(
      async (tx) => {
        const linkedPayables = await this.repo.findPayablesBySettlementId(disbursing.id, tx);

        if (payoutResult.status !== 'COMPLETED') {
          const failureReason = payoutResult.failureReason ?? 'PAYOUT_PROVIDER_FAILED';
          const failed = await this.repo.updateSettlement(
            disbursing.id,
            { status: SellerSettlementStatus.FAILED, failureReason },
            tx,
          );
          for (const p of linkedPayables) {
            await this.repo.updatePayable(p.id, { settlementId: null }, tx);
          }
          await this.audit.record(
            {
              actorId: input.approvedByAdminId,
              actorRole: 'FINANCE_ADMIN',
              action: 'SELLER_SETTLEMENT_FAILED',
              resourceType: 'SellerSettlement',
              resourceId: disbursing.id,
              afterJson: { failureReason },
            },
            tx,
          );
          return failed;
        }

        const sellerAcc = await this.ledger.getOrCreateAccount(
          LedgerAccountType.SELLER_PAYABLE,
          disbursing.sellerId,
          tx,
        );
        const payoutClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.PAYOUT_DISBURSEMENT_CLEARING,
          null,
          tx,
        );
        const { transaction } = await this.ledger.postTransaction(
          {
            idempotencyKey: `settle_payout:${disbursing.id}`,
            txType: 'SELLER_SETTLEMENT_DISBURSED',
            referenceType: 'SellerSettlement',
            referenceId: disbursing.id,
            description: `Disbursed seller settlement ${disbursing.batchCode} (ref ${payoutResult.providerRef})`,
            createdByActorId: input.approvedByAdminId,
            entries: [
              {
                accountId: sellerAcc.id,
                direction: LedgerEntryDirection.DEBIT,
                amountMinor: disbursing.totalNetMinor,
              },
              {
                accountId: payoutClearing.id,
                direction: LedgerEntryDirection.CREDIT,
                amountMinor: disbursing.totalNetMinor,
              },
            ],
          },
          tx,
        );

        const completed = await this.repo.updateSettlement(
          disbursing.id,
          {
            status: SellerSettlementStatus.COMPLETED,
            payoutProviderRef: payoutResult.providerRef,
            ledgerTransactionId: transaction.id,
          },
          tx,
        );

        for (const p of linkedPayables) {
          await this.repo.updatePayable(p.id, { status: 'SETTLED' }, tx);
        }

        await this.audit.record(
          {
            actorId: input.approvedByAdminId,
            actorRole: 'FINANCE_ADMIN',
            action: 'SELLER_SETTLEMENT_COMPLETED',
            resourceType: 'SellerSettlement',
            resourceId: disbursing.id,
            afterJson: {
              providerRef: completed.payoutProviderRef,
              totalNetMinor: disbursing.totalNetMinor.toString(),
            },
          },
          tx,
        );

        return completed;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async getPayable(sellerOrderId: string): Promise<SellerPayableRecord | null> {
    return this.repo.findPayableBySellerOrderId(sellerOrderId);
  }

  async getLocalCod(deliveryJobId: string): Promise<LocalCodCollectionRecord | null> {
    return this.repo.findLocalCodByJobId(deliveryJobId);
  }

  async getCourierCod(carrierShipmentId: string): Promise<CourierCodAccountRecord | null> {
    return this.repo.findCourierCodByShipmentId(carrierShipmentId);
  }

  private async createPendingPayable(
    orderGroupId: string,
    a: SellerAllocationInput,
    tx: PersistenceTx,
  ): Promise<SellerPayableRecord> {
    return this.repo.createPayable(
      {
        orderGroupId,
        sellerOrderId: a.sellerOrderId,
        sellerId: a.sellerId,
        grossMinor: a.itemSubtotalMinor,
        commissionMinor: a.commissionMinor,
        refundsDeductedMinor: 0n,
        netPayableMinor: a.itemSubtotalMinor - a.commissionMinor,
        status: 'PENDING_VERIFICATION',
        reserveCleared: false,
        settlementId: null,
      },
      tx,
    );
  }
}
