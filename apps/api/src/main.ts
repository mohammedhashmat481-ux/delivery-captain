import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { RuntimeRole } from '@dc/shared-types';
import { AppModule } from './app.module';
import { createAppLogger } from './common/logger';
import { loadAppConfig } from './config/env';
import { createDeliveryCaptainApiApp } from './bootstrap';
import { InventoryReservationService } from './modules/checkout-fulfilment/inventory-reservation.service';
import { BullMqQueueAdapter, QueueLifecycleService } from './modules/queue/queue.module';
import { createWsRuntimeServer } from './modules/ws/ws-runtime';

async function main() {
  const config = loadAppConfig();
  const logger = createAppLogger(config.DC_LOG_LEVEL);

  if (config.DC_RUNTIME_ROLE === RuntimeRole.WS) {
    const ws = await createWsRuntimeServer(config);
    await ws.app.listen({ host: config.DC_API_HOST, port: config.DC_WS_PORT });
    logger.info(
      {
        runtimeRole: config.DC_RUNTIME_ROLE,
        host: config.DC_API_HOST,
        port: config.DC_WS_PORT,
        wsPrefix: config.DC_WS_PREFIX,
      },
      'DeliveryCaptain WebSocket runtime lifecycle server started.',
    );
    let stopping = false;
    const stopWs = async (signal: string) => {
      if (stopping) return;
      stopping = true;
      logger.info({ signal }, 'WebSocket runtime graceful shutdown initiated.');
      await ws.close();
      process.exit(0);
    };
    process.once('SIGINT', () => void stopWs('SIGINT'));
    process.once('SIGTERM', () => void stopWs('SIGTERM'));
    return;
  }

  if (config.DC_RUNTIME_ROLE === RuntimeRole.WORKER) {
    const ctx = await NestFactory.createApplicationContext(AppModule, { logger: false });
    ctx.enableShutdownHooks();

    const queueLifecycle = ctx.get(QueueLifecycleService);
    const bullMq = ctx.get(BullMqQueueAdapter);
    const reservations = ctx.get(InventoryReservationService);

    queueLifecycle.registerHandler('inventory-expire-reservations', async () => {
      const expired = await reservations.expireStaleReservations(new Date(), 'worker-sweeper');
      logger.info({ expired }, 'Inventory reservation expiry sweep completed.');
    });

    if (config.DC_REDIS_ENABLE_LIVE) {
      bullMq.startWorker('inventory-expire-reservations', async () => {
        const expired = await reservations.expireStaleReservations(new Date(), 'bullmq-worker');
        logger.info({ expired }, 'BullMQ inventory reservation expiry completed.');
        return { expired };
      });
      try {
        await bullMq.scheduleInventoryReservationExpiry(undefined, {
          maxAttempts: 3,
          backoffMs: 1000,
        });
      } catch (err) {
        logger.error(
          { errName: err instanceof Error ? err.name : 'Error' },
          'Failed to register BullMQ inventory expiry scheduler after retries.',
        );
      }
    }

    logger.info(
      {
        runtimeRole: config.DC_RUNTIME_ROLE,
        appEnv: config.DC_APP_ENV,
        bullmqPrefix: config.DC_BULLMQ_PREFIX,
        concurrency: config.DC_BULLMQ_CONCURRENCY,
        liveBullMq: config.DC_REDIS_ENABLE_LIVE,
        redisQueue: `${config.DC_REDIS_QUEUE_HOST}:${config.DC_REDIS_QUEUE_PORT}`,
      },
      'DeliveryCaptain worker runtime initialized with graceful signal handling.',
    );

    let stopping = false;
    const stopWorker = async (signal: string) => {
      if (stopping) return;
      stopping = true;
      logger.info({ signal }, 'Worker graceful shutdown initiated.');
      await queueLifecycle.drain(Math.min(config.DC_SHUTDOWN_TIMEOUT_MS, 15_000));
      await ctx.close();
      process.exit(0);
    };
    process.once('SIGINT', () => void stopWorker('SIGINT'));
    process.once('SIGTERM', () => void stopWorker('SIGTERM'));
    setInterval(() => undefined, 60_000).unref();
    return;
  }

  const app = await createDeliveryCaptainApiApp();
  await app.listen(config.DC_API_PORT, config.DC_API_HOST);
  logger.info(
    {
      host: config.DC_API_HOST,
      port: config.DC_API_PORT,
      prefix: config.DC_API_PREFIX,
      appEnv: config.DC_APP_ENV,
      storageDriver: config.DC_STORAGE_DRIVER,
      redisSecurityMode: config.DC_REDIS_SECURITY_MODE,
      riskLimitsEnv: config.DC_RISK_LIMITS_ENV,
    },
    'DeliveryCaptain API started.',
  );

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Graceful shutdown initiated');
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[DeliveryCaptain API Fatal Boot Error]', err);
  process.exit(1);
});
