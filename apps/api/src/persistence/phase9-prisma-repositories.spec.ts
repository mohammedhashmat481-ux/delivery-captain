import { describe, expect, it, vi } from 'vitest';
import {
  AccountStatus,
  CustomerNotificationCategory,
  RoleCode,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
} from '@dc/shared-types';
import { PrismaService } from './prisma/prisma.service';
import { PrismaPhase9AdminPlatformRepository } from './repositories/prisma/prisma-phase9-admin-platform.repository';

describe('Phase 9 Prisma Repository Unit Tests (Mock-Prisma Verification)', () => {
  it('updates user account status, replaces primary role & persists support cases + notes via Prisma client', async () => {
    const now = new Date('2026-12-28T18:30:00.000Z');
    const mockDb = {
      user: { update: vi.fn().mockResolvedValue({}) },
      role: { upsert: vi.fn().mockResolvedValue({ id: 'role-1', code: RoleCode.DISPATCH_ADMIN }) },
      userRole: {
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue({}),
      },
      supportCase: {
        create: vi.fn().mockResolvedValue({
          id: 'case-1',
          caseCode: 'DC-CASE-ABC123',
          category: SupportCaseCategory.COD_DISPUTE,
          priority: SupportCasePriority.HIGH,
          status: SupportCaseStatus.OPEN,
          subject: 'Short cash handover dispute',
          description: 'Rider reported mismatch at handover desk.',
          customerUserId: null,
          sellerId: 'seller-a',
          riderProfileId: null,
          orderGroupId: 'og-1',
          sellerOrderId: null,
          carrierShipmentId: null,
          assignedAdminId: null,
          createdByAdminId: 'usr-ops-admin-1',
          resolutionSummary: null,
          resolvedAt: null,
          notes: [],
          createdAt: now,
          updatedAt: now,
        }),
      },
      supportCaseNote: {
        create: vi.fn().mockResolvedValue({
          id: 'note-1',
          supportCaseId: 'case-1',
          authorAdminId: 'usr-ops-admin-1',
          authorRole: RoleCode.OPERATIONS_ADMIN,
          note: 'Escalated to finance lead.',
          createdAt: now,
        }),
      },
    };
    const prismaMock = { resolveClient: () => mockDb } as unknown as PrismaService;
    const repo = new PrismaPhase9AdminPlatformRepository(prismaMock);

    await repo.updateUserAccountStatus('usr-customer-1', AccountStatus.SUSPENDED);
    expect(mockDb.user.update).toHaveBeenCalledWith({
      where: { id: 'usr-customer-1' },
      data: { status: AccountStatus.SUSPENDED },
    });

    await repo.replaceUserPrimaryRole('usr-ops-admin-1', RoleCode.DISPATCH_ADMIN);
    expect(mockDb.userRole.deleteMany).toHaveBeenCalledOnce();
    expect(mockDb.userRole.create).toHaveBeenCalledOnce();

    const sc = await repo.createSupportCase({
      caseCode: 'DC-CASE-ABC123',
      category: SupportCaseCategory.COD_DISPUTE,
      priority: SupportCasePriority.HIGH,
      subject: 'Short cash handover dispute',
      description: 'Rider reported mismatch at handover desk.',
      customerUserId: null,
      sellerId: 'seller-a',
      riderProfileId: null,
      orderGroupId: 'og-1',
      sellerOrderId: null,
      carrierShipmentId: null,
      createdByAdminId: 'usr-ops-admin-1',
    });
    expect(sc.caseCode).toBe('DC-CASE-ABC123');

    const note = await repo.addSupportCaseNote({
      supportCaseId: 'case-1',
      authorAdminId: 'usr-ops-admin-1',
      authorRole: RoleCode.OPERATIONS_ADMIN,
      note: 'Escalated to finance lead.',
    });
    expect(note.note).toContain('Escalated');
  });

  it('lists cross-platform customer notifications with pagination cleanly', async () => {
    const now = new Date('2026-12-28T18:30:00.000Z');
    const mockDb = {
      customerNotification: {
        count: vi.fn().mockResolvedValue(1),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'n-1',
            customerUserId: 'usr-customer-1',
            category: CustomerNotificationCategory.ORDER_CONFIRMATION,
            title: 'Order Confirmed',
            body: 'Confirmed.',
            orderGroupId: 'og-1',
            sellerOrderId: null,
            shipmentId: null,
            actionRoute: '/orders/og-1',
            metadataJson: {},
            isRead: false,
            readAt: null,
            pushDispatched: true,
            isMockPush: true,
            createdAt: now,
          },
        ]),
      },
    };
    const prismaMock = { resolveClient: () => mockDb } as unknown as PrismaService;
    const repo = new PrismaPhase9AdminPlatformRepository(prismaMock);

    const page = await repo.listAllCustomerNotificationsPaginated(
      { category: CustomerNotificationCategory.ORDER_CONFIRMATION },
      { page: 1, limit: 20, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
    );
    expect(page.items).toHaveLength(1);
    expect(page.pagination.total).toBe(1);
  });
});
