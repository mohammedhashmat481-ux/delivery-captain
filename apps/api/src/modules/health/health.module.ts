import net from 'net';
import { Controller, Get, HttpCode, HttpStatus, Inject, Injectable, Module, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { AppEnvConfig } from '../../config/env';
import { DatabaseHealthStatus, PrismaService } from '../../persistence/prisma/prisma.service';
import { QueueHealthSummary, QueueLifecycleService } from '../queue/queue.module';

export interface DependencyCheckResult {
  status: 'UP' | 'DOWN';
  endpoint: string;
  latencyMs: number;
  error?: string;
}

function probeTcp(host: string, port: number, timeoutMs = 1200): Promise<DependencyCheckResult> {
  const start = Date.now();
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const done = (status: 'UP' | 'DOWN', error?: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        status,
        endpoint: `${host}:${port}`,
        latencyMs: Date.now() - start,
        ...(error ? { error } : {}),
      });
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done('UP'));
    socket.once('timeout', () => done('DOWN', 'Connection timed out'));
    socket.once('error', (err) => done('DOWN', err.message));
    socket.connect(port, host);
  });
}

@Injectable()
export class HealthService {
  constructor(
    @Inject(AppEnvConfig) private readonly config: AppEnvConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(QueueLifecycleService) private readonly queue: QueueLifecycleService,
  ) {}

  getLiveness() {
    return {
      status: 'ALIVE',
      service: 'deliverycaptain-api',
      appEnv: this.config.DC_APP_ENV,
      runtimeRole: this.config.DC_RUNTIME_ROLE,
      apiPrefix: this.config.DC_API_PREFIX,
      persistenceMode: 'PRISMA_POSTGRESQL',
      databaseSchema: this.prisma.getTargetSummary().schema,
      paymentGatewayStatus: 'NOT_VERIFIED',
      riskLimitsEnvironment: this.config.DC_RISK_LIMITS_ENV,
      adapters: {
        payment: this.config.DC_PAYMENT_ADAPTER,
        carrier: this.config.DC_CARRIER_ADAPTER,
        sms: this.config.DC_SMS_ADAPTER,
        notification: this.config.DC_NOTIFICATION_ADAPTER,
        payout: this.config.DC_PAYOUT_ADAPTER,
      },
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }

  getStartup() {
    return {
      status: 'STARTED',
      service: 'deliverycaptain-api',
      appEnv: this.config.DC_APP_ENV,
      runtimeRole: this.config.DC_RUNTIME_ROLE,
      corsOriginsCount: this.config.DC_CORS_ORIGINS.split(',').filter((o) => o.trim().length > 0).length,
      cookieSecure: this.config.DC_COOKIE_SECURE,
      trustProxy: this.config.DC_TRUST_PROXY,
      bullmqPrefix: this.config.DC_BULLMQ_PREFIX,
      minioBuckets: {
        privateKyc: this.config.DC_MINIO_BUCKET_PRIVATE_KYC,
        publicMedia: this.config.DC_MINIO_BUCKET_PUBLIC_MEDIA,
      },
    };
  }

  async getReadiness(): Promise<{
    ready: boolean;
    status: 'READY' | 'DEGRADED';
    dependencies: {
      postgres: DatabaseHealthStatus;
      redisLive: DependencyCheckResult;
      redisQueue: DependencyCheckResult;
      minio: DependencyCheckResult;
    };
    queue: QueueHealthSummary;
  }> {
    const minioUrl = new URL(this.config.DC_MINIO_ENDPOINT);
    const target = this.prisma.getTargetSummary();
    const pgPort = Number(target.port || 5432);

    const checkPostgres = async (): Promise<DatabaseHealthStatus> => {
      const tcp = await probeTcp(target.host, pgPort, 500);
      if (tcp.status === 'DOWN') {
        return {
          status: 'DOWN',
          endpoint: tcp.endpoint,
          database: target.database,
          schema: target.schema,
          latencyMs: tcp.latencyMs,
          error: tcp.error ?? 'PostgreSQL port unreachable',
        };
      }
      return this.prisma.checkDatabaseHealth(1200);
    };

    const [postgres, redisLive, redisQueue, minio] = await Promise.all([
      checkPostgres(),
      probeTcp(this.config.DC_REDIS_LIVE_HOST, this.config.DC_REDIS_LIVE_PORT),
      probeTcp(this.config.DC_REDIS_QUEUE_HOST, this.config.DC_REDIS_QUEUE_PORT),
      probeTcp(minioUrl.hostname, Number(minioUrl.port || 9000)),
    ]);

    const dependencies = { postgres, redisLive, redisQueue, minio };
    const allUp = Object.values(dependencies).every((d) => d.status === 'UP');

    return {
      ready: allUp,
      status: allUp ? 'READY' : 'DEGRADED',
      dependencies,
      queue: this.queue.getHealthSummary(redisQueue.status),
    };
  }
}

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Get('live')
  @HttpCode(HttpStatus.OK)
  liveness() {
    return this.healthService.getLiveness();
  }

  @Get('startup')
  @HttpCode(HttpStatus.OK)
  startup() {
    return this.healthService.getStartup();
  }

  @Get('ready')
  async readiness(@Res({ passthrough: true }) reply: FastifyReply) {
    const result = await this.healthService.getReadiness();
    if (!result.ready) {
      reply.status(HttpStatus.SERVICE_UNAVAILABLE);
    }
    return result;
  }
}

@Module({
  controllers: [HealthController],
  providers: [HealthService],
  exports: [HealthService],
})
export class HealthModule {}
