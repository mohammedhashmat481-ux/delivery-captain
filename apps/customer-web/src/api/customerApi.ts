import {
  BusinessCategory,
  CustomerDevicePlatform,
  CustomerNotificationCategory,
  FulfilmentMode,
  PaymentMethodType,
} from '@dc/shared-types';

export interface CustomerSessionUser {
  id: string;
  fullName: string;
  email: string | null;
  phoneE164: string | null;
  roles: string[];
  permissions: string[];
}

export interface CustomerAuthSession {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: CustomerSessionUser;
}

export interface CustomerProfile {
  userId: string;
  fullName: string;
  email: string | null;
  phoneE164: string | null;
  status: string;
  roles: string[];
  defaultCity: string | null;
  defaultPincode: string | null;
  pushNotificationsEnabled: boolean;
  smsNotificationsEnabled: boolean;
  emailNotificationsEnabled: boolean;
  savedAddressesCount: number;
  unreadNotificationsCount: number;
}

export interface CustomerAddress {
  id: string;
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
}

export interface StorefrontCategory {
  id: string;
  slug: string;
  name: string;
  marketplaceVertical: BusinessCategory;
  description: string | null;
  displayOrder: number;
}

export interface StorefrontProductVariant {
  id: string;
  name: string;
  sku: string;
  unitType: string;
  sellingPriceMinor: string;
  comparisonPriceMinor: string | null;
  isAvailable: boolean;
  availableQuantity: string;
  isInStock: boolean;
}

export interface StorefrontProduct {
  id: string;
  sellerId: string;
  sellerName: string;
  branchId: string;
  branchName: string;
  branchCity: string;
  branchPincode: string;
  branchIsOpen: boolean;
  categoryId: string;
  categoryName: string;
  marketplaceVertical: BusinessCategory;
  fulfilmentMode: FulfilmentMode;
  fulfilmentLabel: string;
  name: string;
  slug: string;
  description: string | null;
  brand: string | null;
  baseSellingPriceMinor: string;
  comparisonPriceMinor: string | null;
  primaryImageKey: string | null;
  images: Array<{ id: string; objectKey: string; altText: string | null; isPrimary: boolean }>;
  isAvailable: boolean;
  isPurchasable: boolean;
  variants: StorefrontProductVariant[];
}

export interface StorefrontSeller {
  id: string;
  displayName: string;
  businessCategory: BusinessCategory;
  city: string | null;
  pincode: string | null;
  businessDescription: string | null;
  branches: Array<{
    id: string;
    name: string;
    city: string;
    pincode: string;
    isOpen: boolean;
    supportedFulfilmentModes: FulfilmentMode[];
  }>;
}

export interface StorefrontHomeFeed {
  location: { city: string | null; pincode: string | null };
  categories: StorefrontCategory[];
  featuredSellers: StorefrontSeller[];
  popularProducts: StorefrontProduct[];
  sections: Array<{
    vertical: BusinessCategory;
    title: string;
    products: StorefrontProduct[];
  }>;
  offers: Array<{ id: string; title: string; subtitle: string }>;
}

export interface CustomerCartState {
  itemCount: number;
  sellerGroupCount: number;
  unavailableItemCount: number;
  canCheckout: boolean;
  itemsSubtotalMinor: string;
  multiDeliveryNotice: string | null;
  sellerGroups: Array<{
    sellerId: string;
    sellerName: string;
    branchId: string;
    branchName: string;
    branchIsOpen: boolean;
    fulfilmentMode: FulfilmentMode;
    subtotalMinor: string;
    items: Array<{
      cartItemId: string;
      sellerId: string;
      branchId: string;
      productId: string;
      variantId: string;
      productName: string;
      variantName: string;
      unitType: string;
      quantity: string;
      unitPriceMinor: string;
      lineSubtotalMinor: string;
      availableQuantity: string;
      isAvailable: boolean;
      unavailableReason: string | null;
    }>;
  }>;
}

