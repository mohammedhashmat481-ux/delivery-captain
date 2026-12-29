import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { CustomerDevicePlatform, CustomerNotificationCategory } from '@dc/shared-types';
import { PrismaService } from './prisma/prisma.service';
import { PrismaPhase8CustomerRepository } from './repositories/prisma/prisma-phase8-customer.repository';

describe('Phase 8 Prisma Repository Unit Tests (Mock-Prisma Verification)', () => {
  it('upserts customer profile, manages saved addresses & persistent cart items cleanly via Prisma client', async () => {
    const now = new Date('2026-12-28T18:00:00.000Z');
    const mockDb = {
      customerProfile: {
        upsert: vi.fn().mockResolvedValue({
          id: 'prof-1',
          userId: 'usr-customer-1',
          defaultCity: 'Ballari',
          defaultPincode: '583101',
          pushNotificationsEnabled: true,
          smsNotificationsEnabled: true,
          emailNotificationsEnabled: true,
          createdAt: now,
          updatedAt: now,
        }),
      },
      customerAddress: {
        create: vi.fn().mockResolvedValue({
          id: 'addr-1',
          customerUserId: 'usr-customer-1',
          label: 'Home',
          recipientName: 'Aarav',
          phoneE164: '+919876543210',
          addressLine1: '10 MG Road',
          addressLine2: null,
          landmark: 'Clock Tower',
          city: 'Ballari',
          stateCode: 'KA',
          pincode: '583101',
          countryCode: 'IN',
          deliveryInstructions: 'Call at gate',
          isDefault: true,
          createdAt: now,
          updatedAt: now,
        }),
      },
      customerCartItem: {
        upsert: vi.fn().mockResolvedValue({
          id: 'ci-1',
          customerUserId: 'usr-customer-1',
          sellerId: 'seller-a',
          branchId: 'branch-a',
          productId: 'prod-1',
          variantId: 'var-1',
          quantity: new Prisma.Decimal('2.000'),
          createdAt: now,
          updatedAt: now,
        }),
      },
    };
    const prismaMock = { resolveClient: () => mockDb } as unknown as PrismaService;
    const repo = new PrismaPhase8CustomerRepository(prismaMock);

    const profile = await repo.upsertProfile('usr-customer-1', {
      defaultCity: 'Ballari',
      defaultPincode: '583101',
    });
    expect(profile.defaultPincode).toBe('583101');
    expect(mockDb.customerProfile.upsert).toHaveBeenCalledOnce();

    const addr = await repo.createAddress({
      customerUserId: 'usr-customer-1',
      label: 'Home',
      recipientName: 'Aarav',
      phoneE164: '+919876543210',
      addressLine1: '10 MG Road',
      addressLine2: null,
      landmark: 'Clock Tower',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      countryCode: 'IN',
      deliveryInstructions: 'Call at gate',
      isDefault: true,
    });
    expect(addr.id).toBe('addr-1');

    const cartItem = await repo.upsertCartItem({
      customerUserId: 'usr-customer-1',
      sellerId: 'seller-a',
      branchId: 'branch-a',
      productId: 'prod-1',
      variantId: 'var-1',
      quantity: '2',
    });
    expect(cartItem.quantity).toBe('2');
  });

  it('persists customer notifications, pagination counts & Android/Web push device tokens', async () => {
    const now = new Date('2026-12-28T18:00:00.000Z');
    const mockDb = {
      customerNotification: {
        create: vi.fn().mockResolvedValue({
          id: 'notif-1',
          customerUserId: 'usr-customer-1',
          category: CustomerNotificationCategory.ORDER_CONFIRMATION,
          title: 'Order Confirmed',
          body: 'Your order is confirmed.',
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
        }),
        count: vi.fn().mockResolvedValue(1),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'notif-1',
            customerUserId: 'usr-customer-1',
            category: CustomerNotificationCategory.ORDER_CONFIRMATION,
            title: 'Order Confirmed',
            body: 'Your order is confirmed.',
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
      customerDeviceToken: {
        upsert: vi.fn().mockResolvedValue({
          id: 'dev-1',
          customerUserId: 'usr-customer-1',
          deviceId: 'android-1',
          platform: CustomerDevicePlatform.ANDROID,
          pushToken: 'mock-android-token-1234',
          appVersion: '0.1.0',
          isActive: true,
          lastSeenAt: now,
          createdAt: now,
          updatedAt: now,
        }),
      },
    };
    const prismaMock = { resolveClient: () => mockDb } as unknown as PrismaService;
    const repo = new PrismaPhase8CustomerRepository(prismaMock);

    const created = await repo.createNotification({
      customerUserId: 'usr-customer-1',
      category: CustomerNotificationCategory.ORDER_CONFIRMATION,
      title: 'Order Confirmed',
      body: 'Your order is confirmed.',
      orderGroupId: 'og-1',
      sellerOrderId: null,
      shipmentId: null,
      actionRoute: '/orders/og-1',
      metadataJson: {},
      pushDispatched: true,
      isMockPush: true,
    });
    expect(created.isMockPush).toBe(true);

    const list = await repo.listNotificationsPaginated(
      'usr-customer-1',
      { unreadOnly: true },
      { page: 1, limit: 20, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
    );
    expect(list.items).toHaveLength(1);
    expect(list.pagination.total).toBe(1);

    const token = await repo.upsertDeviceToken({
      customerUserId: 'usr-customer-1',
      deviceId: 'android-1',
      platform: CustomerDevicePlatform.ANDROID,
      pushToken: 'mock-android-token-1234',
      appVersion: '0.1.0',
    });
    expect(token.platform).toBe(CustomerDevicePlatform.ANDROID);
  });
});
