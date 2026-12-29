import crypto from 'crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { AccountStatus, RoleCode } from '@dc/shared-types';
import { loginSchema, mfaVerifySchema, refreshTokenSchema } from '@dc/validation';
import { AppEnvConfig } from '../../config/env';
import { generateOpaqueToken, sha256Hex } from '../../common/crypto';
import { verifyPassword } from '../../common/password';
import {
  decryptSecretAesGcm,
  encryptSecretAesGcm,
  generateRecoveryCodes,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from '../../common/totp';
import { AuthenticatedRequest, JwtAuthGuard } from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  ADMIN_MFA_REPOSITORY,
  AUTH_SESSION_REPOSITORY,
  IAdminMfaRepository,
  IAuthSessionRepository,
} from '../../persistence/repositories/interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';
import { PermissionsModule, PermissionsService } from '../permissions/permissions.module';
import { RolesModule, RolesService } from '../roles/roles.module';
import { UsersModule, UsersService } from '../users/users.module';

const DUMMY_SCRYPT_HASH =
  'scrypt$16384$8$1$00112233445566778899aabbccddeeff$' + 'aa'.repeat(64);

@Injectable()
export class AuthService {
  // Ephemeral sliding-window rate-limit counter (non-authoritative; Redis-Live backed in Phase 3)
  private readonly loginAttempts = new Map<string, number[]>();

  constructor(
    @Inject(AppEnvConfig) private readonly config: AppEnvConfig,
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(PermissionsService) private readonly permissionsService: PermissionsService,
    @Inject(RolesService) private readonly rolesService: RolesService,
    @Inject(AuditService) private readonly auditService: AuditService,
    @Inject(AUTH_SESSION_REPOSITORY) private readonly sessionRepo: IAuthSessionRepository,
    @Inject(ADMIN_MFA_REPOSITORY) private readonly mfaRepo: IAdminMfaRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
  ) {}

  private checkLoginRateLimit(rateKey: string, maxAttempts = 5, windowMs = 60_000): void {
    const now = Date.now();
    // Periodically prune expired keys to prevent unbounded memory growth under identifier spraying
    if (this.loginAttempts.size > 5_000) {
      for (const [k, timestamps] of this.loginAttempts.entries()) {
        const active = timestamps.filter((ts) => now - ts < windowMs);
        if (active.length === 0) this.loginAttempts.delete(k);
        else this.loginAttempts.set(k, active);
      }
      if (this.loginAttempts.size > 10_000) {
        const oldestKey = this.loginAttempts.keys().next().value;
        if (oldestKey !== undefined) this.loginAttempts.delete(oldestKey);
      }
    }
    const recent = (this.loginAttempts.get(rateKey) ?? []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxAttempts) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'Too many authentication attempts. Please try again later.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now);
    this.loginAttempts.set(rateKey, recent);
  }

  private signAccessToken(params: {
    userId: string;
    roles: RoleCode[];
    sellerId?: string;
    sessionId: string;
    mfaVerified: boolean;
  }): string {
    const permissions = this.permissionsService.resolvePermissionsForRoles(params.roles);
    return jwt.sign(
      {
        sub: params.userId,
        roles: params.roles,
        permissions,
        ...(params.sellerId ? { sellerId: params.sellerId } : {}),
        sessionId: params.sessionId,
        mfaVerified: params.mfaVerified,
      },
      this.config.DC_JWT_ACCESS_SECRET,
      {
        expiresIn: this.config.DC_JWT_ACCESS_TTL_SECONDS,
        issuer: 'deliverycaptain-api',
      },
    );
  }