export interface CheckoutPreviewResult {
  paymentMethod: PaymentMethodType;
  separateDeliveriesCount: number;
  honestDeliveryNotice: string;
  totals: {
    itemsSubtotalMinor: string;
    deliveryFeeTotalMinor: string;
    taxTotalMinor: string;
    grandTotalMinor: string;
  };
  fulfilmentGroups: Array<{
    sellerId: string;
    sellerName: string;
    branchId: string;
    branchName: string;
    fulfilmentMode: FulfilmentMode;
    etaLabel: string;
    itemSubtotalMinor: string;
    deliveryFeeMinor: string;
    codPayableOnDeliveryMinor: string;
  }>;
}

export interface CustomerOrderSummary {
  id: string;
  orderGroupCode: string;
  status: string;
  paymentMethod: PaymentMethodType;
  grandTotalMinor: string;
  itemsSubtotalMinor: string;
  deliveryFeeTotalMinor: string;
  taxTotalMinor: string;
  deliveryCity: string;
  deliveryPincode: string;
  separateDeliveriesCount: number;
  honestDeliveryNotice?: string;
  createdAt: string;
  deliveries: Array<{
    sellerOrderId: string;
    sellerOrderCode: string;
    sellerId: string;
    businessCategory: BusinessCategory;
    fulfilmentMode: FulfilmentMode;
    status: string;
    itemSubtotalMinor: string;
    deliveryFeeMinor: string;
    codPayableOnDeliveryMinor: string;
    promisedEtaAt: string | null;
  }>;
}

export interface UnifiedOrderTrackingResponse {
  orderGroupId: string;
  orderGroupCode: string;
  overallStatus: string;
  paymentMethod: PaymentMethodType;
  paymentStatus: string;
  grandTotalMinor: string;
  separateDeliveriesCount: number;
  honestDeliveryNotice: string;
  liveLocationSupported: boolean;
  pollingRecommendedIntervalMs: number;
  refunds: Array<{
    id: string;
    sellerOrderId: string | null;
    amountMinor: string;
    status: string;
    reason: string;
    createdAt: string;
  }>;
  deliveries: Array<{
    sellerOrderId: string;
    sellerOrderCode: string;
    sellerId: string;
    sellerName: string;
    businessCategory: BusinessCategory;
    fulfilmentMode: FulfilmentMode;
    sellerOrderStatus: string;
    prepEstimateMinutes: number | null;
    itemSubtotalMinor: string;
    deliveryFeeMinor: string;
    codPayableOnDeliveryMinor: string;
    promisedEtaAt: string | null;
    items: Array<{
      productId: string;
      variantId: string;
      productName: string;
      variantName: string;
      quantity: string;
      unitPriceMinor: string;
      lineSubtotalMinor: string;
    }>;
    localDelivery: {
      deliveryJobId: string;
      status: string;
      riderAssigned: boolean;
      liveLocationAvailable: boolean;
      trackingNotice: string;
      deliveredAt: string | null;
      failureReason: string | null;
    } | null;
    courierShipment: {
      shipmentId: string;
      carrierCode: string;
      awbNumber: string;
      normalizedStatus: string;
      trackingUrl: string | null;
      estimatedDeliveryAt: string | null;
      isMockShipment: boolean;
      timeline: Array<{
        id: string;
        normalizedStatus: string;
        locationText: string | null;
        description: string | null;
        eventTimestamp: string;
      }>;
    } | null;
    orderTimeline: Array<{
      id: string;
      source: string;
      title: string;
      description: string | null;
      statusCode: string;
      occurredAt: string;
    }>;
  }>;
}

export interface CustomerNotificationItem {
  id: string;
  category: CustomerNotificationCategory;
  title: string;
  body: string;
  orderGroupId: string | null;
  sellerOrderId: string | null;
  shipmentId: string | null;
  actionRoute: string | null;
  isRead: boolean;
  readAt: string | null;
  isMockPush: boolean;
  createdAt: string;
}

