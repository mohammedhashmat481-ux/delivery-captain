import { describe, expect, it, vi } from 'vitest';
import { loadAppConfig } from '../../config/env';
import {
  buildHashedRateLimitKey,
  IRedisSecurityClient,
  RedisSecurityService,
} from './redis-security.module';

describe('RedisSecurityService — Lifecycle, Revocation & Privacy (OPEN-004 / SEC-OPEN-2)', () => {
  it('enforces session & user revocation and hashed rate-limit keys in in-memory mode', async () => {
    const cfg = loadAppConfig({ DC_REDIS_SECURITY_MODE: 'in-memory' });
    const svc = new RedisSecurityService(cfg);

    expect(await svc.isRevoked('sid-1', 'usr-1')).toBe(false);
    await svc.revokeSession('sid-1', 120);
    expect(await svc.isRevoked('sid-1', 'usr-1')).toBe(true);
    expect(await svc.isRevoked('sid-2', 'usr-1')).toBe(false);

    await svc.revokeUserTokens('usr-2', 120);
    expect(await svc.isRevoked('any-sid', 'usr-2')).toBe(true);

    const r1 = await svc.consumeRateLimit({ key: 'login:1.2.3.4:user@example.com', maxAttempts: 2, windowMs: 1000 });
    const r2 = await svc.consumeRateLimit({ key: 'login:1.2.3.4:user@example.com', maxAttempts: 2, windowMs: 1000 });
    const r3 = await svc.consumeRateLimit({ key: 'login:1.2.3.4:user@example.com', maxAttempts: 2, windowMs: 1000 });
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterMs).toBeGreaterThan(0);
  });

  it('pseudonymizes emails and phone numbers in Redis rate-limit keys', () => {
    const emailKey = buildHashedRateLimitKey('login:10.0.0.1:secret.person@example.com');
    const phoneKey = buildHashedRateLimitKey('reg:10.0.0.1:+919876543210');
    expect(emailKey).toMatch(/^dc:rl:login:[0-9a-f]{64}$/);
    expect(emailKey).not.toContain('secret.person@example.com');
    expect(phoneKey).toMatch(/^dc:rl:reg:[0-9a-f]{64}$/);
    expect(phoneKey).not.toContain('9876543210');
    expect(emailKey).toBe(buildHashedRateLimitKey('login:10.0.0.1:SECRET.PERSON@EXAMPLE.COM'));
  });

  it('performs single-flight connect on lazy client before running concurrent commands', async () => {
    const cfg = loadAppConfig({ DC_REDIS_SECURITY_MODE: 'redis', DC_RATE_LIMIT_FAIL_MODE: 'closed' });
    const svc = new RedisSecurityService(cfg);

    const mockRedis: IRedisSecurityClient = {
      status: 'wait',
      connect: vi.fn().mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 20));
        mockRedis.status = 'ready';
      }),
      quit: vi.fn().mockResolvedValue('OK'),
      set: vi.fn().mockResolvedValue('OK'),
      mget: vi.fn().mockResolvedValue([null, null]),
      eval: vi.fn().mockResolvedValue([1, 60_000]),
      ping: vi.fn().mockResolvedValue('PONG'),
      disconnect: vi.fn(),
    };
    svc.setClientForTests(mockRedis);

    await Promise.all([
      svc.isRevoked('sid-1', 'usr-1'),
      svc.isRevoked('sid-2', 'usr-2'),
      svc.isRevoked('sid-3', 'usr-3'),
      svc.consumeRateLimit({ key: 'login:1.1.1.1:a@b.com', maxAttempts: 5, windowMs: 60_000 }),
    ]);

    expect(mockRedis.connect).toHaveBeenCalledTimes(1);
    expect(svc.getConnectionDiagnostics().state).toBe('ready');

    const evalKey = (mockRedis.eval as ReturnType<typeof vi.fn>).mock.calls[0]?.[2] as string;
    expect(evalKey).not.toContain('a@b.com');
    expect(evalKey).toMatch(/^dc:rl:login:[0-9a-f]{64}$/);

    await svc.onModuleDestroy();
    expect(mockRedis.quit).toHaveBeenCalledTimes(1);
    expect(mockRedis.disconnect).toHaveBeenCalledTimes(1);
  });

  it('fails CLOSED with 503 when Redis-Live fails to connect, disconnects, or errors', async () => {
    const cfg = loadAppConfig({ DC_REDIS_SECURITY_MODE: 'redis', DC_RATE_LIMIT_FAIL_MODE: 'closed' });
    const svc = new RedisSecurityService(cfg);

    const downRedis: IRedisSecurityClient = {
      status: 'wait',
      connect: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      set: vi.fn(),
      mget: vi.fn(),
      eval: vi.fn(),
      ping: vi.fn(),
      disconnect: vi.fn(),
    };
    svc.setClientForTests(downRedis);

    await expect(svc.isRevoked('sid-1', 'usr-1')).rejects.toThrow(/revocation check unavailable/);
    await expect(svc.revokeSession('sid-1')).rejects.toThrow(/Redis-Live is unavailable/);
    await expect(
      svc.consumeRateLimit({ key: 'login:x', maxAttempts: 5, windowMs: 60_000 }),
    ).rejects.toThrow(/Rate limiting unavailable/);

    // Simulated reconnect recovery
    downRedis.connect = vi.fn().mockImplementation(async () => {
      downRedis.status = 'ready';
    });
    downRedis.mget = vi.fn().mockResolvedValue([null, '1']);
    expect(await svc.isRevoked('sid-1', 'usr-1')).toBe(true);
  });

  it('allows explicit fail-open ONLY when both DC_RATE_LIMIT_FAIL_MODE=open and allowFailOpen=true', async () => {
    const cfg = loadAppConfig({ DC_REDIS_SECURITY_MODE: 'redis', DC_RATE_LIMIT_FAIL_MODE: 'open' });
    const svc = new RedisSecurityService(cfg);

    const downRedis: IRedisSecurityClient = {
      status: 'ready',
      set: vi.fn(),
      mget: vi.fn(),
      eval: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      ping: vi.fn(),
      disconnect: vi.fn(),
    };
    svc.setClientForTests(downRedis);

    await expect(
      svc.consumeRateLimit({ key: 'login:x', maxAttempts: 5, windowMs: 60_000 }),
    ).rejects.toThrow(/Rate limiting unavailable/);

    const res = await svc.consumeRateLimit({
      key: 'browse:x',
      maxAttempts: 30,
      windowMs: 60_000,
      allowFailOpen: true,
    });
    expect(res.allowed).toBe(true);
  });
});