  async login(
    input: { identifier: string; password: string; deviceId?: string; totpCode?: string },
    ipAddress?: string,
  ) {
    const rateKey = `${ipAddress || 'local'}:${input.identifier.trim().toLowerCase()}`;
    this.checkLoginRateLimit(rateKey);

    const genericError = new UnauthorizedException({
      code: 'INVALID_CREDENTIALS',
      message: 'Authentication failed. Check your credentials and try again.',
    });

    const user = await this.usersService.findByIdentifier(input.identifier);
    if (!user) {
      // OPEN-010 fix: equalize scrypt execution time to mitigate user-enumeration timing oracle
      await verifyPassword(input.password, DUMMY_SCRYPT_HASH).catch(() => false);
      await this.auditService.record({
        actorId: null,
        actorRole: null,
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: 'unknown',
        ipAddress,
        afterJson: { reason: 'unknown_identifier' },
      });
      throw genericError;
    }

    const passwordOk = await verifyPassword(input.password, user.passwordHash);
    if (!passwordOk) {
      await this.auditService.record({
        actorId: user.id,
        actorRole: user.roles.join(','),
        action: 'AUTH_LOGIN_FAILED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress,
        afterJson: { reason: 'bad_password' },
      });
      throw genericError;
    }

    if (user.status !== AccountStatus.ACTIVE) {
      await this.auditService.record({
        actorId: user.id,
        actorRole: user.roles.join(','),
        action: 'AUTH_LOGIN_BLOCKED_STATUS',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress,
        afterJson: { status: user.status },
      });
      throw new ForbiddenException({
        code: 'ACCOUNT_NOT_ACTIVE',
        message: 'Account is not active. Contact DeliveryCaptain support.',
      });
    }

    const mfa = await this.mfaRepo.findByUserId(user.id);
    let mfaVerified = false;
    if (mfa?.isEnabled) {
      if (!input.totpCode) {
        throw new UnauthorizedException({
          code: 'MFA_CODE_REQUIRED',
          message: 'A 6-digit TOTP MFA code is required to sign in.',
        });
      }
      const secret = decryptSecretAesGcm(mfa.totpSecretEnc, this.config.DC_MFA_ENCRYPTION_KEY);
      if (!verifyTotpCode(secret, input.totpCode)) {
        await this.auditService.record({
          actorId: user.id,
          actorRole: user.roles.join(','),
          action: 'ADMIN_MFA_FAILED',
          resourceType: 'AdminMfa',
          resourceId: user.id,
          ipAddress,
        });
        throw genericError;
      }
      mfaVerified = true;
    }

    const rawRefresh = generateOpaqueToken(40);
    const refreshHash = sha256Hex(rawRefresh);
    const sessionId = crypto.randomUUID();
    const tokenFamilyId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + this.config.DC_REFRESH_TOKEN_TTL_DAYS * 86_400_000);

    await this.txManager.runInTransaction(async (tx) => {
      await this.sessionRepo.create(
        {
          id: sessionId,
          userId: user.id,
          deviceId: input.deviceId ?? null,
          tokenFamilyId,
          refreshTokenHash: refreshHash,
          mfaVerified,
          expiresAt,
          createdIp: ipAddress ?? null,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorId: user.id,
          actorRole: user.roles.join(','),
          action: 'AUTH_LOGIN_SUCCESS',
          resourceType: 'AuthSession',
          resourceId: sessionId,
          ipAddress,
          afterJson: { mfaVerified, deviceId: input.deviceId ?? null },
        },
        tx,
      );
    });

