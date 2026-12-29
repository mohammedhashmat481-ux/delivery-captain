import crypto from 'crypto';
import { CustomerDevicePlatform, CustomerNotificationCategory } from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../common/pagination';
import {
  IPhase8CustomerRepository,
  PersistedCustomerAddress,
  PersistedCustomerCartItem,
  PersistedCustomerDeviceToken,
  PersistedCustomerNotification,
  PersistedCustomerProfile,
} from '../repositories/phase8.interfaces';
import { InMemoryUserRepository } from './in-memory-repositories';

/**
 * TEST-ONLY In-Memory Phase 8 Customer Experience Repository.
 * NEVER bound in production AppModule or PrismaModule.
 */
export class InMemoryPhase8CustomerRepository implements IPhase8CustomerRepository {
  private readonly profiles = new Map<string, PersistedCustomerProfile>();
  private readonly addresses = new Map<string, PersistedCustomerAddress>();
  private readonly cartItems = new Map<string, PersistedCustomerCartItem>();
  private readonly notifications = new Map<string, PersistedCustomerNotification>();
  private readonly deviceTokens = new Map<string, PersistedCustomerDeviceToken>();

  constructor(private readonly userRepo?: InMemoryUserRepository) {}

  async findProfileByUserId(userId: string): Promise<PersistedCustomerProfile | null> {
    const p = this.profiles.get(userId);
    return p ? { ...p } : null;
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
  ): Promise<PersistedCustomerProfile> {
    const now = new Date().toISOString();
    const existing = this.profiles.get(userId);
    const next: PersistedCustomerProfile = {
      id: existing?.id ?? crypto.randomUUID(),
      userId,
      defaultCity:
        patch.defaultCity !== undefined ? patch.defaultCity : (existing?.defaultCity ?? null),
      defaultPincode:
        patch.defaultPincode !== undefined
          ? patch.defaultPincode
          : (existing?.defaultPincode ?? null),
      pushNotificationsEnabled:
        patch.pushNotificationsEnabled ?? existing?.pushNotificationsEnabled ?? true,
      smsNotificationsEnabled:
        patch.smsNotificationsEnabled ?? existing?.smsNotificationsEnabled ?? true,
      emailNotificationsEnabled:
        patch.emailNotificationsEnabled ?? existing?.emailNotificationsEnabled ?? true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.profiles.set(userId, next);
    return { ...next };
  }

  async updateUserFullName(userId: string, fullName: string): Promise<void> {
    if (!this.userRepo) return;
    const rawUsers = (
      this.userRepo as unknown as { users?: Map<string, { fullName: string }> }
    ).users;
    const u = rawUsers?.get(userId);
    if (u) u.fullName = fullName;
  }

  async listAddresses(customerUserId: string): Promise<PersistedCustomerAddress[]> {
    return Array.from(this.addresses.values())
      .filter((a) => a.customerUserId === customerUserId)
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.updatedAt.localeCompare(a.updatedAt))
      .map((a) => ({ ...a }));
  }

  async findAddressById(id: string): Promise<PersistedCustomerAddress | null> {
    const a = this.addresses.get(id);
    return a ? { ...a } : null;
  }

