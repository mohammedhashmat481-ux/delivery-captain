import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RiskLimitEnvironment } from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import {
  IAuditRepository,
  IIdempotencyRepository,
  IOutboxRepository,
  IRiskLimitRepository,
  PersistedAuditEvent,
  PersistedIdempotencyRecord,
  PersistedOutboxEvent,
  PersistedRiskLimit,
  PersistenceTx,
} from '../interfaces';

@Injectable()
export class PrismaAuditRepository implements IAuditRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(
    input: Omit<PersistedAuditEvent, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedAuditEvent> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.auditLog.create({
      data: {
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        requestId: input.requestId ?? null,
        ipAddress: input.ipAddress ?? null,
        beforeJson: (input.beforeJson as Prisma.InputJsonValue | undefined) ?? undefined,
        afterJson: (input.afterJson as Prisma.InputJsonValue | undefined) ?? undefined,
      },
    });
    return {
      id: row.id,
      actorId: row.actorId,
      actorRole: row.actorRole,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      requestId: row.requestId ?? undefined,
      ipAddress: row.ipAddress ?? undefined,
      beforeJson: (row.beforeJson as Record<string, unknown> | null) ?? undefined,
      afterJson: (row.afterJson as Record<string, unknown> | null) ?? undefined,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(filter?: {
    action?: string;
    resourceType?: string;
    actorId?: string;
  }): Promise<PersistedAuditEvent[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.auditLog.findMany({
      where: {
        ...(filter?.action ? { action: filter.action } : {}),
        ...(filter?.resourceType ? { resourceType: filter.resourceType } : {}),
        ...(filter?.actorId ? { actorId: filter.actorId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((row) => ({
      id: row.id,
      actorId: row.actorId,
      actorRole: row.actorRole,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      requestId: row.requestId ?? undefined,
      ipAddress: row.ipAddress ?? undefined,
      beforeJson: (row.beforeJson as Record<string, unknown> | null) ?? undefined,
      afterJson: (row.afterJson as Record<string, unknown> | null) ?? undefined,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listPaginated(
    filter: { action?: string; resourceType?: string; actorId?: string },
    pagination: PaginationParams<'createdAt' | 'action' | 'resourceType'>,
  ): Promise<PaginatedResult<PersistedAuditEvent>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.AuditLogWhereInput = {
      ...(filter.action ? { action: filter.action } : {}),
      ...(filter.resourceType ? { resourceType: filter.resourceType } : {}),
      ...(filter.actorId ? { actorId: filter.actorId } : {}),
    };

    const [rows, total] = await Promise.all([
      db.auditLog.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.auditLog.count({ where }),
    ]);

    return buildPaginatedResult(
      rows.map((row) => ({
        id: row.id,
        actorId: row.actorId,
        actorRole: row.actorRole,
        action: row.action,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        requestId: row.requestId ?? undefined,
        ipAddress: row.ipAddress ?? undefined,
        beforeJson: (row.beforeJson as Record<string, unknown> | null) ?? undefined,
        afterJson: (row.afterJson as Record<string, unknown> | null) ?? undefined,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      pagination,
    );
  }
}

@Injectable()
export class PrismaIdempotencyRepository implements IIdempotencyRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByKey(key: string, tx?: PersistenceTx): Promise<PersistedIdempotencyRecord | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.idempotencyRecord.findUnique({ where: { key } });
    if (!row) return null;
    return {
      key: row.key,
      actorId: row.actorId,
      endpoint: row.endpoint,
      requestHash: row.requestHash,
      statusCode: row.statusCode,
      responseJson: row.responseJson,
      expiresAt: row.expiresAt,
    };
  }

  async upsert(
    record: PersistedIdempotencyRecord,
    tx?: PersistenceTx,
  ): Promise<PersistedIdempotencyRecord> {
    const db = this.prisma.resolveClient(tx);
    const serialized = JSON.parse(
      JSON.stringify(record.responseJson ?? null, (_k, v) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    ) as Prisma.InputJsonValue;

    const row = await db.idempotencyRecord.upsert({
      where: { key: record.key },
      update: {
        actorId: record.actorId,
        endpoint: record.endpoint,
        requestHash: record.requestHash,
        statusCode: record.statusCode,
        responseJson: serialized,
        expiresAt: record.expiresAt,
      },
      create: {
        key: record.key,
        actorId: record.actorId,
        endpoint: record.endpoint,
        requestHash: record.requestHash,
        statusCode: record.statusCode,
        responseJson: serialized,
        expiresAt: record.expiresAt,
      },
    });
    return {
      key: row.key,
      actorId: row.actorId,
      endpoint: row.endpoint,
      requestHash: row.requestHash,
      statusCode: row.statusCode,
      responseJson: row.responseJson,
      expiresAt: row.expiresAt,
    };
  }
}

@Injectable()
export class PrismaOutboxRepository implements IOutboxRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async enqueue(
    input: {
      aggregateType: string;
      aggregateId: string;
      eventType: string;
      payloadJson: Record<string, unknown>;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedOutboxEvent> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.outboxEvent.create({
      data: {
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        eventType: input.eventType,
        payloadJson: input.payloadJson as Prisma.InputJsonValue,
        status: 'PENDING',
      },
    });
    return {
      id: row.id,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      eventType: row.eventType,
      payloadJson: row.payloadJson as Record<string, unknown>,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError ?? undefined,
      publishedAt: row.publishedAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listPending(limit = 100): Promise<PersistedOutboxEvent[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.outboxEvent.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map((row) => ({
      id: row.id,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      eventType: row.eventType,
      payloadJson: row.payloadJson as Record<string, unknown>,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError ?? undefined,
      publishedAt: row.publishedAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async markPublished(id: string, publishedAt: Date, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.outboxEvent.update({
      where: { id },
      data: {
        status: 'PUBLISHED',
        attempts: { increment: 1 },
        publishedAt,
      },
    });
  }

  async markFailed(id: string, errorMessage: string, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.outboxEvent.update({
      where: { id },
      data: {
        status: 'FAILED',
        attempts: { increment: 1 },
        lastError: errorMessage.slice(0, 1000),
      },
    });
  }

  async listAll(): Promise<PersistedOutboxEvent[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.outboxEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((row) => ({
      id: row.id,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      eventType: row.eventType,
      payloadJson: row.payloadJson as Record<string, unknown>,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError ?? undefined,
      publishedAt: row.publishedAt?.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

@Injectable()
export class PrismaRiskLimitRepository implements IRiskLimitRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findAll(): Promise<PersistedRiskLimit[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.riskLimitConfig.findMany({ orderBy: { key: 'asc' } });
    return rows.map((r) => ({
      key: r.key,
      valueMinorOrInt: r.valueMinorOrInt,
      unit: r.unit as 'PAISE' | 'HOURS' | 'DAYS',
      description: r.description,
      environment: r.environment as RiskLimitEnvironment,
      approvedForProduction: r.approvedForProduction,
      updatedByAdminId: r.updatedByAdminId,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async findByKey(key: string, tx?: PersistenceTx): Promise<PersistedRiskLimit | null> {
    const db = this.prisma.resolveClient(tx);
    const r = await db.riskLimitConfig.findUnique({ where: { key } });
    if (!r) return null;
    return {
      key: r.key,
      valueMinorOrInt: r.valueMinorOrInt,
      unit: r.unit as 'PAISE' | 'HOURS' | 'DAYS',
      description: r.description,
      environment: r.environment as RiskLimitEnvironment,
      approvedForProduction: r.approvedForProduction,
      updatedByAdminId: r.updatedByAdminId,
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async updateValue(
    key: string,
    nextValue: bigint,
    updatedByAdminId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiskLimit> {
    const db = this.prisma.resolveClient(tx);
    const r = await db.riskLimitConfig.update({
      where: { key },
      data: {
        valueMinorOrInt: nextValue,
        updatedByAdminId,
      },
    });
    return {
      key: r.key,
      valueMinorOrInt: r.valueMinorOrInt,
      unit: r.unit as 'PAISE' | 'HOURS' | 'DAYS',
      description: r.description,
      environment: r.environment as RiskLimitEnvironment,
      approvedForProduction: r.approvedForProduction,
      updatedByAdminId: r.updatedByAdminId,
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}