export class CustomerApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CustomerApiError';
  }
}

export function formatPaiseInr(minorStr: string | bigint): string {
  const minor = typeof minorStr === 'bigint' ? minorStr : BigInt(minorStr || '0');
  const sign = minor < 0n ? '-' : '';
  const abs = minor < 0n ? -minor : minor;
  const rupees = abs / 100n;
  const paise = abs % 100n;
  return `${sign}₹${rupees.toString()}.${paise.toString().padStart(2, '0')}`;
}

function resolveCustomerApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_DC_API_URL
      ? String(import.meta.env.VITE_DC_API_URL).trim()
      : '';
  return (configured || '/api/dc/v1').replace(/\/+$/, '');
}

export class CustomerApiClient {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;

  constructor(
    private readonly baseUrl: string = resolveCustomerApiBaseUrl(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  setTokens(accessToken: string | null, refreshToken: string | null = null) {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  private async request<T>(
    path: string,
    init: { method?: string; body?: unknown; auth?: boolean; retryOn401?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (init.auth !== false && this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });

    if (res.status === 401 && init.retryOn401 !== false && this.refreshToken) {
      const refreshed = await this.tryRefreshSession();
      if (refreshed) {
        return this.request<T>(path, { ...init, retryOn401: false });
      }
    }

    const json = (await res.json().catch(() => ({}))) as {
      data?: T;
      error?: { code?: string; message?: string };
    };

    if (!res.ok) {
      throw new CustomerApiError(
        res.status,
        json.error?.code ?? `HTTP_${res.status}`,
        json.error?.message ?? 'Request failed. Please try again.',
      );
    }

    return json.data as T;
  }

  private async tryRefreshSession(): Promise<boolean> {
    if (!this.refreshToken) return false;
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refreshToken: this.refreshToken }),
      });
      if (!res.ok) {
        this.accessToken = null;
        this.refreshToken = null;
        return false;
      }
      const json = (await res.json()) as {
        data?: { accessToken: string; refreshToken: string };
      };
      if (json.data?.accessToken) {
        this.accessToken = json.data.accessToken;
        this.refreshToken = json.data.refreshToken;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /* --- Auth & Profile --- */

  async register(input: {
    fullName: string;
    email?: string;
    phoneE164: string;
    password: string;
    defaultCity?: string;
    defaultPincode?: string;
  }): Promise<CustomerAuthSession & { registered: boolean }> {
    const data = await this.request<CustomerAuthSession & { registered: boolean }>(
      '/customer/auth/register',
      { method: 'POST', body: input, auth: false },
    );
    this.setTokens(data.accessToken, data.refreshToken);
    return data;
  }

  async login(identifier: string, password: string): Promise<CustomerAuthSession> {
    const data = await this.request<CustomerAuthSession>('/auth/login', {
      method: 'POST',
      body: { identifier, password },
      auth: false,
    });
    this.setTokens(data.accessToken, data.refreshToken);
    return data;
  }

  async requestPasswordReset(identifier: string): Promise<{ accepted: boolean; message: string }> {
    return this.request('/customer/auth/password-reset/request', {
      method: 'POST',
      body: { identifier },
      auth: false,
    });
  }

  async logout(): Promise<void> {
    if (this.accessToken) {
      await this.request('/auth/logout', { method: 'POST' }).catch(() => undefined);
    }
    this.setTokens(null, null);
  }

  getProfile(): Promise<{ profile: CustomerProfile }> {
    return this.request('/customer/profile');
  }

  updateProfile(patch: Partial<{
    fullName: string;
    defaultCity: string | null;
    defaultPincode: string | null;
    pushNotificationsEnabled: boolean;
    smsNotificationsEnabled: boolean;
    emailNotificationsEnabled: boolean;
  }>): Promise<{ profile: CustomerProfile }> {
    return this.request('/customer/profile', { method: 'PATCH', body: patch });
  }

  /* --- Public Storefront & Discovery --- */

  getHomeFeed(params: { city?: string; pincode?: string } = {}): Promise<StorefrontHomeFeed> {
    const qs = new URLSearchParams();
    if (params.city) qs.set('city', params.city);
    if (params.pincode) qs.set('pincode', params.pincode);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/storefront/home${suffix}`, { auth: false });
  }

  searchProducts(params: {
    search?: string;
    categoryId?: string;
    vertical?: BusinessCategory;
    sellerId?: string;
    city?: string;
    pincode?: string;
    sortBy?: 'name' | 'price';
    sortOrder?: 'asc' | 'desc';
    inStockOnly?: boolean;
    page?: number;
    limit?: number;
  } = {}): Promise<{ products: StorefrontProduct[]; pagination: { total: number; page: number } }> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.categoryId) qs.set('categoryId', params.categoryId);
    if (params.vertical) qs.set('vertical', params.vertical);
    if (params.sellerId) qs.set('sellerId', params.sellerId);
    if (params.city) qs.set('city', params.city);
    if (params.pincode) qs.set('pincode', params.pincode);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortOrder) qs.set('sortOrder', params.sortOrder);
    if (params.inStockOnly) qs.set('inStockOnly', 'true');
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/storefront/products${suffix}`, { auth: false });
  }

