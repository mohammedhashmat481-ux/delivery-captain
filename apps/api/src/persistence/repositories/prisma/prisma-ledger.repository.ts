import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LedgerAccountType, LedgerEntryDirection } from '@dc/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ILedgerRepository,
  PersistedLedgerAccount,
  PersistedLedgerTransaction,
  PersistenceTx,
} from '../interfaces';

function mapAccount(row: {
  id: string;
  code: string;
  accountType: string;
  ownerId: string | null;
  currencyCode: string;
  cachedBalanceMinor: bigint;
  version: number;
}): PersistedLedgerAccount {
  return {
    id: row.id,
    code: row.code,
    accountType: row.accountType as LedgerAccountType,
    ownerId: row.ownerId,
    currencyCode: 'INR',
    balanceMinor: row.cachedBalanceMinor,
    version: row.version,
  };
}

function mapTransaction(
  row: Prisma.LedgerTransactionGetPayload<{ include: { entries: true } }>,
): PersistedLedgerTransaction {
  return Object.freeze({
    id: row.id,
    idempotencyKey: row.idempotencyKey,
    txType: row.txType,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    description: row.description,
    reversesTransactionId: row.reversesTransactionId,
    createdByActorId: row.createdByActorId,
    createdAt: row.createdAt.toISOString(),
    entries: Object.freeze(
      row.entries.map((e) =>
        Object.freeze({
          id: e.id,
          transactionId: e.transactionId,
          accountId: e.accountId,
          direction: e.direction as LedgerEntryDirection,
          amountMinor: e.amountMinor,
        }),
      ),
    ),
  });
}

@Injectable()
export class PrismaLedgerRepository implements ILedgerRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getOrCreateAccount(
    accountType: LedgerAccountType,
    ownerId: string | null,
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerAccount> {
    const db = this.prisma.resolveClient(tx);
    const code = ownerId ? `${accountType}:${ownerId}` : `${accountType}:PLATFORM`;
    const row = await db.ledgerAccount.upsert({
      where: { code },
      update: {},
      create: {
        code,
        accountType,
        ownerId,
        currencyCode: 'INR',
        cachedBalanceMinor: 0n,
      },
    });
    return mapAccount(row);
  }

  async findAccountByCode(code: string, tx?: PersistenceTx): Promise<PersistedLedgerAccount | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.ledgerAccount.findUnique({ where: { code } });
    return row ? mapAccount(row) : null;
  }

  async findAccountById(id: string, tx?: PersistenceTx): Promise<PersistedLedgerAccount | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.ledgerAccount.findUnique({ where: { id } });
    return row ? mapAccount(row) : null;
  }

  async findTransactionByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerTransaction | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.ledgerTransaction.findUnique({
      where: { idempotencyKey },
      include: { entries: true },
    });
    return row ? mapTransaction(row) : null;
  }

  async findTransactionById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerTransaction | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.ledgerTransaction.findUnique({
      where: { id },
      include: { entries: true },
    });
    return row ? mapTransaction(row) : null;
  }

  async hasReversalForTransaction(originalTxId: string, tx?: PersistenceTx): Promise<boolean> {
    const db = this.prisma.resolveClient(tx);
    const found = await db.ledgerTransaction.findUnique({
      where: { reversesTransactionId: originalTxId },
      select: { id: true },
    });
    return found !== null;
  }

  /**
   * Atomically creates an immutable LedgerTransaction, its LedgerEntry rows, and
   * updates each affected LedgerAccount balance + optimistic lock version in deterministic
   * accountId order (prevents deadlocks under concurrent financial updates).
   */
  async createTransactionWithEntries(
    input: {
      idempotencyKey: string;
      txType: string;
      referenceType: string;
      referenceId: string;
      description: string;
      reversesTransactionId: string | null;
      createdByActorId: string | null;
      entries: Array<{
        accountId: string;
        direction: LedgerEntryDirection;
        amountMinor: bigint;
      }>;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerTransaction> {
    const execute = async (client: ReturnType<PrismaService['resolveClient']>) => {
      const created = await client.ledgerTransaction.create({
        data: {
          idempotencyKey: input.idempotencyKey,
          txType: input.txType,
          referenceType: input.referenceType,
          referenceId: input.referenceId,
          description: input.description,
          reversesTransactionId: input.reversesTransactionId,
          createdByActorId: input.createdByActorId,
          entries: {
            create: input.entries.map((e) => ({
              accountId: e.accountId,
              direction: e.direction,
              amountMinor: e.amountMinor,
            })),
          },
        },
        include: { entries: true },
      });

      // Deterministic accountId ordering prevents PostgreSQL lock-ordering deadlocks
      const deltasByAccount = new Map<string, bigint>();
      for (const e of input.entries) {
        const delta = e.direction === LedgerEntryDirection.DEBIT ? e.amountMinor : -e.amountMinor;
        deltasByAccount.set(e.accountId, (deltasByAccount.get(e.accountId) ?? 0n) + delta);
      }

      const sortedAccountIds = Array.from(deltasByAccount.keys()).sort();
      for (const accountId of sortedAccountIds) {
        const delta = deltasByAccount.get(accountId)!;
        await client.ledgerAccount.update({
          where: { id: accountId },
          data: {
            cachedBalanceMinor: { increment: delta },
            version: { increment: 1 },
          },
        });
      }

      return mapTransaction(created);
    };

    if (tx) return execute(this.prisma.resolveClient(tx));
    return this.prisma.runInTransaction((innerTx) => execute(innerTx), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  }

  async getGlobalBalanceSummary(
    tx?: PersistenceTx,
  ): Promise<{ netDriftMinor: bigint; transactionCount: number }> {
    const db = this.prisma.resolveClient(tx);
    const [agg, transactionCount] = await Promise.all([
      db.ledgerAccount.aggregate({ _sum: { cachedBalanceMinor: true } }),
      db.ledgerTransaction.count(),
    ]);
    return {
      netDriftMinor: agg._sum.cachedBalanceMinor ?? 0n,
      transactionCount,
    };
  }
}
