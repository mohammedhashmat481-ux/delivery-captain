import { CustomerDevicePlatform, CustomerNotificationCategory } from '@dc/shared-types';
import { PaginatedResult, PaginationParams } from '../../common/pagination';
import { PersistenceTx } from './interfaces';

export interface PersistedCustomerProfile {
  id: string;
  userId: string;
  defaultCity: string | null;
  defaultPincode: string | null;
  pushNotificationsEnabled: boolean;
  smsNotificationsEnabled: boolean;
  emailNotificationsEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedCustomerAddress {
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
  createdAt: string;
  updatedAt: string;
}

export interface PersistedCustomerCartItem {
  id: string;
  customerUserId: string;
  sellerId: string;
  branchId: string;
  productId: string;
  variantId: string;
  quantity: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedCustomerNotification {
  id: string;
  customerUserId: string;
  category: CustomerNotificationCategory;
  title: string;
  body: string;
  orderGroupId: string | null;
  sellerOrderId: string | null;
  shipmentId: string | null;
  actionRoute: string | null;
  metadataJson: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  pushDispatched: boolean;
  isMockPush: boolean;
  createdAt: string;
}

export interface PersistedCustomerDeviceToken {
  id: string;
  customerUserId: string;
  deviceId: string;
  platform: CustomerDevicePlatform;
  pushToken: string;
  appVersion: string | null;
  isActive: boolean;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface IPhase8CustomerRepository {
  // Profile & User Name
  findProfileByUserId(userId: string, tx?: PersistenceTx): Promise<PersistedCustomerProfile | null>;
  upsertProfile(
    userId: string,
    patch: Partial<{
      defaultCity: string | null;
      defaultPincode: string | null;
      pushNotificationsEnabled: boolean;
      smsNotificationsEnabled: boolean;
      emailNotificationsEnabled: boolean;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerProfile>;
  updateUserFullName(userId: string, fullName: string, tx?: PersistenceTx): Promise<void>;

  // Saved Addresses (Strict owner isolation)
  listAddresses(customerUserId: string, tx?: PersistenceTx): Promise<PersistedCustomerAddress[]>;
  findAddressById(id: string, tx?: PersistenceTx): Promise<PersistedCustomerAddress | null>;
  createAddress(
    input: Omit<PersistedCustomerAddress, 'id' | 'createdAt' | 'updatedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerAddress>;
  updateAddress(
    id: string,
    patch: Partial<Omit<PersistedCustomerAddress, 'id' | 'customerUserId' | 'createdAt' | 'updatedAt'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerAddress>;
  clearDefaultAddresses(customerUserId: string, tx?: PersistenceTx): Promise<void>;
  deleteAddress(id: string, tx?: PersistenceTx): Promise<void>;

  // Persistent Multi-Seller Cart
  listCartItems(customerUserId: string, tx?: PersistenceTx): Promise<PersistedCustomerCartItem[]>;
  findCartItemById(id: string, tx?: PersistenceTx): Promise<PersistedCustomerCartItem | null>;
  upsertCartItem(
    input: {
      customerUserId: string;
      sellerId: string;
      branchId: string;
      productId: string;
      variantId: string;
      quantity: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerCartItem>;
  updateCartItemQuantity(
    id: string,
    quantity: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerCartItem>;
  deleteCartItem(id: string, tx?: PersistenceTx): Promise<void>;
  clearCart(customerUserId: string, tx?: PersistenceTx): Promise<number>;

  // In-App Notifications & Push Tokens
  createNotification(
    input: Omit<PersistedCustomerNotification, 'id' | 'isRead' | 'readAt' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerNotification>;
  findNotificationById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerNotification | null>;
  listNotificationsPaginated(
    customerUserId: string,
    filter: { unreadOnly?: boolean; category?: CustomerNotificationCategory },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedCustomerNotification>>;
  countUnreadNotifications(customerUserId: string, tx?: PersistenceTx): Promise<number>;
  markNotificationRead(
    id: string,
    readAt: Date,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerNotification>;
  markAllNotificationsRead(
    customerUserId: string,
    readAt: Date,
    tx?: PersistenceTx,
  ): Promise<number>;

  upsertDeviceToken(
    input: {
      customerUserId: string;
      deviceId: string;
      platform: CustomerDevicePlatform;
      pushToken: string;
      appVersion?: string | null;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerDeviceToken>;
  listActiveDeviceTokens(
    customerUserId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCustomerDeviceToken[]>;
  deactivateDeviceToken(
    customerUserId: string,
    deviceId: string,
    tx?: PersistenceTx,
  ): Promise<boolean>;
}

export const PHASE8_CUSTOMER_REPOSITORY = Symbol('DC_PHASE8_CUSTOMER_REPOSITORY');
