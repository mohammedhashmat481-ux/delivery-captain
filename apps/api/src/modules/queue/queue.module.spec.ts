import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../config/env';
import { BullMqQueueAdapter, QueueLifecycleService } from './queue.module';

describe('QueueLifecycleService (Phase 12 Queue Reliability)', () => {
  it('enforces duplicate job protection via dedupeKey', async () => {
    const cfg = loadAppConfig({});
    const queue = new QueueLifecycleService(cfg, new BullMqQueueAdapter(cfg));
    queue.registerHandler('outbox-dispatch', async () => undefined);

    const first = queue.enqueue('outbox-dispatch', 'publish', { eventId: 'ev-1' }, { dedupeKey: 'ev-1' });
    const dup = queue.enqueue('outbox-dispatch', 'publish', { eventId: 'ev-1' }, { dedupeKey: 'ev-1' });

    expect(first.duplicatePrevented).toBe(false);
    expect(dup.duplicatePrevented).toBe(true);
    expect(dup.job.id).toBe(first.job.id);

    const processed = await queue.processJob(first.job.id);
    expect(processed.status).toBe('COMPLETED');
    expect(processed.attempts).toBe(1);
  });

  it('retries failed jobs and moves exhausted jobs to DEAD_LETTERED', async () => {
    const cfg = loadAppConfig({});
    const queue = new QueueLifecycleService(cfg, new BullMqQueueAdapter(cfg));
    let calls = 0;
    queue.registerHandler('webhooks-retry', async () => {
      calls += 1;
      throw new Error('simulated transient outage');
    });

    const { job } = queue.enqueue('webhooks-retry', 'retry', { id: 'wh-1' }, { maxAttempts: 2, backoffMs: 1 });
    const r1 = await queue.processJob(job.id);
    expect(r1.status).toBe('FAILED');
    expect(r1.attempts).toBe(1);

    const r2 = await queue.processJob(job.id);
    expect(r2.status).toBe('DEAD_LETTERED');
    expect(r2.attempts).toBe(2);
    expect(calls).toBe(2);
    expect(r2.lastError).toContain('simulated transient outage');
  });

  it('enforces job timeout and graceful drain shutdown', async () => {
    const cfg = loadAppConfig({});
    const queue = new QueueLifecycleService(cfg, new BullMqQueueAdapter(cfg));
    queue.registerHandler('inventory-expire-reservations', async () => {
      await new Promise((r) => setTimeout(r, 200));
    });

    const { job } = queue.enqueue('inventory-expire-reservations', 'sweep', {}, { maxAttempts: 1, timeoutMs: 50 });
    const done = await queue.processJob(job.id);
    expect(done.status).toBe('DEAD_LETTERED');
    expect(done.lastError).toContain('JOB_TIMEOUT');

    const drained = await queue.drain(500);
    expect(drained.drained).toBe(true);
    expect(() => queue.enqueue('outbox-dispatch', 'after-drain', {})).toThrow(/shutting down/);
  });
});
