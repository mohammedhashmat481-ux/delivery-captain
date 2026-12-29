import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AccountStatus,
  CustomerNotificationCategory,
  RoleCode,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { PersistenceTx } from '../interfaces';
import { PersistedCustomerNotification } from '../phase8.interfaces';
import {
  IPhase9AdminPlatformRepository,
  PersistedSupportCase,
  PersistedSupportCaseNote,
} from '../phase9.interfaces';

function mapNote(n: {
  id: string;
  supportCaseId: string;
  authorAdminId: string;
  authorRole: string;
  note: string;
  createdAt: Date;
}): PersistedSupportCaseNote {
  return { ...n, createdAt: n.createdAt.toISOString() };
}

function mapCase(c: {
  id: string;
  caseCode: string;
  category: string;
  priority: string;
  status: string;
  subject: string;
  description: string;
  customerUserId: string | null;
  sellerId: string | null;
  riderProfileId: string | null;
  orderGroupId: string | null;
  sellerOrderId: string | null;
  carrierShipmentId: string | null;
  assignedAdminId: string | null;
  createdByAdminId: string;
  resolutionSummary: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  notes?: Array<{
    id: string;
    supportCaseId: string;
    authorAdminId: string;
    authorRole: string;
    note: string;
    createdAt: Date;
  }>;
}): PersistedSupportCase {
  return {
    id: c.id,
    caseCode: c.caseCode,
    category: c.category as SupportCaseCategory,
    priority: c.priority as SupportCasePriority,
    status: c.status as SupportCaseStatus,
    subject: c.subject,
    description: c.description,
    customerUserId: c.customerUserId,
    sellerId: c.sellerId,
    riderProfileId: c.riderProfileId,
    orderGroupId: c.orderGroupId,
    sellerOrderId: c.sellerOrderId,
    carrierShipmentId: c.carrierShipmentId,
    assignedAdminId: c.assignedAdminId,
    createdByAdminId: c.createdByAdminId,
    resolutionSummary: c.resolutionSummary,
    resolvedAt: c.resolvedAt ? c.resolvedAt.toISOString() : null,
    notes: (c.notes ?? []).map(mapNote),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrismaPhase9AdminPlatformRepository implements IPhase9AdminPlatformRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async updateUserAccountStatus(
    userId: string,
    status: AccountStatus,
    tx?: PersistenceTx,
  ): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.user.update({ where: { id: userId }, data: { status } });
  }

  async replaceUserPrimaryRole(
    userId: string,
    roleCode: RoleCode,
    tx?: PersistenceTx,
  ): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    const role = await db.role.upsert({
      where: { code: roleCode },
      create: { code: roleCode, name: roleCode.replace(/_/g, ' ') },
      update: {},
    });
    await db.userRole.deleteMany({ where: { userId } });
    await db.userRole.create({ data: { userId, roleId: role.id } });
  }

  async createSupportCase(
    input: {
      caseCode: string;
      category: SupportCaseCategory;
      priority: SupportCasePriority;
      subject: string;
      description: string;
      customerUserId: string | null;
      sellerId: string | null;
      riderProfileId: string | null;
      orderGroupId: string | null;
      sellerOrderId: string | null;
      carrierShipmentId: string | null;
      createdByAdminId: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedSupportCase> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.supportCase.create({
      data: input,
      include: { notes: { orderBy: { createdAt: 'asc' } } },
    });
    return mapCase(row);
  }

  async findSupportCaseById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSupportCase | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.supportCase.findUnique({
      where: { id },
      include: { notes: { orderBy: { createdAt: 'asc' } } },
    });
    return row ? mapCase(row) : null;
  }

  async listSupportCasesPaginated(
    filter: {
      status?: SupportCaseStatus;
      category?: SupportCaseCategory;
      priority?: SupportCasePriority;
      customerUserId?: string;
      orderGroupId?: string;
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'priority' | 'status'>,
  ): Promise<PaginatedResult<PersistedSupportCase>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.SupportCaseWhereInput = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.category ? { category: filter.category } : {}),
      ...(filter.priority ? { priority: filter.priority } : {}),
      ...(filter.customerUserId ? { customerUserId: filter.customerUserId } : {}),
      ...(filter.orderGroupId ? { orderGroupId: filter.orderGroupId } : {}),
      ...(filter.search
        ? {
            OR: [
              { caseCode: { contains: filter.search, mode: 'insensitive' } },
              { subject: { contains: filter.search, mode: 'insensitive' } },
              { description: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      db.supportCase.count({ where }),
      db.supportCase.findMany({
        where,
        include: { notes: { orderBy: { createdAt: 'asc' } } },
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
    ]);

    return buildPaginatedResult(rows.map(mapCase), total, pagination);
  }

  async updateSupportCase(
    id: string,
    patch: Partial<{
      status: SupportCaseStatus;
      priority: SupportCasePriority;
      assignedAdminId: string | null;
      resolutionSummary: string | null;
      resolvedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedSupportCase> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.supportCase.update({
      where: { id },
      data: patch,
      include: { notes: { orderBy: { createdAt: 'asc' } } },
    });
    return mapCase(row);
  }

  async addSupportCaseNote(
    input: {
      supportCaseId: string;
      authorAdminId: string;
      authorRole: string;
      note: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedSupportCaseNote> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.supportCaseNote.create({ data: input });
    return mapNote(row);
  }

  async listAllCustomerNotificationsPaginated(
    filter: {
      category?: CustomerNotificationCategory;
      customerUserId?: string;
      unreadOnly?: boolean;
    },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedCustomerNotification>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.CustomerNotificationWhereInput = {
      ...(filter.category ? { category: filter.category } : {}),
      ...(filter.customerUserId ? { customerUserId: filter.customerUserId } : {}),
      ...(filter.unreadOnly ? { isRead: false } : {}),
    };
    const [total, rows] = await Promise.all([
      db.customerNotification.count({ where }),
      db.customerNotification.findMany({
        where,
        orderBy: { createdAt: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
    ]);

    return buildPaginatedResult(
      rows.map((r) => ({
        id: r.id,
        customerUserId: r.customerUserId,
        category: r.category as CustomerNotificationCategory,
        title: r.title,
        body: r.body,
        orderGroupId: r.orderGroupId,
        sellerOrderId: r.sellerOrderId,
        shipmentId: r.shipmentId,
        actionRoute: r.actionRoute,
        metadataJson:
          r.metadataJson && typeof r.metadataJson === 'object' && !Array.isArray(r.metadataJson)
            ? (r.metadataJson as Record<string, unknown>)
            : {},
        isRead: r.isRead,
        readAt: r.readAt ? r.readAt.toISOString() : null,
        pushDispatched: r.pushDispatched,
        isMockPush: r.isMockPush,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      pagination,
    );
  }
}
