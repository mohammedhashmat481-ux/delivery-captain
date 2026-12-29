import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  assertPositivePaise,
  LedgerAccountType,
  LedgerEntryDirection,
} from '@dc/shared-types';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  ILedgerRepository,
  LEDGER_REPOSITORY,
  PersistedLedgerAccount,
  PersistedLedgerEntry,
  PersistedLedgerTransaction,
  PersistenceTx,
} from '../../persistence/repositories/interfaces';

export type LedgerAccountRecord = PersistedLedgerAccount;
export type LedgerEntryRecord = PersistedLedgerEntry;
export type LedgerTransactionRecord = PersistedLedgerTransaction;

/**
 * Repository-Backed Immutable Double-Entry Financial Ledger (Minor Units / Paise Only).
 * - Refuses unbalanced transactions (SUM(DEBIT) !== SUM(CREDIT)).
 * - Refuses non-positive entry amounts.
 * - Prevents duplicate transactions via unique idempotencyKey.
 * - Posted transactions are immutable; corrections occur ONLY via explicit reversal transactions.
 * - Composes cleanly inside an active PostgreSQL ACID transaction (`tx`).
 */
@Injectable()
export class FinancialLedgerService {
  constructor(
    @Inject(LEDGER_REPOSITORY) private readonly repo: ILedgerRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
  ) {}

  async getOrCreateAccount(
    accountType: LedgerAccountType,
    ownerId: string | null = null,
    tx?: PersistenceTx,
  ): Promise<LedgerAccountRecord> {
    return this.repo.getOrCreateAccount(accountType, ownerId, tx);
  }

  async getAccountBalance(
    accountType: LedgerAccountType,
    ownerId: string | null = null,
    tx?: PersistenceTx,
  ): Promise<bigint> {
    const code = ownerId ? `${accountType}:${ownerId}` : `${accountType}:PLATFORM`;
    const found = await this.repo.findAccountByCode(code, tx);
    return found?.balanceMinor ?? 0n;
  }

  async getCreditNormalBalance(
    accountType: LedgerAccountType,
    ownerId: string | null = null,
    tx?: PersistenceTx,
  ): Promise<bigint> {
    return -(await this.getAccountBalance(accountType, ownerId, tx));
  }

  async postTransaction(
    input: {
      idempotencyKey: string;
      txType: string;
      referenceType: string;
      referenceId: string;
      description: string;
      createdByActorId?: string | null;
      reversesTransactionId?: string | null;
      entries: Array<{
        accountId: string;
        direction: LedgerEntryDirection;
        amountMinor: bigint;
      }>;
    },
    outerTx?: PersistenceTx,
  ): Promise<{ transaction: LedgerTransactionRecord; duplicatePrevented: boolean }> {
    const execute = async (tx: PersistenceTx) => {
      const existing = await this.repo.findTransactionByIdempotencyKey(input.idempotencyKey, tx);
      if (existing) {
        return { transaction: existing, duplicatePrevented: true };
      }

      if (input.entries.length < 2) {
        throw new BadRequestException({
          code: 'LEDGER_MIN_TWO_ENTRIES',
          message: 'A double-entry ledger transaction requires at least 2 entries.',
        });
      }

      let debitTotal = 0n;
      let creditTotal = 0n;
      for (const entry of input.entries) {
        assertPositivePaise(entry.amountMinor, 'entry.amountMinor');
        const account = await this.repo.findAccountById(entry.accountId, tx);
        if (!account) {
          throw new BadRequestException({
            code: 'LEDGER_ACCOUNT_NOT_FOUND',
            message: `Unknown ledger account: ${entry.accountId}`,
          });
        }
        if (entry.direction === LedgerEntryDirection.DEBIT) debitTotal += entry.amountMinor;
        else creditTotal += entry.amountMinor;
      }

      if (debitTotal !== creditTotal) {
        throw new BadRequestException({
          code: 'LEDGER_UNBALANCED_TRANSACTION',
          message: `Unbalanced ledger transaction rejected: DEBIT=${debitTotal.toString()} !== CREDIT=${creditTotal.toString()}`,
        });
      }

      const transaction = await this.repo.createTransactionWithEntries(
        {
          idempotencyKey: input.idempotencyKey,
          txType: input.txType,
          referenceType: input.referenceType,
          referenceId: input.referenceId,
          description: input.description,
          reversesTransactionId: input.reversesTransactionId ?? null,
          createdByActorId: input.createdByActorId ?? null,
          entries: input.entries,
        },
        tx,
      );

      return { transaction, duplicatePrevented: false };
    };

    if (outerTx) return execute(outerTx);
    return this.txManager.runInTransaction((tx) => execute(tx), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  }

  async reverseTransaction(
    params: {
      originalTransactionId: string;
      idempotencyKey: string;
      reason: string;
      actorId: string;
    },
    outerTx?: PersistenceTx,
  ): Promise<LedgerTransactionRecord> {
    const execute = async (tx: PersistenceTx) => {
      const existing = await this.repo.findTransactionByIdempotencyKey(params.idempotencyKey, tx);
      if (existing) return existing;

      const original = await this.repo.findTransactionById(params.originalTransactionId, tx);
      if (!original) {
        throw new BadRequestException({
          code: 'LEDGER_TX_NOT_FOUND',
          message: `Cannot reverse unknown transaction: ${params.originalTransactionId}`,
        });
      }

      if (await this.repo.hasReversalForTransaction(original.id, tx)) {
        throw new ConflictException({
          code: 'LEDGER_TX_ALREADY_REVERSED',
          message: 'This ledger transaction has already been reversed.',
        });
      }

      const flippedEntries = original.entries.map((e) => ({
        accountId: e.accountId,
        direction:
          e.direction === LedgerEntryDirection.DEBIT
            ? LedgerEntryDirection.CREDIT
            : LedgerEntryDirection.DEBIT,
        amountMinor: e.amountMinor,
      }));

      const { transaction } = await this.postTransaction(
        {
          idempotencyKey: params.idempotencyKey,
          txType: `REVERSAL_${original.txType}`,
          referenceType: original.referenceType,
          referenceId: original.referenceId,
          description: `Reversal of ${original.id}: ${params.reason}`,
          createdByActorId: params.actorId,
          reversesTransactionId: original.id,
          entries: flippedEntries,
        },
        tx,
      );

      return transaction;
    };

    if (outerTx) return execute(outerTx);
    return this.txManager.runInTransaction((tx) => execute(tx), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  }

  async verifyGlobalBalanceInvariant(
    tx?: PersistenceTx,
  ): Promise<{ balanced: boolean; netDriftMinor: bigint; transactionCount: number }> {
    const summary = await this.repo.getGlobalBalanceSummary(tx);
    return {
      balanced: summary.netDriftMinor === 0n,
      netDriftMinor: summary.netDriftMinor,
      transactionCount: summary.transactionCount,
    };
  }
}
