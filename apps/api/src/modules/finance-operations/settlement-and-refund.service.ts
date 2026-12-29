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
  assertPositivePaise,
  LedgerAccountType,
  LedgerEntryDirection,
  SellerSettlementStatus,
  SettlementPaymentMethod,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  COD_SETTLEMENT_REPOSITORY,
  ICodAndSettlementRepository,
} from '../../persistence/repositories/interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  ICheckoutOrderRepository,
} from '../../persistence/repositories/phase4.interfaces';
import {
  IPhase6FinanceRepository,
  PersistedPhase6Payable,
  PersistedPhase6Refund,
  PersistedPhase6Settlement,
  PersistedSellerAdjustment,
  PHASE6_FINANCE_REPOSITORY,
  RefundLifecycleStatus,
} from '../../persistence/repositories/phase6.interfaces';
import { MockPayoutAdapter } from '../adapters/adapters.module';
import { AuditService } from '../audit/audit.module';
import { FinancialLedgerService } from '../financial-foundation/ledger.service';
import { OutboxService } from '../outbox/outbox.module';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';

export function serializePayable(p: PersistedPhase6Payable) {
  return {
    id: p.id,
    orderGroupId: p.orderGroupId,
    sellerOrderId: p.sellerOrderId,
    sellerId: p.sellerId,
    grossMinor: p.grossMinor.toString(),
    commissionMinor: p.commissionMinor.toString(),
    deductionsMinor: p.deductionsMinor.toString(),
    refundsDeductedMinor: p.refundsDeductedMinor.toString(),
    netPayableMinor: p.netPayableMinor.toString(),
    status: p.status,
    reserveCleared: p.reserveCleared,
    settlementId: p.settlementId,
    eligibleAt: p.eligibleAt,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function serializeSettlement(s: PersistedPhase6Settlement) {
  return {
    id: s.id,
    batchCode: s.batchCode,
    sellerId: s.sellerId,
    idempotencyKey: s.idempotencyKey,
    paymentMethod: s.paymentMethod,
    payableIds: s.payableIds,
    totalNetMinor: s.totalNetMinor.toString(),
    status: s.status,
    createdByAdminId: s.createdByAdminId,
    approvedByAdminId: s.approvedByAdminId,
    approvedAt: s.approvedAt,
    initiatedAt: s.initiatedAt,
    confirmedAt: s.confirmedAt,
    confirmedByAdminId: s.confirmedByAdminId,
    payoutProviderRef: s.payoutProviderRef,
    supportingDocRef: s.supportingDocRef,
    ledgerTransactionId: s.ledgerTransactionId,
    reversedAt: s.reversedAt,
    reversalReason: s.reversalReason,
    reversalLedgerTransactionId: s.reversalLedgerTransactionId,
    failureReason: s.failureReason,
    version: s.version,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

export function serializeRefund(r: PersistedPhase6Refund) {
  return {
    id: r.id,
    orderGroupId: r.orderGroupId,
    sellerOrderId: r.sellerOrderId,
    paymentRecordId: r.paymentRecordId,
    idempotencyKey: r.idempotencyKey,
    amountMinor: r.amountMinor.toString(),
    reason: r.reason,
    status: r.status,
    isCodRefundException: r.isCodRefundException,
    providerRefundRef: r.providerRefundRef,
    rejectionReason: r.rejectionReason,
    requestedByActorId: r.requestedByActorId,
    approvedByAdminId: r.approvedByAdminId,
    completedByAdminId: r.completedByAdminId,
    ledgerTransactionId: r.ledgerTransactionId,
    processedAt: r.processedAt,
    completedAt: r.completedAt,
    version: r.version,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export function serializeAdjustment(a: PersistedSellerAdjustment) {
  return {
    id: a.id,
    sellerId: a.sellerId,
    sellerOrderId: a.sellerOrderId,
    adjustmentType: a.adjustmentType,
    amountMinor: a.amountMinor.toString(),
    reason: a.reason,
    idempotencyKey: a.idempotencyKey,
    ledgerTransactionId: a.ledgerTransactionId,
    approvedByAdminId: a.approvedByAdminId,
    createdAt: a.createdAt,
  };
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

@Injectable()
export class SettlementAndRefundService {
  constructor(
    @Inject(PHASE6_FINANCE_REPOSITORY) private readonly financeRepo: IPhase6FinanceRepository,
    @Inject(COD_SETTLEMENT_REPOSITORY) private readonly codRepo: ICodAndSettlementRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY) private readonly checkoutRepo: ICheckoutOrderRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(FinancialLedgerService) private readonly ledger: FinancialLedgerService,
    @Inject(MockPayoutAdapter) private readonly payoutAdapter: MockPayoutAdapter,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  /* ============================================================================
   * 1. LEDGER EXPLORER & CONTROLLED REVERSALS
   * ============================================================================ */

  async listLedgerAccounts(query: { accountType?: LedgerAccountType; ownerId?: string }) {
    const [accounts, balanceHealth] = await Promise.all([
      this.financeRepo.listLedgerAccounts(query),
      this.ledger.verifyGlobalBalanceInvariant(),
    ]);
    return {
      balanced: balanceHealth.balanced,
      netDriftMinor: balanceHealth.netDriftMinor.toString(),
      transactionCount: balanceHealth.transactionCount,
      items: accounts.map((a) => ({
        id: a.id,
        code: a.code,
        accountType: a.accountType,
        ownerId: a.ownerId,
        currencyCode: a.currencyCode,
        balanceMinor: a.balanceMinor.toString(),
        version: a.version,
      })),
    };
  }

  async listLedgerTransactions(query: {
    txType?: string;
    referenceType?: string;
    referenceId?: string;
    search?: string;
    page?: unknown;
    limit?: unknown;
  }) {
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'txType'],
      'createdAt',
    );
    const page = await this.financeRepo.listLedgerTransactions(
      {
        txType: query.txType,
        referenceType: query.referenceType,
        referenceId: query.referenceId,
        search: query.search,
      },
      pagination,
    );
    return {
      ...page,
      items: page.items.map((t) => {
        const debitMinor = t.entries
          .filter((e) => e.direction === LedgerEntryDirection.DEBIT)
          .reduce((s, e) => s + e.amountMinor, 0n);
        const creditMinor = t.entries
          .filter((e) => e.direction === LedgerEntryDirection.CREDIT)
          .reduce((s, e) => s + e.amountMinor, 0n);
        return {
          id: t.id,
          idempotencyKey: t.idempotencyKey,
          txType: t.txType,
          referenceType: t.referenceType,
          referenceId: t.referenceId,
          description: t.description,
          reversesTransactionId: t.reversesTransactionId,
          createdByActorId: t.createdByActorId,
          createdAt: t.createdAt,
          totalDebitMinor: debitMinor.toString(),
          totalCreditMinor: creditMinor.toString(),
          balanced: debitMinor === creditMinor,
          entries: t.entries.map((e) => ({
            id: e.id,
            accountId: e.accountId,
            direction: e.direction,
            amountMinor: e.amountMinor.toString(),
          })),
        };
      }),
    };
  }

  async reverseLedgerTransaction(
    principal: AuthenticatedPrincipal,
    transactionId: string,
    input: { reason: string; idempotencyKey: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const reversal = await this.ledger.reverseTransaction(
          {
            originalTransactionId: transactionId,
            reason: input.reason,
            actorId: principal.sub,
            idempotencyKey: input.idempotencyKey,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'LEDGER_TRANSACTION_REVERSED',
            resourceType: 'LedgerTransaction',
            resourceId: reversal.id,
            afterJson: {
              originalTransactionId: transactionId,
              reason: input.reason,
            },
          },
          tx,
        );

        return {
          reversalTransaction: {
            id: reversal.id,
            txType: reversal.txType,
            reversesTransactionId: reversal.reversesTransactionId,
            description: reversal.description,
            createdAt: reversal.createdAt,
            entries: reversal.entries.map((e) => ({
              id: e.id,
              accountId: e.accountId,
              direction: e.direction,
              amountMinor: e.amountMinor.toString(),
            })),
          },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 2. SELLER PAYABLES, RESERVE RELEASE & FINANCIAL ADJUSTMENTS
   * ============================================================================ */

  async listSellerPayablesAdmin(query: {
    sellerId?: string;
    status?: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED';
    orderGroupId?: string;
    page?: unknown;
    limit?: unknown;
  }) {
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'netPayableMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listSellerPayables(
      { sellerId: query.sellerId, status: query.status, orderGroupId: query.orderGroupId },
      pagination,
    );
    const adjustments = await this.financeRepo.listSellerAdjustments({
      sellerId: query.sellerId,
    });
    return {
      ...page,
      items: page.items.map(serializePayable),
      adjustments: adjustments.map(serializeAdjustment),
    };
  }

  async releasePayableReserve(
    principal: AuthenticatedPrincipal,
    sellerOrderId: string,
    note?: string,
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const payable = await this.financeRepo.findPayableBySellerOrderId(sellerOrderId, tx);
        if (!payable) {
          throw new NotFoundException({
            code: 'PAYABLE_NOT_FOUND',
            message: `Seller payable for order ${sellerOrderId} not found.`,
          });
        }
        if (payable.status !== 'ON_HOLD_RESERVE') {
          throw new ConflictException({
            code: 'PAYABLE_NOT_IN_RESERVE',
            message: `Payable is in status ${payable.status}; verified cash collection & ON_HOLD_RESERVE status required first.`,
          });
        }

        const updated = await this.financeRepo.updatePayableAmounts(
          payable.id,
          {
            status: 'ELIGIBLE',
            reserveCleared: true,
            eligibleAt: new Date(),
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'SELLER_PAYABLE_RESERVE_RELEASED',
            resourceType: 'SellerPayable',
            resourceId: payable.id,
            afterJson: {
              sellerOrderId,
              sellerId: payable.sellerId,
              netPayableMinor: updated.netPayableMinor.toString(),
              note: note ?? null,
            },
          },
          tx,
        );

        return { payable: serializePayable(updated) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async createSellerAdjustment(
    principal: AuthenticatedPrincipal,
    sellerOrderId: string,
    input: {
      adjustmentType: 'CREDIT' | 'DEBIT';
      amountMinor: string;
      reason: string;
      idempotencyKey: string;
    },
  ) {
    const amountMinor = BigInt(input.amountMinor);
    assertPositivePaise(amountMinor, 'amountMinor');

    return this.txManager.runInTransaction(
      async (tx) => {
        const existing = await this.financeRepo.findAdjustmentByIdempotencyKey(
          input.idempotencyKey,
          tx,
        );
        if (existing) {
          return { adjustment: serializeAdjustment(existing), duplicatePrevented: true };
        }

        const payable = await this.financeRepo.findPayableBySellerOrderId(sellerOrderId, tx);
        if (!payable) {
          throw new NotFoundException({
            code: 'PAYABLE_NOT_FOUND',
            message: `Seller payable for order ${sellerOrderId} not found.`,
          });
        }
        if (payable.status === 'SETTLED' || payable.status === 'REVERSED') {
          throw new ConflictException({
            code: 'PAYABLE_IMMUTABLE',
            message: `Cannot adjust a ${payable.status} seller payable.`,
          });
        }

        let nextNet = payable.netPayableMinor;
        let nextDeductions = payable.deductionsMinor;
        if (input.adjustmentType === 'DEBIT') {
          if (amountMinor > payable.netPayableMinor) {
            throw new BadRequestException({
              code: 'ADJUSTMENT_EXCEEDS_NET_PAYABLE',
              message: 'Debit adjustment cannot exceed current net seller payable.',
            });
          }
          nextNet = payable.netPayableMinor - amountMinor;
          nextDeductions = payable.deductionsMinor + amountMinor;
        } else {
          nextNet = payable.netPayableMinor + amountMinor;
        }

        const sellerAcc = await this.ledger.getOrCreateAccount(
          LedgerAccountType.SELLER_PAYABLE,
          payable.sellerId,
          tx,
        );
        const counterAcc = await this.ledger.getOrCreateAccount(
          input.adjustmentType === 'DEBIT'
            ? LedgerAccountType.PLATFORM_COMMISSION_REV
            : LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
          null,
          tx,
        );

        const entries =
          input.adjustmentType === 'DEBIT'
            ? [
                {
                  accountId: sellerAcc.id,
                  direction: LedgerEntryDirection.DEBIT,
                  amountMinor,
                },
                {
                  accountId: counterAcc.id,
                  direction: LedgerEntryDirection.CREDIT,
                  amountMinor,
                },
              ]
            : [
                {
                  accountId: counterAcc.id,
                  direction: LedgerEntryDirection.DEBIT,
                  amountMinor,
                },
                {
                  accountId: sellerAcc.id,
                  direction: LedgerEntryDirection.CREDIT,
                  amountMinor,
                },
              ];

        const { transaction } = await this.ledger.postTransaction(
          {
            idempotencyKey: `seller_adj:${input.idempotencyKey}`,
            txType:
              input.adjustmentType === 'DEBIT'
                ? 'SELLER_PAYABLE_DEBIT_ADJUSTMENT'
                : 'SELLER_PAYABLE_CREDIT_ADJUSTMENT',
            referenceType: 'SellerPayable',
            referenceId: payable.id,
            description: `Admin ${input.adjustmentType} adjustment for sellerOrder ${sellerOrderId}: ${input.reason}`,
            createdByActorId: principal.sub,
            entries,
          },
          tx,
        );

        const updatedPayable = await this.financeRepo.updatePayableAmounts(
          payable.id,
          {
            deductionsMinor: nextDeductions,
            netPayableMinor: nextNet,
          },
          tx,
        );

        const adjustment = await this.financeRepo.createSellerAdjustment(
          {
            sellerId: payable.sellerId,
            sellerOrderId,
            adjustmentType: input.adjustmentType,
            amountMinor,
            reason: input.reason,
            idempotencyKey: input.idempotencyKey,
            ledgerTransactionId: transaction.id,
            approvedByAdminId: principal.sub,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'SELLER_PAYABLE_ADJUSTED',
            resourceType: 'SellerFinancialAdjustment',
            resourceId: adjustment.id,
            afterJson: {
              sellerOrderId,
              adjustmentType: input.adjustmentType,
              amountMinor: amountMinor.toString(),
              newNetPayableMinor: updatedPayable.netPayableMinor.toString(),
            },
          },
          tx,
        );

        return {
          adjustment: serializeAdjustment(adjustment),
          payable: serializePayable(updatedPayable),
          duplicatePrevented: false,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 3. MULTI-STAGE SELLER SETTLEMENTS (MAKER -> CHECKER -> INITIATE -> CONFIRM -> REVERSE)
   * ============================================================================ */

  async listSettlementsAdmin(query: {
    sellerId?: string;
    status?: SellerSettlementStatus;
    search?: string;
    page?: unknown;
    limit?: unknown;
  }) {
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'totalNetMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listSellerSettlements(
      { sellerId: query.sellerId, status: query.status, search: query.search },
      pagination,
    );
    return {
      ...page,
      items: page.items.map(serializeSettlement),
    };
  }

  /**
   * MAKER step: Creates 1 settlement batch for a specific seller OR multi-seller batches
   * (one isolated batch per seller) strictly from ELIGIBLE, reserve-cleared, unsettled payables.
   */
  async createSettlementBatches(
    principal: AuthenticatedPrincipal,
    input: {
      sellerId?: string;
      sellerOrderIds?: string[];
      sellerIds?: string[];
      paymentMethod: SettlementPaymentMethod;
      supportingDocRef?: string;
      idempotencyKey: string;
    },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        // Single-seller explicit order selection
        if (input.sellerId && input.sellerOrderIds && input.sellerOrderIds.length > 0) {
          const existing = await this.financeRepo.findSettlementByIdempotencyKey(
            input.idempotencyKey,
            tx,
          );
          if (existing) {
            return {
              settlement: serializeSettlement(existing),
              settlements: [serializeSettlement(existing)],
              duplicatePrevented: true,
            };
          }

          let totalNetMinor = 0n;
          const lockedPayables: PersistedPhase6Payable[] = [];
          for (const soId of Array.from(new Set(input.sellerOrderIds))) {
            const p = await this.financeRepo.findPayableBySellerOrderId(soId, tx);
            if (!p || p.sellerId !== input.sellerId) {
              throw new NotFoundException({
                code: 'PAYABLE_NOT_FOUND',
                message: `Payable for sellerOrder ${soId} not found for seller ${input.sellerId}.`,
              });
            }
            if (p.status !== 'ELIGIBLE' || !p.reserveCleared) {
              throw new ForbiddenException({
                code: 'PAYABLE_NOT_ELIGIBLE',
                message: `SellerOrder ${soId} is in status ${p.status}; only verified, reserve-cleared ELIGIBLE payables can be settled.`,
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

          const created = await this.financeRepo.createSettlementRecord(
            {
              batchCode: `SET-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
              sellerId: input.sellerId,
              idempotencyKey: input.idempotencyKey,
              paymentMethod: input.paymentMethod,
              payableIds: lockedPayables.map((p) => p.id),
              totalNetMinor,
              createdByAdminId: principal.sub,
              supportingDocRef: input.supportingDocRef ?? null,
            },
            tx,
          );

          for (const p of lockedPayables) {
            await this.financeRepo.updatePayableAmounts(p.id, { settlementId: created.id }, tx);
          }

          await this.audit.record(
            {
              actorId: principal.sub,
              actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
              action: 'SELLER_SETTLEMENT_CREATED',
              resourceType: 'SellerSettlement',
              resourceId: created.id,
              afterJson: {
                batchCode: created.batchCode,
                sellerId: created.sellerId,
                totalNetMinor: created.totalNetMinor.toString(),
                payableCount: lockedPayables.length,
              },
            },
            tx,
          );

          return {
            settlement: serializeSettlement(created),
            settlements: [serializeSettlement(created)],
            duplicatePrevented: false,
          };
        }

        // Multi-seller batch generation across eligible payables
        const allEligible = await this.financeRepo.listSellerPayables(
          { status: 'ELIGIBLE' },
          parsePaginationQuery(
            { page: 1, limit: 100 },
            ['createdAt', 'netPayableMinor', 'status'],
            'createdAt',
          ),
          tx,
        );

        const targetSellerSet =
          input.sellerIds && input.sellerIds.length > 0
            ? new Set(input.sellerIds)
            : input.sellerId
              ? new Set([input.sellerId])
              : null;

        const grouped = new Map<string, PersistedPhase6Payable[]>();
        for (const p of allEligible.items) {
          if (!p.reserveCleared || p.settlementId !== null || p.netPayableMinor <= 0n) continue;
          if (targetSellerSet && !targetSellerSet.has(p.sellerId)) continue;
          const arr = grouped.get(p.sellerId) ?? [];
          arr.push(p);
          grouped.set(p.sellerId, arr);
        }

        if (grouped.size === 0) {
          // Check idempotent replay if already generated with this key
          if (targetSellerSet) {
            const replayed: PersistedPhase6Settlement[] = [];
            for (const sid of targetSellerSet) {
              const found = await this.financeRepo.findSettlementByIdempotencyKey(
                `${input.idempotencyKey}:${sid}`,
                tx,
              );
              if (found) replayed.push(found);
            }
            if (replayed.length > 0) {
              return {
                settlement: serializeSettlement(replayed[0]!),
                settlements: replayed.map(serializeSettlement),
                duplicatePrevented: true,
              };
            }
          }
          throw new BadRequestException({
            code: 'NO_ELIGIBLE_PAYABLES',
            message: 'No eligible, unsettled seller payables found for settlement batch creation.',
          });
        }

        const createdBatches: PersistedPhase6Settlement[] = [];
        for (const [sellerId, payables] of grouped.entries()) {
          const perSellerKey = `${input.idempotencyKey}:${sellerId}`;
          const existing = await this.financeRepo.findSettlementByIdempotencyKey(perSellerKey, tx);
          if (existing) {
            createdBatches.push(existing);
            continue;
          }

          const totalNetMinor = payables.reduce((s, p) => s + p.netPayableMinor, 0n);
          const created = await this.financeRepo.createSettlementRecord(
            {
              batchCode: `SET-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
              sellerId,
              idempotencyKey: perSellerKey,
              paymentMethod: input.paymentMethod,
              payableIds: payables.map((p) => p.id),
              totalNetMinor,
              createdByAdminId: principal.sub,
              supportingDocRef: input.supportingDocRef ?? null,
            },
            tx,
          );

          for (const p of payables) {
            await this.financeRepo.updatePayableAmounts(p.id, { settlementId: created.id }, tx);
          }

          await this.audit.record(
            {
              actorId: principal.sub,
              actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
              action: 'SELLER_SETTLEMENT_CREATED',
              resourceType: 'SellerSettlement',
              resourceId: created.id,
              afterJson: {
                batchCode: created.batchCode,
                sellerId,
                totalNetMinor: totalNetMinor.toString(),
                payableCount: payables.length,
              },
            },
            tx,
          );

          createdBatches.push(created);
        }

        return {
          settlement: serializeSettlement(createdBatches[0]!),
          settlements: createdBatches.map(serializeSettlement),
          duplicatePrevented: false,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * CHECKER step (Approval ONLY): Enforces Maker !== Checker + MFA.
   * Transitions PENDING_APPROVAL -> APPROVED (payment NOT yet initiated or confirmed!).
   */
  async approveSettlement(principal: AuthenticatedPrincipal, settlementId: string) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const s = await this.financeRepo.findSettlementById(settlementId, tx);
        if (!s) {
          throw new NotFoundException({
            code: 'SETTLEMENT_NOT_FOUND',
            message: 'Seller settlement batch not found.',
          });
        }
        if (s.status !== SellerSettlementStatus.PENDING_APPROVAL) {
          throw new ConflictException({
            code: 'SETTLEMENT_NOT_PENDING_APPROVAL',
            message: `Settlement is in status ${s.status} and cannot be approved.`,
          });
        }
        if (s.createdByAdminId === principal.sub) {
          throw new ForbiddenException({
            code: 'MAKER_CHECKER_VIOLATION',
            message: 'An administrator cannot approve their own financial settlement batch.',
          });
        }

        const approved = await this.financeRepo.updateSettlementWithOptimisticLock(
          s.id,
          s.version,
          {
            status: SellerSettlementStatus.APPROVED,
            approvedByAdminId: principal.sub,
            approvedAt: new Date(),
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'SELLER_SETTLEMENT_APPROVED',
            resourceType: 'SellerSettlement',
            resourceId: s.id,
            afterJson: {
              batchCode: s.batchCode,
              createdByAdminId: s.createdByAdminId,
              approvedByAdminId: principal.sub,
              totalNetMinor: s.totalNetMinor.toString(),
            },
          },
          tx,
        );

        return { settlement: serializeSettlement(approved) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * PAYMENT INITIATION step: Separate from Approval and Confirmation!
   * Calls MockPayoutAdapter (never real banks) outside DB lock.
   * Transitions APPROVED -> DISBURSING (or FAILED if mock payout fails).
   */
  async initiateSettlementPayment(
    principal: AuthenticatedPrincipal,
    settlementId: string,
    input: { forceMockFailure: boolean; supportingDocRef?: string },
  ) {
    const preCheck = await this.financeRepo.findSettlementById(settlementId);
    if (!preCheck) {
      throw new NotFoundException({
        code: 'SETTLEMENT_NOT_FOUND',
        message: 'Seller settlement batch not found.',
      });
    }
    if (
      preCheck.status !== SellerSettlementStatus.APPROVED &&
      preCheck.status !== SellerSettlementStatus.FAILED
    ) {
      throw new ConflictException({
        code: 'SETTLEMENT_NOT_READY_FOR_INITIATION',
        message: `Settlement must be APPROVED (or FAILED for retry) before initiating payment (current: ${preCheck.status}).`,
      });
    }

    const attemptKey = `payout_init:${preCheck.id}:v${preCheck.version}`;
    const payoutResult = await this.payoutAdapter.disburse({
      settlementId: preCheck.id,
      beneficiaryId: preCheck.sellerId,
      amountMinor: preCheck.totalNetMinor,
      idempotencyKey: attemptKey,
      forceFail: input.forceMockFailure,
    });

    return this.txManager.runInTransaction(
      async (tx) => {
        const current = await this.financeRepo.findSettlementById(settlementId, tx);
        if (!current) {
          throw new NotFoundException({
            code: 'SETTLEMENT_NOT_FOUND',
            message: 'Seller settlement batch not found.',
          });
        }
        if (
          current.status !== SellerSettlementStatus.APPROVED &&
          current.status !== SellerSettlementStatus.FAILED
        ) {
          throw new ConflictException({
            code: 'SETTLEMENT_CONCURRENT_STATE_CHANGE',
            message: `Settlement changed status concurrently to ${current.status}.`,
          });
        }

        if (payoutResult.status !== 'COMPLETED') {
          const failed = await this.financeRepo.updateSettlementWithOptimisticLock(
            current.id,
            current.version,
            {
              status: SellerSettlementStatus.FAILED,
              failureReason: payoutResult.failureReason ?? 'MOCK_PAYOUT_INITIATION_FAILED',
            },
            tx,
          );

          await this.audit.record(
            {
              actorId: principal.sub,
              actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
              action: 'SELLER_SETTLEMENT_PAYMENT_FAILED',
              resourceType: 'SellerSettlement',
              resourceId: current.id,
              afterJson: {
                batchCode: current.batchCode,
                failureReason: failed.failureReason,
              },
            },
            tx,
          );

          return { settlement: serializeSettlement(failed), initiated: false };
        }

        const disbursing = await this.financeRepo.updateSettlementWithOptimisticLock(
          current.id,
          current.version,
          {
            status: SellerSettlementStatus.DISBURSING,
            initiatedAt: new Date(),
            payoutProviderRef: payoutResult.providerRef,
            failureReason: null,
            ...(input.supportingDocRef ? { supportingDocRef: input.supportingDocRef } : {}),
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'SELLER_SETTLEMENT_PAYMENT_INITIATED',
            resourceType: 'SellerSettlement',
            resourceId: current.id,
            afterJson: {
              batchCode: current.batchCode,
              mockProviderRef: payoutResult.providerRef,
              status: disbursing.status,
            },
          },
          tx,
        );

        return { settlement: serializeSettlement(disbursing), initiated: true };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * PAYMENT CONFIRMATION step: Transitions DISBURSING -> COMPLETED with verified bank/UTR reference,
   * posts immutable balanced double-entry disbursement ledger, and marks linked payables SETTLED.
   */
  async confirmSettlementPayment(
    principal: AuthenticatedPrincipal,
    settlementId: string,
    input: { bankOrUtrReference: string; supportingDocRef?: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const s = await this.financeRepo.findSettlementById(settlementId, tx);
        if (!s) {
          throw new NotFoundException({
            code: 'SETTLEMENT_NOT_FOUND',
            message: 'Seller settlement batch not found.',
          });
        }
        if (s.status === SellerSettlementStatus.COMPLETED) {
          throw new ConflictException({
            code: 'SETTLEMENT_IMMUTABLE',
            message: 'Completed settlement cannot be edited or confirmed again.',
          });
        }
        if (s.status !== SellerSettlementStatus.DISBURSING) {
          throw new ConflictException({
            code: 'SETTLEMENT_NOT_DISBURSING',
            message: `Payment must be initiated (DISBURSING) before confirmation (current: ${s.status}).`,
          });
        }

        const sellerAcc = await this.ledger.getOrCreateAccount(
          LedgerAccountType.SELLER_PAYABLE,
          s.sellerId,
          tx,
        );
        const payoutClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.PAYOUT_DISBURSEMENT_CLEARING,
          null,
          tx,
        );

        const { transaction } = await this.ledger.postTransaction(
          {
            idempotencyKey: `settle_confirm:${s.id}`,
            txType: 'SELLER_SETTLEMENT_DISBURSED',
            referenceType: 'SellerSettlement',
            referenceId: s.id,
            description: `Confirmed seller settlement ${s.batchCode} (UTR/Ref: ${input.bankOrUtrReference})`,
            createdByActorId: principal.sub,
            entries: [
              {
                accountId: sellerAcc.id,
                direction: LedgerEntryDirection.DEBIT,
                amountMinor: s.totalNetMinor,
              },
              {
                accountId: payoutClearing.id,
                direction: LedgerEntryDirection.CREDIT,
                amountMinor: s.totalNetMinor,
              },
            ],
          },
          tx,
        );

        const completed = await this.financeRepo.updateSettlementWithOptimisticLock(
          s.id,
          s.version,
          {
            status: SellerSettlementStatus.COMPLETED,
            confirmedAt: new Date(),
            confirmedByAdminId: principal.sub,
            payoutProviderRef: input.bankOrUtrReference,
            supportingDocRef: input.supportingDocRef ?? s.supportingDocRef,
            ledgerTransactionId: transaction.id,
          },
          tx,
        );

        const linkedPayables = await this.codRepo.findPayablesBySettlementId(s.id, tx);
        for (const p of linkedPayables) {
          await this.financeRepo.updatePayableAmounts(p.id, { status: 'SETTLED' }, tx);
        }

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'SELLER_SETTLEMENT_COMPLETED',
            resourceType: 'SellerSettlement',
            resourceId: s.id,
            afterJson: {
              batchCode: s.batchCode,
              bankOrUtrReference: input.bankOrUtrReference,
              ledgerTransactionId: transaction.id,
              totalNetMinor: s.totalNetMinor.toString(),
            },
          },
          tx,
        );

        await this.outbox.enqueue(
          {
            aggregateType: 'SellerSettlement',
            aggregateId: s.id,
            eventType: 'seller.settlement.completed',
            payloadJson: {
              batchCode: s.batchCode,
              sellerId: s.sellerId,
              totalNetMinor: s.totalNetMinor.toString(),
              bankOrUtrReference: input.bankOrUtrReference,
            },
          },
          tx,
        );

        return { settlement: serializeSettlement(completed) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * CONTROLLED SETTLEMENT REVERSAL: NEVER edits or deletes completed settlement/ledger entries!
   * Posts an explicit reversal ledger transaction and releases payables back to ELIGIBLE.
   */
  async reverseCompletedSettlement(
    principal: AuthenticatedPrincipal,
    settlementId: string,
    input: { reason: string; idempotencyKey: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const s = await this.financeRepo.findSettlementById(settlementId, tx);
        if (!s) {
          throw new NotFoundException({
            code: 'SETTLEMENT_NOT_FOUND',
            message: 'Seller settlement batch not found.',
          });
        }
        if (s.status !== SellerSettlementStatus.COMPLETED || !s.ledgerTransactionId) {
          throw new ConflictException({
            code: 'SETTLEMENT_NOT_REVERSIBLE',
            message: `Only COMPLETED settlements with a posted ledger transaction can be reversed (current: ${s.status}).`,
          });
        }

        const reversalTx = await this.ledger.reverseTransaction(
          {
            originalTransactionId: s.ledgerTransactionId,
            reason: `Settlement ${s.batchCode} reversed: ${input.reason}`,
            actorId: principal.sub,
            idempotencyKey: `settlement_rev:${input.idempotencyKey}`,
          },
          tx,
        );

        const reversed = await this.financeRepo.updateSettlementWithOptimisticLock(
          s.id,
          s.version,
          {
            status: SellerSettlementStatus.REVERSED,
            reversedAt: new Date(),
            reversalReason: input.reason,
            reversalLedgerTransactionId: reversalTx.id,
          },
          tx,
        );

        const linkedPayables = await this.codRepo.findPayablesBySettlementId(s.id, tx);
        for (const p of linkedPayables) {
          await this.financeRepo.updatePayableAmounts(
            p.id,
            { status: 'ELIGIBLE', settlementId: null },
            tx,
          );
        }

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'SELLER_SETTLEMENT_REVERSED',
            resourceType: 'SellerSettlement',
            resourceId: s.id,
            afterJson: {
              batchCode: s.batchCode,
              reason: input.reason,
              reversalLedgerTransactionId: reversalTx.id,
            },
          },
          tx,
        );

        return { settlement: serializeSettlement(reversed) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 4. TWO-STAGE REFUND WORKFLOW (REQUESTED -> APPROVED -> COMPLETED)
   * ============================================================================ */

  async listRefundsAdmin(query: {
    orderGroupId?: string;
    sellerOrderId?: string;
    status?: RefundLifecycleStatus;
    page?: unknown;
    limit?: unknown;
  }) {
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'amountMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listRefunds(
      { orderGroupId: query.orderGroupId, sellerOrderId: query.sellerOrderId, status: query.status },
      pagination,
    );
    return {
      ...page,
      items: page.items.map(serializeRefund),
    };
  }

  async createRefundRequest(
    principal: AuthenticatedPrincipal,
    input: {
      orderGroupId: string;
      sellerOrderId?: string;
      amountMinor: string;
      reason: string;
      isCodRefundException: boolean;
      idempotencyKey: string;
    },
  ) {
    const amountMinor = BigInt(input.amountMinor);
    assertPositivePaise(amountMinor, 'amountMinor');

    return this.txManager.runInTransaction(
      async (tx) => {
        const existing = await this.financeRepo.findRefundByIdempotencyKey(
          input.idempotencyKey,
          tx,
        );
        if (existing) {
          return { refund: serializeRefund(existing), duplicatePrevented: true };
        }

        // Validate against eligible order / payable ceiling (prevent over-refund!)
        let maxEligibleMinor: bigint | null = null;
        if (input.sellerOrderId) {
          const payable = await this.financeRepo.findPayableBySellerOrderId(
            input.sellerOrderId,
            tx,
          );
          if (payable) {
            if (payable.orderGroupId !== input.orderGroupId) {
              throw new BadRequestException({
                code: 'REFUND_ORDER_MISMATCH',
                message: `Seller order ${input.sellerOrderId} does not belong to order group ${input.orderGroupId}.`,
              });
            }
            maxEligibleMinor = payable.grossMinor;
          }
        }
        if (maxEligibleMinor === null) {
          const og = await this.checkoutRepo.findOrderGroupById(input.orderGroupId, tx);
          if (!og) {
            throw new NotFoundException({
              code: 'ORDER_GROUP_NOT_FOUND',
              message: `Order group ${input.orderGroupId} not found.`,
            });
          }
          if (input.sellerOrderId) {
            const so = og.sellerOrders.find((s) => s.id === input.sellerOrderId);
            if (!so) {
              throw new NotFoundException({
                code: 'SELLER_ORDER_NOT_FOUND',
                message: `Seller order ${input.sellerOrderId} not found in order group.`,
              });
            }
            maxEligibleMinor = so.itemSubtotalMinor;
          } else {
            maxEligibleMinor = og.grandTotalMinor;
          }
        }

        const priorRefunds = await this.financeRepo.listRefunds(
          {
            orderGroupId: input.orderGroupId,
            sellerOrderId: input.sellerOrderId,
          },
          parsePaginationQuery(
            { page: 1, limit: 100 },
            ['createdAt', 'amountMinor', 'status'],
            'createdAt',
          ),
          tx,
        );
        const alreadyCommitted = priorRefunds.items
          .filter((r) => r.status !== 'REJECTED' && r.status !== 'FAILED')
          .reduce((s, r) => s + r.amountMinor, 0n);

        if (alreadyCommitted + amountMinor > maxEligibleMinor) {
          throw new BadRequestException({
            code: 'OVER_REFUND_BLOCKED',
            message: `Requested refund (${amountMinor.toString()}) plus existing refunds (${alreadyCommitted.toString()}) exceeds eligible order amount (${maxEligibleMinor.toString()}).`,
          });
        }

        const created = await this.financeRepo.createRefundRecord(
          {
            orderGroupId: input.orderGroupId,
            sellerOrderId: input.sellerOrderId ?? null,
            paymentRecordId: null,
            idempotencyKey: input.idempotencyKey,
            amountMinor,
            reason: input.reason,
            isCodRefundException: input.isCodRefundException,
            requestedByActorId: principal.sub,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'REFUND_REQUESTED',
            resourceType: 'RefundRecord',
            resourceId: created.id,
            afterJson: {
              orderGroupId: input.orderGroupId,
              sellerOrderId: input.sellerOrderId ?? null,
              amountMinor: amountMinor.toString(),
              isCodRefundException: input.isCodRefundException,
            },
          },
          tx,
        );

        return { refund: serializeRefund(created), duplicatePrevented: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * Stage 1: Approve or Reject a refund request.
   * Approval does NOT claim the customer has received money yet!
   */
  async decideRefund(
    principal: AuthenticatedPrincipal,
    refundId: string,
    input: { decision: 'APPROVE' | 'REJECT'; rejectionReason?: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const refund = await this.financeRepo.findRefundById(refundId, tx);
        if (!refund) {
          throw new NotFoundException({ code: 'REFUND_NOT_FOUND', message: 'Refund not found.' });
        }
        if (refund.status !== 'REQUESTED') {
          throw new ConflictException({
            code: 'REFUND_NOT_REQUESTED',
            message: `Refund is in status ${refund.status} and cannot be decided.`,
          });
        }
        if (input.decision === 'REJECT' && (!input.rejectionReason || input.rejectionReason.trim().length < 5)) {
          throw new BadRequestException({
            code: 'REJECTION_REASON_REQUIRED',
            message: 'A clear rejection reason (min 5 characters) is required.',
          });
        }

        const nextStatus: RefundLifecycleStatus =
          input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';

        const updated = await this.financeRepo.updateRefundWithOptimisticLock(
          refund.id,
          refund.version,
          {
            status: nextStatus,
            approvedByAdminId: principal.sub,
            rejectionReason: input.decision === 'REJECT' ? (input.rejectionReason ?? null) : null,
            processedAt: new Date(),
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: input.decision === 'APPROVE' ? 'REFUND_APPROVED' : 'REFUND_REJECTED',
            resourceType: 'RefundRecord',
            resourceId: refund.id,
            afterJson: {
              status: updated.status,
              amountMinor: refund.amountMinor.toString(),
              rejectionReason: updated.rejectionReason,
            },
          },
          tx,
        );

        return { refund: serializeRefund(updated) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * Stage 2: Complete an APPROVED refund, posting balanced double-entry ledger & adjusting seller payable.
   */
  async completeRefund(
    principal: AuthenticatedPrincipal,
    refundId: string,
    input: { providerRefundRef?: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const refund = await this.financeRepo.findRefundById(refundId, tx);
        if (!refund) {
          throw new NotFoundException({ code: 'REFUND_NOT_FOUND', message: 'Refund not found.' });
        }
        if (refund.status !== 'APPROVED') {
          throw new ConflictException({
            code: 'REFUND_NOT_APPROVED',
            message: `Refund must be APPROVED before completion (current: ${refund.status}).`,
          });
        }

        const refundClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.REFUND_CLEARING,
          null,
          tx,
        );

        let debitAccountId: string;
        if (refund.sellerOrderId) {
          const payable = await this.financeRepo.findPayableBySellerOrderId(
            refund.sellerOrderId,
            tx,
          );
          if (payable) {
            if (payable.status === 'SETTLED') {
              throw new ConflictException({
                code: 'PAYABLE_ALREADY_SETTLED',
                message:
                  'Seller payable is already SETTLED. Reverse settlement or create a separate seller recovery workflow before refunding against this payable.',
              });
            }
            if (refund.amountMinor > payable.netPayableMinor) {
              throw new BadRequestException({
                code: 'REFUND_EXCEEDS_NET_PAYABLE',
                message: 'Refund exceeds remaining net seller payable.',
              });
            }

            await this.financeRepo.updatePayableAmounts(
              payable.id,
              {
                refundsDeductedMinor: payable.refundsDeductedMinor + refund.amountMinor,
                netPayableMinor: payable.netPayableMinor - refund.amountMinor,
              },
              tx,
            );

            // OPEN-002 fix: avoid debiting SELLER_PAYABLE before COD verification credits it.
            if (payable.status === 'PENDING_VERIFICATION') {
              const clearing = await this.ledger.getOrCreateAccount(
                LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
                null,
                tx,
              );
              debitAccountId = clearing.id;
            } else {
              const sellerAcc = await this.ledger.getOrCreateAccount(
                LedgerAccountType.SELLER_PAYABLE,
                payable.sellerId,
                tx,
              );
              debitAccountId = sellerAcc.id;
            }
          } else {
            const clearing = await this.ledger.getOrCreateAccount(
              LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
              null,
              tx,
            );
            debitAccountId = clearing.id;
          }
        } else {
          const clearing = await this.ledger.getOrCreateAccount(
            LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
            null,
            tx,
          );
          debitAccountId = clearing.id;
        }

        const { transaction } = await this.ledger.postTransaction(
          {
            idempotencyKey: `refund_complete:${refund.id}`,
            txType: refund.isCodRefundException ? 'COD_REFUND_EXCEPTION_COMPLETED' : 'REFUND_COMPLETED',
            referenceType: 'RefundRecord',
            referenceId: refund.id,
            description: `Completed refund ${refund.id} for orderGroup ${refund.orderGroupId}`,
            createdByActorId: principal.sub,
            entries: [
              {
                accountId: debitAccountId,
                direction: LedgerEntryDirection.DEBIT,
                amountMinor: refund.amountMinor,
              },
              {
                accountId: refundClearing.id,
                direction: LedgerEntryDirection.CREDIT,
                amountMinor: refund.amountMinor,
              },
            ],
          },
          tx,
        );

        const refCode =
          input.providerRefundRef ?? `MOCK-REF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

        const completed = await this.financeRepo.updateRefundWithOptimisticLock(
          refund.id,
          refund.version,
          {
            status: 'COMPLETED',
            completedByAdminId: principal.sub,
            providerRefundRef: refCode,
            ledgerTransactionId: transaction.id,
            completedAt: new Date(),
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'REFUND_COMPLETED',
            resourceType: 'RefundRecord',
            resourceId: refund.id,
            afterJson: {
              providerRefundRef: refCode,
              ledgerTransactionId: transaction.id,
              amountMinor: refund.amountMinor.toString(),
            },
          },
          tx,
        );

        return { refund: serializeRefund(completed) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 5. SELLER FINANCIAL PORTAL (STRICTLY READ-ONLY & TENANT-ISOLATED)
   * ============================================================================ */

  async getSellerFinanceSummary(principal: AuthenticatedPrincipal) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_READ',
      allowSuspendedForRead: true,
    });

    const [payablesPage, settlementsPage, adjustments] = await Promise.all([
      this.financeRepo.listSellerPayables(
        { sellerId: access.sellerId },
        parsePaginationQuery(
          { page: 1, limit: 100 },
          ['createdAt', 'netPayableMinor', 'status'],
          'createdAt',
        ),
      ),
      this.financeRepo.listSellerSettlements(
        { sellerId: access.sellerId },
        parsePaginationQuery(
          { page: 1, limit: 100 },
          ['createdAt', 'totalNetMinor', 'status'],
          'createdAt',
        ),
      ),
      this.financeRepo.listSellerAdjustments({ sellerId: access.sellerId }),
    ]);

    let grossSalesMinor = 0n;
    let commissionTotalMinor = 0n;
    let deductionsTotalMinor = 0n;
    let refundsDeductedMinor = 0n;
    let pendingVerificationPayableMinor = 0n;
    let onHoldReservePayableMinor = 0n;
    let eligiblePayableMinor = 0n;
    let settledPayableMinor = 0n;

    for (const p of payablesPage.items) {
      if (p.status === 'REVERSED') continue;
      grossSalesMinor += p.grossMinor;
      commissionTotalMinor += p.commissionMinor;
      deductionsTotalMinor += p.deductionsMinor;
      refundsDeductedMinor += p.refundsDeductedMinor;
      if (p.status === 'PENDING_VERIFICATION') pendingVerificationPayableMinor += p.netPayableMinor;
      else if (p.status === 'ON_HOLD_RESERVE') onHoldReservePayableMinor += p.netPayableMinor;
      else if (p.status === 'ELIGIBLE') eligiblePayableMinor += p.netPayableMinor;
      else if (p.status === 'SETTLED') settledPayableMinor += p.netPayableMinor;
    }

    return {
      sellerId: access.sellerId,
      readOnlyPortal: true,
      grossSalesMinor: grossSalesMinor.toString(),
      commissionTotalMinor: commissionTotalMinor.toString(),
      deductionsTotalMinor: deductionsTotalMinor.toString(),
      refundsDeductedMinor: refundsDeductedMinor.toString(),
      pendingVerificationPayableMinor: pendingVerificationPayableMinor.toString(),
      onHoldReservePayableMinor: onHoldReservePayableMinor.toString(),
      eligiblePayableMinor: eligiblePayableMinor.toString(),
      settledPayableMinor: settledPayableMinor.toString(),
      payablesCount: payablesPage.pagination.total,
      settlementsCount: settlementsPage.pagination.total,
      adjustmentsCount: adjustments.length,
      policyNote:
        'Only verified COD cash collections whose reserve hold has been cleared become Eligible for Settlement. Settlements are approved and executed by DeliveryCaptain Finance.',
    };
  }

  async listSellerPayables(
    principal: AuthenticatedPrincipal,
    query: {
      status?: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED';
      page?: unknown;
      limit?: unknown;
    },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_READ',
      allowSuspendedForRead: true,
    });
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'netPayableMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listSellerPayables(
      { sellerId: access.sellerId, status: query.status },
      pagination,
    );
    const adjustments = await this.financeRepo.listSellerAdjustments({
      sellerId: access.sellerId,
    });
    return {
      ...page,
      items: page.items.map(serializePayable),
      adjustments: adjustments.map(serializeAdjustment),
    };
  }

  async listSellerSettlements(
    principal: AuthenticatedPrincipal,
    query: { status?: SellerSettlementStatus; page?: unknown; limit?: unknown },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_READ',
      allowSuspendedForRead: true,
    });
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'totalNetMinor', 'status'],
      'createdAt',
    );
    const page = await this.financeRepo.listSellerSettlements(
      { sellerId: access.sellerId, status: query.status },
      pagination,
    );
    return {
      ...page,
      items: page.items.map(serializeSettlement),
    };
  }

  async exportSellerStatementCsv(principal: AuthenticatedPrincipal): Promise<string> {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_READ',
      allowSuspendedForRead: true,
    });
    const payables = await this.financeRepo.listSellerPayables(
      { sellerId: access.sellerId },
      parsePaginationQuery(
        { page: 1, limit: 100 },
        ['createdAt', 'netPayableMinor', 'status'],
        'createdAt',
      ),
    );
    const settlements = await this.financeRepo.listSellerSettlements(
      { sellerId: access.sellerId },
      parsePaginationQuery(
        { page: 1, limit: 100 },
        ['createdAt', 'totalNetMinor', 'status'],
        'createdAt',
      ),
    );
    const settlementById = new Map(settlements.items.map((s) => [s.id, s]));

    const headers = [
      'SellerOrderId',
      'OrderGroupId',
      'Status',
      'GrossPaise',
      'CommissionPaise',
      'DeductionsPaise',
      'RefundsDeductedPaise',
      'NetPayablePaise',
      'SettlementBatchCode',
      'SettlementStatus',
      'PayoutReference',
      'CreatedAt',
    ];
    const rows = payables.items.map((p) => {
      const s = p.settlementId ? settlementById.get(p.settlementId) : undefined;
      return [
        p.sellerOrderId,
        p.orderGroupId,
        p.status,
        p.grossMinor.toString(),
        p.commissionMinor.toString(),
        p.deductionsMinor.toString(),
        p.refundsDeductedMinor.toString(),
        p.netPayableMinor.toString(),
        s?.batchCode ?? '',
        s?.status ?? '',
        s?.payoutProviderRef ?? '',
        p.createdAt,
      ]
        .map(escapeCsvCell)
        .join(',');
    });

    return [headers.join(','), ...rows].join('\n');
  }
}
