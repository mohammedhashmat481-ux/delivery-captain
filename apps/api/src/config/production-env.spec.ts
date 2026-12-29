import { describe, expect, it } from 'vitest';
import { REDACT_PATHS } from '../common/logger';
import { loadAppConfig } from './env';

const validProductionEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  DC_APP_ENV: 'production',
  DC_RISK_LIMITS_ENV: 'PRODUCTION_OWNER_APPROVED',
  DC_COOKIE_SECURE: 'true',
  DC_TRUST_PROXY: 'true',
  DC_ENABLE_SWAGGER: 'false',
  DC_CORS_ORIGINS:
    'https://shop.deliverycaptain.in,https://seller.deliverycaptain.in,https://ops.deliverycaptain.in',
  DC_JWT_ACCESS_SECRET: 'p'.repeat(48),
  DC_MFA_ENCRYPTION_KEY: 'ef'.repeat(32),
  DC_WEBHOOK_HMAC_SECRET: 'h'.repeat(48),
  DC_REDIS_LIVE_PASSWORD: 'prod_redis_live_unique_strong_password',
  DC_REDIS_QUEUE_PASSWORD: 'prod_redis_queue_unique_strong_password',
  DC_MINIO_APP_ACCESS_KEY: 'dc_minio_prod_app',
  DC_MINIO_APP_SECRET_KEY: 'prod_minio_unique_strong_secret_key',
  DC_REDIS_SECURITY_MODE: 'redis',
  DC_RATE_LIMIT_FAIL_MODE: 'closed',
  DC_STORAGE_DRIVER: 'minio',
  DATABASE_URL:
    'postgresql://dc_app_prod:unique_pass@dc-prod-postgres:5432/deliverycaptain_prod?schema=deliverycaptain&connection_limit=20&pool_timeout=10',
};

describe('Phase 13 Production Environment & Logging Guards', () => {
  it('accepts a valid strictly isolated production configuration', () => {
    const cfg = loadAppConfig(validProductionEnv);
    expect(cfg.DC_APP_ENV).toBe('production');
    expect(cfg.DC_COOKIE_SECURE).toBe(true);
    expect(cfg.DC_TRUST_PROXY).toBe(true);
    expect(cfg.DC_RISK_LIMITS_ENV).toBe('PRODUCTION_OWNER_APPROVED');
  });

  it('rejects uppercase REPLACE_WITH_ placeholders case-insensitively in staging/production', () => {
    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_JWT_ACCESS_SECRET: 'REPLACE_WITH_64_CHAR_HEX_RANDOM_PROD_JWT_ACCESS_SECRET',
      }),
    ).toThrow(/JWT secret/);

    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_WEBHOOK_HMAC_SECRET: 'REPLACE_WITH_64_CHAR_HEX_RANDOM_PROD_WEBHOOK_SECRET',
      }),
    ).toThrow(/webhook HMAC secret/);

    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_MINIO_APP_SECRET_KEY: 'REPLACE_WITH_STRONG_PROD_MINIO_SECRET',
      }),
    ).toThrow(/MinIO secret/);
  });

  it('enforces HTTPS-only non-local CORS, secure cookies, and trust proxy in production', () => {
    expect(() => loadAppConfig({ ...validProductionEnv, DC_COOKIE_SECURE: 'false' })).toThrow(
      /DC_COOKIE_SECURE=true/,
    );
    expect(() => loadAppConfig({ ...validProductionEnv, DC_TRUST_PROXY: 'false' })).toThrow(
      /DC_TRUST_PROXY=true/,
    );
    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_CORS_ORIGINS: 'http://shop.deliverycaptain.in',
      }),
    ).toThrow(/HTTPS/);
    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_CORS_ORIGINS: 'https://localhost:5176',
      }),
    ).toThrow(/HTTPS/);
    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_CORS_ORIGINS: 'https://shop.deliverycaptain.example',
      }),
    ).toThrow(/HTTPS/);
  });

  it('prevents reusing dev/staging DBs or MinIO credentials in production', () => {
    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DATABASE_URL:
          'postgresql://dc_app_staging:pass@dc-prod-postgres:5432/deliverycaptain_staging?schema=deliverycaptain',
      }),
    ).toThrow(/dev or staging database/);

    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DATABASE_URL:
          'postgresql://dc_app_local:pass@dc-prod-postgres:5432/deliverycaptain_dev?schema=deliverycaptain',
      }),
    ).toThrow(/dev or staging database/);

    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_MINIO_APP_ACCESS_KEY: 'dc_minio_app_staging',
      }),
    ).toThrow(/dedicated production MinIO credentials/);

    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_REDIS_SECURITY_MODE: 'in-memory',
      }),
    ).toThrow(/DC_REDIS_SECURITY_MODE=redis/);

    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_RATE_LIMIT_FAIL_MODE: 'open',
      }),
    ).toThrow(/DC_RATE_LIMIT_FAIL_MODE=closed/);

    expect(() =>
      loadAppConfig({
        ...validProductionEnv,
        DC_STORAGE_DRIVER: 'mock',
      }),
    ).toThrow(/DC_STORAGE_DRIVER=minio/);
  });

  it('redacts sensitive secrets, tokens, signatures, and PII in structured logs', () => {
    expect(REDACT_PATHS).toContain('req.headers.authorization');
    expect(REDACT_PATHS).toContain('req.headers["x-dc-signature"]');
    expect(REDACT_PATHS).toContain('res.headers["set-cookie"]');
    expect(REDACT_PATHS).toContain('*.accessToken');
    expect(REDACT_PATHS).toContain('*.apiKey');
    expect(REDACT_PATHS).toContain('*.webhookSecret');
    expect(REDACT_PATHS).toContain('*.aadhaarNumber');
    expect(REDACT_PATHS).toContain('*.ifsc');
    expect(REDACT_PATHS).toContain('*.upiId');
  });
});
