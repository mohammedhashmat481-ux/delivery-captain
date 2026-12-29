import { describe, expect, it, vi } from 'vitest';
import { RiderDutyStatus } from '@dc/shared-types';
import { RiderApiClient, RiderApiError } from './api/riderApi';
import { RIDER_SCREEN_REGISTRY } from './screens/screenRegistry';
import { OfflineMutationQueue } from './storage/offlineQueue';
import {
  BACKGROUND_LOCATION_PROMINENT_DISCLOSURE,
  RIDER_NOTIFICATION_CHANNELS,
} from './notifications/channels';

describe('@dc/rider-android Phase 1B & Phase 5 Local Delivery Foundations', () => {
  it('enforces idempotent FIFO ordering and capacity bounds on OfflineMutationQueue', () => {
    const q = new OfflineMutationQueue(2);
    q.enqueue({ id: '1', idempotencyKey: 'k1', actionType: 'GPS_BATCH', payloadJson: '{}', capturedAtIso: '2026-12-28T00:00:00Z' });
    q.enqueue({ id: '1-dup', idempotencyKey: 'k1', actionType: 'GPS_BATCH', payloadJson: '{}', capturedAtIso: '2026-12-28T00:00:00Z' });
    expect(q.size()).toBe(1);

    q.enqueue({ id: '2', idempotencyKey: 'k2', actionType: 'POD_RETRY', payloadJson: '{}', capturedAtIso: '2026-12-28T00:01:00Z' });
    q.enqueue({ id: '3', idempotencyKey: 'k3', actionType: 'GPS_BATCH', payloadJson: '{}', capturedAtIso: '2026-12-28T00:02:00Z' });
    expect(q.size()).toBe(2);
    expect(q.peekNext()?.id).toBe('2');
    q.acknowledge('2');
    expect(q.peekNext()?.id).toBe('3');
  });

  it('defines all 4 required Android notification channels and Play Prominent Disclosure copy', () => {
    const ids = RIDER_NOTIFICATION_CHANNELS.map((c) => c.id);
    expect(ids).toEqual([
      'order_offers_urgent',
      'active_order_updates',
      'duty_tracking_silent',
      'account_and_payouts',
    ]);
    expect(BACKGROUND_LOCATION_PROMINENT_DISCLOSURE.body).toContain('ONLY while you are Online');
  });

  it('registers all 21 operational screens (17 Phase 5 + 4 Phase 6 COD) and excludes fictitious rider earnings/payout screens', () => {
    expect(RIDER_SCREEN_REGISTRY).toHaveLength(21);
    const ids = RIDER_SCREEN_REGISTRY.map((s) => s.id);
    expect(ids).toContain('COD_SUMMARY');
    expect(ids).toContain('COD_COLLECTION');
    expect(ids).toContain('CASH_HANDOVER');
    expect(ids).toContain('HANDOVER_HISTORY');
    const titles = RIDER_SCREEN_REGISTRY.map((s) => s.title).join(' ');
    expect(titles).not.toMatch(/earnings|payout/i);
  });

  it('calls real /api/dc/v1/rider/cod/* endpoints via RiderApiClient', async () => {
    const codFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          riderProfileId: 'rp-1',
          isRiderIncome: false,
          cashHeldByRiderMinor: '50000',
          cashVerifiedByOpsMinor: '0',
        },
      }),
    });
    const client = new RiderApiClient('http://127.0.0.1:4000/api/dc/v1', codFetch as unknown as typeof fetch);
    const sum = await client.getCodSummary('rider-jwt');
    expect(sum.isRiderIncome).toBe(false);
    expect(sum.cashHeldByRiderMinor).toBe('50000');
    expect(codFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:4000/api/dc/v1/rider/cod/summary',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer rider-jwt' }) }),
    );
  });

  it('calls real /api/dc/v1/rider/* contracts via RiderApiClient and reports offline errors honestly', async () => {
    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { rider: { id: 'r1', dutyStatus: RiderDutyStatus.ONLINE } } }),
    });
    const client = new RiderApiClient('http://127.0.0.1:4000/api/dc/v1', okFetch as unknown as typeof fetch);
    const res = await client.updateAvailability('rider-jwt', RiderDutyStatus.ONLINE);
    expect(res.rider.dutyStatus).toBe(RiderDutyStatus.ONLINE);
    expect(okFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:4000/api/dc/v1/rider/availability',
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({ Authorization: 'Bearer rider-jwt' }),
      }),
    );

    const offlineFetch = vi.fn().mockRejectedValue(new Error('Network down'));
    const offClient = new RiderApiClient('http://127.0.0.1:4000/api/dc/v1', offlineFetch as unknown as typeof fetch);
    await expect(offClient.listJobs('rider-jwt')).rejects.toBeInstanceOf(RiderApiError);
  });
});
