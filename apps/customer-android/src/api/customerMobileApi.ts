import {
  BusinessCategory,
  CustomerDevicePlatform,
  CustomerNotificationCategory,
  FulfilmentMode,
  PaymentMethodType,
} from '@dc/shared-types';

export interface MobileCustomerSession {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  user: {
    id: string;
    fullName: string;
    email: string | null;
    phoneE164: string | null;
    roles: string[];
  };
}

export interface MobileHomeFeed {
  location: { city: string | null; pincode: string | null };
  categories: Array<{
    id: string;
    slug: string;
    name: string;
    marketplaceVertical: BusinessCategory;
  }>;
  featuredSellers: Array<{
    id: string;
    displayName: string;
    businessCategory: BusinessCategory;
    city: string | null;
  }>;
  popularProducts: MobileStorefrontProduct[];
  sections: Array<{
    vertical: BusinessCategory;
    title: string;
    products: MobileStorefrontProduct[];
  }>;
}

export interface MobileStorefrontProduct {
  id: string;
  sellerId: string;
  sellerName: string;
  branchId: string;
  branchName: string;
  branchCity: string;
  branchIsOpen: boolean;
  categoryName: string;
  marketplaceVertical: BusinessCategory;
  fulfilmentMode: FulfilmentMode;
  fulfilmentLabel: string;
  name: string;
  description: string | null;
  baseSellingPriceMinor: string;
  isPurchasable: boolean;
  variants: Array<{
    id: string;
    name: string;
    unitType: string;
    sellingPriceMinor: string;
    availableQuantity: string;
    isInStock: boolean;
  }>;
}

export interface MobileCustomerCart {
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
      quantity: string;
      unitPriceMinor: string;
      lineSubtotalMinor: string;
      isAvailable: boolean;
      unavailableReason: string | null;
    }>;
  }>;
}

export interface MobileCustomerAddress {
  id: string;
  label: string;
  recipientName: string;
  phoneE164: string;
  addressLine1: string;
  city: string;
  stateCode: string;
  pincode: string;
  countryCode: string;
  deliveryInstructions: string | null;
  isDefault: boolean;
}

export interface MobileOrderSummary {
  id: string;
  orderGroupCode: string;
  status: string;
  paymentMethod: PaymentMethodType;
  grandTotalMinor: string;
  separateDeliveriesCount: number;
  createdAt: string;
}

export interface MobileUnifiedTracking {
  orderGroupId: string;
  orderGroupCode: string;
  overallStatus: string;
  paymentMethod: PaymentMethodType;
  grandTotalMinor: string;
  separateDeliveriesCount: number;
  honestDeliveryNotice: string;
  liveLocationSupported: boolean;
  deliveries: Array<{
    sellerOrderId: string;
    sellerOrderCode: string;
    sellerName: string;
    fulfilmentMode: FulfilmentMode;
    sellerOrderStatus: string;
    codPayableOnDeliveryMinor: string;
    localDelivery: {
      status: string;
      riderAssigned: boolean;
      liveLocationAvailable: boolean;
      trackingNotice: string;
    } | null;
    courierShipment: {
      carrierCode: string;
      awbNumber: string;
      normalizedStatus: string;
      isMockShipment: boolean;
      timeline: Array<{
        id: string;
        normalizedStatus: string;
        locationText: string | null;
        eventTimestamp: string;
      }>;
    } | null;
  }>;
  refunds: Array<{ id: string; amountMinor: string; status: string; reason: string }>;
}

export interface MobileCustomerNotification {
  id: string;
  category: CustomerNotificationCategory;
  title: string;
  body: string;
  orderGroupId: string | null;
  isRead: boolean;
  isMockPush: boolean;
  createdAt: string;
}

export class CustomerMobileApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly isNetworkError = false,
  ) {
    super(message);
    this.name = 'CustomerMobileApiError';
  }
}

export function formatMobilePaiseInr(minorStr: string | bigint): string {
  const minor = typeof minorStr === 'bigint' ? minorStr : BigInt(minorStr || '0');
  const abs = minor < 0n ? -minor : minor;
  return `${minor < 0n ? '-' : ''}₹${(abs / 100n).toString()}.${(abs % 100n)
    .toString()
    .padStart(2, '0')}`;
}

function resolveCustomerMobileApiBaseUrl(): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const configured = proc?.env?.EXPO_PUBLIC_DC_API_URL?.trim();
  return (configured || 'http://10.0.2.2:5100/api/dc/v1').replace(/\/+$/, '');
}

export class CustomerMobileApiClient {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;