  getProductDetail(productId: string): Promise<{
    product: StorefrontProduct;
    sellerBranches: StorefrontSeller['branches'];
  }> {
    return this.request(`/storefront/products/${encodeURIComponent(productId)}`, { auth: false });
  }

  getSellerDetail(sellerId: string): Promise<{
    seller: StorefrontSeller;
    products: StorefrontProduct[];
  }> {
    return this.request(`/storefront/sellers/${encodeURIComponent(sellerId)}`, { auth: false });
  }

  /* --- Addresses --- */

  listAddresses(): Promise<{ addresses: CustomerAddress[] }> {
    return this.request('/customer/addresses');
  }

  createAddress(input: Omit<CustomerAddress, 'id'>): Promise<{ address: CustomerAddress }> {
    return this.request('/customer/addresses', { method: 'POST', body: input });
  }

  updateAddress(
    addressId: string,
    patch: Partial<Omit<CustomerAddress, 'id'>>,
  ): Promise<{ address: CustomerAddress }> {
    return this.request(`/customer/addresses/${encodeURIComponent(addressId)}`, {
      method: 'PATCH',
      body: patch,
    });
  }

  setDefaultAddress(addressId: string): Promise<{ address: CustomerAddress }> {
    return this.request(`/customer/addresses/${encodeURIComponent(addressId)}/default`, {
      method: 'POST',
    });
  }

  deleteAddress(addressId: string): Promise<{ deleted: boolean; addressId: string }> {
    return this.request(`/customer/addresses/${encodeURIComponent(addressId)}`, {
      method: 'DELETE',
    });
  }

  /* --- Persistent Multi-Seller Cart --- */

  getCart(): Promise<{ cart: CustomerCartState }> {
    return this.request('/customer/cart');
  }

  addToCart(input: {
    sellerId: string;
    branchId: string;
    productId: string;
    variantId: string;
    quantity: string;
  }): Promise<{ cart: CustomerCartState }> {
    return this.request('/customer/cart/items', { method: 'POST', body: input });
  }

  updateCartItem(cartItemId: string, quantity: string): Promise<{ cart: CustomerCartState }> {
    return this.request(`/customer/cart/items/${encodeURIComponent(cartItemId)}`, {
      method: 'PATCH',
      body: { quantity },
    });
  }

  removeCartItem(cartItemId: string): Promise<{ cart: CustomerCartState }> {
    return this.request(`/customer/cart/items/${encodeURIComponent(cartItemId)}`, {
      method: 'DELETE',
    });
  }

  clearCart(): Promise<{ removedCount: number; cart: CustomerCartState }> {
    return this.request('/customer/cart', { method: 'DELETE' });
  }

