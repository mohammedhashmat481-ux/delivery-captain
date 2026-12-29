import crypto from 'crypto';
import { Global, Inject, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { Job, JobsOptions, Queue, Worker } from 'bullmq';
import Redis, { RedisOptions } from 'ioredis';
import { createAppLogger } from '../../common/logger';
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
  driver: 'in-memory' | 'bullmq';
  shuttingDown: boolean;
  redisQueueStatus: 'UP' | 'DOWN' | 'NOT_PROBED';
  queues: Record<
    DcQueueName,
    { pending: number; processing: number; completed: number; failed: number; deadLettered: number }
  >;
}

export function buildBullMqConnectionOptions(config: AppEnvConfig): RedisOptions {
  return {
    host: config.DC_REDIS_QUEUE_HOST,
    port: config.DC_REDIS_QUEUE_PORT,
    ...(config.DC_REDIS_QUEUE_PASSWORD ? { password: config.DC_REDIS_QUEUE_PASSWORD } : {}),
    // Required by BullMQ Workers for blocking commands (BRPOPLPUSH / BZPOPMIN)
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
}

export function buildDeterministicJobId(dedupeKey: string): string {
  const digest = crypto.createHash('sha256').update(dedupeKey.trim()).digest('hex').slice(0, 32);
  return `dcjob_${digest}`;
}

export function buildBullMqJobOptions(options: QueueJobOptions = {}): JobsOptions {
  const attempts = Math.max(1, Math.min(options.maxAttempts ?? 3, 10));
  const delay = Math.max(50, Math.min(options.backoffMs ?? 500, 30_000));
  const dedupeKey = options.dedupeKey?.trim() || undefined;
  return {
    ...(dedupeKey ? { jobId: buildDeterministicJobId(dedupeKey) } : {}),
    attempts,
    backoff: {
      type: 'exponential',
      delay,
    },
    removeOnComplete: { age: 3600, count: 500 },
    removeOnFail: false,
  };
}

/**
 * Real BullMQ Adapter (uses `bullmq` Queue + Worker over Redis-Queue with AOF + noeviction).
 * Activated explicitly when `DC_REDIS_ENABLE_LIVE=true` or inside `DC_RUNTIME_ROLE=worker`.
 * Note: Live Redis execution requires a running Redis-Queue instance on the staging/prod server.
 */
@Injectable()
export class BullMqQueueAdapter implements OnModuleDestroy {
  private readonly logger = createAppLogger(
    process.env.NODE_ENV === 'test' ? 'silent' : process.env.DC_LOG_LEVEL || 'info',
  );
  private readonly queues = new Map<DcQueueName, Queue>();
  private readonly workers = new Map<DcQueueName, Worker>();
  private closed = false;

  constructor(@Inject(AppEnvConfig) private readonly config: AppEnvConfig) {}

  getQueue(name: DcQueueName): Queue {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, {
        connection: buildBullMqConnectionOptions(this.config),
        prefix: this.config.DC_BULLMQ_PREFIX,
      });
      q.on('error', (err) => {
        this.logger.warn(
          { component: 'bullmq-queue', queue: name, errName: err?.name ?? 'Error' },
          'BullMQ queue connection/runtime error',
        );
      });
      this.queues.set(name, q);
    }
    return q;
  }

  async addJob<T>(
    queueName: DcQueueName,
    name: string,
    payload: T,
    options: QueueJobOptions = {},
  ): Promise<{ jobId: string; driver: 'bullmq'; duplicatePrevented: boolean }> {
    const queue = this.getQueue(queueName);
    const jobOpts = buildBullMqJobOptions(options);
    let duplicatePrevented = false;
    if (jobOpts.jobId) {
      const existing = await queue.getJob(jobOpts.jobId);
      if (existing) {
        return { jobId: String(existing.id ?? jobOpts.jobId), driver: 'bullmq', duplicatePrevented: true };
      }
    }
    const job = await queue.add(name, payload, jobOpts);
    if (jobOpts.jobId && String(job.id ?? '') === jobOpts.jobId && !job.timestamp) {
      duplicatePrevented = true;
    }
    return {
      jobId: String(job.id ?? jobOpts.jobId ?? name),
      driver: 'bullmq',
      duplicatePrevented,
    };
  }

  startWorker<T = unknown>(
    queueName: DcQueueName,
    processor: (job: Job<T>) => Promise<unknown>,
  ): Worker<T> {
    const existing = this.workers.get(queueName) as Worker<T> | undefined;
    if (existing) return existing;

    const worker = new Worker<T>(queueName, processor, {
      connection: buildBullMqConnectionOptions(this.config),
      prefix: this.config.DC_BULLMQ_PREFIX,
      concurrency: this.config.DC_BULLMQ_CONCURRENCY,
    });
    worker.on('error', (err) => {
      this.logger.warn(
        { component: 'bullmq-worker', queue: queueName, errName: err?.name ?? 'Error' },
        'BullMQ worker connection/runtime error',
      );
    });
    this.workers.set(queueName, worker as Worker);
    return worker;
  }

  async scheduleInventoryReservationExpiry(
    intervalMs?: number,
    options: { maxAttempts?: number; backoffMs?: number } = {},
  ): Promise<{ schedulerId: string }> {
    const queue = this.getQueue('inventory-expire-reservations');
    const every = Math.max(5_000, intervalMs ?? this.config.DC_INVENTORY_EXPIRY_INTERVAL_MS);
    const schedulerId = `${this.config.DC_BULLMQ_PREFIX}-inventory-expiry-scheduler`;
    const maxAttempts = Math.max(1, Math.min(options.maxAttempts ?? 3, 5));
    const backoffMs = Math.max(10, options.backoffMs ?? 500);

    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await queue.upsertJobScheduler(
          schedulerId,
          { every },
          {
            name: 'expire-stale-reservations',
            data: { triggeredBy: 'bullmq-scheduler' },
            opts: buildBullMqJobOptions({ maxAttempts: 3, backoffMs: 1000 }),
          },
        );
        return { schedulerId };
      } catch (err) {
        lastErr = err;
        this.logger.warn(
          { component: 'bullmq-scheduler', schedulerId, attempt, maxAttempts },
          'Failed to upsert inventory expiry scheduler; retrying',
        );
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, Math.min(backoffMs * attempt, 5000)));
        }
      }
    }
    throw lastErr;
  }

  getActiveCounts(): { queues: number; workers: number; closed: boolean } {
    return { queues: this.queues.size, workers: this.workers.size, closed: this.closed };
  }

  async closeAll(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await Promise.all([
      ...Array.from(this.workers.values()).map((w) => w.close().catch(() => undefined)),
      ...Array.from(this.queues.values()).map((q) => q.close().catch(() => undefined)),
    ]);
    this.workers.clear();
    this.queues.clear();
  }

  async onModuleDestroy(): Promise<void> {
    await this.closeAll();
  }
}

