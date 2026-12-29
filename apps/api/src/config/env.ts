import { z } from 'zod';
import { RiskLimitEnvironment, RuntimeRole } from '@dc/shared-types';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DC_APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
  DC_RUNTIME_ROLE: z.nativeEnum(RuntimeRole).default(RuntimeRole.API),
  DC_API_HOST: z.string().default('127.0.0.1'),
  DC_API_PORT: z.coerce.number().int().min(1024).max(65535).default(5100),
  DC_API_PREFIX: z.string().default('/api/dc/v1'),
  DC_WS_PREFIX: z.string().default('/ws'),
  DC_WS_PORT: z.coerce.number().int().min(1024).max(65535).default(5101),
  DC_CORS_ORIGINS: z
    .string()
    .default(
      'http://127.0.0.1:5174,http://localhost:5174,http://127.0.0.1:5175,http://localhost:5175,http://127.0.0.1:5176,http://localhost:5176',
    ),
  DC_TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  DC_COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  DC_ENABLE_SWAGGER: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  DC_LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  DC_SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),

  DATABASE_URL: z
    .string()
    .default(
      'postgresql://dc_app_local:local_dev_placeholder@127.0.0.1:55432/deliverycaptain_dev?schema=deliverycaptain',
    ),
  DC_DB_POOL_MAX: z.coerce.number().int().min(2).max(100).default(15),

  DC_REDIS_LIVE_HOST: z.string().default('127.0.0.1'),
  DC_REDIS_LIVE_PORT: z.coerce.number().int().min(1).max(65535).default(56379),
  DC_REDIS_LIVE_PASSWORD: z.string().default(''),

  DC_REDIS_QUEUE_HOST: z.string().default('127.0.0.1'),
  DC_REDIS_QUEUE_PORT: z.coerce.number().int().min(1).max(65535).default(56380),
  DC_REDIS_QUEUE_PASSWORD: z.string().default(''),
  DC_BULLMQ_PREFIX: z.string().min(2).max(40).default('dc'),
  DC_BULLMQ_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  DC_REDIS_ENABLE_LIVE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  DC_REDIS_SECURITY_MODE: z.enum(['in-memory', 'redis']).default('in-memory'),
  DC_RATE_LIMIT_FAIL_MODE: z.enum(['closed', 'open']).default('closed'),
  DC_INVENTORY_EXPIRY_INTERVAL_MS: z.coerce.number().int().min(5000).max(3600000).default(60000),
  DC_ENABLE_MODE_C_CHECKOUT: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  DC_STORAGE_DRIVER: z.enum(['mock', 'minio']).default('mock'),
  DC_MINIO_ENDPOINT: z.string().url().default('http://127.0.0.1:59000'),
  DC_MINIO_APP_ACCESS_KEY: z.string().default('dc_minio_app_local'),
  DC_MINIO_APP_SECRET_KEY: z.string().default('local_dev_minio_secret_only'),
  DC_MINIO_BUCKET_PRIVATE_KYC: z.string().default('dc-private-kyc'),
  DC_MINIO_BUCKET_PUBLIC_MEDIA: z.string().default('dc-public-media'),

  DC_JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'DC_JWT_ACCESS_SECRET must be at least 32 characters')
    .default('local_dev_only_jwt_access_secret_minimum_32_chars_do_not_use_in_prod'),
  DC_JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  DC_REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  DC_MFA_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'DC_MFA_ENCRYPTION_KEY must be a 64-char hex (32-byte) key')
    .default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  DC_WEBHOOK_HMAC_SECRET: z
    .string()
    .min(16)
    .default('local_dev_webhook_hmac_secret_only'),

  DC_PAYMENT_ADAPTER: z.enum(['mock']).default('mock'),
  DC_CARRIER_ADAPTER: z.enum(['mock']).default('mock'),
  DC_SMS_ADAPTER: z.enum(['mock']).default('mock'),
  DC_NOTIFICATION_ADAPTER: z.enum(['mock']).default('mock'),
  DC_PAYOUT_ADAPTER: z.enum(['mock']).default('mock'),

  DC_RISK_LIMITS_ENV: z
    .nativeEnum(RiskLimitEnvironment)
    .default(RiskLimitEnvironment.LOCAL_DEV_TEST_ONLY),
});

export type AppEnvShape = z.infer<typeof envSchema>;

