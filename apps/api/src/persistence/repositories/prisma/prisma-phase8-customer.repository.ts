import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CustomerDevicePlatform, CustomerNotificationCategory } from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { PersistenceTx } from '../interfaces';
import {
  IPhase8CustomerRepository,
  PersistedCustomerAddress,
  PersistedCustomerCartItem,
  PersistedCustomerDeviceToken,
  PersistedCustomerNotification,
  PersistedCustomerProfile,
} from '../phase8.interfaces';

function mapProfile(r: {
  id: string;
  userId: string;
  defaultCity: string | null;
  defaultPincode: string | null;
  pushNotificationsEnabled: boolean;
  smsNotificationsEnabled: boolean;
  emailNotificationsEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}): PersistedCustomerProfile {
  return {
    id: r.id,
    userId: r.userId,
    defaultCity: r.defaultCity,
    defaultPincode: r.defaultPincode,
    pushNotificationsEnabled: r.pushNotificationsEnabled,
    smsNotificationsEnabled: r.smsNotificationsEnabled,
    emailNotificationsEnabled: r.emailNotificationsEnabled,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapAddress(r: {
  id: string;
  customerUserId: string;
  label: string;
  recipientName: string;
  phoneE164: string;
  addressLine1: string;
  addressLine2: string | null;
  landmark: string | null;
  city: string;
  stateCode: string;
  pincode: string;
  countryCode: string;
  deliveryInstructions: string | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}): PersistedCustomerAddress {
  return {
    ...r,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapCartItem(r: {
  id: string;
  customerUserId: string;
  sellerId: string;
  branchId: string;
  productId: string;
  variantId: string;
  quantity: Prisma.Decimal;
  createdAt: Date;
  updatedAt: Date;
}): PersistedCustomerCartItem {
  return {
    id: r.id,
    customerUserId: r.customerUserId,
    sellerId: r.sellerId,
    branchId: r.branchId,
    productId: r.productId,
    variantId: r.variantId,
    quantity: r.quantity.toString(),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

function mapNotification(r: {
  id: string;
  customerUserId: string;
  category: string;
  title: string;
  body: string;
  orderGroupId: string | null;
  sellerOrderId: string | null;
  shipmentId: string | null;
  actionRoute: string | null;
  metadataJson: Prisma.JsonValue;
  isRead: boolean;
  readAt: Date | null;
  pushDispatched: boolean;
  isMockPush: boolean;
  createdAt: Date;
}): PersistedCustomerNotification {
  return {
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
  };
}

function mapDeviceToken(r: {
  id: string;
  customerUserId: string;
  deviceId: string;
  platform: string;
  pushToken: string;
  appVersion: string | null;
  isActive: boolean;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}): PersistedCustomerDeviceToken {
  return {
    id: r.id,
    customerUserId: r.customerUserId,
    deviceId: r.deviceId,
    platform: r.platform as CustomerDevicePlatform,
    pushToken: r.pushToken,
    appVersion: r.appVersion,
    isActive: r.isActive,
    lastSeenAt: r.lastSeenAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrismaPhase8CustomerRepository implements IPhase8CustomerRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findProfileByUserId(
    userId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerProfile | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerProfile.findUnique({ where: { userId } });
    return row ? mapProfile(row) : null;
  }

  async upsertProfile(
    userId: string,
    patch: Partial<{
      defaultCity: string | null;
      defaultPincode: string | null;
      pushNotificationsEnabled: boolean;
      smsNotificationsEnabled: boolean;
      emailNotificationsEnabled: boolean;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerProfile> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerProfile.upsert({
      where: { userId },
      create: {
        userId,
        defaultCity: patch.defaultCity ?? null,
        defaultPincode: patch.defaultPincode ?? null,
        pushNotificationsEnabled: patch.pushNotificationsEnabled ?? true,
        smsNotificationsEnabled: patch.smsNotificationsEnabled ?? true,
        emailNotificationsEnabled: patch.emailNotificationsEnabled ?? true,
      },
      update: {
        ...(patch.defaultCity !== undefined ? { defaultCity: patch.defaultCity } : {}),
        ...(patch.defaultPincode !== undefined ? { defaultPincode: patch.defaultPincode } : {}),
        ...(patch.pushNotificationsEnabled !== undefined
          ? { pushNotificationsEnabled: patch.pushNotificationsEnabled }
          : {}),
        ...(patch.smsNotificationsEnabled !== undefined
          ? { smsNotificationsEnabled: patch.smsNotificationsEnabled }
          : {}),
        ...(patch.emailNotificationsEnabled !== undefined
          ? { emailNotificationsEnabled: patch.emailNotificationsEnabled }
          : {}),
      },
    });
    return mapProfile(row);
  }

  async updateUserFullName(userId: string, fullName: string, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.user.update({ where: { id: userId }, data: { fullName } });
  }

  async listAddresses(
    customerUserId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerAddress[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.customerAddress.findMany({
      where: { customerUserId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    return rows.map(mapAddress);
  }

  async findAddressById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerAddress | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerAddress.findUnique({ where: { id } });
    return row ? mapAddress(row) : null;
  }

  async createAddress(
    input: Omit<PersistedCustomerAddress, 'id' | 'createdAt' | 'updatedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerAddress> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerAddress.create({ data: input });
    return mapAddress(row);
  }

  async updateAddress(
    id: string,
    patch: Partial<Omit<PersistedCustomerAddress, 'id' | 'customerUserId' | 'createdAt' | 'updatedAt'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerAddress> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerAddress.update({ where: { id }, data: patch });
    return mapAddress(row);
  }

  async clearDefaultAddresses(customerUserId: string, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.customerAddress.updateMany({
      where: { customerUserId, isDefault: true },
      data: { isDefault: false },
    });
  }

  async deleteAddress(id: string, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.customerAddress.delete({ where: { id } });
  }

  async listCartItems(
    customerUserId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerCartItem[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.customerCartItem.findMany({
      where: { customerUserId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapCartItem);
  }

  async findCartItemById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerCartItem | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerCartItem.findUnique({ where: { id } });
    return row ? mapCartItem(row) : null;
  }

  async upsertCartItem(
    input: {
      customerUserId: string;
      sellerId: string;
      branchId: string;
      productId: string;
      variantId: string;
      quantity: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerCartItem> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerCartItem.upsert({
      where: {
        customerUserId_branchId_variantId: {
          customerUserId: input.customerUserId,
          branchId: input.branchId,
          variantId: input.variantId,
        },
      },
      create: {
        customerUserId: input.customerUserId,
        sellerId: input.sellerId,
        branchId: input.branchId,
        productId: input.productId,
        variantId: input.variantId,
        quantity: new Prisma.Decimal(input.quantity),
      },
      update: {
        quantity: new Prisma.Decimal(input.quantity),
      },
    });
    return mapCartItem(row);
  }

  async updateCartItemQuantity(
    id: string,
    quantity: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerCartItem> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerCartItem.update({
      where: { id },
      data: { quantity: new Prisma.Decimal(quantity) },
    });
    return mapCartItem(row);
  }

  async deleteCartItem(id: string, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.customerCartItem.delete({ where: { id } });
  }

  async clearCart(customerUserId: string, tx?: PersistenceTx): Promise<number> {
    const db = this.prisma.resolveClient(tx);
    const res = await db.customerCartItem.deleteMany({ where: { customerUserId } });
    return res.count;
  }

  async createNotification(
    input: Omit<PersistedCustomerNotification, 'id' | 'isRead' | 'readAt' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerNotification> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerNotification.create({
      data: {
        customerUserId: input.customerUserId,
        category: input.category,
        title: input.title,
        body: input.body,
        orderGroupId: input.orderGroupId,
        sellerOrderId: input.sellerOrderId,
        shipmentId: input.shipmentId,
        actionRoute: input.actionRoute,
        metadataJson: input.metadataJson as Prisma.InputJsonValue,
        pushDispatched: input.pushDispatched,
        isMockPush: input.isMockPush,
      },
    });
    return mapNotification(row);
  }

  async findNotificationById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerNotification | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerNotification.findUnique({ where: { id } });
    return row ? mapNotification(row) : null;
  }

  async listNotificationsPaginated(
    customerUserId: string,
    filter: { unreadOnly?: boolean; category?: CustomerNotificationCategory },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedCustomerNotification>> {
    const where: Prisma.CustomerNotificationWhereInput = {
      customerUserId,
      ...(filter.unreadOnly ? { isRead: false } : {}),
      ...(filter.category ? { category: filter.category } : {}),
    };
    const db = this.prisma.resolveClient();
    const [total, rows] = await Promise.all([
      db.customerNotification.count({ where }),
      db.customerNotification.findMany({
        where,
        orderBy: { createdAt: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
    ]);
    return buildPaginatedResult(rows.map(mapNotification), total, pagination);
  }

  async countUnreadNotifications(customerUserId: string, tx?: PersistenceTx): Promise<number> {
    const db = this.prisma.resolveClient(tx);
    return db.customerNotification.count({ where: { customerUserId, isRead: false } });
  }

  async markNotificationRead(
    id: string,
    readAt: Date,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerNotification> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerNotification.update({
      where: { id },
      data: { isRead: true, readAt },
    });
    return mapNotification(row);
  }

  async markAllNotificationsRead(
    customerUserId: string,
    readAt: Date,
    tx?: PersistenceTx,
  ): Promise<number> {
    const db = this.prisma.resolveClient(tx);
    const res = await db.customerNotification.updateMany({
      where: { customerUserId, isRead: false },
      data: { isRead: true, readAt },
    });
    return res.count;
  }

  async upsertDeviceToken(
    input: {
      customerUserId: string;
      deviceId: string;
      platform: CustomerDevicePlatform;
      pushToken: string;
      appVersion?: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerDeviceToken> {
    const db = this.prisma.resolveClient(tx);
    const now = new Date();
    const row = await db.customerDeviceToken.upsert({
      where: {
        customerUserId_deviceId: {
          customerUserId: input.customerUserId,
          deviceId: input.deviceId,
        },
      },
      create: {
        customerUserId: input.customerUserId,
        deviceId: input.deviceId,
        platform: input.platform,
        pushToken: input.pushToken,
        appVersion: input.appVersion ?? null,
        isActive: true,
        lastSeenAt: now,
      },
      update: {
        platform: input.platform,
        pushToken: input.pushToken,
        appVersion: input.appVersion ?? null,
        isActive: true,
        lastSeenAt: now,
      },
    });
    return mapDeviceToken(row);
  }

  async listActiveDeviceTokens(
    customerUserId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerDeviceToken[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.customerDeviceToken.findMany({
      where: { customerUserId, isActive: true },
      orderBy: { lastSeenAt: 'desc' },
    });
    return rows.map(mapDeviceToken);
  }

  async deactivateDeviceToken(
    customerUserId: string,
    deviceId: string,
    tx?: PersistenceTx,
  ): Promise<boolean> {
    const db = this.prisma.resolveClient(tx);
    const res = await db.customerDeviceToken.updateMany({
      where: { customerUserId, deviceId, isActive: true },
      data: { isActive: false },
    });
    return res.count > 0;
  }
}
