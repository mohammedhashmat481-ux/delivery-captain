import {
  BusinessCategory,
  FulfilmentMode,
  InventoryMovementType,
  InventoryUnitType,
  ProductStatus,
  SellerBusinessType,
  SellerDocumentType,
  SellerOnboardingStatus,
  SellerOrderStatus,
  SellerStaffRole,
} from '@dc/shared-types';

export class ApiClientError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export interface SellerSession {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    fullName: string;
    email: string | null;
    phoneE164: string | null;
    roles: string[];
    permissions: string[];
    sellerId: string | null;
  };
}

export interface SellerDashboardData {
  sellerId: string;
  displayName: string;
  onboardingStatus: SellerOnboardingStatus;
  verificationStatus: string;
  metrics: {
    activeBranches: number;
    totalBranches: number;
    totalProducts: number;
    activeProducts: number;
    pendingProductApprovals: number;
    lowStockItems: number;
    outOfStockItems: number;
  };
  notifications: Array<{ tone: 'info' | 'warning' | 'danger' | 'success'; message: string }>;
}

export interface SellerProfileData {
  id: string;
  code: string;
  legalName: string;
  displayName: string;
  ownerName: string | null;
  primaryPhoneE164: string | null;
  contactEmail: string | null;
  businessType: SellerBusinessType;
  businessCategory: BusinessCategory;
  preferredCategories: string[];
  businessAddressLine1: string | null;
  city: string | null;
  stateCode: string | null;
  pincode: string | null;
  countryCode: string;
  businessDescription: string | null;
  onboardingStatus: SellerOnboardingStatus;
  verificationStatus: string;
  gstinNumber: string | null;
  rejectionReason: string | null;
  additionalInfoRequiredNote: string | null;
  reverificationRequired: boolean;
}

export interface SellerDocumentItem {
  id: string;
  documentType: SellerDocumentType;
  documentNumberMasked: string | null;
  storageBucket: string;
  objectKey: string;
  mimeType: string;
  fileSizeBytes: number;
  status: string;
  createdAt: string;
}

export interface SellerBranchItem {
  id: string;
  branchCode: string;
  name: string;
  contactName: string | null;
  contactPhoneE164: string | null;
  addressLine1: string;
  city: string;
  stateCode: string;
  pincode: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  serviceRadiusMeters: number | null;
  servicePincodes: string[];
  pickupInstructions: string | null;
  supportedFulfilmentModes: FulfilmentMode[];
  isOpen: boolean;
  isActive: boolean;
  operatingHours: Array<{
    dayOfWeek: number;
    isClosed: boolean;
    openTimeMinutes: number;
    closeTimeMinutes: number;
  }>;
}

export interface SellerStaffItem {
  id: string;
  userId: string;
  fullName: string;
  email: string | null;
  phoneE164: string | null;
  staffRole: SellerStaffRole;
  allBranchesAccess: boolean;
  branchIds: string[];
  isActive: boolean;
  createdAt: string;
}

export interface CategoryItem {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  marketplaceVertical: BusinessCategory;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  requiresProductApproval: boolean;
}

export interface ProductVariantItem {
  id: string;
  productId: string;
  name: string;
  sku: string;
  barcode: string | null;
  attributes: Record<string, string>;
  sellingPriceMinor: string;
  comparisonPriceMinor: string | null;
  unitType: InventoryUnitType;
  isAvailable: boolean;
  isActive: boolean;
  trackInventory: boolean;
}

export interface ProductItem {
  id: string;
  categoryId: string;
  subcategoryId: string | null;
  name: string;
  sku: string;
  brand: string | null;
  description: string | null;
  taxClassificationCode: string | null;
  status: ProductStatus;
  hasVariants: boolean;
  baseSellingPriceMinor: string;
  comparisonPriceMinor: string | null;
  isAvailable: boolean;
  rejectionReason: string | null;
  variants: ProductVariantItem[];
  images: Array<{ id: string; objectKey: string; isPrimary: boolean; isApprovedPublic: boolean }>;
}

export interface InventoryItem {
  id: string;
  branchId: string;
  productId: string;
  variantId: string;
  unitType: InventoryUnitType;
  availableQuantity: string;
  reservedQuantity: string;
  lowStockThreshold: string;
  version: number;
  stockState: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
}

export interface InventoryMovementItem {
  id: string;
  branchId: string;
  variantId: string;
  movementType: InventoryMovementType;
  quantityDelta: string;
  quantityBefore: string;
  quantityAfter: string;
  reason: string;
  createdAt: string;
}

