import crypto from 'crypto';
import {
  AccountStatus,
  CustomerNotificationCategory,
  RoleCode,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../common/pagination';
import { PersistedUser } from '../repositories/interfaces';
import { PersistedCustomerNotification } from '../repositories/phase8.interfaces';
import {
  IPhase9AdminPlatformRepository,
  PersistedSupportCase,
  PersistedSupportCaseNote,
} from '../repositories/phase9.interfaces';
import { InMemoryUserRepository } from './in-memory-repositories';
import { InMemoryPhase8CustomerRepository } from './phase8-in-memory-repositories';

/**
 * TEST-ONLY In-Memory Phase 9 Admin Platform Repository.
 * NEVER bound in production AppModule or PrismaModule.
 */
export class InMemoryPhase9AdminPlatformRepository implements IPhase9AdminPlatformRepository {
  private readonly cases = new Map<string, PersistedSupportCase>();

  constructor(
    private readonly userRepo?: InMemoryUserRepository,
    private readonly phase8Repo?: InMemoryPhase8CustomerRepository,
  ) {}

  async updateUserAccountStatus(userId: string, status: AccountStatus): Promise<void> {
    if (!this.userRepo) return;
    const rawUsers = (this.userRepo as unknown as { users?: Map<string, PersistedUser> }).users;
    const u = rawUsers?.get(userId);
    if (u) u.status = status;
  }

  async replaceUserPrimaryRole(userId: string, roleCode: RoleCode): Promise<void> {
    if (!this.userRepo) return;
    const rawUsers = (this.userRepo as unknown as { users?: Map<string, PersistedUser> }).users;
    const u = rawUsers?.get(userId);
    if (u) u.roles = [roleCode];
  }

  async createSupportCase(input: {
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
  }): Promise<PersistedSupportCase> {
    const now = new Date().toISOString();
    const record: PersistedSupportCase = {
      id: crypto.randomUUID(),
      ...input,
      status: SupportCaseStatus.OPEN,
      assignedAdminId: null,
      resolutionSummary: null,
      resolvedAt: null,
      notes: [],
      createdAt: now,
      updatedAt: now,
    };
    this.cases.set(record.id, record);
    return { ...record, notes: [] };
  }

  async findSupportCaseById(id: string): Promise<PersistedSupportCase | null> {
    const c = this.cases.get(id);
    return c ? { ...c, notes: c.notes.map((n) => ({ ...n })) } : null;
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
    const q = filter.search?.trim().toLowerCase();
    const rows = Array.from(this.cases.values())
      .filter((c) => (!filter.status ? true : c.status === filter.status))
      .filter((c) => (!filter.category ? true : c.category === filter.category))
      .filter((c) => (!filter.priority ? true : c.priority === filter.priority))
      .filter((c) => (!filter.customerUserId ? true : c.customerUserId === filter.customerUserId))
      .filter((c) => (!filter.orderGroupId ? true : c.orderGroupId === filter.orderGroupId))
      .filter((c) =>
        !q
          ? true
          : c.caseCode.toLowerCase().includes(q) ||
            c.subject.toLowerCase().includes(q) ||
            c.description.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        const av = a[pagination.sortBy];
        const bv = b[pagination.sortBy];
        const cmp = String(av).localeCompare(String(bv));
        return pagination.sortOrder === 'asc' ? cmp : -cmp;
      });
    const sliced = rows
      .slice(pagination.skip, pagination.skip + pagination.limit)
      .map((c) => ({ ...c, notes: c.notes.map((n) => ({ ...n })) }));
    return buildPaginatedResult(sliced, rows.length, pagination);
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
  ): Promise<PersistedSupportCase> {
    const existing = this.cases.get(id);
    if (!existing) throw new Error(`Support case ${id} not found`);
    const next: PersistedSupportCase = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
      ...(patch.assignedAdminId !== undefined ? { assignedAdminId: patch.assignedAdminId } : {}),
      ...(patch.resolutionSummary !== undefined
        ? { resolutionSummary: patch.resolutionSummary }
        : {}),
      ...(patch.resolvedAt !== undefined
        ? { resolvedAt: patch.resolvedAt ? patch.resolvedAt.toISOString() : null }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.cases.set(id, next);
    return { ...next, notes: next.notes.map((n) => ({ ...n })) };
  }

  async addSupportCaseNote(input: {
    supportCaseId: string;
    authorAdminId: string;
    authorRole: string;
    note: string;
  }): Promise<PersistedSupportCaseNote> {
    const existing = this.cases.get(input.supportCaseId);
    if (!existing) throw new Error(`Support case ${input.supportCaseId} not found`);
    const note: PersistedSupportCaseNote = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    existing.notes.push(note);
    existing.updatedAt = note.createdAt;
    return { ...note };
  }

  async listAllCustomerNotificationsPaginated(
    filter: {
      category?: CustomerNotificationCategory;
      customerUserId?: string;
      unreadOnly?: boolean;
    },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedCustomerNotification>> {
    const rawMap = (
      this.phase8Repo as unknown as {
        notifications?: Map<string, PersistedCustomerNotification>;
      }
    )?.notifications;
    const all = rawMap ? Array.from(rawMap.values()) : [];
    const filtered = all
      .filter((n) => (!filter.category ? true : n.category === filter.category))
      .filter((n) => (!filter.customerUserId ? true : n.customerUserId === filter.customerUserId))
      .filter((n) => (!filter.unreadOnly ? true : !n.isRead))
      .sort((a, b) =>
        pagination.sortOrder === 'asc'
          ? a.createdAt.localeCompare(b.createdAt)
          : b.createdAt.localeCompare(a.createdAt),
      );
    const sliced = filtered
      .slice(pagination.skip, pagination.skip + pagination.limit)
      .map((n) => ({ ...n }));
    return buildPaginatedResult(sliced, filtered.length, pagination);
  }
}