  /* --- Unified Multi-Seller Checkout & Orders --- */

  previewCheckout(input: {
    items: Array<{
      sellerId: string;
      branchId: string;
      productId: string;
      variantId: string;
      quantity: string;
    }>;
    deliveryAddress: {
      recipientName: string;
      phoneE164: string;
      addressLine1: string;
      addressLine2?: string | null;
      landmark?: string | null;
      city: string;
      stateCode: string;
      pincode: string;
      countryCode: string;
    };
    paymentMethod: PaymentMethodType;
    deliveryInstructions?: string | null;
  }): Promise<CheckoutPreviewResult> {
    return this.request('/checkout/preview', { method: 'POST', body: input });
  }

  submitCheckout(input: {
    idempotencyKey: string;
    items: Array<{
      sellerId: string;
      branchId: string;
      productId: string;
      variantId: string;
      quantity: string;
    }>;
    deliveryAddress: {
      recipientName: string;
      phoneE164: string;
      addressLine1: string;
      addressLine2?: string | null;
      landmark?: string | null;
      city: string;
      stateCode: string;
      pincode: string;
      countryCode: string;
    };
    paymentMethod: PaymentMethodType;
    deliveryInstructions?: string | null;
  }): Promise<{
    duplicatePrevented: boolean;
    paymentNotice: string;
    orderGroup: CustomerOrderSummary;
  }> {
    return this.request('/customer/checkout', { method: 'POST', body: input });
  }

  listOrders(status?: string): Promise<{ orders: CustomerOrderSummary[] }> {
    const suffix = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.request(`/orders${suffix}`);
  }

  getUnifiedOrderTracking(orderGroupId: string): Promise<UnifiedOrderTrackingResponse> {
    return this.request(`/customer/orders/${encodeURIComponent(orderGroupId)}/unified-tracking`);
  }

  getHubOrderTracking(orderGroupId: string): Promise<{
    orderGroupId: string;
    hasHubFulfilment: boolean;
    inboundProgress: Array<{
      consignmentCode: string;
      category: string;
      status: string;
      arrivedAt: string | null;
      receivedAt: string | null;
    }>;
    consolidatedPackages: Array<{
      packageCode: string;
      status: string;
      itemCount: number;
      outboundStatus: string | null;
      dispatchedAt: string | null;
      deliveredAt: string | null;
    }>;
  }> {
    return this.request(`/customer/orders/${encodeURIComponent(orderGroupId)}/hub-tracking`);
  }

  cancelOrder(
    orderGroupId: string,
    reason: string,
    sellerOrderId?: string,
  ): Promise<{ cancelled: boolean }> {
    return this.request(`/customer/orders/${encodeURIComponent(orderGroupId)}/cancel`, {
      method: 'POST',
      body: { reason, ...(sellerOrderId ? { sellerOrderId } : {}) },
    });
  }

  /* --- Notifications & Push Device Registration --- */

  listNotifications(unreadOnly = false): Promise<{
    notifications: CustomerNotificationItem[];
    unreadCount: number;
    pushDeliveryMode: string;
  }> {
    return this.request(`/customer/notifications${unreadOnly ? '?unreadOnly=true' : ''}`);
  }

  markNotificationRead(
    notificationId: string,
  ): Promise<{ notification: CustomerNotificationItem; unreadCount: number }> {
    return this.request(`/customer/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'POST',
    });
  }

  markAllNotificationsRead(): Promise<{ markedReadCount: number; unreadCount: number }> {
    return this.request('/customer/notifications/read-all', { method: 'POST' });
  }

  registerPushToken(input: {
    deviceId: string;
    platform: CustomerDevicePlatform;
    pushToken: string;
    appVersion?: string;
  }): Promise<{ pushProviderMode: string; notice: string }> {
    return this.request('/customer/devices/push-token', { method: 'POST', body: input });
  }
}
