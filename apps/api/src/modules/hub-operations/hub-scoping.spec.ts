import { describe, expect, it, vi } from 'vitest';
import { BusinessCategory, HubStatus, PermissionCode, RoleCode } from '@dc/shared-types';
import type { IPhase10HubRepository, PersistedHub } from '../../persistence/repositories/phase10.interfaces';
import type { ICheckoutOrderRepository } from '../../persistence/repositories/phase4.interfaces';
import type { TransactionManager } from '../../persistence/prisma/prisma.service';
import type { AuditService } from '../audit/audit.module';
import { HubOperationsService } from './hub-operations.service';

const makeHub = (id: string, code: string): PersistedHub => ({
  id,
  hubCode: code,
  name: `Hub ${code}`,
  addressLine1: '1 Main Rd',
  city: 'Ballari',
  stateCode: 'KA',
  pincode: '583101',
  contactName: 'Mgr',
  contactPhoneE164: '+919000000001',
  servicePincodes: ['583101'],
  eligibleCategories: [BusinessCategory.FASHION],
  allowPerishables: false,
  maxDailyConsignments: 100,
  maxDailyPackages: 100,
  operatingHoursText: '9-6',
  receivingEnabled: true,
  dispatchEnabled: true,
  status: HubStatus.ACTIVE,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

describe('OPEN-011: Hub directory assigned-hub scoping', () => {
  const hubs = [makeHub('hub-1', 'BLR-1'), makeHub('hub-2', 'BLY-2')];
  const mockRepo = {
    listHubs: vi.fn().mockResolvedValue(hubs),
    findActiveStaffAssignment: vi.fn(async (hubId: string, userId: string) =>
      hubId === 'hub-2' && userId === 'staff-1'
        ? { id: 'a1', hubId, userId, hubRole: RoleCode.HUB_RECEIVING_STAFF, isActive: true, createdAt: '' }
        : null,
    ),
  } as unknown as IPhase10HubRepository;

  const service = new HubOperationsService(
    mockRepo,
    {} as ICheckoutOrderRepository,
    {} as TransactionManager,
    {} as AuditService,
  );

  it('returns only assigned hubs to non-admin hub staff', async () => {
    const res = await service.listHubs({
      sub: 'staff-1',
      roles: [RoleCode.HUB_RECEIVING_STAFF],
      permissions: [PermissionCode.HUB_OPERATIONS_READ],
      sessionId: 's1',
      mfaVerified: false,
    });
    expect(res.hubs.map((h) => h.id)).toEqual(['hub-2']);
  });

  it('returns full hub directory to global hub admins / super admins', async () => {
    const res = await service.listHubs({
      sub: 'admin-1',
      roles: [RoleCode.SUPER_ADMIN],
      permissions: [PermissionCode.HUB_OPERATIONS_READ, PermissionCode.HUB_ADMIN_MANAGE],
      sessionId: 's2',
      mfaVerified: true,
    });
    expect(res.hubs.map((h) => h.id)).toEqual(['hub-1', 'hub-2']);
  });
});
