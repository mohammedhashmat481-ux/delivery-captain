import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { AppEnvConfig } from '../../config/env';
import { sanitizeDatabaseTarget } from './prisma-error.mapper';

export type PrismaTxClient = Prisma.TransactionClient;

export interface TransactionOptions {
  isolationLevel?: Prisma.TransactionIsolationLevel;
  maxWaitMs?: number;
  timeoutMs?: number;
}

export interface TransactionManager {
  runInTransaction<T>(
    fn: (tx: unknown) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T>;
}

export const TRANSACTION_MANAGER = Symbol('DC_TRANSACTION_MANAGER');

export interface DatabaseHealthStatus {
  status: 'UP' | 'DOWN';
  endpoint: string;
  database: string;
  schema: string;
  latencyMs: number;
  error?: string;
}

/**
 * DeliveryCaptain PrismaService — owns the PostgreSQL connection lifecycle,
 * enforces schema & Bellary Online isolation guards, executes ACID transactions,
 * performs real `SELECT 1` readiness probes, and disconnects cleanly on shutdown.
 *
 * NEVER silently falls back to in-memory storage when PostgreSQL is unavailable.
 */
@Injectable()
export class PrismaService implements TransactionManager, OnModuleDestroy {
  private readonly prisma: PrismaClient;
  private readonly targetInfo: ReturnType<typeof sanitizeDatabaseTarget>;

  constructor(@Inject(AppEnvConfig) private readonly config: AppEnvConfig) {
    this.assertSafeDatabaseTarget(config.DATABASE_URL);
    this.targetInfo = sanitizeDatabaseTarget(config.DATABASE_URL);

    this.prisma = new PrismaClient({
      datasources: {
        db: {
          url: config.DATABASE_URL,
        },
      },
      log: config.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  private assertSafeDatabaseTarget(dbUrl: string): void {
    const lower = dbUrl.toLowerCase();
    if (lower.includes('bellaryonline')) {
      throw new Error(
        'FATAL ISOLATION GUARD: PrismaService refuses any DATABASE_URL referencing bellaryonline.',
      );
    }
    if (lower.includes('schema=public')) {
      throw new Error(
        'FATAL SCHEMA GUARD: PrismaService refuses schema=public; DeliveryCaptain requires schema=deliverycaptain.',
      );
    }
  }

  get client(): PrismaClient {
    return this.prisma;
  }

  getTargetSummary(): Readonly<{ host: string; port: string; database: string; schema: string }> {
    return this.targetInfo;
  }

  /**
   * Resolves either the active transaction client or the root PrismaClient.
   */
  resolveClient(tx?: unknown): PrismaClient | PrismaTxClient {
    return (tx as PrismaTxClient | undefined) ?? this.prisma;
  }

  /**
   * Executes a multi-step persistence operation inside a PostgreSQL ACID transaction.
   * Default isolation for financial writes can be upgraded to Serializable.
   */
  async runInTransaction<T>(
    fn: (tx: PrismaTxClient) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => fn(tx),
      {
        maxWait: options?.maxWaitMs ?? 5_000,
        timeout: options?.timeoutMs ?? 15_000,
        ...(options?.isolationLevel ? { isolationLevel: options.isolationLevel } : {}),
      },
    );
  }

  /**
   * Performs a genuine PostgreSQL `SELECT 1` readiness probe via Prisma.
   * Honestly reports DOWN if PostgreSQL is unreachable.
   */
  async checkDatabaseHealth(timeoutMs = 1500): Promise<DatabaseHealthStatus> {
    const start = Date.now();
    const endpoint = `${this.targetInfo.host}:${this.targetInfo.port}`;

    let timerHandle: NodeJS.Timeout | undefined;
    try {
      const probe = this.prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
      // Prevent late unhandled rejection if timeoutMs wins the race
      probe.catch(() => undefined);
      const timer = new Promise<never>((_resolve, reject) => {
        timerHandle = setTimeout(() => reject(new Error('Database health probe timed out')), timeoutMs);
        timerHandle.unref?.();
      });
      await Promise.race([probe, timer]);

      return {
        status: 'UP',
        endpoint,
        database: this.targetInfo.database,
        schema: this.targetInfo.schema,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message.replace(/postgresql:\/\/[^\s]+/gi, 'postgresql://[REDACTED]')
          : 'Database connection failed';
      return {
        status: 'DOWN',
        endpoint,
        database: this.targetInfo.database,
        schema: this.targetInfo.schema,
        latencyMs: Date.now() - start,
        error: message.split('\n')[0]?.slice(0, 180) || 'Database unreachable',
      };
    } finally {
      if (timerHandle) clearTimeout(timerHandle);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.prisma.$disconnect();
  }
}
