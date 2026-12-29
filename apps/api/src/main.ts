import 'reflect-metadata';
import { RuntimeRole } from '@dc/shared-types';
import { createAppLogger } from './common/logger';
import { loadAppConfig } from './config/env';
import { createDeliveryCaptainApiApp } from './bootstrap';

async function main() {
  const config = loadAppConfig();
  const logger = createAppLogger();

  if (config.DC_RUNTIME_ROLE === RuntimeRole.WS) {
    logger.info(
      { runtimeRole: config.DC_RUNTIME_ROLE, wsPrefix: config.DC_WS_PREFIX },
      'WebSocket runtime entrypoint ready (Phase 1B stub — full Socket.IO gateway activates in Phase 2/3).',
    );
    return;
  }

  if (config.DC_RUNTIME_ROLE === RuntimeRole.WORKER) {
    logger.info(
      {
        runtimeRole: config.DC_RUNTIME_ROLE,
        appEnv: config.DC_APP_ENV,
        bullmqPrefix: config.DC_BULLMQ_PREFIX,
        concurrency: config.DC_BULLMQ_CONCURRENCY,
        redisQueue: `${config.DC_REDIS_QUEUE_HOST}:${config.DC_REDIS_QUEUE_PORT}`,
      },
      'DeliveryCaptain worker runtime initialized (graceful signal handling active; requires live Redis-Queue for BullMQ consumption).',
    );
    let stopping = false;
    const stopWorker = (signal: string) => {
      if (stopping) return;
      stopping = true;
      logger.info({ signal }, 'Worker graceful shutdown completed.');
      process.exit(0);
    };
    process.once('SIGINT', () => stopWorker('SIGINT'));
    process.once('SIGTERM', () => stopWorker('SIGTERM'));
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
      docs: `${config.DC_API_PREFIX}/docs`,
      riskLimitsEnv: config.DC_RISK_LIMITS_ENV,
    },
    'DeliveryCaptain API (Phase 1B Isolated Local Foundation) started.',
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