export class AppEnvConfig implements AppEnvShape {
  NODE_ENV!: AppEnvShape['NODE_ENV'];
  DC_APP_ENV!: AppEnvShape['DC_APP_ENV'];
  DC_RUNTIME_ROLE!: AppEnvShape['DC_RUNTIME_ROLE'];
  DC_API_HOST!: string;
  DC_API_PORT!: number;
  DC_API_PREFIX!: string;
  DC_WS_PREFIX!: string;
  DC_WS_PORT!: number;
  DC_CORS_ORIGINS!: string;
  DC_TRUST_PROXY!: boolean;
  DC_COOKIE_SECURE!: boolean;
  DC_ENABLE_SWAGGER!: boolean;
  DC_LOG_LEVEL!: AppEnvShape['DC_LOG_LEVEL'];
  DC_SHUTDOWN_TIMEOUT_MS!: number;
  DATABASE_URL!: string;
  DC_DB_POOL_MAX!: number;
  DC_REDIS_LIVE_HOST!: string;
  DC_REDIS_LIVE_PORT!: number;
  DC_REDIS_LIVE_PASSWORD!: string;
  DC_REDIS_QUEUE_HOST!: string;
  DC_REDIS_QUEUE_PORT!: number;
  DC_REDIS_QUEUE_PASSWORD!: string;
  DC_BULLMQ_PREFIX!: string;
  DC_BULLMQ_CONCURRENCY!: number;
  DC_REDIS_ENABLE_LIVE!: boolean;
  DC_REDIS_SECURITY_MODE!: AppEnvShape['DC_REDIS_SECURITY_MODE'];
  DC_RATE_LIMIT_FAIL_MODE!: AppEnvShape['DC_RATE_LIMIT_FAIL_MODE'];
  DC_INVENTORY_EXPIRY_INTERVAL_MS!: number;
  DC_ENABLE_MODE_C_CHECKOUT!: boolean;
  DC_STORAGE_DRIVER!: AppEnvShape['DC_STORAGE_DRIVER'];
  DC_MINIO_ENDPOINT!: string;
  DC_MINIO_APP_ACCESS_KEY!: string;
  DC_MINIO_APP_SECRET_KEY!: string;
  DC_MINIO_BUCKET_PRIVATE_KYC!: string;
  DC_MINIO_BUCKET_PUBLIC_MEDIA!: string;
  DC_JWT_ACCESS_SECRET!: string;
  DC_JWT_ACCESS_TTL_SECONDS!: number;
  DC_REFRESH_TOKEN_TTL_DAYS!: number;
  DC_MFA_ENCRYPTION_KEY!: string;
  DC_WEBHOOK_HMAC_SECRET!: string;
  DC_PAYMENT_ADAPTER!: 'mock';
  DC_CARRIER_ADAPTER!: 'mock';
  DC_SMS_ADAPTER!: 'mock';
  DC_NOTIFICATION_ADAPTER!: 'mock';
  DC_PAYOUT_ADAPTER!: 'mock';
  DC_RISK_LIMITS_ENV!: AppEnvShape['DC_RISK_LIMITS_ENV'];

  constructor(values: AppEnvShape) {
    Object.assign(this, values);
  }
}

