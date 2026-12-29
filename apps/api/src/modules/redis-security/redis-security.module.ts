import crypto from 'crypto';
import {
  Global,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import Redis from 'ioredis';
import { createAppLogger } from '../../common/logger';
import { AppEnvConfig } from '../../config/env';

/**
 * Atomic Redis Lua fixed/sliding-window counter: increments key and sets PEXPIRE on first hit.
 * Returns [currentCount, remainingTtlMs].
 */
const RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return { current, ttl }
`;

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  retryAfterMs: number;
  backend: 'redis' | 'in-memory';
}

export interface IRedisSecurityClient {
  status?: string;
  connect?: () => Promise<void>;
  quit?: () => Promise<unknown>;
  set(key: string, value: string, mode: 'EX', ttlSeconds: number): Promise<unknown>;
  mget(...keys: string[]): Promise<(string | null)[]>;
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  ping(): Promise<string>;
  disconnect(): void;
}

/**
 * Pseudonymizes rate-limit keys with SHA-256 so raw emails, phone numbers, or other
 * user identifiers are NEVER stored in Redis keyspace.
 */
export function buildHashedRateLimitKey(rawKey: string): string {
  const firstColon = rawKey.indexOf(':');
  const scope =
    firstColon > 0 && /^[a-z0-9_-]{1,24}$/i.test(rawKey.slice(0, firstColon))
      ? rawKey.slice(0, firstColon).toLowerCase()
      : 'auth';
  const digest = crypto.createHash('sha256').update(rawKey.trim().toLowerCase()).digest('hex');
  return `dc:rl:${scope}:${digest}`;
}

/**
 * Redis-Backed Security Controls (OPEN-004 JWT Revocation & SEC-OPEN-2 Distributed Rate Limiting).
 *
 * CONNECTION LIFECYCLE:
 * - Explicit single-flight `ensureConnected()` prevents concurrent connect races.
 * - Handles `connecting`, `connect`, `ready`, `close`, `end`, and `error` events cleanly.
 * - Never executes commands until the client is ready (`status === 'ready'` for live ioredis).
 * - Uses bounded connect timeout (1000ms) and bounded retry (max 3 attempts capped at 1000ms).
 * - Never logs passwords or sensitive connection details.
 *
 * FAIL-CLOSED / FAIL-OPEN POLICY (explicit, never silent):
 * - JWT Revocation (`OPEN-004`): FAIL-CLOSED (`503 SECURITY_STORE_UNAVAILABLE`) in `redis` mode.
 * - Auth/MFA/login rate limiting (`SEC-OPEN-2`): FAIL-CLOSED (`503 RATE_LIMIT_STORE_UNAVAILABLE`).
 * - Low-risk read-only rate limits: fail-open ONLY when BOTH
 *   `DC_RATE_LIMIT_FAIL_MODE='open'` AND `allowFailOpen: true`.
 */
@Injectable()
export class RedisSecurityService implements OnModuleDestroy {
  private readonly logger = createAppLogger(
    process.env.NODE_ENV === 'test' ? 'silent' : process.env.DC_LOG_LEVEL || 'info',
  );
  private readonly revokedSessions = new Map<string, number>();
  private readonly revokedUsers = new Map<string, number>();
  private readonly rateCounters = new Map<string, { count: number; expiresAt: number }>();
  private redisClient: IRedisSecurityClient | null = null;
  private injectedClient = false;
  private connectPromise: Promise<IRedisSecurityClient> | null = null;
  private shuttingDown = false;
  private connectAttempts = 0;
  private lastConnectionState: string = 'idle';

  constructor(@Inject(AppEnvConfig) private readonly config: AppEnvConfig) {}

  setClientForTests(client: IRedisSecurityClient | null): void {
    this.redisClient = client;
    this.injectedClient = client !== null;
    this.connectPromise = null;
    this.shuttingDown = false;
    this.lastConnectionState = client ? (client.status ?? 'ready') : 'idle';
  }

  getConnectionDiagnostics(): { state: string; connectAttempts: number; shuttingDown: boolean } {
    return {
      state: this.lastConnectionState,
      connectAttempts: this.connectAttempts,
      shuttingDown: this.shuttingDown,
    };
  }

  private createManagedClient(): IRedisSecurityClient {
    const client = new Redis({
      host: this.config.DC_REDIS_LIVE_HOST,
      port: this.config.DC_REDIS_LIVE_PORT,
      ...(this.config.DC_REDIS_LIVE_PASSWORD ? { password: this.config.DC_REDIS_LIVE_PASSWORD } : {}),
      connectTimeout: 1000,
      commandTimeout: 1500,
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => (times > 3 ? null : Math.min(times * 250, 1000)),
    });

    client.on('connecting', () => {
      this.lastConnectionState = 'connecting';
    });
    client.on('connect', () => {
      this.lastConnectionState = 'connect';
    });
    client.on('ready', () => {
      this.lastConnectionState = 'ready';
    });
    client.on('close', () => {
      this.lastConnectionState = 'close';
    });
    client.on('end', () => {
      this.lastConnectionState = 'end';
      if (this.redisClient === client && !this.injectedClient) {
        this.redisClient = null;
      }
    });
    client.on('error', () => {
      // Never log credentials, URLs, or passwords
      this.lastConnectionState = 'error';
      this.logger.warn({ component: 'redis-security' }, 'Redis-Live client error encountered');
    });

    return client;
  }

  private async ensureConnected(): Promise<IRedisSecurityClient> {
    if (this.shuttingDown) {
      throw new Error('RedisSecurityService is shutting down');
    }

    if (this.injectedClient && this.redisClient) {
      if (this.redisClient.status && this.redisClient.status !== 'ready') {
        if (!this.connectPromise && this.redisClient.connect) {
          this.connectAttempts += 1;
          this.connectPromise = this.redisClient
            .connect()
            .then(() => {
              this.lastConnectionState = this.redisClient?.status ?? 'ready';
              return this.redisClient!;
            })
            .finally(() => {
              this.connectPromise = null;
            });
        }
        if (this.connectPromise) {
          return this.connectPromise;
        }
      }
      return this.redisClient;
    }

    if (this.redisClient && this.redisClient.status === 'ready') {
      return this.redisClient;
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    if (
      this.redisClient &&
      (this.redisClient.status === 'end' || this.redisClient.status === 'close')
    ) {
      this.redisClient.disconnect();
      this.redisClient = null;
    }

    const client = this.redisClient ?? this.createManagedClient();
    this.redisClient = client;
    this.connectAttempts += 1;

    this.connectPromise = (async () => {
      const timeoutHandle = { timer: undefined as NodeJS.Timeout | undefined };
      try {
        await Promise.race([
          client.connect ? client.connect() : Promise.resolve(),
          new Promise<never>((_resolve, reject) => {
            timeoutHandle.timer = setTimeout(
              () => reject(new Error('REDIS_CONNECT_TIMEOUT')),
              1500,
            );
            timeoutHandle.timer.unref?.();
          }),
        ]);
        if (client.status && client.status !== 'ready') {
          await client.ping();
        }
        this.lastConnectionState = client.status ?? 'ready';
        return client;
      } catch (err) {
        this.lastConnectionState = 'error';
        client.disconnect();
        if (this.redisClient === client && !this.injectedClient) {
          this.redisClient = null;
        }
        throw err;
      } finally {
        if (timeoutHandle.timer) clearTimeout(timeoutHandle.timer);
        this.connectPromise = null;
      }
    })();

    return this.connectPromise;
  }

  private pruneExpiredMap(map: Map<string, number>, now: number): void {
    if (map.size < 2_000) return;
    for (const [k, exp] of map.entries()) {
      if (exp <= now) map.delete(k);
    }
  }

  private pruneRateCounters(now: number): void {
    if (this.rateCounters.size < 5_000) return;
    for (const [k, entry] of this.rateCounters.entries()) {
      if (entry.expiresAt <= now) this.rateCounters.delete(k);
    }
    if (this.rateCounters.size > 10_000) {
      const oldest = this.rateCounters.keys().next().value;
      if (oldest !== undefined) this.rateCounters.delete(oldest);
    }
  }

  async revokeSession(
    sessionId: string,
    ttlSeconds = this.config.DC_JWT_ACCESS_TTL_SECONDS,
  ): Promise<void> {
    const safeTtl = Math.max(60, ttlSeconds);
    if (this.config.DC_REDIS_SECURITY_MODE === 'redis') {
      try {
        const client = await this.ensureConnected();
        await client.set(`dc:revoked:sid:${sessionId}`, '1', 'EX', safeTtl);
        return;
      } catch {
        throw new ServiceUnavailableException({
          code: 'SECURITY_STORE_UNAVAILABLE',
          message: 'Unable to revoke access session because Redis-Live is unavailable.',
        });
      }
    }
    const now = Date.now();
    this.pruneExpiredMap(this.revokedSessions, now);
    this.revokedSessions.set(sessionId, now + safeTtl * 1000);
  }

  async revokeUserTokens(
    userId: string,
    ttlSeconds = this.config.DC_JWT_ACCESS_TTL_SECONDS,
  ): Promise<void> {
    const safeTtl = Math.max(60, ttlSeconds);
    if (this.config.DC_REDIS_SECURITY_MODE === 'redis') {
      try {
        const client = await this.ensureConnected();
        await client.set(`dc:revoked:usr:${userId}`, '1', 'EX', safeTtl);
        return;
      } catch {
        throw new ServiceUnavailableException({
          code: 'SECURITY_STORE_UNAVAILABLE',
          message: 'Unable to revoke user tokens because Redis-Live is unavailable.',
        });
      }
    }
    const now = Date.now();
    this.pruneExpiredMap(this.revokedUsers, now);
    this.revokedUsers.set(userId, now + safeTtl * 1000);
  }

  async isRevoked(sessionId: string, userId: string): Promise<boolean> {
    if (this.config.DC_REDIS_SECURITY_MODE === 'redis') {
      try {
        const client = await this.ensureConnected();
        const [sidVal, usrVal] = await client.mget(
          `dc:revoked:sid:${sessionId}`,
          `dc:revoked:usr:${userId}`,
        );
        return sidVal !== null || usrVal !== null;
      } catch {
        // FAIL-CLOSED: never allow unverified tokens when Redis revocation store is unreachable
        throw new ServiceUnavailableException({
          code: 'SECURITY_STORE_UNAVAILABLE',
          message: 'Authentication revocation check unavailable (Redis-Live unreachable).',
        });
      }
    }
    const now = Date.now();
    const sidExp = this.revokedSessions.get(sessionId);
    if (sidExp !== undefined) {
      if (sidExp > now) return true;
      this.revokedSessions.delete(sessionId);
    }
    const usrExp = this.revokedUsers.get(userId);
    if (usrExp !== undefined) {
      if (usrExp > now) return true;
      this.revokedUsers.delete(userId);
    }
    return false;
  }

  async consumeRateLimit(params: {
    key: string;
    maxAttempts: number;
    windowMs: number;
    allowFailOpen?: boolean;
  }): Promise<RateLimitResult> {
    const hashedKey = buildHashedRateLimitKey(params.key);
    if (this.config.DC_REDIS_SECURITY_MODE === 'redis') {
      try {
        const client = await this.ensureConnected();
        const raw = (await client.eval(
          RATE_LIMIT_LUA,
          1,
          hashedKey,
          params.windowMs,
        )) as [number, number];
        const count = Number(raw?.[0] ?? 1);
        const ttlMs = Math.max(0, Number(raw?.[1] ?? params.windowMs));
        return {
          allowed: count <= params.maxAttempts,
          count,
          limit: params.maxAttempts,
          retryAfterMs: count > params.maxAttempts ? ttlMs : 0,
          backend: 'redis',
        };
      } catch {
        const shouldFailOpen =
          Boolean(params.allowFailOpen) && this.config.DC_RATE_LIMIT_FAIL_MODE === 'open';
        if (shouldFailOpen) {
          return {
            allowed: true,
            count: 0,
            limit: params.maxAttempts,
            retryAfterMs: 0,
            backend: 'redis',
          };
        }
        throw new ServiceUnavailableException({
          code: 'RATE_LIMIT_STORE_UNAVAILABLE',
          message: 'Rate limiting unavailable (Redis-Live unreachable). Request rejected safely.',
        });
      }
    }

    const now = Date.now();
    this.pruneRateCounters(now);
    const existing = this.rateCounters.get(hashedKey);
    if (!existing || existing.expiresAt <= now) {
      this.rateCounters.set(hashedKey, { count: 1, expiresAt: now + params.windowMs });
      return {
        allowed: true,
        count: 1,
        limit: params.maxAttempts,
        retryAfterMs: 0,
        backend: 'in-memory',
      };
    }
    existing.count += 1;
    const retryAfterMs = Math.max(0, existing.expiresAt - now);
    return {
      allowed: existing.count <= params.maxAttempts,
      count: existing.count,
      limit: params.maxAttempts,
      retryAfterMs: existing.count > params.maxAttempts ? retryAfterMs : 0,
      backend: 'in-memory',
    };
  }

  async assertRateLimit(params: {
    key: string;
    maxAttempts: number;
    windowMs: number;
    allowFailOpen?: boolean;
  }): Promise<void> {
    const res = await this.consumeRateLimit(params);
    if (!res.allowed) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'Too many authentication attempts. Please try again later.',
          details: { retryAfterMs: res.retryAfterMs },
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  clearForTests(): void {
    this.revokedSessions.clear();
    this.revokedUsers.clear();
    this.rateCounters.clear();
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    this.connectPromise = null;
    if (this.redisClient) {
      const client = this.redisClient;
      this.redisClient = null;
      try {
        if (client.quit && client.status === 'ready') {
          await client.quit().catch(() => undefined);
        }
      } finally {
        client.disconnect();
      }
      this.lastConnectionState = 'end';
    }
  }
}

@Global()
@Module({
  providers: [RedisSecurityService],
  exports: [RedisSecurityService],
})
export class RedisSecurityModule {}
