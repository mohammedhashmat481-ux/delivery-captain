import 'reflect-metadata';
import { Readable } from 'stream';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { GlobalHttpExceptionFilter } from './common/http-exception.filter';
import { createAppLogger } from './common/logger';
import { ResponseEnvelopeInterceptor } from './common/response-envelope.interceptor';
import { AppEnvConfig } from './config/env';

export async function configureDeliveryCaptainApp(
  app: NestFastifyApplication,
): Promise<NestFastifyApplication> {
  const config = app.get(AppEnvConfig);
  const logger = createAppLogger(
    process.env.NODE_ENV === 'test' ? 'silent' : config.DC_LOG_LEVEL,
  );
  const cleanPrefix = config.DC_API_PREFIX.replace(/^\/+|\/+$/g, '');
  app.setGlobalPrefix(cleanPrefix);

  await app.register(fastifyHelmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'no-referrer' },
  });
  await app.register(fastifyCors, {
    origin: config.DC_CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key', 'X-DC-Signature', 'X-DC-Timestamp'],
    maxAge: 600,
  });

  app.useGlobalFilters(new GlobalHttpExceptionFilter(logger));
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
  app.enableShutdownHooks();

  const fastifyInstance = app.getHttpAdapter().getInstance();
  fastifyInstance.addHook('preParsing', (req, _reply, payload, done) => {
    const contentType = String(req.headers['content-type'] ?? '');
    if (!contentType.includes('application/json') || !req.url.includes('/webhooks/')) {
      done(null, payload);
      return;
    }
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let aborted = false;
    payload.on('data', (chunk: Buffer) => {
      if (aborted) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > 1_048_576) {
        aborted = true;
        done(new Error('Webhook payload exceeds 1MB limit'), payload);
        return;
      }
      chunks.push(buf);
    });
    payload.on('end', () => {
      if (aborted) return;
      const rawBuf = Buffer.concat(chunks);
      (req as unknown as { rawBody?: string }).rawBody = rawBuf.toString('utf8');
      done(null, Readable.from(rawBuf));
    });
    payload.on('error', (err) => {
      if (aborted) return;
      aborted = true;
      done(err, payload);
    });
  });

  const allowSwagger =
    config.DC_ENABLE_SWAGGER &&
    config.NODE_ENV !== 'production' &&
    config.DC_APP_ENV !== 'production';

  if (allowSwagger) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('DeliveryCaptain API')
      .setDescription(
        'Independent multi-vendor marketplace delivery & fulfilment API — Prisma persistence + Phases 1B–12 modules.',
      )
      .setVersion('1.2.0')
      .addBearerAuth()
      .build();
    const doc = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(`${cleanPrefix}/docs`, app, doc);
  }

  return app;
}

export async function createDeliveryCaptainApiApp(): Promise<NestFastifyApplication> {
  const trustProxy = process.env.DC_TRUST_PROXY === 'true';
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      logger: false,
      bodyLimit: 1_048_576,
      trustProxy,
    }),
    { logger: false },
  );
  return configureDeliveryCaptainApp(app);
}