    const accessToken = this.signAccessToken({
      userId: user.id,
      roles: user.roles,
      sellerId: user.sellerId,
      sessionId,
      mfaVerified,
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresInSeconds: this.config.DC_JWT_ACCESS_TTL_SECONDS,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phoneE164: user.phoneE164,
        roles: user.roles,
        permissions: this.permissionsService.resolvePermissionsForRoles(user.roles),
        sellerId: user.sellerId ?? null,
        mfaEnabled: Boolean(mfa?.isEnabled),
        mfaVerified,
      },
    };
  }

  async refresh(input: { refreshToken: string; deviceId?: string }, ipAddress?: string) {
    const providedHash = sha256Hex(input.refreshToken);
    const matched = await this.sessionRepo.findByRefreshTokenHash(providedHash);

    if (!matched) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Session is invalid or expired. Please log in again.',
      });
    }

    // REFRESH TOKEN REUSE DETECTION: Revoke entire token family atomically!
    if (matched.rotatedToId !== null || matched.revokedAt !== null) {
      await this.txManager.runInTransaction(async (tx) => {
        await this.sessionRepo.revokeTokenFamily(
          matched.tokenFamilyId,
          'REFRESH_TOKEN_REUSE_DETECTED',
          new Date(),
          tx,
        );
        await this.auditService.record(
          {
            actorId: matched.userId,
            actorRole: null,
            action: 'AUTH_REFRESH_REUSE_DETECTED',
            resourceType: 'AuthSession',
            resourceId: matched.tokenFamilyId,
            ipAddress,
          },
          tx,
        );
      });
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSE_DETECTED',
        message:
          'Security alert: refresh token reuse detected. All sessions in this family were revoked.',
      });
    }

    if (matched.expiresAt.getTime() <= Date.now()) {
      await this.sessionRepo.markSessionExpired(matched.id, new Date());
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Session expired. Please log in again.',
      });
    }

    const user = await this.usersService.findById(matched.userId);
    if (!user || user.status !== AccountStatus.ACTIVE) {
      await this.sessionRepo.revokeTokenFamily(matched.tokenFamilyId, 'USER_INACTIVE', new Date());
      throw new ForbiddenException({
        code: 'ACCOUNT_NOT_ACTIVE',
        message: 'Account is not active.',
      });
    }

    const nextRawRefresh = generateOpaqueToken(40);
    const nextSessionId = crypto.randomUUID();
    const nextExpiresAt = new Date(Date.now() + this.config.DC_REFRESH_TOKEN_TTL_DAYS * 86_400_000);

    await this.txManager.runInTransaction(async (tx) => {
      await this.sessionRepo.rotateSession(
        {
          oldSessionId: matched.id,
          revokedAt: new Date(),
          nextSession: {
            id: nextSessionId,
            userId: user.id,
            deviceId: input.deviceId ?? matched.deviceId,
            tokenFamilyId: matched.tokenFamilyId,
            refreshTokenHash: sha256Hex(nextRawRefresh),
            mfaVerified: matched.mfaVerified,
            expiresAt: nextExpiresAt,
            createdIp: ipAddress ?? matched.createdIp,
          },
        },
        tx,
      );
    });

    const accessToken = this.signAccessToken({
      userId: user.id,
      roles: user.roles,
      sellerId: user.sellerId,
      sessionId: nextSessionId,
      mfaVerified: matched.mfaVerified,
    });

    return {
      accessToken,
      refreshToken: nextRawRefresh,
      expiresInSeconds: this.config.DC_JWT_ACCESS_TTL_SECONDS,
    };
  }

  async revokeSession(sessionId: string, actorId: string): Promise<{ revoked: true }> {
    const session = await this.sessionRepo.findById(sessionId);
    if (session && session.userId === actorId) {
      await this.txManager.runInTransaction(async (tx) => {
        await this.sessionRepo.revokeTokenFamily(session.tokenFamilyId, 'USER_LOGOUT', new Date(), tx);
        await this.auditService.record(
          {
            actorId,
            actorRole: null,
            action: 'AUTH_LOGOUT',
            resourceType: 'AuthSession',
            resourceId: sessionId,
          },
          tx,
        );
      });
    }
    return { revoked: true };
  }

  async setupAdminMfa(userId: string) {
    const user = await this.usersService.findById(userId);
    if (!user || !this.rolesService.isAdminRole(user.roles)) {
      throw new ForbiddenException({
        code: 'ADMIN_ROLE_REQUIRED',
        message: 'TOTP MFA setup is reserved for DeliveryCaptain admin roles.',
      });
    }
    const existingMfa = await this.mfaRepo.findByUserId(userId);
    if (existingMfa?.isEnabled) {
      throw new ForbiddenException({
        code: 'MFA_ALREADY_ENABLED',
        message: 'TOTP MFA is already enabled. Verify or reset via approved admin recovery before re-enrolling.',
      });
    }
    const secretBase32 = generateTotpSecret();
    const recoveryCodes = generateRecoveryCodes(6);
    const recoveryCodeHashes = recoveryCodes.map((c) => sha256Hex(c));

    await this.txManager.runInTransaction(async (tx) => {
      await this.mfaRepo.upsertSetup(
        {
          userId,
          totpSecretEnc: encryptSecretAesGcm(secretBase32, this.config.DC_MFA_ENCRYPTION_KEY),
          recoveryCodeHashes,
        },
        tx,
      );

      await this.auditService.record(
        {
          actorId: userId,
          actorRole: user.roles.join(','),
          action: 'ADMIN_MFA_SETUP_INITIATED',
          resourceType: 'AdminMfa',
          resourceId: userId,
        },
        tx,
      );
    });

    return {
      otpauthUri: `otpauth://totp/DeliveryCaptain:${encodeURIComponent(user.email || user.id)}?secret=${secretBase32}&issuer=DeliveryCaptain`,
      secretBase32,
      recoveryCodes,
      notice: 'Store recovery codes securely; they are hashed server-side and cannot be shown again.',
    };
  }

  async enableAdminMfa(userId: string, totpCode: string) {
    const rec = await this.mfaRepo.findByUserId(userId);
    if (!rec) {
      throw new BadRequestException({ code: 'MFA_NOT_INITIALIZED', message: 'Initialize MFA first.' });
    }
    const secret = decryptSecretAesGcm(rec.totpSecretEnc, this.config.DC_MFA_ENCRYPTION_KEY);
    if (!verifyTotpCode(secret, totpCode)) {
      throw new UnauthorizedException({ code: 'INVALID_TOTP', message: 'Invalid 6-digit TOTP code.' });
    }

    await this.txManager.runInTransaction(async (tx) => {
      await this.mfaRepo.markEnabled(userId, new Date(), tx);
      await this.auditService.record(
        {
          actorId: userId,
          actorRole: null,
          action: 'ADMIN_MFA_ENABLED',
          resourceType: 'AdminMfa',
          resourceId: userId,
        },
        tx,
      );
    });

    return { mfaEnabled: true };
  }

  async consumeRecoveryCode(
    userId: string,
    recoveryCode: string,
  ): Promise<{ accepted: boolean; remaining: number }> {
    const rec = await this.mfaRepo.findByUserId(userId);
    if (!rec || !rec.isEnabled) {
      throw new BadRequestException({ code: 'MFA_NOT_ENABLED', message: 'MFA is not enabled.' });
    }
    const hash = sha256Hex(recoveryCode.trim().toUpperCase());
    const idx = rec.recoveryCodeHashes.indexOf(hash);
    if (idx === -1) {
      throw new UnauthorizedException({ code: 'INVALID_RECOVERY_CODE', message: 'Invalid recovery code.' });
    }
    const remainingHashes = rec.recoveryCodeHashes.filter((_, i) => i !== idx);
    await this.txManager.runInTransaction(async (tx) => {
      await this.mfaRepo.updateRecoveryCodeHashes(userId, remainingHashes, tx);
      await this.auditService.record(
        {
          actorId: userId,
          actorRole: null,
          action: 'ADMIN_MFA_RECOVERY_CODE_USED',
          resourceType: 'AdminMfa',
          resourceId: userId,
          afterJson: { remainingCodes: remainingHashes.length },
        },
        tx,
      );
    });
    return { accepted: true, remaining: remainingHashes.length };
  }

  clearRateLimitsForTests(): void {
    this.loginAttempts.clear();
  }

  static computeTotpForTests(secretBase32: string): string {
    return generateTotpCode(secretBase32);
  }
}

@ApiTags('Auth & MFA')
@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body(new ZodValidationPipe(loginSchema))
    body: { identifier: string; password: string; deviceId?: string; totpCode?: string },
    @Req() req: FastifyRequest,
  ) {
    return this.authService.login(body, req.ip);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body(new ZodValidationPipe(refreshTokenSchema))
    body: { refreshToken: string; deviceId?: string },
    @Req() req: FastifyRequest,
  ) {
    return this.authService.refresh(body, req.ip);
  }

  @Post('logout')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  logout(@Req() req: AuthenticatedRequest) {
    return this.authService.revokeSession(req.principal!.sessionId, req.principal!.sub);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  me(@Req() req: AuthenticatedRequest) {
    return { principal: req.principal };
  }

  @Post('admin/mfa/setup')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  setupMfa(@Req() req: AuthenticatedRequest) {
    return this.authService.setupAdminMfa(req.principal!.sub);
  }

  @Post('admin/mfa/enable')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  enableMfa(
    @Body(new ZodValidationPipe(mfaVerifySchema)) body: { totpCode: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.authService.enableAdminMfa(req.principal!.sub, body.totpCode);
  }
}

@Module({
  imports: [UsersModule, PermissionsModule, RolesModule, AuditModule],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
