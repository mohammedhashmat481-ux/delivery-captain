import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CustomerDevicePlatform, CustomerNotificationCategory } from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import {
  IPhase8CustomerRepository,
  PersistedCustomerNotification,
  PHASE8_CUSTOMER_REPOSITORY,
} from '../../persistence/repositories/phase8.interfaces';
import { MockNotificationAdapter } from '../adapters/adapters.module';
import { AuditService } from '../audit/audit.module';

export interface SendCustomerNotificationInput {
  customerUserId: string;
  category: CustomerNotificationCategory;
  title: string;
  body: string;
  orderGroupId?: string | null;
  sellerOrderId?: string | null;
  shipmentId?: string | null;
  actionRoute?: string | null;
  metadataJson?: Record<string, unknown>;
}

@Injectable()
export class CustomerNotificationsService {
  constructor(
    @Inject(PHASE8_CUSTOMER_REPOSITORY) private readonly repo: IPhase8CustomerRepository,
    @Inject(MockNotificationAdapter) private readonly pushAdapter: MockNotificationAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async emitNotification(
    input: SendCustomerNotificationInput,
  ): Promise<PersistedCustomerNotification> {
    const profile = await this.repo.findProfileByUserId(input.customerUserId);
    const pushEnabled = profile?.pushNotificationsEnabled ?? true;
    const devices = pushEnabled ? await this.repo.listActiveDeviceTokens(input.customerUserId) : [];

    let pushDispatched = false;
    if (devices.length > 0) {
      let allOrSomeSent = false;
      for (const device of devices) {
        try {
          await this.pushAdapter.sendPush({
            targetDeviceToken: device.pushToken,
            channel: `customer_${input.category.toLowerCase()}`,
            title: input.title,
            body: input.body,
            eventId: `cust-${input.orderGroupId ?? input.customerUserId}-${Date.now()}`,
          });
          allOrSomeSent = true;
        } catch (err) {
          console.warn(
            'Customer push dispatch failed; preserving in-app notification',
            err instanceof Error ? err.message : String(err),
          );
        }
      }
      pushDispatched = allOrSomeSent;
    }

    return this.repo.createNotification({
      customerUserId: input.customerUserId,
      category: input.category,
      title: input.title,
      body: input.body,
      orderGroupId: input.orderGroupId ?? null,
      sellerOrderId: input.sellerOrderId ?? null,
      shipmentId: input.shipmentId ?? null,
      actionRoute: input.actionRoute ?? (input.orderGroupId ? `/orders/${input.orderGroupId}` : null),
      metadataJson: input.metadataJson ?? {},
      pushDispatched,
      isMockPush: true,
    });
  }

  async listMyNotifications(
    principal: AuthenticatedPrincipal,
    query: Record<string, unknown> = {},
  ) {
    const pagination = parsePaginationQuery(query, ['createdAt'] as const, 'createdAt');
    const unreadOnly = query.unreadOnly === 'true';
    const category =
      typeof query.category === 'string' &&
      Object.values(CustomerNotificationCategory).includes(
        query.category as CustomerNotificationCategory,
      )
        ? (query.category as CustomerNotificationCategory)
        : undefined;

    const [pageResult, unreadCount] = await Promise.all([
      this.repo.listNotificationsPaginated(principal.sub, { unreadOnly, category }, pagination),
      this.repo.countUnreadNotifications(principal.sub),
    ]);

    return {
      notifications: pageResult.items,
      unreadCount,
      pagination: pageResult.pagination,
      pushDeliveryMode: 'MOCK_LOCAL_ADAPTER_ONLY',
    };
  }

  async markRead(principal: AuthenticatedPrincipal, notificationId: string) {
    const existing = await this.repo.findNotificationById(notificationId);
    if (!existing) {
      throw new NotFoundException({
        code: 'NOTIFICATION_NOT_FOUND',
        message: 'Notification not found.',
      });
    }
    if (existing.customerUserId !== principal.sub) {
      throw new ForbiddenException({
        code: 'NOTIFICATION_OWNERSHIP_DENIED',
        message: 'You are not authorized to access this notification.',
      });
    }
    const updated = existing.isRead
      ? existing
      : await this.repo.markNotificationRead(notificationId, new Date());
    const unreadCount = await this.repo.countUnreadNotifications(principal.sub);
    return { notification: updated, unreadCount };
  }

  async markAllRead(principal: AuthenticatedPrincipal) {
    const updatedCount = await this.repo.markAllNotificationsRead(principal.sub, new Date());
    return { markedReadCount: updatedCount, unreadCount: 0 };
  }

  async registerPushToken(
    principal: AuthenticatedPrincipal,
    body: {
      deviceId: string;
      platform: CustomerDevicePlatform;
      pushToken: string;
      appVersion?: string;
    },
  ) {
    const device = await this.repo.upsertDeviceToken({
      customerUserId: principal.sub,
      deviceId: body.deviceId,
      platform: body.platform,
      pushToken: body.pushToken,
      appVersion: body.appVersion ?? null,
    });
    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles.join(','),
      action: 'CUSTOMER_PUSH_TOKEN_REGISTERED',
      resourceType: 'CustomerDeviceToken',
      resourceId: device.id,
      afterJson: { platform: device.platform, deviceId: device.deviceId },
    });
    return {
      device: {
        id: device.id,
        deviceId: device.deviceId,
        platform: device.platform,
        appVersion: device.appVersion,
        isActive: device.isActive,
        lastSeenAt: device.lastSeenAt,
      },
      pushProviderMode: 'MOCK_LOCAL_ADAPTER_ONLY',
      notice:
        'Push token stored safely. Live FCM/APNs delivery is not configured in local development mode.',
    };
  }

  async unregisterPushToken(principal: AuthenticatedPrincipal, deviceId: string) {
    const deactivated = await this.repo.deactivateDeviceToken(principal.sub, deviceId);
    return { deviceId, deactivated };
  }
}