/**
 * DeliveryCaptain Queue Lifecycle Service.
 *
 * - Provides duplicate job protection (`dedupeKey`), retry/backoff, per-job timeouts,
 *   dead-letter handling, worker health reporting, and graceful shutdown drain.
 * - Uses in-process deterministic queue by default for isolated local/CI tests.
 * - Delegates to `BullMqQueueAdapter` when `DC_REDIS_ENABLE_LIVE=true`.
 */
@Injectable()
export class QueueLifecycleService implements OnModuleDestroy {
  private readonly jobs = new Map<string, QueueJobRecord>();
  private readonly dedupeIndex = new Map<string, string>();
  private readonly handlers = new Map<DcQueueName, (job: QueueJobRecord) => Promise<void>>();
  private shuttingDown = false;
  private activeCount = 0;

  constructor(
    @Inject(AppEnvConfig) private readonly config: AppEnvConfig,
    @Inject(BullMqQueueAdapter) private readonly bullMq: BullMqQueueAdapter,
  ) {}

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

  async enqueueDurable<T>(
    queue: DcQueueName,
    name: string,
    payload: T,
    options: QueueJobOptions = {},
  ): Promise<{ id: string; driver: 'in-memory' | 'bullmq'; duplicatePrevented: boolean }> {
    if (this.shuttingDown) {
      throw new Error('Queue worker is shutting down; refusing new jobs.');
    }
    if (this.config.DC_REDIS_ENABLE_LIVE) {
      const res = await this.bullMq.addJob(queue, name, payload, options);
      return {
        id: res.jobId,
        driver: 'bullmq',
        duplicatePrevented: res.duplicatePrevented,
      };
    }
    const local = this.enqueue(queue, name, payload, options);
    return {
      id: local.job.id,
      driver: 'in-memory',
      duplicatePrevented: local.duplicatePrevented,
    };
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
      driver: this.config.DC_REDIS_ENABLE_LIVE ? 'bullmq' : 'in-memory',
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
    await this.bullMq.closeAll();
    return { drained: this.activeCount === 0, remainingActive: this.activeCount };
  }

  async onModuleDestroy(): Promise<void> {
    await this.drain(Math.min(this.config.DC_SHUTDOWN_TIMEOUT_MS, 5000));
  }
}

@Global()
@Module({
  providers: [BullMqQueueAdapter, QueueLifecycleService],
  exports: [BullMqQueueAdapter, QueueLifecycleService],
})
export class QueueModule {}
