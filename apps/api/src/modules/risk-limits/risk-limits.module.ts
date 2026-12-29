import {
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PermissionCode } from '@dc/shared-types';
import { riskLimitUpdateSchema } from '@dc/validation';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequireAdminMfa,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  IRiskLimitRepository,
  PersistedRiskLimit,
  PersistenceTx,
  RISK_LIMIT_REPOSITORY,
} from '../../persistence/repositories/interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';

export type RiskLimitItem = PersistedRiskLimit;

/**
 * Repository-backed configurable risk limits service.
 * Updates risk limit and audit trail atomically inside a database transaction.
 */
@Injectable()
export class RiskLimitsService {
  constructor(
    @Inject(RISK_LIMIT_REPOSITORY) private readonly repo: IRiskLimitRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async getAll(): Promise<Array<Omit<RiskLimitItem, 'valueMinorOrInt'> & { valueMinorOrInt: string }>> {
    const items = await this.repo.findAll();
    return items.map((item) => ({
      ...item,
      valueMinorOrInt: item.valueMinorOrInt.toString(),
    }));
  }

  async getLimitBigInt(key: string, tx?: PersistenceTx): Promise<bigint> {
    const found = await this.repo.findByKey(key, tx);
    if (!found) {
      throw new NotFoundException({ code: 'RISK_LIMIT_NOT_FOUND', message: `Unknown limit: ${key}` });
    }
    return found.valueMinorOrInt;
  }

  async updateLimit(
    key: string,
    nextValue: bigint,
    reason: string,
    actorId: string,
    actorRole: string,
  ): Promise<Omit<RiskLimitItem, 'valueMinorOrInt'> & { valueMinorOrInt: string }> {
    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findByKey(key, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'RISK_LIMIT_NOT_FOUND', message: `Unknown limit: ${key}` });
      }
      const beforeValue = existing.valueMinorOrInt.toString();
      const updated = await this.repo.updateValue(key, nextValue, actorId, tx);

      await this.audit.record(
        {
          actorId,
          actorRole,
          action: 'RISK_LIMIT_UPDATED',
          resourceType: 'RiskLimitConfig',
          resourceId: key,
          beforeJson: { valueMinorOrInt: beforeValue },
          afterJson: { valueMinorOrInt: nextValue.toString(), reason },
        },
        tx,
      );

      return { ...updated, valueMinorOrInt: updated.valueMinorOrInt.toString() };
    });
  }
}

@ApiTags('Risk Limits')
@ApiBearerAuth()
@Controller('risk-limits')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RiskLimitsController {
  constructor(@Inject(RiskLimitsService) private readonly riskLimits: RiskLimitsService) {}

  @Get()
  @RequirePermissions(PermissionCode.ADMIN_RISK_LIMITS_READ)
  async list() {
    return { limits: await this.riskLimits.getAll() };
  }

  @Patch()
  @RequirePermissions(PermissionCode.ADMIN_RISK_LIMITS_WRITE)
  @RequireAdminMfa()
  update(
    @Body(new ZodValidationPipe(riskLimitUpdateSchema))
    body: { key: string; valueMinorOrInt: bigint; reason: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.riskLimits.updateLimit(
      body.key,
      body.valueMinorOrInt,
      body.reason,
      req.principal!.sub,
      req.principal!.roles.join(','),
    );
  }
}

@Module({
  imports: [AuditModule],
  controllers: [RiskLimitsController],
  providers: [RiskLimitsService],
  exports: [RiskLimitsService],
})
export class RiskLimitsModule {}