export function loadAppConfig(rawEnv: NodeJS.ProcessEnv = process.env): AppEnvConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid DeliveryCaptain configuration: ${details}`);
  }

  const cfg = parsed.data;
  const isStrictEnv =
    cfg.NODE_ENV === 'production' ||
    cfg.DC_APP_ENV === 'staging' ||
    cfg.DC_APP_ENV === 'production';

  // Strict safety guard for staging & production runtimes
  if (isStrictEnv) {
    const lowerJwt = cfg.DC_JWT_ACCESS_SECRET.toLowerCase();
    const lowerWebhook = cfg.DC_WEBHOOK_HMAC_SECRET.toLowerCase();
    const lowerMinioSecret = cfg.DC_MINIO_APP_SECRET_KEY.toLowerCase();
    const lowerDbUrl = cfg.DATABASE_URL.toLowerCase();

    if (cfg.DC_RISK_LIMITS_ENV === RiskLimitEnvironment.LOCAL_DEV_TEST_ONLY) {
      throw new Error(
        'FATAL: Refusing to boot in production/staging with LOCAL_DEV_TEST_ONLY risk limits.',
      );
    }
    if (lowerJwt.includes('local_dev_only') || lowerJwt.includes('replace_with_')) {
      throw new Error('FATAL: Default local JWT secret is forbidden in production/staging.');
    }
    if (
      cfg.DC_MFA_ENCRYPTION_KEY ===
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' ||
      /^0+$/.test(cfg.DC_MFA_ENCRYPTION_KEY)
    ) {
      throw new Error('FATAL: Default local MFA encryption key is forbidden in production/staging.');
    }
    if (
      lowerWebhook === 'local_dev_webhook_hmac_secret_only' ||
      lowerWebhook.includes('replace_with_')
    ) {
      throw new Error('FATAL: Default local webhook HMAC secret is forbidden in production/staging.');
    }

    const corsOrigins = cfg.DC_CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
    if (corsOrigins.length === 0 || corsOrigins.includes('*')) {
      throw new Error('FATAL: Wildcard or empty DC_CORS_ORIGINS is forbidden in production/staging.');
    }

    if (cfg.DC_APP_ENV === 'staging' || cfg.DC_APP_ENV === 'production') {
      if (!cfg.DC_REDIS_LIVE_PASSWORD || !cfg.DC_REDIS_QUEUE_PASSWORD) {
        throw new Error(
          'FATAL: DC_REDIS_LIVE_PASSWORD and DC_REDIS_QUEUE_PASSWORD are required in staging/production.',
        );
      }
      if (
        lowerMinioSecret === 'local_dev_minio_secret_only' ||
        lowerMinioSecret.includes('replace_')
      ) {
        throw new Error('FATAL: Default MinIO secret key is forbidden in staging/production.');
      }
    }

    if (cfg.DC_APP_ENV === 'production') {
      if (cfg.DC_RISK_LIMITS_ENV !== RiskLimitEnvironment.PRODUCTION_OWNER_APPROVED) {
        throw new Error(
          'FATAL: Production requires DC_RISK_LIMITS_ENV=PRODUCTION_OWNER_APPROVED.',
        );
      }
      if (!cfg.DC_COOKIE_SECURE) {
        throw new Error('FATAL: Production requires DC_COOKIE_SECURE=true.');
      }
      if (!cfg.DC_TRUST_PROXY) {
        throw new Error('FATAL: Production behind TLS reverse proxy requires DC_TRUST_PROXY=true.');
      }
      if (
        corsOrigins.some(
          (o) =>
            !o.startsWith('https://') ||
            o.includes('localhost') ||
            o.includes('127.0.0.1') ||
            o.includes('.example'),
        )
      ) {
        throw new Error(
          'FATAL: Production DC_CORS_ORIGINS must use explicit HTTPS non-local, non-example origins only.',
        );
      }
      if (
        lowerDbUrl.includes('deliverycaptain_dev') ||
        lowerDbUrl.includes('deliverycaptain_staging')
      ) {
        throw new Error(
          'FATAL: Production DATABASE_URL must never reuse dev or staging database.',
        );
      }
      if (
        cfg.DC_MINIO_APP_ACCESS_KEY.toLowerCase().includes('staging') ||
        cfg.DC_MINIO_APP_ACCESS_KEY.toLowerCase().includes('local')
      ) {
        throw new Error(
          'FATAL: Production must use dedicated production MinIO credentials (never local/staging).',
        );
      }
      if (cfg.DC_REDIS_SECURITY_MODE !== 'redis') {
        throw new Error(
          'FATAL: Production requires DC_REDIS_SECURITY_MODE=redis (fail-closed JWT revocation & distributed rate limiting).',
        );
      }
      if (cfg.DC_RATE_LIMIT_FAIL_MODE !== 'closed') {
        throw new Error('FATAL: Production requires DC_RATE_LIMIT_FAIL_MODE=closed.');
      }
      if (cfg.DC_STORAGE_DRIVER !== 'minio') {
        throw new Error(
          'FATAL: Production requires DC_STORAGE_DRIVER=minio (mock storage is forbidden in production).',
        );
      }
    }
  }

  // Schema & Bellary Online isolation guards (enforced in ALL environments)
  if (cfg.DATABASE_URL.toLowerCase().includes('bellaryonline')) {
    throw new Error(
      'FATAL ISOLATION GUARD: DeliveryCaptain must NEVER reference bellaryonline DB.',
    );
  }
  if (cfg.DATABASE_URL.toLowerCase().includes('schema=public')) {
    throw new Error(
      'FATAL SCHEMA GUARD: DeliveryCaptain must NEVER use schema=public.',
    );
  }

  return new AppEnvConfig(cfg);
}
