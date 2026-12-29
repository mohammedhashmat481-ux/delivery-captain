import type { ExecutionContext } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { RoleCode } from '@dc/shared-types';
import { loadAppConfig } from '../config/env';
import { RedisSecurityService } from '../modules/redis-security/redis-security.module';
import { JwtAuthGuard } from './guards';

function makeContext(token: string): ExecutionContext {
  const req = { headers: { authorization: `Bearer ${token}` } };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

describe('JwtAuthGuard — sessionId enforcement & revocation (OPEN-004)', () => {
  const cfg = loadAppConfig({ DC_REDIS_SECURITY_MODE: 'in-memory' });
  const redisSec = new RedisSecurityService(cfg);
  const guard = new JwtAuthGuard(cfg, redisSec);

  it('rejects valid-signature JWTs missing sessionId so revocation can never be bypassed', async () => {
    const tokenNoSession = jwt.sign(
      { sub: 'usr-1', roles: [RoleCode.CUSTOMER], permissions: [], mfaVerified: false },
      cfg.DC_JWT_ACCESS_SECRET,
      { expiresIn: 300, issuer: 'deliverycaptain-api' },
    );
    await expect(guard.canActivate(makeContext(tokenNoSession))).rejects.toThrow(/Invalid or expired/);
  });

  it('rejects tokens whose session or user has been revoked (suspension/logout)', async () => {
    const tok = jwt.sign(
      {
        sub: 'usr-suspended',
        roles: [RoleCode.SELLER_OWNER],
        permissions: [],
        sessionId: 'sid-active',
        mfaVerified: false,
      },
      cfg.DC_JWT_ACCESS_SECRET,
      { expiresIn: 300, issuer: 'deliverycaptain-api' },
    );
    expect(await guard.canActivate(makeContext(tok))).toBe(true);

    await redisSec.revokeUserTokens('usr-suspended', 300);
    await expect(guard.canActivate(makeContext(tok))).rejects.toThrow(/revoked/i);
  });
});
