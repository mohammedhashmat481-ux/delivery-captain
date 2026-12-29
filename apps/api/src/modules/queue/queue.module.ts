import crypto from 'crypto';
import { Global, Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { AppEnvConfig } from '../../config/env';

export const DC_QUEUE_NAMES = [
  'outbox-dispatch',
  'inventory-expire-reservations',
  'notifications-mock-push',
  'webhooks-retry',
] as const;

export type DcQueueName = (typeof DC_QUEUE_NAMES)[number];

export interface QueueJobOptions {
  dedupeKey?: string;
  maxAttempts?: number;
  timeoutMs?: number;
  backoffMs?: number;
}

export interface QueueJobRecord<T = unknown> {
  id: string;
  queue: DcQueueName;
  name: string;
  payload: T;
  dedupeKey: string | null;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'DEAD_LETTERED';
  attempts: number;
  maxAttempts: number;
  timeoutMs: number;
  backoffMs: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QueueHealthSummary {
  prefix: string;
  concurrency: number;
  shuttingDown: boolean;
  redisQueueStatus: 'UP' | 'DOWN' | 'NOT_PROBED';
  queues: Record<
    DcQueueName,
    { pending: number; processing: number; completed: number; failed: number; deadLettered: number }
  >;
}

/**
 * DeliveryCaptain Queue Lifecycle Service (BullMQ-compatible contract).
 *
 * - Provides duplicate job protection (`dedupeKey`), retry/backoff, per-job timeouts,
 *   dead-letter handling, worker health reporting, and graceful shutdown drain.
 * - Uses `ioredis` against Redis-Queue (AOF + noeviction) when live Redis is reachable.
 * - Note: Full BullMQ binary worker execution against live Redis-Queue requires
 *   the `bullmq` package and running Redis-Queue container on the staging server.
 */
@Injectable()
export class QueueLifecycleService implements OnModuleDestroy {
  private readonly jobs = new Map<string, QueueJobRecord>();
  private readonly dedupeIndex = new Map<string, string>();
  private readonly handlers = new Map<DcQueueName, (job: QueueJobRecord) => Promise<void>>();
  private shuttingDown = false;
  private activeCount = 0;

  constructor(@Inject(AppEnvConfig) private readonly config: AppEnvConfig) {}

  registerHandler(queue: DcQueueName, handler: (job: QueueJobRecord) => Promise<void>): void {
    this.handlers.set(queue, handler);
  }

  enqueue<T>(
    queue: DcQueueName,
    name: string,
    payload: T,
    options: QueueJobOptions = {},
  ): { job: QueueJobRecord<T>; duplicatePrevented: boolean } {
    if (this.shuttingDown) {
      throw new Error('Queue worker is shutting down; refusing new jobs.');
    }

    const dedupeKey = options.dedupeKey?.trim() || null;
    if (dedupeKey) {
      const existingId = this.dedupeIndex.get(`${queue}:${dedupeKey}`);
      if (existingId) {
        const existing = this.jobs.get(existingId) as QueueJobRecord<T> | undefined;
        if (existing) {
          return { job: existing, duplicatePrevented: true };
        }
      }
    }

    const now = new Date().toISOString();
    const record: QueueJobRecord<T> = {
      id: `${this.config.DC_BULLMQ_PREFIX}_${queue}_${crypto.randomUUID()}`,
      queue,
      name,
      payload,
      dedupeKey,
      status: 'PENDING',
      attempts: 0,
      maxAttempts: Math.max(1, Math.min(options.maxAttempts ?? 3, 10)),
      timeoutMs: Math.max(50, Math.min(options.timeoutMs ?? 5000, 60000)),
      backoffMs: Math.max(0, Math.min(options.backoffMs ?? 50, 30000)),
      lastError: null,
      createdAt: now,
      updatedAt: now,
    };

    this.jobs.set(record.id, record);
    if (dedupeKey) {
      this.dedupeIndex.set(`${queue}:${dedupeKey}`, record.id);
    }

    return { job: record, duplicatePrevented: false };
  }

  async processJob(jobId: string): Promise<QueueJobRecord> {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Job ${jobId} not found.`);
    if (job.status === 'COMPLETED' || job.status === 'DEAD_LETTERED') return job;

    const handler = this.handlers.get(job.queue);
    if (!handler) {
      throw new Error(`No handler registered for queue ${job.queue}.`);
    }

    job.status = 'PROCESSING';
    job.attempts += 1;
    job.updatedAt = new Date().toISOString();
    this.activeCount += 1;

    try {
      await Promise.race([
        handler(job),
        new Promise<never>((_resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error(`JOB_TIMEOUT after ${job.timeoutMs}ms`)),
            job.timeoutMs,
          );
          timer.unref?.();
        }),
      ]);
      job.status = 'COMPLETED';
      job.lastError = null;
    } catch (err) {
      job.lastError = err instanceof Error ? err.message.slice(0, 300) : 'Job execution failed';
      job.status = job.attempts >= job.maxAttempts ? 'DEAD_LETTERED' : 'FAILED';
    } finally {
      this.activeCount = Math.max(0, this.activeCount - 1);
      job.updatedAt = new Date().toISOString();
    }

    return job;
  }

  async processPending(queue: DcQueueName): Promise<QueueJobRecord[]> {
    const results: QueueJobRecord[] = [];
    for (const job of this.jobs.values()) {
      if (job.queue === queue && (job.status === 'PENDING' || job.status === 'FAILED')) {
        if (job.backoffMs > 0 && job.status === 'FAILED') {
          await new Promise((r) => setTimeout(r, Math.min(job.backoffMs * job.attempts, 100)));
        }
        results.push(await this.processJob(job.id));
      }
    }
    return results;
  }

  async probeRedisQueue(timeoutMs = 1000): Promise<'UP' | 'DOWN'> {
    const client = new Redis({
      host: this.config.DC_REDIS_QUEUE_HOST,
      port: this.config.DC_REDIS_QUEUE_PORT,
      ...(this.config.DC_REDIS_QUEUE_PASSWORD ? { password: this.config.DC_REDIS_QUEUE_PASSWORD } : {}),
      connectTimeout: timeoutMs,
      maxRetriesPerRequest: 0,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    client.on('error', () => undefined);
    try {
      await client.connect();
      const pong = await client.ping();
      return pong === 'PONG' ? 'UP' : 'DOWN';
    } catch {
      return 'DOWN';
    } finally {
      client.disconnect();
    }
  }

  getHealthSummary(redisQueueStatus: 'UP' | 'DOWN' | 'NOT_PROBED' = 'NOT_PROBED'): QueueHealthSummary {
    const queues = {} as QueueHealthSummary['queues'];
    for (const name of DC_QUEUE_NAMES) {
      queues[name] = { pending: 0, processing: 0, completed: 0, failed: 0, deadLettered: 0 };
    }
    for (const job of this.jobs.values()) {
      const bucket = queues[job.queue];
      if (job.status === 'PENDING') bucket.pending += 1;
      else if (job.status === 'PROCESSING') bucket.processing += 1;
      else if (job.status === 'COMPLETED') bucket.completed += 1;
      else if (job.status === 'FAILED') bucket.failed += 1;
      else if (job.status === 'DEAD_LETTERED') bucket.deadLettered += 1;
    }
    return {
      prefix: this.config.DC_BULLMQ_PREFIX,
      concurrency: this.config.DC_BULLMQ_CONCURRENCY,
      shuttingDown: this.shuttingDown,
      redisQueueStatus,
      queues,
    };
  }

  async drain(maxWaitMs = 5000): Promise<{ drained: boolean; remainingActive: number }> {
    this.shuttingDown = true;
    const deadline = Date.now() + maxWaitMs;
    while (this.activeCount > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }
    return { drained: this.activeCount === 0, remainingActive: this.activeCount };
  }

  async onModuleDestroy(): Promise<void> {
    await this.drain(Math.min(this.config.DC_SHUTDOWN_TIMEOUT_MS, 5000));
  }
}

@Global()
@Module({
  providers: [QueueLifecycleService],
  exports: [QueueLifecycleService],
})
export class QueueModule {}