  async createAddress(
    input: Omit<PersistedCustomerAddress, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<PersistedCustomerAddress> {
    const now = new Date().toISOString();
    const item: PersistedCustomerAddress = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
    this.addresses.set(item.id, item);
    return { ...item };
  }

  async updateAddress(
    id: string,
    patch: Partial<Omit<PersistedCustomerAddress, 'id' | 'customerUserId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<PersistedCustomerAddress> {
    const existing = this.addresses.get(id);
    if (!existing) throw new Error(`Address ${id} not found`);
    const next: PersistedCustomerAddress = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.addresses.set(id, next);
    return { ...next };
  }

  async clearDefaultAddresses(customerUserId: string): Promise<void> {
    for (const [id, addr] of this.addresses.entries()) {
      if (addr.customerUserId === customerUserId && addr.isDefault) {
        this.addresses.set(id, { ...addr, isDefault: false });
      }
    }
  }

  async deleteAddress(id: string): Promise<void> {
    this.addresses.delete(id);
  }

  async listCartItems(customerUserId: string): Promise<PersistedCustomerCartItem[]> {
    return Array.from(this.cartItems.values())
      .filter((c) => c.customerUserId === customerUserId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((c) => ({ ...c }));
  }

  async findCartItemById(id: string): Promise<PersistedCustomerCartItem | null> {
    const c = this.cartItems.get(id);
    return c ? { ...c } : null;
  }

  async upsertCartItem(input: {
    customerUserId: string;
    sellerId: string;
    branchId: string;
    productId: string;
    variantId: string;
    quantity: string;
  }): Promise<PersistedCustomerCartItem> {
    const now = new Date().toISOString();
    for (const [id, existing] of this.cartItems.entries()) {
      if (
        existing.customerUserId === input.customerUserId &&
        existing.branchId === input.branchId &&
        existing.variantId === input.variantId
      ) {
        const updated: PersistedCustomerCartItem = {
          ...existing,
          quantity: input.quantity,
          updatedAt: now,
        };
        this.cartItems.set(id, updated);
        return { ...updated };
      }
    }
    const created: PersistedCustomerCartItem = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.cartItems.set(created.id, created);
    return { ...created };
  }

  async updateCartItemQuantity(id: string, quantity: string): Promise<PersistedCustomerCartItem> {
    const existing = this.cartItems.get(id);
    if (!existing) throw new Error(`Cart item ${id} not found`);
    const updated: PersistedCustomerCartItem = {
      ...existing,
      quantity,
      updatedAt: new Date().toISOString(),
    };
    this.cartItems.set(id, updated);
    return { ...updated };
  }

  async deleteCartItem(id: string): Promise<void> {
    this.cartItems.delete(id);
  }

  async clearCart(customerUserId: string): Promise<number> {
    let count = 0;
    for (const [id, item] of this.cartItems.entries()) {
      if (item.customerUserId === customerUserId) {
        this.cartItems.delete(id);
        count += 1;
      }
    }
    return count;
  }

  async createNotification(
    input: Omit<PersistedCustomerNotification, 'id' | 'isRead' | 'readAt' | 'createdAt'>,
  ): Promise<PersistedCustomerNotification> {
    const created: PersistedCustomerNotification = {
      ...input,
      id: crypto.randomUUID(),
      isRead: false,
      readAt: null,
      createdAt: new Date().toISOString(),
    };
    this.notifications.set(created.id, created);
    return { ...created };
  }

  async findNotificationById(id: string): Promise<PersistedCustomerNotification | null> {
    const n = this.notifications.get(id);
    return n ? { ...n } : null;
  }

  async listNotificationsPaginated(
    customerUserId: string,
    filter: { unreadOnly?: boolean; category?: CustomerNotificationCategory },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedCustomerNotification>> {
    const rows = Array.from(this.notifications.values())
      .filter((n) => n.customerUserId === customerUserId)
      .filter((n) => (!filter.unreadOnly ? true : !n.isRead))
      .filter((n) => (!filter.category ? true : n.category === filter.category))
      .sort((a, b) =>
        pagination.sortOrder === 'asc'
          ? a.createdAt.localeCompare(b.createdAt)
          : b.createdAt.localeCompare(a.createdAt),
      );
    const sliced = rows.slice(pagination.skip, pagination.skip + pagination.limit).map((n) => ({ ...n }));
    return buildPaginatedResult(sliced, rows.length, pagination);
  }

  async countUnreadNotifications(customerUserId: string): Promise<number> {
    return Array.from(this.notifications.values()).filter(
      (n) => n.customerUserId === customerUserId && !n.isRead,
    ).length;
  }

  async markNotificationRead(id: string, readAt: Date): Promise<PersistedCustomerNotification> {
    const n = this.notifications.get(id);
    if (!n) throw new Error(`Notification ${id} not found`);
    const updated = { ...n, isRead: true, readAt: readAt.toISOString() };
    this.notifications.set(id, updated);
    return { ...updated };
  }

  async markAllNotificationsRead(customerUserId: string, readAt: Date): Promise<number> {
    let count = 0;
    const iso = readAt.toISOString();
    for (const [id, n] of this.notifications.entries()) {
      if (n.customerUserId === customerUserId && !n.isRead) {
        this.notifications.set(id, { ...n, isRead: true, readAt: iso });
        count += 1;
      }
    }
    return count;
  }

  async upsertDeviceToken(input: {
    customerUserId: string;
    deviceId: string;
    platform: CustomerDevicePlatform;
    pushToken: string;
    appVersion?: string | null;
  }): Promise<PersistedCustomerDeviceToken> {
    const key = `${input.customerUserId}::${input.deviceId}`;
    const now = new Date().toISOString();
    const existing = this.deviceTokens.get(key);
    const next: PersistedCustomerDeviceToken = {
      id: existing?.id ?? crypto.randomUUID(),
      customerUserId: input.customerUserId,
      deviceId: input.deviceId,
      platform: input.platform,
      pushToken: input.pushToken,
      appVersion: input.appVersion ?? null,
      isActive: true,
      lastSeenAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.deviceTokens.set(key, next);
    return { ...next };
  }

  async listActiveDeviceTokens(customerUserId: string): Promise<PersistedCustomerDeviceToken[]> {
    return Array.from(this.deviceTokens.values())
      .filter((d) => d.customerUserId === customerUserId && d.isActive)
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
      .map((d) => ({ ...d }));
  }

  async deactivateDeviceToken(customerUserId: string, deviceId: string): Promise<boolean> {
    const key = `${customerUserId}::${deviceId}`;
    const existing = this.deviceTokens.get(key);
    if (!existing || !existing.isActive) return false;
    this.deviceTokens.set(key, { ...existing, isActive: false, updatedAt: new Date().toISOString() });
    return true;
  }
}
