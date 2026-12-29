import { describe, expect, it, vi } from 'vitest';
import type { Queue } from 'bullmq';
import { loadAppConfig } from '../../config/env';
import {
  buildBullMqConnectionOptions,
  buildBullMqJobOptions,
  buildDeterministicJobId,
  BullMqQueueAdapter,
  QueueLifecycleService,
} from './queue.module';

describe('BullMQ Adapter & Durable Queue Lifecycle (DEP-001 / OPEN-006)', () => {
  const cfg = loadAppConfig({
    DC_REDIS_QUEUE_HOST: 'redis-queue.internal',
    DC_REDIS_QUEUE_PORT: '6379',
    DC_REDIS_QUEUE_PASSWORD: 'test-password',
    DC_BULLMQ_PREFIX: 'dc_test',
    DC_BULLMQ_CONCURRENCY: '4',
  });

  it('builds BullMQ-compatible ioredis connection options with maxRetriesPerRequest: null', () => {
    const conn = buildBullMqConnectionOptions(cfg);
    expect(conn.host).toBe('redis-queue.internal');
    expect(conn.port).toBe(6379);
    expect(conn.password).toBe('test-password');
    expect(conn.maxRetriesPerRequest).toBeNull();
    expect(conn.enableReadyCheck).toBe(false);
  });

  it('generates collision-resistant deterministic jobIds with exponential backoff and failed retention', () => {
    const id1 = buildDeterministicJobId('a:b');
    const id2 = buildDeterministicJobId('a_b');
    expect(id1).not.toBe(id2);
    expect(id1).toMatch(/^dcjob_[0-9a-f]{32}$/);
    expect(id1).toBe(buildDeterministicJobId('a:b'));

    const opts = buildBullMqJobOptions({
      dedupeKey: 'expiry:2026-12-29 10:00',
      maxAttempts: 5,
      backoffMs: 1000,
    });
    expect(opts.jobId).toBe(buildDeterministicJobId('expiry:2026-12-29 10:00'));
    expect(opts.attempts).toBe(5);
    expect(opts.backoff).toEqual({ type: 'exponential', delay: 1000 });
    expect(opts.removeOnFail).toBe(false);
  });

  it('detects duplicate BullMQ jobId and retries inventory expiry scheduler cleanly', async () => {
    const adapter = new BullMqQueueAdapter(cfg);
    const fakeQueue = {
      getJob: vi.fn().mockResolvedValueOnce({ id: buildDeterministicJobId('dup-key') }).mockResolvedValueOnce(null),
      add: vi.fn().mockResolvedValue({ id: 'new-1', timestamp: Date.now() }),
      upsertJobScheduler: vi
        .fn()
        .mockRejectedValueOnce(new Error('transient Redis'))
        .mockResolvedValueOnce({ id: 'sched-1' }),
      close: vi.fn().mockResolvedValue(undefined),
    } as unknown as Queue;

    vi.spyOn(adapter, 'getQueue').mockReturnValue(fakeQueue);

    const dup = await adapter.addJob('outbox-dispatch', 'pub', {}, { dedupeKey: 'dup-key' });
    expect(dup.duplicatePrevented).toBe(true);

    const fresh = await adapter.addJob('outbox-dispatch', 'pub', {}, { dedupeKey: 'fresh-key' });
    expect(fresh.duplicatePrevented).toBe(false);

    const sched = await adapter.scheduleInventoryReservationExpiry(60_000, {
      maxAttempts: 3,
      backoffMs: 10,
    });
    expect(sched.schedulerId).toBe('dc_test-inventory-expiry-scheduler');
    expect(fakeQueue.upsertJobScheduler).toHaveBeenCalledTimes(2);
  });

  it('enqueues durable jobs in-memory by default and closes adapter cleanly without live Redis', async () => {
    const adapter = new BullMqQueueAdapter(cfg);
    const service = new QueueLifecycleService(cfg, adapter);

    const first = await service.enqueueDurable(
      'inventory-expire-reservations',
      'expire-stale',
      { trigger: 'unit-test' },
      { dedupeKey: 'inv-sweep-1' },
    );
    const dup = await service.enqueueDurable(
      'inventory-expire-reservations',
      'expire-stale',
      { trigger: 'unit-test' },
      { dedupeKey: 'inv-sweep-1' },
    );
    expect(first.driver).toBe('in-memory');
    expect(first.duplicatePrevented).toBe(false);
    expect(dup.duplicatePrevented).toBe(true);
    expect(dup.id).toBe(first.id);

    const summary = service.getHealthSummary('NOT_PROBED');
    expect(summary.driver).toBe('in-memory');
    expect(summary.prefix).toBe('dc_test');

    const drained = await service.drain(500);
    expect(drained.drained).toBe(true);
    expect(adapter.getActiveCounts().closed).toBe(true);
  });
});
