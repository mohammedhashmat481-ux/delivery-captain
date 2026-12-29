import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../config/env';
import {
  computeHmacSha256Hex,
  generateControlledObjectKey,
  generateNumericOtp,
  hashOtp,
  verifyHmacSha256Signature,
  verifyOtpConstantTime,
} from './crypto';
import { hashPassword, verifyPassword } from './password';
import {
  decryptSecretAesGcm,
  encryptSecretAesGcm,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from './totp';
import {
  MockCarrierAdapter,
  MockNotificationAdapter,
  MockPaymentAdapter,
  MockPayoutAdapter,
  MockSmsAdapter,
} from '../modules/adapters/adapters.module';
import { IdempotencyService } from '../modules/idempotency/idempotency.module';
import { OutboxService } from '../modules/outbox/outbox.module';
import {
  InMemoryIdempotencyRepository,
  InMemoryOutboxRepository,
} from '../persistence/testing/in-memory-repositories';

describe('Security Primitives, Config Guards, Idempotency, Outbox & Mock Adapters', () => {
  it('hashes and verifies passwords with scrypt securely', async () => {
    const hash = await hashPassword('StrongPass!2026');
    expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(await verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPass!2026', hash)).toBe(false);
  });

  it('generates/verifies TOTP, AES-256-GCM encrypted secrets, OTP hashes, and HMAC signatures', () => {
    const secret = generateTotpSecret();
    const keyHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const enc = encryptSecretAesGcm(secret, keyHex);
    expect(decryptSecretAesGcm(enc, keyHex)).toBe(secret);

    const code = generateTotpCode(secret);
    expect(verifyTotpCode(secret, code)).toBe(true);
    expect(verifyTotpCode(secret, '000000')).toBe(false);
    expect(generateRecoveryCodes(6)).toHaveLength(6);

    const otp = generateNumericOtp(6);
    const otpHash = hashOtp(otp, 'salt-1');
    expect(verifyOtpConstantTime(otp, 'salt-1', otpHash)).toBe(true);
    expect(verifyOtpConstantTime('999999', 'salt-1', otpHash)).toBe(false);

    const sig = computeHmacSha256Hex('{"event":"delivered"}', 'webhook-secret');
    expect(verifyHmacSha256Signature('{"event":"delivered"}', sig, 'webhook-secret')).toBe(true);
    expect(verifyHmacSha256Signature('{"event":"tampered"}', sig, 'webhook-secret')).toBe(false);
  });

  it('enforces Bellary Online DB isolation and production risk-limit safety guards', () => {
    expect(() =>
      loadAppConfig({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/bellaryonline?schema=public',
      }),
    ).toThrow(/FATAL ISOLATION GUARD/);

    expect(() =>
      loadAppConfig({
        NODE_ENV: 'production',
        DC_RISK_LIMITS_ENV: 'LOCAL_DEV_TEST_ONLY',
      }),
    ).toThrow(/LOCAL_DEV_TEST_ONLY/);

    expect(() =>
      loadAppConfig({
        NODE_ENV: 'production',
        DC_RISK_LIMITS_ENV: 'STAGING_APPROVED',
        DC_JWT_ACCESS_SECRET: 'a'.repeat(48),
      }),
    ).toThrow(/MFA encryption key/);

    expect(() =>
      loadAppConfig({
        NODE_ENV: 'production',
        DC_RISK_LIMITS_ENV: 'STAGING_APPROVED',
        DC_JWT_ACCESS_SECRET: 'a'.repeat(48),
        DC_MFA_ENCRYPTION_KEY: 'ab'.repeat(32),
      }),
    ).toThrow(/webhook HMAC secret/);

    const defaultCfg = loadAppConfig({});
    expect(defaultCfg.DC_CORS_ORIGINS).toContain('http://127.0.0.1:5176');
    expect(defaultCfg.DC_CORS_ORIGINS).toContain('http://localhost:5176');
  });

  it('generates safe controlled object keys and blocks unsafe MIME types', () => {
    const kyc = generateControlledObjectKey('RIDER_KYC', '../evil/rider_1', 'image/jpeg');
    expect(kyc.bucket).toBe('dc-private-kyc');
    expect(kyc.objectKey).not.toContain('..');
    expect(kyc.objectKey).toMatch(/^rider_kyc\/evilrider_1\/.*\.jpg$/);

    const media = generateControlledObjectKey('CATALOG_MEDIA', 'seller_a', 'image/webp');
    expect(media.bucket).toBe('dc-public-media');

    expect(() => generateControlledObjectKey('RIDER_KYC', 'r1', 'text/html')).toThrow();
  });

  it('enforces Idempotency replay & conflict detection and Outbox lifecycle', async () => {
    const idem = new IdempotencyService(new InMemoryIdempotencyRepository());
    let calls = 0;
    const r1 = await idem.execute({
      key: 'idem-001',
      actorId: 'u1',
      endpoint: '/api/dc/v1/test',
      payload: { amount: 100 },
      handler: async () => {
        calls += 1;
        return { statusCode: 201, response: { ok: true } };
      },
    });
    const r2 = await idem.execute({
      key: 'idem-001',
      actorId: 'u1',
      endpoint: '/api/dc/v1/test',
      payload: { amount: 100 },
      handler: async () => {
        calls += 1;
        return { statusCode: 201, response: { ok: true } };
      },
    });
    expect(calls).toBe(1);
    expect(r1.replayed).toBe(false);
    expect(r2.replayed).toBe(true);

    await expect(
      idem.execute({
        key: 'idem-001',
        actorId: 'u1',
        endpoint: '/api/dc/v1/test',
        payload: { amount: 999 },
        handler: async () => ({ statusCode: 201, response: { ok: true } }),
      }),
    ).rejects.toThrow();

    const outbox = new OutboxService(new InMemoryOutboxRepository());
    const ev = await outbox.enqueue({
      aggregateType: 'CodCollection',
      aggregateId: 'cod-1',
      eventType: 'COD_VERIFIED',
      payloadJson: { verified: true },
    });
    expect(await outbox.listPending()).toHaveLength(1);
    await outbox.markPublished(ev.id);
    expect(await outbox.listPending()).toHaveLength(0);
  });

  it('verifies all 5 deterministic local Mock Adapters without calling external APIs', async () => {
    const pay = new MockPaymentAdapter();
    const intent = await pay.createPaymentIntent({ orderGroupId: 'cog-1', amountMinor: 50000n, idempotencyKey: 'p-1' });
    expect(pay.isMock).toBe(true);
    expect(intent.gatewayOrderId).toMatch(/^MOCK_PAY_ORD_/);

    const carrier = new MockCarrierAdapter();
    const srv = await carrier.checkServiceability({ pickupPin: '583101', dropPin: '560001', weightGrams: 500, codAmountMinor: 50000n });
    expect(srv.serviceable).toBe(true);
    const ship = await carrier.createShipment({ shipmentId: 'sh-1', codAmountMinor: 50000n, idempotencyKey: 'sh-1' });
    expect(ship.awbNumber).toMatch(/^MOCKAWB/);

    const sms = new MockSmsAdapter();
    const smsRes = await sms.sendOtp('+919000000020', '123456', 'LOGIN_OTP');
    expect(smsRes.delivered).toBe(true);

    const notif = new MockNotificationAdapter();
    const pushRes = await notif.sendPush({ targetDeviceToken: 'tok', channel: 'offers', title: 'Offer', body: 'New', eventId: 'ev-1' });
    expect(pushRes.delivered).toBe(true);

    const payout = new MockPayoutAdapter();
    const pRes = await payout.disburse({ settlementId: 's-1', beneficiaryId: 'seller-a', amountMinor: 10000n, idempotencyKey: 'po-1' });
    expect(pRes.status).toBe('COMPLETED');
  });
});