/**
 * Converts a rupees string (e.g. "199.50") to exact integer paise string ("19950")
 * without IEEE-754 floating-point drift.
 */
export function rupeesToPaiseString(rupeesRaw: string): string {
  const cleaned = rupeesRaw.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) throw new Error('Enter a valid amount (e.g., 199 or 199.50).');
  const whole = BigInt(match[1]!);
  const paise = BigInt((match[2] ?? '').padEnd(2, '0'));
  return (whole * 100n + paise).toString();
}

export function formatPaiseToInr(paiseRaw: string | null | undefined): string {
  if (!paiseRaw) return '—';
  const val = BigInt(paiseRaw);
  const whole = val / 100n;
  const frac = (val % 100n).toString().padStart(2, '0');
  return `₹${whole.toString()}.${frac}`;
}

function resolveSellerApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_DC_API_URL
      ? String(import.meta.env.VITE_DC_API_URL).trim()
      : '';
  return (configured || '/api/dc/v1').replace(/\/+$/, '');
}

export class SellerApiClient {
  constructor(
    private readonly baseUrl = resolveSellerApiBaseUrl(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async request<T>(
    path: string,
    options: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers: {
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch {
      throw new ApiClientError(
        0,
        'NETWORK_UNREACHABLE',
        'DeliveryCaptain API is not reachable. Confirm the local API server is running.',
      );
    }

    const json = (await res.json().catch(() => ({}))) as {
      data?: T;
      error?: { code?: string; message?: string };
    };
    if (!res.ok || json.data === undefined) {
      throw new ApiClientError(
        res.status,
        json.error?.code || 'REQUEST_FAILED',
        json.error?.message || `Request failed with status ${res.status}.`,
      );
    }
    return json.data;
  }

  login(identifier: string, password: string) {
    return this.request<SellerSession>('/auth/login', {
      method: 'POST',
      body: { identifier, password },
    });
  }

  registerSeller(payload: Record<string, unknown>) {
    return this.request<{ seller: SellerProfileData }>('/seller/onboarding', {
      method: 'POST',
      body: payload,
    });
  }

  getDashboard(token: string) {
    return this.request<SellerDashboardData>('/seller/dashboard', { token });
  }

  getProfile(token: string) {
    return this.request<{
      profile: SellerProfileData;
      documents: SellerDocumentItem[];
      documentRequirements: { required: SellerDocumentType[]; optional: SellerDocumentType[] };
    }>('/seller/profile', { token });
  }

  updateProfile(token: string, payload: Record<string, unknown>) {
    return this.request<{ profile: SellerProfileData }>('/seller/profile', {
      method: 'PATCH',
      token,
      body: payload,
    });
  }

  getOnboardingStatus(token: string) {
    return this.request<{
      onboardingStatus: SellerOnboardingStatus;
      rejectionReason: string | null;
      additionalInfoRequiredNote: string | null;
      documentRequirements: { required: SellerDocumentType[]; optional: SellerDocumentType[] };
      submittedDocumentTypes: SellerDocumentType[];
      reviewHistory: Array<{
        id: string;
        fromStatus: string;
        toStatus: string;
        decision: string;
        feedback: string | null;
        createdAt: string;
      }>;
    }>('/seller/onboarding/status', { token });
  }

  submitOnboarding(token: string) {
    return this.request<{ profile: SellerProfileData }>('/seller/onboarding/submit', {
      method: 'POST',
      token,
    });
  }

  submitDocument(token: string, payload: Record<string, unknown>) {
    return this.request<{ document: SellerDocumentItem }>('/seller/onboarding/documents', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  listBranches(token: string) {
    return this.request<{ branches: SellerBranchItem[] }>('/seller/branches', { token });
  }

  createBranch(token: string, payload: Record<string, unknown>) {
    return this.request<{ branch: SellerBranchItem }>('/seller/branches', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  toggleBranch(token: string, branchId: string, activate: boolean) {
    return this.request<{ branch: SellerBranchItem }>(
      `/seller/branches/${branchId}/${activate ? 'activate' : 'deactivate'}`,
      { method: 'POST', token },
    );
  }

  listStaff(token: string) {
    return this.request<{ staff: SellerStaffItem[] }>('/seller/staff', { token });
  }

  createStaff(token: string, payload: Record<string, unknown>) {
    return this.request<{ staff: SellerStaffItem }>('/seller/staff', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  deactivateStaff(token: string, staffId: string) {
    return this.request<{ staff: SellerStaffItem }>(`/seller/staff/${staffId}/deactivate`, {
      method: 'POST',
      token,
    });
  }

  listCategories() {
    return this.request<{ categories: CategoryItem[] }>('/categories');
  }

  listProducts(token: string, params: { search?: string; status?: string; page?: number } = {}) {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.status) qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{
      products: ProductItem[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/seller/products${query}`, { token });
  }

  createProduct(token: string, payload: Record<string, unknown>) {
    return this.request<{ product: ProductItem }>('/seller/products', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  submitProduct(token: string, productId: string) {
    return this.request<{ product: ProductItem }>(`/seller/products/${productId}/submit`, {
      method: 'POST',
      token,
    });
  }

  archiveProduct(token: string, productId: string) {
    return this.request<{ product: ProductItem }>(`/seller/products/${productId}/archive`, {
      method: 'POST',
      token,
    });
  }

  createVariant(token: string, productId: string, payload: Record<string, unknown>) {
    return this.request<{ variant: ProductVariantItem }>(`/seller/products/${productId}/variants`, {
      method: 'POST',
      token,
      body: payload,
    });
  }

  listInventory(token: string, branchId?: string) {
    const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return this.request<{ inventory: InventoryItem[] }>(`/seller/inventory${query}`, { token });
  }

  adjustInventory(token: string, payload: Record<string, unknown>) {
    return this.request<{ inventory: InventoryItem; movement: InventoryMovementItem }>(
      '/seller/inventory/adjustments',
      { method: 'POST', token, body: payload },
    );
  }

  listMovements(token: string, branchId?: string) {
    const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return this.request<{ movements: InventoryMovementItem[] }>(
      `/seller/inventory/movements${query}`,
      { token },
    );
  }

  listOrders(
    token: string,
    params: { status?: SellerOrderStatus; branchId?: string; fulfilmentMode?: FulfilmentMode } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.branchId) qs.set('branchId', params.branchId);
    if (params.fulfilmentMode) qs.set('fulfilmentMode', params.fulfilmentMode);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{
      items: SellerOrderRecord[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/seller/orders${query}`, { token });
  }

  getOrderDetail(token: string, sellerOrderId: string) {
    return this.request<{ order: SellerOrderRecord }>(`/seller/orders/${sellerOrderId}`, { token });
  }

  acceptOrder(token: string, sellerOrderId: string, prepEstimateMinutes?: number) {
    return this.request<{ order: SellerOrderRecord }>(`/seller/orders/${sellerOrderId}/accept`, {
      method: 'POST',
      token,
      body: prepEstimateMinutes !== undefined ? { prepEstimateMinutes } : {},
    });
  }

  rejectOrder(token: string, sellerOrderId: string, reason: string) {
    return this.request<{ order: SellerOrderRecord }>(`/seller/orders/${sellerOrderId}/reject`, {
      method: 'POST',
      token,
      body: { reason },
    });
  }

  markOrderPreparing(token: string, sellerOrderId: string, prepEstimateMinutes?: number) {
    return this.request<{ order: SellerOrderRecord }>(`/seller/orders/${sellerOrderId}/preparing`, {
      method: 'POST',
      token,
      body: prepEstimateMinutes !== undefined ? { prepEstimateMinutes } : {},
    });
  }

  markOrderPacked(token: string, sellerOrderId: string) {
    return this.request<{ order: SellerOrderRecord }>(`/seller/orders/${sellerOrderId}/packed`, {
      method: 'POST',
      token,
    });
  }

  markOrderReady(token: string, sellerOrderId: string) {
    return this.request<{ order: SellerOrderRecord }>(`/seller/orders/${sellerOrderId}/ready`, {
      method: 'POST',
      token,
    });
  }

  updatePrepEstimate(token: string, sellerOrderId: string, prepEstimateMinutes: number) {
    return this.request<{ order: SellerOrderRecord }>(
      `/seller/orders/${sellerOrderId}/prep-estimate`,
      { method: 'PATCH', token, body: { prepEstimateMinutes } },
    );
  }

  cancelOrder(token: string, sellerOrderId: string, reason: string) {
    return this.request<{ order: SellerOrderRecord }>(`/seller/orders/${sellerOrderId}/cancel`, {
      method: 'POST',
      token,
      body: { reason },
    });
  }

  listDeliveryJobs(token: string, branchId?: string) {
    const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    return this.request<{ items: SellerDeliveryJobRecord[] }>(`/seller/delivery-jobs${query}`, {
      token,
    });
  }

  /* Phase 6: Read-Only Seller Financial Portal */
  getFinanceSummary(token: string) {
    return this.request<SellerFinanceSummary>('/seller/finance/summary', { token });
  }

  listFinancePayables(token: string, params: { status?: string } = {}) {
    const qs = params.status ? `?status=${encodeURIComponent(params.status)}` : '';
    return this.request<{
      items: SellerFinancePayableItem[];
      adjustments: SellerFinanceAdjustmentItem[];
    }>(`/seller/finance/payables${qs}`, { token });
  }

  listFinanceSettlements(token: string, params: { status?: string } = {}) {
    const qs = params.status ? `?status=${encodeURIComponent(params.status)}` : '';
    return this.request<{ items: SellerFinanceSettlementItem[] }>(
      `/seller/finance/settlements${qs}`,
      { token },
    );
  }

  async downloadFinanceStatementCsv(token: string): Promise<string> {
    const res = await this.fetchImpl(`${this.baseUrl}/seller/finance/statement.csv`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new ApiClientError(res.status, 'STATEMENT_EXPORT_FAILED', 'Unable to download statement.');
    }
    return res.text();
  }

  /* Phase 7: Seller-Scoped Third-Party Shipping Portal */
  requestShippingQuotes(token: string, payload: Record<string, unknown>) {
    return this.request<{ quotes: SellerShippingQuoteItem[]; serviceableCount: number }>(
      '/seller/shipping/quotes',
      { method: 'POST', token, body: payload },
    );
  }

  upsertParcel(token: string, payload: Record<string, unknown>) {
    return this.request<{ parcel: SellerParcelItem }>('/seller/shipping/parcels', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  bookShipment(token: string, payload: Record<string, unknown>) {
    return this.request<{ shipment: SellerShipmentItem }>('/seller/shipping/shipments', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  listShipments(token: string, params: { normalizedStatus?: string; search?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.normalizedStatus) qs.set('normalizedStatus', params.normalizedStatus);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: SellerShipmentItem[] }>(`/seller/shipping/shipments${query}`, {
      token,
    });
  }

  getShipmentLabel(token: string, shipmentId: string) {
    return this.request<{ signedReadUrl: string; bucket: string; objectKey: string; format: string }>(
      `/seller/shipping/shipments/${shipmentId}/label`,
      { token },
    );
  }

  schedulePickup(token: string, shipmentId: string, payload: Record<string, unknown>) {
    return this.request<{ pickup: SellerPickupItem }>(
      `/seller/shipping/shipments/${shipmentId}/pickups`,
      { method: 'POST', token, body: payload },
    );
  }

  listPickups(token: string) {
    return this.request<{ items: SellerPickupItem[] }>('/seller/shipping/pickups', { token });
  }

  listShippingExceptions(token: string) {
    return this.request<{ items: SellerShippingExceptionItem[] }>('/seller/shipping/exceptions', {
      token,
    });
  }

  listSellerCourierCod(token: string) {
    return this.request<{ items: SellerCourierCodItem[] }>('/seller/shipping/cod', { token });
  }

  /* Phase 10 / OPEN-007: Seller Mode C Hub Inbound Consignments */
  listHubConsignments(token: string) {
    return this.request<{ consignments: SellerHubConsignmentItem[] }>('/seller/hub-consignments', {
      token,
    });
  }

  markHubConsignmentReady(token: string, consignmentId: string) {
    return this.request<{ consignment: SellerHubConsignmentItem }>(
      `/seller/hub-consignments/${consignmentId}/ready`,
      {
        method: 'POST',
        token,
        body: { toStatus: 'READY_FOR_PICKUP' },
      },
    );
  }
}

export interface SellerHubConsignmentItem {
  id: string;
  consignmentCode: string;
  orderGroupId: string;
  sellerOrderId: string;
  category: string;
  status: string;
  custodyState: string;
  pickupInstructions: string | null;
  items: Array<{
    id: string;
    productName: string;
    expectedQty: number;
    receivedQty: number;
    acceptedQty: number;
    damagedQty: number;
    missingQty: number;
  }>;
}

export interface SellerShippingQuoteItem {
  id: string;
  quoteCode: string;
  providerCode: string;
  serviceCode: string;
  serviceable: boolean;
  codAvailable: boolean;
  estimatedChargeMinor: string;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  failureReason: string | null;
  isMockQuote: boolean;
  expiresAt: string;
}

export interface SellerParcelItem {
  id: string;
  parcelReference: string;
  sellerOrderId: string;
  weightGrams: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  isPackedConfirmed: boolean;
}

export interface SellerShipmentItem {
  id: string;
  orderGroupId: string;
  sellerOrderId: string;
  carrierCode: string;
  serviceCode: string;
  awbNumber: string;
  normalizedStatus: string;
  isCod: boolean;
  codAmountMinor: string;
  shippingChargeMinor: string;
  isMockShipment: boolean;
  labelObjectKey: string | null;
  trackingUrl: string | null;
  createdAt: string;
}

export interface SellerPickupItem {
  id: string;
  carrierShipmentId: string;
  providerCode: string;
  providerPickupRef: string | null;
  scheduledWindowStart: string;
  scheduledWindowEnd: string;
  status: string;
  failureReason: string | null;
}

export interface SellerShippingExceptionItem {
  id: string;
  carrierShipmentId: string;
  exceptionType: string;
  reason: string;
  resolutionStatus: string;
  occurredAt: string;
}

export interface SellerCourierCodItem {
  id: string;
  carrierShipmentId: string;
  awbNumber: string;
  carrierCode: string;
  expectedCodMinor: string;
  reportedCollectedMinor: string;
  totalRemittedGrossMinor: string;
  outstandingMinor: string;
  status: string;
}

export interface SellerFinanceSummary {
  sellerId: string;
  readOnlyPortal: true;
  grossSalesMinor: string;
  commissionTotalMinor: string;
  deductionsTotalMinor: string;
  refundsDeductedMinor: string;
  pendingVerificationPayableMinor: string;
  onHoldReservePayableMinor: string;
  eligiblePayableMinor: string;
  settledPayableMinor: string;
  payablesCount: number;
  settlementsCount: number;
  adjustmentsCount: number;
  policyNote: string;
}

export interface SellerFinancePayableItem {
  id: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  grossMinor: string;
  commissionMinor: string;
  deductionsMinor: string;
  refundsDeductedMinor: string;
  netPayableMinor: string;
  status: string;
  reserveCleared: boolean;
  settlementId: string | null;
  createdAt: string;
}

export interface SellerFinanceAdjustmentItem {
  id: string;
  sellerOrderId: string;
  adjustmentType: 'CREDIT' | 'DEBIT';
  amountMinor: string;
  reason: string;
  createdAt: string;
}

export interface SellerFinanceSettlementItem {
  id: string;
  batchCode: string;
  paymentMethod: string;
  totalNetMinor: string;
  status: string;
  payoutProviderRef: string | null;
  confirmedAt: string | null;
  createdAt: string;
}

export interface SellerDeliveryJobRecord {
  id: string;
  orderGroupId: string;
  sellerOrderId: string | null;
  branchId: string | null;
  jobType: string;
  status: string;
  riderAssigned: boolean;
  riderSummary: { riderCode: string; displayName: string | null; vehicleType: string } | null;
  pickupConfirmed: boolean;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  failureReason: string | null;
  failureNote: string | null;
  returnInitiatedAt: string | null;
  returnedToSellerAt: string | null;
  attemptCount: number;
  updatedAt: string;
}

export interface SellerOrderRecord {
  id: string;
  orderGroupId: string;
  sellerId: string;
  sellerBranchId: string | null;
  sellerOrderCode: string;
  businessCategory: BusinessCategory;
  fulfilmentMode: FulfilmentMode | null;
  itemSubtotalMinor: string;
  commissionMinor: string;
  taxMinor: string;
  sellerNetExpectedMinor: string;
  status: SellerOrderStatus;
  prepEstimateMinutes: number | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    id: string;
    productId: string;
    variantId: string;
    productName: string;
    variantName: string;
    sku: string;
    unitType: InventoryUnitType;
    quantity: string;
    unitPriceMinor: string;
    lineSubtotalMinor: string;
  }>;
  fulfilmentGroups: Array<{
    id: string;
    fulfilmentMode: FulfilmentMode;
    deliveryFeeMinor: string;
    codExpectedMinor: string;
    status: string;
    promisedEtaAt: string | null;
  }>;
  deliveryJobs: Array<{
    id: string;
    jobType: string;
    status: string;
    riderAssigned: boolean;
    deliveryFeeMinor: string;
    codAmountDueMinor: string;
  }>;
  carrierShipments: Array<{
    id: string;
    carrierCode: string;
    isMockShipment: boolean;
    awbNumber: string;
    status: string;
    isCod: boolean;
    codAmountMinor: string;
  }>;
}

export const sellerApi = new SellerApiClient();
