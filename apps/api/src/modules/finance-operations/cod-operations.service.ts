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
  CodCollectionExceptionType,
  DeliveryJobStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LocalCodStatus,
  PermissionCode,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  COD_SETTLEMENT_REPOSITORY,
  ICodAndSettlementRepository,
  PersistenceTx,
} from '../../persistence/repositories/interfaces';
import {
  DELIVERY_DISPATCH_REPOSITORY,
  IDeliveryDispatchRepository,
  IRiderManagementRepository,
  RIDER_MANAGEMENT_REPOSITORY,
} from '../../persistence/repositories/phase5.interfaces';
import {
  IPhase6FinanceRepository,
  PersistedPhase6CodCollection,
  PersistedPhase6HandoverBatch,
  PHASE6_FINANCE_REPOSITORY,
} from '../../persistence/repositories/phase6.interfaces';
import { AuditService } from '../audit/audit.module';
import { FinancialLedgerService } from '../financial-foundation/ledger.service';
import { OutboxService } from '../outbox/outbox.module';
import { RiskLimitsService } from '../risk-limits/risk-limits.module';
import { IObjectStorageAdapter, OBJECT_STORAGE_ADAPTER } from '../storage/storage.module';

export function serializeCodCollection(c: PersistedPhase6CodCollection) {
  return {
    id: c.id,
    orderGroupId: c.orderGroupId,
    fulfilmentGroupId: c.fulfilmentGroupId,
    deliveryJobId: c.deliveryJobId,
    riderId: c.riderId,
    idempotencyKey: c.idempotencyKey,
    collectionReference: c.collectionReference,
    expectedAmountMinor: c.expectedAmountMinor.toString(),
    deliveryFeeMinor: c.deliveryFeeMinor.toString(),
    collectedAmountMinor: c.collectedAmountMinor.toString(),
    verifiedAmountMinor: c.verifiedAmountMinor.toString(),
    shortageAmountMinor: c.shortageAmountMinor.toString(),
    exceptionType: c.exceptionType,
    exceptionNote: c.exceptionNote,
    disputeEscalated: c.disputeEscalated,
    disputeEscalationNote: c.disputeEscalationNote,
    allocations: c.allocations.map((a) => ({
      sellerOrderId: a.sellerOrderId,
      sellerId: a.sellerId,
      itemSubtotalMinor: a.itemSubtotalMinor.toString(),
      commissionMinor: a.commissionMinor.toString(),
    })),
    cancelled: c.cancelled,
    status: c.status,
    handoverBatchId: c.handoverBatchId,
    collectedAt: c.collectedAt,
    verifiedAt: c.verifiedAt,
    version: c.version,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export function serializeHandoverBatch(b: PersistedPhase6HandoverBatch) {
  return {
    id: b.id,
    batchCode: b.batchCode,
    idempotencyKey: b.idempotencyKey,
    riderId: b.riderId,
    collectionIds: b.collectionIds,
    declaredTotalMinor: b.declaredTotalMinor.toString(),
    verifiedTotalMinor: b.verifiedTotalMinor !== null ? b.verifiedTotalMinor.toString() : null,
    shortageTotalMinor: b.shortageTotalMinor.toString(),
    status: b.status,
    depositReference: b.depositReference,
    evidenceObjectKey: b.evidenceObjectKey,
    rejectionReason: b.rejectionReason,
    escalationStatus: b.escalationStatus,
    escalationNote: b.escalationNote,
    verifiedByAdminId: b.verifiedByAdminId,
    verifiedAt: b.verifiedAt,
    version: b.version,
    createdAt: b.createdAt,
  };
}

@Injectable()
export class CodOperationsService {
  constructor(
    @Inject(PHASE6_FINANCE_REPOSITORY) private readonly financeRepo: IPhase6FinanceRepository,
    @Inject(COD_SETTLEMENT_REPOSITORY) private readonly codRepo: ICodAndSettlementRepository,
    @Inject(RIDER_MANAGEMENT_REPOSITORY) private readonly riderRepo: IRiderManagementRepository,
    @Inject(DELIVERY_DISPATCH_REPOSITORY) private readonly dispatchRepo: IDeliveryDispatchRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(FinancialLedgerService) private readonly ledger: FinancialLedgerService,
    @Inject(RiskLimitsService) private readonly riskLimits: RiskLimitsService,
    @Inject(OBJECT_STORAGE_ADAPTER) private readonly storage: IObjectStorageAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  private assertCanReadOpsOrFinance(principal: AuthenticatedPrincipal): void {
    const perms = new Set(principal.permissions);
    if (
      !perms.has(PermissionCode.OPS_COD_VERIFY) &&
      !perms.has(PermissionCode.FINANCE_LEDGER_READ)
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Operations COD or Finance Ledger permission is required.',
      });
    }
  }

  private async resolveRiderProfile(principal: AuthenticatedPrincipal, tx?: PersistenceTx) {
    const rider = await this.riderRepo.findRiderByUserId(principal.sub, tx);
    if (!rider) {
      throw new ForbiddenException({
        code: 'RIDER_PROFILE_REQUIRED',
        message: 'Authenticated account does not have an active rider profile.',
      });
    }
    return rider;
  }

  /* ============================================================================
   * 1. RIDER COD COLLECTION & HANDOVER WORKFLOWS
   * ============================================================================ */

  async getRiderCodSummary(principal: AuthenticatedPrincipal) {
    const rider = await this.resolveRiderProfile(principal);
    const riderJobs = await this.dispatchRepo.listJobsPaginated(
      { riderProfileId: rider.id },
      parsePaginationQuery({ page: 1, limit: 100 }, ['createdAt', 'status', 'priority'], 'createdAt'),
    );
    const jobIds = riderJobs.items.map((j) => j.id);
    const collections = await this.financeRepo.listCodCollections(
      { riderId: rider.id, deliveryJobIds: jobIds },
      parsePaginationQuery(
        { page: 1, limit: 100 },
        ['createdAt', 'expectedAmountMinor', 'status'],
        'createdAt',
      ),
    );

    let customerCashExpectedPendingMinor = 0n;
    let customerCashCollectedTotalMinor = 0n;
    let cashHeldByRiderMinor = 0n;
    let cashSubmittedForHandoverMinor = 0n;
    let cashVerifiedByOpsMinor = 0n;
    let shortageDisputedMinor = 0n;

    for (const c of collections.items) {
      if (c.cancelled) continue;
      if (c.status === LocalCodStatus.COD_AMOUNT_DUE) {
        customerCashExpectedPendingMinor += c.expectedAmountMinor;
      }
      customerCashCollectedTotalMinor += c.collectedAmountMinor;
      if (
        c.status === LocalCodStatus.CASH_COLLECTED_BY_RIDER ||
        c.status === LocalCodStatus.CASH_HANDOVER_REJECTED
      ) {
        cashHeldByRiderMinor += c.collectedAmountMinor;
      }
      if (c.status === LocalCodStatus.CASH_HANDED_OVER_PENDING_VERIFY) {
        cashSubmittedForHandoverMinor += c.collectedAmountMinor;
      }
      cashVerifiedByOpsMinor += c.verifiedAmountMinor;
      shortageDisputedMinor += c.shortageAmountMinor;
    }

    const maxRiderCashLimitMinor = await this.riskLimits.getLimitBigInt(
      'max_outstanding_cod_per_rider_minor',
    );

    return {
      riderProfileId: rider.id,
      riderCode: rider.riderCode,
      riderName: rider.fullName,
      isRiderIncome: false,
      disclaimer:
        'Customer cash collected on COD deliveries belongs to DeliveryCaptain operations and marketplace sellers. It is NOT rider income, wages, or payout balance.',
      customerCashExpectedPendingMinor: customerCashExpectedPendingMinor.toString(),
      customerCashCollectedTotalMinor: customerCashCollectedTotalMinor.toString(),
      cashHeldByRiderMinor: cashHeldByRiderMinor.toString(),
      cashSubmittedForHandoverMinor: cashSubmittedForHandoverMinor.toString(),
      cashVerifiedByOpsMinor: cashVerifiedByOpsMinor.toString(),
      shortageDisputedMinor: shortageDisputedMinor.toString(),
      maxOutstandingCodLimitMinor: maxRiderCashLimitMinor.toString(),
      collectionsCount: collections.pagination.total,
    };
  }

  async listRiderCodCollections(
    principal: AuthenticatedPrincipal,
    query: { status?: LocalCodStatus; page?: unknown; limit?: unknown },
  ) {
    const rider = await this.resolveRiderProfile(principal);
    const riderJobs = await this.dispatchRepo.listJobsPaginated(
      { riderProfileId: rider.id },
      parsePaginationQuery({ page: 1, limit: 100 }, ['createdAt', 'status', 'priority'], 'createdAt'),
    );
    const jobIds = riderJobs.items.map((j) => j.id);
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'expectedAmountMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listCodCollections(
      { riderId: rider.id, deliveryJobIds: jobIds, status: query.status },
      pagination,
    );

    return {
      ...page,
      items: page.items.map((c) => {
        const serialized = serializeCodCollection(c);
        // Never expose seller commission internals to riders!
        return {
          ...serialized,
          allocations: undefined,
          collectionInstructions:
            c.status === LocalCodStatus.COD_AMOUNT_DUE
              ? `Collect exactly Rs ${(Number(c.expectedAmountMinor) / 100).toFixed(2)} for this delivery job only. Verify customer delivery OTP before confirming collection.`
              : 'Customer cash recorded for this delivery job.',
        };
      }),
    };
  }

  async collectRiderCod(
    principal: AuthenticatedPrincipal,
    deliveryJobId: string,
    input: {
      collectedAmountMinor: string;
      exceptionType: CodCollectionExceptionType;
      exceptionNote?: string;
      allowPartialByPolicy: boolean;
      idempotencyKey: string;
    },
  ) {
    const collectedMinor = BigInt(input.collectedAmountMinor);
    assertNonNegativePaise(collectedMinor, 'collectedAmountMinor');

    return this.txManager.runInTransaction(
      async (tx) => {
        const rider = await this.resolveRiderProfile(principal, tx);

        // 1. Idempotency check
        const replayed = await this.financeRepo.findCodByIdempotencyKey(input.idempotencyKey, tx);
        if (replayed) {
          if (replayed.deliveryJobId !== deliveryJobId || replayed.riderId !== rider.id) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_CONFLICT',
              message: 'Idempotency key already used for a different COD collection.',
            });
          }
          return {
            collection: { ...serializeCodCollection(replayed), allocations: undefined },
            duplicatePrevented: true,
          };
        }

        // 2. Verify DeliveryJob ownership & OTP/status
        const job = await this.dispatchRepo.findJobById(deliveryJobId, tx);
        if (!job) {
          throw new NotFoundException({
            code: 'DELIVERY_JOB_NOT_FOUND',
            message: `Delivery job ${deliveryJobId} not found.`,
          });
        }
        if (job.riderProfileId !== rider.id) {
          throw new ForbiddenException({
            code: 'RIDER_OWNERSHIP_MISMATCH',
            message: 'A rider may ONLY collect COD for their own assigned delivery job.',
          });
        }

        const cod = await this.financeRepo.findCodByDeliveryJobId(deliveryJobId, tx);
        if (!cod) {
          throw new NotFoundException({
            code: 'COD_NOT_FOUND',
            message: `No COD collection obligation exists for delivery job ${deliveryJobId}.`,
          });
        }
        if (cod.cancelled) {
          throw new ConflictException({
            code: 'COD_CANCELLED',
            message: 'Cannot collect COD for a cancelled delivery job.',
          });
        }
        if (cod.riderId !== null && cod.riderId !== rider.id) {
          throw new ForbiddenException({
            code: 'RIDER_OWNERSHIP_MISMATCH',
            message: 'COD record is bound to a different rider.',
          });
        }
        if (cod.status !== LocalCodStatus.COD_AMOUNT_DUE) {
          throw new ConflictException({
            code: 'DUPLICATE_COD_COLLECTION',
            message: `COD already recorded for delivery job ${deliveryJobId} (current status: ${cod.status}).`,
          });
        }

        if (collectedMinor > cod.expectedAmountMinor) {
          throw new BadRequestException({
            code: 'COD_OVERPAYMENT_REJECTED',
            message: 'Collected amount cannot exceed expected delivery COD amount.',
          });
        }

        const isOtpVerifiedOrDelivered =
          job.deliveryOtpVerifiedAt !== null || job.status === DeliveryJobStatus.DELIVERED;

        let nextStatus: LocalCodStatus;
        let shortageMinor = 0n;

        if (input.exceptionType === CodCollectionExceptionType.NONE) {
          if (!isOtpVerifiedOrDelivered) {
            throw new BadRequestException({
              code: 'DELIVERY_OTP_REQUIRED',
              message: 'Customer delivery OTP verification is required before confirming COD collection.',
            });
          }
          if (collectedMinor !== cod.expectedAmountMinor) {
            throw new BadRequestException({
              code: 'COD_AMOUNT_MISMATCH',
              message: `Collected amount (${collectedMinor.toString()}) must equal expected COD (${cod.expectedAmountMinor.toString()}) unless a documented exception is submitted.`,
            });
          }
          nextStatus = LocalCodStatus.CASH_COLLECTED_BY_RIDER;
        } else if (input.exceptionType === CodCollectionExceptionType.PARTIAL_COLLECTION) {
          if (!input.allowPartialByPolicy) {
            throw new ForbiddenException({
              code: 'PARTIAL_COD_NOT_ALLOWED',
              message: 'Partial COD collection is blocked unless permitted by policy.',
            });
          }
          if (!isOtpVerifiedOrDelivered) {
            throw new BadRequestException({
              code: 'DELIVERY_OTP_REQUIRED',
              message: 'Delivery OTP verification is required for partial COD collection.',
            });
          }
          if (collectedMinor <= 0n || collectedMinor >= cod.expectedAmountMinor) {
            throw new BadRequestException({
              code: 'INVALID_PARTIAL_AMOUNT',
              message: 'Partial COD amount must be > 0 and strictly less than expected COD amount.',
            });
          }
          if (!input.exceptionNote || input.exceptionNote.trim().length < 5) {
            throw new BadRequestException({
              code: 'EXCEPTION_NOTE_REQUIRED',
              message: 'A clear exception reason (min 5 characters) is required for partial COD collection.',
            });
          }
          shortageMinor = cod.expectedAmountMinor - collectedMinor;
          nextStatus = LocalCodStatus.CASH_COLLECTED_BY_RIDER;
        } else if (input.exceptionType === CodCollectionExceptionType.CASH_NOT_COLLECTED) {
          if (collectedMinor !== 0n) {
            throw new BadRequestException({
              code: 'INVALID_CASH_NOT_COLLECTED_AMOUNT',
              message: 'Collected amount must be 0 when reporting CASH_NOT_COLLECTED.',
            });
          }
          if (!input.exceptionNote || input.exceptionNote.trim().length < 5) {
            throw new BadRequestException({
              code: 'EXCEPTION_NOTE_REQUIRED',
              message: 'A clear reason is required when cash is not collected.',
            });
          }
          shortageMinor = cod.expectedAmountMinor;
          nextStatus = LocalCodStatus.CASH_NOT_HANDED_OVER;
        } else {
          // CUSTOMER_PAYMENT_DISPUTE
          if (!input.exceptionNote || input.exceptionNote.trim().length < 5) {
            throw new BadRequestException({
              code: 'EXCEPTION_NOTE_REQUIRED',
              message: 'Dispute reason is required for CUSTOMER_PAYMENT_DISPUTE.',
            });
          }
          shortageMinor = cod.expectedAmountMinor - collectedMinor;
          nextStatus = LocalCodStatus.CASH_SHORTAGE_DISPUTE;
        }

        // 3. Enforce Rider Outstanding Cash Limit & Post Double-Entry Ledger if cash > 0
        if (collectedMinor > 0n) {
          const currentCashInHand = await this.ledger.getAccountBalance(
            LedgerAccountType.RIDER_CASH_IN_HAND,
            rider.id,
            tx,
          );
          const maxRiderCash = await this.riskLimits.getLimitBigInt(
            'max_outstanding_cod_per_rider_minor',
            tx,
          );
          if (currentCashInHand + collectedMinor > maxRiderCash) {
            throw new ForbiddenException({
              code: 'RIDER_COD_LIMIT_EXCEEDED',
              message: 'Rider outstanding COD cash limit exceeded. Submit cash handover first.',
            });
          }

          const riderCashAcc = await this.ledger.getOrCreateAccount(
            LedgerAccountType.RIDER_CASH_IN_HAND,
            rider.id,
            tx,
          );
          const unverifiedClearing = await this.ledger.getOrCreateAccount(
            LedgerAccountType.COD_UNVERIFIED_CLEARING,
            null,
            tx,
          );

          await this.ledger.postTransaction(
            {
              idempotencyKey: `cod_collect:${cod.id}`,
              txType:
                input.exceptionType === CodCollectionExceptionType.NONE
                  ? 'RIDER_COD_COLLECTED'
                  : 'RIDER_COD_PARTIAL_COLLECTED',
              referenceType: 'CodCollection',
              referenceId: cod.id,
              description: `Rider ${rider.riderCode} collected ${collectedMinor.toString()} paise for job ${deliveryJobId} (unverified)`,
              createdByActorId: principal.sub,
              entries: [
                {
                  accountId: riderCashAcc.id,
                  direction: LedgerEntryDirection.DEBIT,
                  amountMinor: collectedMinor,
                },
                {
                  accountId: unverifiedClearing.id,
                  direction: LedgerEntryDirection.CREDIT,
                  amountMinor: collectedMinor,
                },
              ],
            },
            tx,
          );
        }

        const collectionRef = `COD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        const updated = await this.financeRepo.updateCodWithOptimisticLock(
          cod.id,
          cod.version,
          {
            riderId: rider.id,
            idempotencyKey: input.idempotencyKey,
            collectionReference: collectionRef,
            collectedAmountMinor: collectedMinor,
            shortageAmountMinor: shortageMinor,
            exceptionType: input.exceptionType,
            exceptionNote: input.exceptionNote ?? null,
            status: nextStatus,
            collectedAt: new Date(),
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: 'RIDER',
            action:
              input.exceptionType === CodCollectionExceptionType.NONE
                ? 'COD_COLLECTED_BY_RIDER'
                : 'COD_COLLECTION_EXCEPTION_RECORDED',
            resourceType: 'CodCollection',
            resourceId: updated.id,
            afterJson: {
              deliveryJobId,
              riderProfileId: rider.id,
              collectionReference: collectionRef,
              expectedAmountMinor: cod.expectedAmountMinor.toString(),
              collectedAmountMinor: collectedMinor.toString(),
              shortageAmountMinor: shortageMinor.toString(),
              exceptionType: input.exceptionType,
              status: updated.status,
            },
          },
          tx,
        );

        await this.outbox.enqueue(
          {
            aggregateType: 'CodCollection',
            aggregateId: updated.id,
            eventType: 'cod.collection.recorded',
            payloadJson: {
              deliveryJobId,
              riderProfileId: rider.id,
              collectedAmountMinor: collectedMinor.toString(),
              status: updated.status,
            },
          },
          tx,
        );

        return {
          collection: { ...serializeCodCollection(updated), allocations: undefined },
          duplicatePrevented: false,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async submitRiderHandover(
    principal: AuthenticatedPrincipal,
    input: {
      collectionIds: string[];
      depositReference?: string;
      evidenceFileName?: string;
      evidenceMimeType?: string;
      evidenceBase64?: string;
      idempotencyKey: string;
    },
  ) {
    const uniqueIds = Array.from(new Set(input.collectionIds));
    if (uniqueIds.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_HANDOVER',
        message: 'At least one COD collection ID is required.',
      });
    }

    return this.txManager.runInTransaction(
      async (tx) => {
        const rider = await this.resolveRiderProfile(principal, tx);

        const replayed = await this.financeRepo.findHandoverByIdempotencyKey(
          input.idempotencyKey,
          tx,
        );
        if (replayed) {
          if (replayed.riderId !== rider.id) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_CONFLICT',
              message: 'Idempotency key belongs to another rider.',
            });
          }
          return { batch: serializeHandoverBatch(replayed), duplicatePrevented: true };
        }

        let declaredTotalMinor = 0n;
        const lockedCods: PersistedPhase6CodCollection[] = [];

        for (const id of uniqueIds) {
          const rec = await this.financeRepo.findCodById(id, tx);
          if (!rec) {
            throw new NotFoundException({
              code: 'COD_NOT_FOUND',
              message: `COD collection ${id} not found.`,
            });
          }
          if (rec.riderId !== rider.id) {
            throw new ForbiddenException({
              code: 'RIDER_HANDOVER_ISOLATION_VIOLATION',
              message: 'Rider cannot include another rider COD collection in their handover batch.',
            });
          }
          if (
            rec.status !== LocalCodStatus.CASH_COLLECTED_BY_RIDER &&
            rec.status !== LocalCodStatus.CASH_HANDOVER_REJECTED
          ) {
            throw new ConflictException({
              code: 'INVALID_COD_STATE_FOR_HANDOVER',
              message: `COD collection ${id} is in status ${rec.status} and cannot be submitted for handover.`,
            });
          }
          if (rec.collectedAmountMinor <= 0n) {
            throw new BadRequestException({
              code: 'ZERO_COLLECTED_AMOUNT',
              message: `COD collection ${id} has 0 collected cash and cannot be included in a cash handover.`,
            });
          }
          declaredTotalMinor += rec.collectedAmountMinor;
          lockedCods.push(rec);
        }

        let evidenceObjectKey: string | null = null;
        if (input.evidenceFileName && input.evidenceBase64) {
          const byteSize = Math.max(1, Buffer.from(input.evidenceBase64, 'base64').byteLength);
          const uploaded = await this.storage.createSignedUploadUrl({
            purpose: 'COD_RECEIPT',
            ownerId: rider.id,
            mimeType: input.evidenceMimeType ?? 'image/jpeg',
            fileSizeBytes: byteSize,
          });
          evidenceObjectKey = uploaded.objectKey;
        }

        const batchCode = `CHB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        const batch = await this.financeRepo.createHandoverBatch(
          {
            batchCode,
            idempotencyKey: input.idempotencyKey,
            riderId: rider.id,
            collectionIds: uniqueIds,
            declaredTotalMinor,
            depositReference: input.depositReference ?? null,
            evidenceObjectKey,
          },
          tx,
        );

        for (const rec of lockedCods) {
          await this.financeRepo.updateCodWithOptimisticLock(
            rec.id,
            rec.version,
            {
              status: LocalCodStatus.CASH_HANDED_OVER_PENDING_VERIFY,
              handoverBatchId: batch.id,
            },
            tx,
          );
        }

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: 'RIDER',
            action: 'COD_HANDOVER_SUBMITTED',
            resourceType: 'CashHandoverBatch',
            resourceId: batch.id,
            afterJson: {
              batchCode: batch.batchCode,
              riderProfileId: rider.id,
              declaredTotalMinor: declaredTotalMinor.toString(),
              collectionCount: uniqueIds.length,
              depositReference: batch.depositReference,
            },
          },
          tx,
        );

        return { batch: serializeHandoverBatch(batch), duplicatePrevented: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async listRiderHandovers(
    principal: AuthenticatedPrincipal,
    query: { status?: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED'; page?: unknown; limit?: unknown },
  ) {
    const rider = await this.resolveRiderProfile(principal);
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'declaredTotalMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listHandoverBatches(
      { riderId: rider.id, status: query.status },
      pagination,
    );
    return {
      ...page,
      items: page.items.map(serializeHandoverBatch),
    };
  }

  /* ============================================================================
   * 2. OPERATIONS ADMIN CASH VERIFICATION, DISPUTES & RECONCILIATION
   * ============================================================================ */

  async getCodOverview(principal: AuthenticatedPrincipal) {
    this.assertCanReadOpsOrFinance(principal);
    const [agg, ledgerHealth] = await Promise.all([
      this.financeRepo.getReconciliationAggregates(),
      this.ledger.verifyGlobalBalanceInvariant(),
    ]);

    const expectedVsCollectedDiffMinor = agg.totalExpectedCodMinor - agg.totalRiderCollectedMinor;
    const collectedVsVerifiedDiffMinor = agg.totalRiderCollectedMinor - agg.totalOpsVerifiedMinor;

    return {
      totalCodOrdersCount: agg.totalCodOrdersCount,
      totalExpectedCodMinor: agg.totalExpectedCodMinor.toString(),
      totalRiderCollectedMinor: agg.totalRiderCollectedMinor.toString(),
      totalHandoverSubmittedMinor: agg.totalHandoverSubmittedMinor.toString(),
      totalOpsVerifiedMinor: agg.totalOpsVerifiedMinor.toString(),
      totalRiderHeldUnverifiedMinor: agg.totalRiderHeldUnverifiedMinor.toString(),
      totalShortageDisputedMinor: agg.totalShortageDisputedMinor.toString(),
      expectedVsCollectedDiffMinor: expectedVsCollectedDiffMinor.toString(),
      collectedVsVerifiedDiffMinor: collectedVsVerifiedDiffMinor.toString(),
      unresolvedDisputesCount: agg.unresolvedDisputesCount,
      pendingHandoversCount: agg.pendingHandoversCount,
      verifiedHandoversCount: agg.verifiedHandoversCount,
      rejectedHandoversCount: agg.rejectedHandoversCount,
      eligiblePayablesMinor: agg.eligiblePayablesMinor.toString(),
      pendingPayablesMinor: agg.pendingPayablesMinor.toString(),
      settledPayablesMinor: agg.settledPayablesMinor.toString(),
      totalRefundsCompletedMinor: agg.totalRefundsCompletedMinor.toString(),
      ledgerBalanced: ledgerHealth.balanced,
      ledgerNetDriftMinor: ledgerHealth.netDriftMinor.toString(),
      ledgerTransactionCount: ledgerHealth.transactionCount,
      accountingNote:
        'Funds shown are internal DeliveryCaptain operational accounting balances. DeliveryCaptain does NOT claim escrow status. Tax/GST/TCS/TDS treatment requires qualified CA/legal sign-off.',
    };
  }

  async listCodCollectionsAdmin(
    principal: AuthenticatedPrincipal,
    query: {
      riderId?: string;
      status?: LocalCodStatus;
      orderGroupId?: string;
      exceptionOnly?: string;
      search?: string;
      page?: unknown;
      limit?: unknown;
    },
  ) {
    this.assertCanReadOpsOrFinance(principal);
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'expectedAmountMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listCodCollections(
      {
        riderId: query.riderId,
        status: query.status,
        orderGroupId: query.orderGroupId,
        exceptionOnly: query.exceptionOnly === 'true',
        search: query.search,
      },
      pagination,
    );
    return {
      ...page,
      items: page.items.map(serializeCodCollection),
    };
  }

  async listHandoversAdmin(
    principal: AuthenticatedPrincipal,
    query: {
      riderId?: string;
      status?: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
      search?: string;
      page?: unknown;
      limit?: unknown;
    },
  ) {
    this.assertCanReadOpsOrFinance(principal);
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'declaredTotalMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listHandoverBatches(
      { riderId: query.riderId, status: query.status, search: query.search },
      pagination,
    );
    return {
      ...page,
      items: page.items.map(serializeHandoverBatch),
    };
  }

  async verifyHandoverAdmin(
    principal: AuthenticatedPrincipal,
    batchId: string,
    input: {
      verifiedTotalMinor: string;
      releaseReserveImmediately: boolean;
      verificationNote?: string;
    },
  ) {
    const verifiedMinor = BigInt(input.verifiedTotalMinor);
    assertNonNegativePaise(verifiedMinor, 'verifiedTotalMinor');

    return this.txManager.runInTransaction(
      async (tx) => {
        const batch = await this.financeRepo.findHandoverById(batchId, tx);
        if (!batch) {
          throw new NotFoundException({
            code: 'BATCH_NOT_FOUND',
            message: 'Cash handover batch not found.',
          });
        }
        if (batch.status !== 'SUBMITTED') {
          throw new ConflictException({
            code: 'BATCH_ALREADY_PROCESSED',
            message: `Handover batch is already in status ${batch.status}.`,
          });
        }
        const riderProfile = await this.riderRepo.findRiderById(batch.riderId, tx);
        if (batch.riderId === principal.sub || riderProfile?.userId === principal.sub) {
          throw new ForbiddenException({
            code: 'SELF_VERIFICATION_FORBIDDEN',
            message: 'A rider cannot verify their own cash handover batch.',
          });
        }
        if (verifiedMinor > batch.declaredTotalMinor) {
          throw new BadRequestException({
            code: 'OVERAGE_NOT_SUPPORTED',
            message: 'Verified physical cash cannot exceed declared handover batch total.',
          });
        }

        const shortage = batch.declaredTotalMinor - verifiedMinor;
        const nextBatchStatus = shortage > 0n ? 'SHORTAGE_DISPUTED' : 'VERIFIED';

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

        const entries: Array<{
          accountId: string;
          direction: LedgerEntryDirection;
          amountMinor: bigint;
        }> = [];

        if (verifiedMinor > 0n) {
          entries.push({
            accountId: companyCash.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: verifiedMinor,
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
            createdByActorId: principal.sub,
            entries,
          },
          tx,
        );

        const now = new Date();
        // Allocate batch shortage across collections so SUM(allocatedShortage) === shortage (never N× inflate!)
        let remainingShortageToAllocate = shortage;
        for (const codId of batch.collectionIds) {
          const rec = await this.financeRepo.findCodById(codId, tx);
          if (!rec) continue;

          if (shortage > 0n) {
            const allocShortage =
              remainingShortageToAllocate > rec.collectedAmountMinor
                ? rec.collectedAmountMinor
                : remainingShortageToAllocate;
            remainingShortageToAllocate -= allocShortage;

            await this.financeRepo.updateCodWithOptimisticLock(
              rec.id,
              rec.version,
              {
                status: LocalCodStatus.CASH_SHORTAGE_DISPUTE,
                shortageAmountMinor: rec.shortageAmountMinor + allocShortage,
                verifiedAt: now,
              },
              tx,
            );
          } else {
            const verifiedCod = await this.financeRepo.updateCodWithOptimisticLock(
              rec.id,
              rec.version,
              {
                verifiedAmountMinor: rec.collectedAmountMinor,
                status: LocalCodStatus.CASH_VERIFIED_BY_OPS,
                verifiedAt: now,
              },
              tx,
            );
            await this.allocateVerifiedCodToSellers(
              verifiedCod,
              principal.sub,
              input.releaseReserveImmediately,
              tx,
            );
          }
        }

        const updatedBatch = await this.financeRepo.updateHandoverWithOptimisticLock(
          batch.id,
          batch.version,
          {
            verifiedTotalMinor: verifiedMinor,
            shortageTotalMinor: shortage,
            status: nextBatchStatus,
            verifiedByAdminId: principal.sub,
            verifiedAt: now,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
            action: shortage > 0n ? 'COD_HANDOVER_SHORTAGE_DISPUTED' : 'COD_HANDOVER_VERIFIED',
            resourceType: 'CashHandoverBatch',
            resourceId: batch.id,
            afterJson: {
              batchCode: batch.batchCode,
              declaredTotalMinor: batch.declaredTotalMinor.toString(),
              verifiedTotalMinor: verifiedMinor.toString(),
              shortageTotalMinor: shortage.toString(),
              releaseReserveImmediately: input.releaseReserveImmediately,
              verificationNote: input.verificationNote ?? null,
            },
          },
          tx,
        );

        return { batch: serializeHandoverBatch(updatedBatch) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async rejectHandoverAdmin(
    principal: AuthenticatedPrincipal,
    batchId: string,
    input: { reason: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const batch = await this.financeRepo.findHandoverById(batchId, tx);
        if (!batch) {
          throw new NotFoundException({
            code: 'BATCH_NOT_FOUND',
            message: 'Cash handover batch not found.',
          });
        }
        if (batch.status !== 'SUBMITTED') {
          throw new ConflictException({
            code: 'BATCH_NOT_SUBMITTED',
            message: `Only SUBMITTED batches can be rejected (current: ${batch.status}).`,
          });
        }

        for (const codId of batch.collectionIds) {
          const rec = await this.financeRepo.findCodById(codId, tx);
          if (rec) {
            await this.financeRepo.updateCodWithOptimisticLock(
              rec.id,
              rec.version,
              {
                status: LocalCodStatus.CASH_HANDOVER_REJECTED,
                handoverBatchId: null,
              },
              tx,
            );
          }
        }

        const updated = await this.financeRepo.updateHandoverWithOptimisticLock(
          batch.id,
          batch.version,
          {
            status: 'REJECTED',
            rejectionReason: input.reason,
            verifiedByAdminId: principal.sub,
            verifiedAt: new Date(),
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
            action: 'COD_HANDOVER_REJECTED',
            resourceType: 'CashHandoverBatch',
            resourceId: batch.id,
            afterJson: { batchCode: batch.batchCode, reason: input.reason },
          },
          tx,
        );

        return { batch: serializeHandoverBatch(updated) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async escalateHandoverDisputeAdmin(
    principal: AuthenticatedPrincipal,
    batchId: string,
    input: { escalationNote: string; escalationStatus: 'OPEN' | 'UNDER_INVESTIGATION' | 'RESOLVED' },
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const batch = await this.financeRepo.findHandoverById(batchId, tx);
      if (!batch) {
        throw new NotFoundException({
          code: 'BATCH_NOT_FOUND',
          message: 'Cash handover batch not found.',
        });
      }
      if (batch.status !== 'SHORTAGE_DISPUTED' && batch.status !== 'REJECTED') {
        throw new ConflictException({
          code: 'HANDOVER_NOT_DISPUTED',
          message: 'Only SHORTAGE_DISPUTED or REJECTED batches can be escalated.',
        });
      }

      const updated = await this.financeRepo.updateHandoverWithOptimisticLock(
        batch.id,
        batch.version,
        {
          escalationStatus: input.escalationStatus,
          escalationNote: input.escalationNote,
        },
        tx,
      );

      for (const codId of batch.collectionIds) {
        const rec = await this.financeRepo.findCodById(codId, tx);
        if (rec) {
          await this.financeRepo.updateCodWithOptimisticLock(
            rec.id,
            rec.version,
            {
              disputeEscalated: input.escalationStatus !== 'RESOLVED',
              disputeEscalationNote: input.escalationNote,
            },
            tx,
          );
        }
      }

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
          action: 'COD_HANDOVER_DISPUTE_ESCALATED',
          resourceType: 'CashHandoverBatch',
          resourceId: batch.id,
          afterJson: {
            batchCode: batch.batchCode,
            escalationStatus: input.escalationStatus,
            escalationNote: input.escalationNote,
          },
        },
        tx,
      );

      return { batch: serializeHandoverBatch(updated) };
    });
  }

  /**
   * Allocates verified COD cash to seller payables & platform revenue accounts.
   * Only runs when verified physical cash has zero shortage.
   */
  private async allocateVerifiedCodToSellers(
    rec: PersistedPhase6CodCollection,
    adminId: string,
    releaseReserveImmediately: boolean,
    tx: PersistenceTx,
  ): Promise<void> {
    if (rec.verifiedAmountMinor !== rec.expectedAmountMinor) {
      // Partial-collection verified cash stays on hold for manual finance adjustment rather than over-allocating
      return;
    }

    const clearing = await this.ledger.getOrCreateAccount(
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

    const entries: Array<{
      accountId: string;
      direction: LedgerEntryDirection;
      amountMinor: bigint;
    }> = [
      {
        accountId: clearing.id,
        direction: LedgerEntryDirection.DEBIT,
        amountMinor: rec.verifiedAmountMinor,
      },
    ];

    if (rec.deliveryFeeMinor > 0n) {
      entries.push({
        accountId: deliveryFeeRev.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: rec.deliveryFeeMinor,
      });
    }

    let totalCommission = 0n;
    const now = new Date();

    for (const a of rec.allocations) {
      const payable = await this.codRepo.findPayableBySellerOrderId(a.sellerOrderId, tx);
      if (!payable) continue;
      const sellerAcc = await this.ledger.getOrCreateAccount(
        LedgerAccountType.SELLER_PAYABLE,
        a.sellerId,
        tx,
      );
      const grossSellerNet = a.itemSubtotalMinor - a.commissionMinor;
      // OPEN-002 fix: account for any prior refunds deducted before COD verification
      const priorRefund =
        payable.refundsDeductedMinor > grossSellerNet
          ? grossSellerNet
          : payable.refundsDeductedMinor;
      const sellerNet = grossSellerNet - priorRefund;
      totalCommission += a.commissionMinor;

      if (sellerNet > 0n) {
        entries.push({
          accountId: sellerAcc.id,
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: sellerNet,
        });
      }
      if (priorRefund > 0n) {
        const clearingRefundAcc = await this.ledger.getOrCreateAccount(
          LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
          null,
          tx,
        );
        entries.push({
          accountId: clearingRefundAcc.id,
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: priorRefund,
        });
      }

      await this.financeRepo.updatePayableAmounts(
        payable.id,
        {
          status: releaseReserveImmediately ? 'ELIGIBLE' : 'ON_HOLD_RESERVE',
          reserveCleared: releaseReserveImmediately,
          eligibleAt: releaseReserveImmediately ? now : null,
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

    await this.ledger.postTransaction(
      {
        idempotencyKey: `cod_alloc:${rec.id}`,
        txType: 'LOCAL_COD_SELLER_ALLOCATION',
        referenceType: 'CodCollection',
        referenceId: rec.id,
        description: `Allocated verified COD for delivery job ${rec.deliveryJobId} to seller payable(s)`,
        createdByActorId: adminId,
        entries,
      },
      tx,
    );

    if (releaseReserveImmediately) {
      await this.financeRepo.updateCodWithOptimisticLock(
        rec.id,
        rec.version,
        { status: LocalCodStatus.SELLER_PAYABLE_ELIGIBLE },
        tx,
      );
    }
  }
}
