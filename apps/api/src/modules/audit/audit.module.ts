import { Controller, Get, Inject, Injectable, Module, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PermissionCode } from '@dc/shared-types';
import { JwtAuthGuard, PermissionsGuard, RequirePermissions } from '../../common/guards';
import { PaginatedResult, parsePaginationQuery } from '../../common/pagination';
import {
  AUDIT_REPOSITORY,
  IAuditRepository,
  PersistedAuditEvent,
  PersistenceTx,
} from '../../persistence/repositories/interfaces';

export type AuditEventRecord = PersistedAuditEvent;

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordHash',
  'refreshToken',
  'refreshTokenHash',
  'totpSecret',
  'totpSecretEnc',
  'otp',
  'bankAccount',
  'pan',
  'aadhaar',
]);

function scrubSensitive(
  obj?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    copy[k] = SENSITIVE_KEYS.has(k) ? '[REDACTED]' : v;
  }
  return copy;
}

@Injectable()
export class AuditService {
  constructor(@Inject(AUDIT_REPOSITORY) private readonly repo: IAuditRepository) {}

  async record(
    input: Omit<AuditEventRecord, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<AuditEventRecord> {
    return this.repo.create(
      {
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
        beforeJson: scrubSensitive(input.beforeJson),
        afterJson: scrubSensitive(input.afterJson),
      },
      tx,
    );
  }

  async list(filter?: {
    action?: string;
    resourceType?: string;
    actorId?: string;
  }): Promise<AuditEventRecord[]> {
    return this.repo.list(filter);
  }

  async listPaginated(query: Record<string, unknown>): Promise<PaginatedResult<AuditEventRecord>> {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'action', 'resourceType'] as const,
      'createdAt',
    );
    return this.repo.listPaginated(
      {
        action: typeof query.action === 'string' && query.action.trim() ? query.action.trim() : undefined,
        resourceType:
          typeof query.resourceType === 'string' && query.resourceType.trim()
            ? query.resourceType.trim()
            : undefined,
        actorId:
          typeof query.actorId === 'string' && query.actorId.trim() ? query.actorId.trim() : undefined,
      },
      pagination,
    );
  }
}

@ApiTags('Audit Logs')
@ApiBearerAuth()
@Controller('admin/audit-logs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AuditController {
  constructor(@Inject(AuditService) private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions(PermissionCode.ADMIN_AUDIT_READ)
  listAuditLogs(@Query() query: Record<string, unknown>) {
    return this.auditService.listPaginated(query);
  }
}

@Module({
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