  constructor(
    private readonly baseUrl: string = resolveCustomerMobileApiBaseUrl(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  setTokens(accessToken: string | null, refreshToken: string | null = null): void {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
  }

  private async request<T>(
    path: string,
    opts: { method?: string; body?: unknown; auth?: boolean } = {},
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.auth !== false && this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: opts.method ?? 'GET',
        headers,
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      });
    } catch {
      throw new CustomerMobileApiError(
        0,
        'NETWORK_OFFLINE',
        'No network connection. Check your internet and tap Retry.',
        true,
      );
    }

    const payload = (await response.json().catch(() => ({}))) as {
      data?: T;
      error?: { code?: string; message?: string };
    };
    if (!response.ok) {
      throw new CustomerMobileApiError(
        response.status,
        payload.error?.code ?? `HTTP_${response.status}`,
        payload.error?.message ?? 'Something went wrong. Please retry.',
      );
    }
    return payload.data as T;
  }

  async login(identifier: string, password: string, deviceId: string): Promise<MobileCustomerSession> {
    const data = await this.request<MobileCustomerSession>('/auth/login', {
      method: 'POST',
      body: { identifier, password, deviceId },
      auth: false,
    });
    this.setTokens(data.accessToken, data.refreshToken);
    return data;
  }

  async register(input: {
    fullName: string;
    phoneE164: string;
    email?: string;
    password: string;
    deviceId: string;
  }): Promise<MobileCustomerSession> {
    const data = await this.request<MobileCustomerSession>('/customer/auth/register', {
      method: 'POST',
      body: input,
      auth: false,
    });
    this.setTokens(data.accessToken, data.refreshToken);
    return data;
  }

  async logout(): Promise<void> {
    if (this.accessToken) {
      await this.request('/auth/logout', { method: 'POST' }).catch(() => undefined);
    }
    this.setTokens(null, null);
  }

  getHomeFeed(city?: string, pincode?: string): Promise<MobileHomeFeed> {
    const qs = new URLSearchParams();
    if (city) qs.set('city', city);
    if (pincode) qs.set('pincode', pincode);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/storefront/home${suffix}`, { auth: false });
  }

  searchProducts(params: { search?: string; vertical?: BusinessCategory } = {}): Promise<{
    products: MobileStorefrontProduct[];
  }> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.vertical) qs.set('vertical', params.vertical);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request(`/storefront/products${suffix}`, { auth: false });
  }

  getCart(): Promise<{ cart: MobileCustomerCart }> {
    return this.request('/customer/cart');
  }

  addToCart(input: {
    sellerId: string;
    branchId: string;
    productId: string;
    variantId: string;
    quantity: string;
  }): Promise<{ cart: MobileCustomerCart }> {
    return this.request('/customer/cart/items', { method: 'POST', body: input });
  }

  listAddresses(): Promise<{ addresses: MobileCustomerAddress[] }> {
    return this.request('/customer/addresses');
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
      city: string;
      stateCode: string;
      pincode: string;
      countryCode: string;
    };
    paymentMethod: PaymentMethodType;
  }): Promise<{ orderGroup: MobileOrderSummary; duplicatePrevented: boolean }> {
    return this.request('/customer/checkout', { method: 'POST', body: input });
  }

  listOrders(): Promise<{ orders: MobileOrderSummary[] }> {
    return this.request('/orders');
  }

  getUnifiedTracking(orderGroupId: string): Promise<MobileUnifiedTracking> {
    return this.request(`/customer/orders/${encodeURIComponent(orderGroupId)}/unified-tracking`);
  }

  getHubTracking(orderGroupId: string): Promise<{
    orderGroupId: string;
    hasHubFulfilment: boolean;
    consolidatedPackages: Array<{ packageCode: string; status: string; itemCount: number }>;
  }> {
    return this.request(`/customer/orders/${encodeURIComponent(orderGroupId)}/hub-tracking`);
  }

  listNotifications(): Promise<{
    notifications: MobileCustomerNotification[];
    unreadCount: number;
  }> {
    return this.request('/customer/notifications');
  }

  markNotificationRead(id: string): Promise<{ unreadCount: number }> {
    return this.request(`/customer/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    });
  }

  registerAndroidPushToken(deviceId: string, pushToken: string): Promise<{ pushProviderMode: string }> {
    return this.request('/customer/devices/push-token', {
      method: 'POST',
      body: {
        deviceId,
        platform: CustomerDevicePlatform.ANDROID,
        pushToken,
        appVersion: '0.1.0',
      },
    });
  }
}
