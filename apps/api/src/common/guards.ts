import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { PermissionCode, RoleCode } from '@dc/shared-types';
import { AppEnvConfig } from '../config/env';
import { RedisSecurityService } from '../modules/redis-security/redis-security.module';

export interface AuthenticatedPrincipal {
  sub: string;
  roles: RoleCode[];
  permissions: PermissionCode[];
  sellerId?: string;
  sessionId: string;
  mfaVerified: boolean;
}

export interface AuthenticatedRequest extends FastifyRequest {
  principal?: AuthenticatedPrincipal;
}

export const PERMISSIONS_KEY = 'dc_required_permissions';
export const REQUIRE_MFA_KEY = 'dc_require_mfa';

export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

export const RequireAdminMfa = () => SetMetadata(REQUIRE_MFA_KEY, true);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(AppEnvConfig) private readonly config: AppEnvConfig,
    @Inject(RedisSecurityService) private readonly redisSecurity: RedisSecurityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Authentication is required.',
      });
    }
    const token = authHeader.slice(7).trim();
    let decoded: AuthenticatedPrincipal;
    try {
      decoded = jwt.verify(token, this.config.DC_JWT_ACCESS_SECRET, {
        issuer: 'deliverycaptain-api',
        algorithms: ['HS256'],
      }) as AuthenticatedPrincipal;
      if (!decoded?.sub || !Array.isArray(decoded.roles)) {
        throw new Error('Malformed JWT claims');
      }
      if (typeof decoded.sessionId !== 'string' || decoded.sessionId.trim().length === 0) {
        throw new Error('Missing required sessionId claim');
      }
    } catch {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired access token.',
      });
    }

    // OPEN-004: ALWAYS check Redis-Live (fail-closed) / in-memory session & user revocation list
    const revoked = await this.redisSecurity.isRevoked(decoded.sessionId, decoded.sub);
    if (revoked) {
      throw new UnauthorizedException({
        code: 'TOKEN_REVOKED',
        message: 'Session has been revoked. Please sign in again.',
      });
    }

    req.principal = decoded;
    return true;
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPermissions =
      this.reflector.getAllAndOverride<PermissionCode[]>(PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    const requireMfa =
      this.reflector.getAllAndOverride<boolean>(REQUIRE_MFA_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const principal = req.principal;
    if (!principal) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Authentication is required.',
      });
    }

    if (requireMfa && !principal.mfaVerified) {
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Administrator TOTP MFA verification is required for this operation.',
      });
    }

    if (requiredPermissions.length === 0) return true;

    const granted = new Set(principal.permissions);
    const missing = requiredPermissions.filter((perm) => !granted.has(perm));
    if (missing.length > 0) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Insufficient permissions to perform this action.',
      });
    }

    return true;
  }
}

/**
 * Enforces strict multi-tenant Seller isolation at API layer.
 * Prevents IDOR attacks where Seller A attempts to read or modify Seller B resources.
 */
@Injectable()
export class SellerTenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const principal = req.principal;
    if (!principal) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'Authentication is required.',
      });
    }

    const params = (req.params ?? {}) as Record<string, string | undefined>;
    const requestedSellerId = params.sellerId;

    // Platform admins may inspect with explicit ops/finance permissions; sellers are strictly locked to own sellerId
    const isPlatformAdmin =
      principal.roles.includes(RoleCode.SUPER_ADMIN) ||
      principal.roles.includes(RoleCode.OPERATIONS_ADMIN) ||
      principal.roles.includes(RoleCode.FINANCE_ADMIN);

    if (isPlatformAdmin) {
      return true;
    }

    if (!principal.sellerId) {
      throw new ForbiddenException({
        code: 'SELLER_CONTEXT_REQUIRED',
        message: 'Authenticated account is not bound to a seller tenant.',
      });
    }

    if (requestedSellerId && requestedSellerId !== principal.sellerId) {
      throw new ForbiddenException({
        code: 'TENANT_ISOLATION_VIOLATION',
        message: 'Access to another seller tenant resource is strictly forbidden.',
      });
    }

    return true;
  }
}
