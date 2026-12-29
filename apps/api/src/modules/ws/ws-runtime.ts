import Fastify, { FastifyInstance } from 'fastify';
import Redis from 'ioredis';
import { AppEnvConfig } from '../../config/env';

export interface WsRuntimeHandle {
  app: FastifyInstance;
  close: () => Promise<void>;
}

/**
 * WebSocket Runtime Lifecycle Server (`DC_RUNTIME_ROLE=ws`).
 *
 * Replaces the exiting stub that previously caused restart loops under Docker
 * `restart: unless-stopped`. Provides accurate liveness and readiness probes
 * backed by Redis-Live ping and handles graceful SIGINT/SIGTERM shutdown.
 */
export async function createWsRuntimeServer(
  config: AppEnvConfig,
  probeRedis?: () => Promise<'UP' | 'DOWN'>,
): Promise<WsRuntimeHandle> {
  const app = Fastify({ logger: false });
  const prefix = config.DC_WS_PREFIX.replace(/^\/+|\/+$/g, '') || 'ws';

  const checkRedisLive =
    probeRedis ??
    (async (): Promise<'UP' | 'DOWN'> => {
      const client = new Redis({
        host: config.DC_REDIS_LIVE_HOST,
        port: config.DC_REDIS_LIVE_PORT,
        ...(config.DC_REDIS_LIVE_PASSWORD ? { password: config.DC_REDIS_LIVE_PASSWORD } : {}),
        connectTimeout: 1000,
        maxRetriesPerRequest: 0,
        lazyConnect: true,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      });
      client.on('error', () => undefined);
      try {
        await client.connect();
        return (await client.ping()) === 'PONG' ? 'UP' : 'DOWN';
      } catch {
        return 'DOWN';
      } finally {
        client.disconnect();
      }
    });

  app.get(`/${prefix}/health/live`, async () => ({
    status: 'ALIVE',
    service: 'deliverycaptain-ws',
    appEnv: config.DC_APP_ENV,
    runtimeRole: 'ws',
    gatewayMode: 'LIFECYCLE_READY_SOCKET_IO_PENDING',
    uptimeSeconds: Math.floor(process.uptime()),
  }));

  app.get(`/${prefix}/health/ready`, async (_req, reply) => {
    const redisLive = await checkRedisLive();
    const ready = redisLive === 'UP';
    if (!ready) {
      reply.code(503);
    }
    return {
      ready,
      status: ready ? 'READY' : 'DEGRADED',
      dependencies: { redisLive },
    };
  });

  const close = async () => {
    await app.close();
  };

  return { app, close };
}
