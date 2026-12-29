import { describe, expect, it, vi } from 'vitest';
import {
  BusinessCategory,
  HubCustodyState,
  HubExceptionType,
  HubInboundStatus,
  HubStatus,
  RoleCode,
} from '@dc/shared-types';
import { PrismaService } from './prisma/prisma.service';
import { PrismaPhase10HubRepository } from './repositories/prisma/prisma-phase10-hub.repository';

describe('Phase 10 Prisma Repository Unit Tests (Mock-Prisma Verification)', () => {
  it('creates hubs, assigns hub staff & persists inbound consignments with custody state via Prisma client', async () => {
    const now = new Date('2026-12-28T19:00:00.000Z');
    const mockDb = {
      hub: {
        create: vi.fn().mockResolvedValue({
          id: 'hub-1',
          hubCode: 'HUB-BLR-01',
          name: 'Ballari Central Hub',
          addressLine1: 'Industrial Estate',
          city: 'Ballari',
          stateCode: 'KA',
          pincode: '583101',
          contactName: 'Hub Lead',
          contactPhoneE164: '+919000000050',
          servicePincodes: ['583101', '583102'],
          eligibleCategories: [BusinessCategory.FASHION, BusinessCategory.ELECTRONICS],
          allowPerishables: false,
          maxDailyConsignments: 500,
          maxDailyPackages: 500,
          operatingHoursText: '08:00-21:00 IST',
          receivingEnabled: true,
          dispatchEnabled: true,
          status: HubStatus.DRAFT,
          createdAt: now,
          updatedAt: now,
        }),
      },
      hubStaffAssignment: {
        upsert: vi.fn().mockResolvedValue({
          id: 'assign-1',
          hubId: 'hub-1',
          userId: 'usr-hub-1',
          hubRole: RoleCode.HUB_RECEIVING_STAFF,
          isActive: true,
          createdAt: now,
        }),
      },
      hubInboundConsignment: {
        create: vi.fn().mockResolvedValue({
          id: 'cons-1',
          consignmentCode: 'HUB-IN-ABC123',
          hubId: 'hub-1',
          orderGroupId: 'og-1',
          sellerOrderId: 'so-1',
          sellerId: 'seller-a',
          sellerBranchId: 'br-1',
          category: BusinessCategory.FASHION,
          isPerishable: false,
          status: HubInboundStatus.CREATED,
          custodyState: HubCustodyState.SELLER_OWNED_AT_SELLER,
          pickupInstructions: 'Gate 1',
          pickupRef: null,
          receivingCompleted: false,
          arrivedAt: null,
          receivedAt: null,
          createdAt: now,
          updatedAt: now,
          items: [
            {
              id: 'item-1',
              consignmentId: 'cons-1',
              orderGroupId: 'og-1',
              sellerOrderId: 'so-1',
              sellerId: 'seller-a',
              productId: 'p-1',
              variantId: 'v-1',
              productName: 'Cotton Shirt',
              expectedQty: 2,
              receivedQty: 0,
              acceptedQty: 0,
              damagedQty: 0,
              missingQty: 0,
              rejectedQty: 0,
              allocatedQty: 0,
              custodyState: HubCustodyState.SELLER_OWNED_AT_SELLER,
              issueNote: null,
            },
          ],
        }),
      },
    };
    const prismaMock = { resolveClient: () => mockDb } as unknown as PrismaService;
    const repo = new PrismaPhase10HubRepository(prismaMock);

    const hub = await repo.createHub({
      hubCode: 'HUB-BLR-01',
      name: 'Ballari Central Hub',
      addressLine1: 'Industrial Estate',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      contactName: 'Hub Lead',
      contactPhoneE164: '+919000000050',
      servicePincodes: ['583101', '583102'],
      eligibleCategories: [BusinessCategory.FASHION, BusinessCategory.ELECTRONICS],
      allowPerishables: false,
      maxDailyConsignments: 500,
      maxDailyPackages: 500,
      operatingHoursText: '08:00-21:00 IST',
      receivingEnabled: true,
      dispatchEnabled: true,
    });
    expect(hub.status).toBe(HubStatus.DRAFT);

    const assign = await repo.assignStaff('hub-1', 'usr-hub-1', RoleCode.HUB_RECEIVING_STAFF);
    expect(assign.hubRole).toBe(RoleCode.HUB_RECEIVING_STAFF);

    const c = await repo.createConsignment({
      consignmentCode: 'HUB-IN-ABC123',
      hubId: 'hub-1',
      orderGroupId: 'og-1',
      sellerOrderId: 'so-1',
      sellerId: 'seller-a',
      sellerBranchId: 'br-1',
      category: BusinessCategory.FASHION,
      isPerishable: false,
      pickupInstructions: 'Gate 1',
      items: [{ productId: 'p-1', variantId: 'v-1', productName: 'Cotton Shirt', expectedQty: 2 }],
    });
    expect(c.custodyState).toBe(HubCustodyState.SELLER_OWNED_AT_SELLER);
    expect(c.items).toHaveLength(1);
  });

  it('persists hub exceptions & custody audit logs cleanly via Prisma client', async () => {
    const now = new Date('2026-12-28T19:00:00.000Z');
    const mockDb = {
      hubException: {
        create: vi.fn().mockResolvedValue({
          id: 'ex-1',
          exceptionCode: 'HUB-EX-001',
          hubId: 'hub-1',
          exceptionType: HubExceptionType.ITEM_DAMAGED,
          status: 'OPEN',
          consignmentId: 'cons-1',
          packageId: null,
          reason: 'Crushed outer carton',
          evidenceRef: 'ev-1',
          resolutionNote: null,
          reportedById: 'usr-hub-1',
          resolvedById: null,
          createdAt: now,
          resolvedAt: null,
        }),
      },
      hubCustodyAuditLog: {
        create: vi.fn().mockResolvedValue({
          id: 'log-1',
          hubId: 'hub-1',
          actorUserId: 'usr-hub-1',
          actorRole: RoleCode.HUB_RECEIVING_STAFF,
          action: 'INBOUND_RECEIVING_COMPLETED',
          entityType: 'HubInboundConsignment',
          entityId: 'cons-1',
          previousState: 'ARRIVED_AT_HUB',
          newState: 'PARTIALLY_RECEIVED',
          reason: '1 damaged item',
          evidenceRef: 'ev-1',
          createdAt: now,
        }),
      },
    };
    const prismaMock = { resolveClient: () => mockDb } as unknown as PrismaService;
    const repo = new PrismaPhase10HubRepository(prismaMock);

    const ex = await repo.createException({
      exceptionCode: 'HUB-EX-001',
      hubId: 'hub-1',
      exceptionType: HubExceptionType.ITEM_DAMAGED,
      consignmentId: 'cons-1',
      packageId: null,
      reason: 'Crushed outer carton',
      evidenceRef: 'ev-1',
      reportedById: 'usr-hub-1',
    });
    expect(ex.exceptionType).toBe(HubExceptionType.ITEM_DAMAGED);

    const log = await repo.createCustodyAuditLog({
      hubId: 'hub-1',
      actorUserId: 'usr-hub-1',
      actorRole: RoleCode.HUB_RECEIVING_STAFF,
      action: 'INBOUND_RECEIVING_COMPLETED',
      entityType: 'HubInboundConsignment',
      entityId: 'cons-1',
      previousState: 'ARRIVED_AT_HUB',
      newState: 'PARTIALLY_RECEIVED',
      reason: '1 damaged item',
      evidenceRef: 'ev-1',
    });
    expect(log.newState).toBe('PARTIALLY_RECEIVED');
  });
});
