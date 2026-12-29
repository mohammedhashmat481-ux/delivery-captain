import {
  BusinessCategory,
  DeliveryJobStatus,
  FulfilmentMode,
  OrderGroupStatus,
  PaymentMethodType,
  ProductStatus,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
  SellerOnboardingStatus,
  SellerOrderStatus,
} from '@dc/shared-types';

export interface OpsSession {
  accessToken: string;
  user: {
    id: string;
    fullName: string;
    roles: string[];
    permissions: string[];
    mfaVerified: boolean;
  };
}

export interface AdminSellerItem {
  id: string;
  code: string;
  displayName: string;
  legalName: string;
  contactEmail: string | null;
  businessCategory: BusinessCategory;
  onboardingStatus: SellerOnboardingStatus;
  verificationStatus: string;
  city: string | null;
  createdAt: string;
}

export interface AdminCategoryItem {
  id: string;
  parentId: string | null;
  slug: string;
  name: string;
  marketplaceVertical: BusinessCategory;
  displayOrder: number;
  isActive: boolean;
  requiresProductApproval: boolean;
}

export interface AdminProductItem {
  id: string;
  sellerId: string;
  name: string;
  sku: string;
  status: ProductStatus;
  baseSellingPriceMinor: string;
  rejectionReason: string | null;
}

export interface AdminOrderCodObligation {
  type: 'LOCAL_RIDER_COD' | 'COURIER_COD';
  sellerOrderId: string;
  deliveryJobId?: string;
  carrierShipmentId?: string;
  expectedAmountMinor: string;
  status: string;
}

export interface AdminOrderGroupItem {
  id: string;
  orderGroupCode: string;
  customerRefId: string;
  status: OrderGroupStatus;
  paymentMethod: PaymentMethodType;
  itemsSubtotalMinor: string;
  deliveryFeeTotalMinor: string;
  grandTotalMinor: string;
  deliveryCity: string;
  deliveryPincode: string;
  sellerOrderCount: number;
  refundCount: number;
  createdAt: string;
  sellerOrders: Array<{
    id: string;
    sellerId: string;
    sellerBranchId: string | null;
    sellerOrderCode: string;
    businessCategory: BusinessCategory;
    fulfilmentMode: FulfilmentMode | null;
    itemSubtotalMinor: string;
    status: SellerOrderStatus;
    deliveryJobs: Array<{ id: string; status: string; codAmountDueMinor: string; riderAssigned: boolean }>;
    carrierShipments: Array<{
      id: string;
      carrierCode: string;
      awbNumber: string;
      status: string;
      isMockShipment: boolean;
      codAmountMinor: string;
    }>;
  }>;
  codObligations: AdminOrderCodObligation[];
}

export interface AdminRiderItem {
  id: string;
  riderCode: string;
  fullName: string | null;
  phoneE164: string | null;
  vehicleType: RiderVehicleType;
  vehicleRegistration: string | null;
  onboardingStatus: RiderOnboardingStatus;
  dutyStatus: RiderDutyStatus;
  serviceCity: string;
  maxConcurrentJobs: number;
  documents: Array<{ id: string; documentType: string; status: string }>;
  createdAt: string;
}

export interface AdminDeliveryJobItem {
  id: string;
  orderGroupId: string;
  sellerOrderId: string | null;
  sellerId: string | null;
  branchId: string | null;
  jobType: string;
  riderProfileId: string | null;
  status: DeliveryJobStatus;
  priority: number;
  failureReason: string | null;
  failureNote: string | null;
  attempts: Array<{ id: string; attemptNumber: number; outcome: string; failureReason: string | null }>;
  createdAt: string;
}

export interface AdminEligibleRiderItem {
  riderProfileId: string;
  riderCode: string;
  fullName: string | null;
  vehicleType: RiderVehicleType;
  activeJobs: number;
  maxConcurrentJobs: number;
  mockDistanceKm: number;
  score: number;
}

function resolveOpsApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_DC_API_URL
      ? String(import.meta.env.VITE_DC_API_URL).trim()
      : '';
  return (configured || '/api/dc/v1').replace(/\/+$/, '');
}

export class OpsApiClient {
  constructor(
    private readonly baseUrl = resolveOpsApiBaseUrl(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async request<T>(
    path: string,
    options: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as {
      data?: T;
      error?: { message?: string };
    };
    if (!res.ok || json.data === undefined) {
      throw new Error(json.error?.message || `Operations request failed (${res.status}).`);
    }
    return json.data;
  }

  login(identifier: string, password: string, totpCode?: string) {
    return this.request<OpsSession>('/auth/login', {
      method: 'POST',
      body: { identifier, password, ...(totpCode ? { totpCode } : {}) },
    });
  }

  listSellers(token: string, params: { onboardingStatus?: string; search?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.onboardingStatus) qs.set('onboardingStatus', params.onboardingStatus);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminSellerItem[] }>(`/admin/sellers${query}`, { token });
  }

  sellerDecision(
    token: string,
    sellerId: string,
    action: 'approve' | 'reject' | 'request-information' | 'suspend' | 'reactivate',
    reason?: string,
  ) {
    return this.request<{ seller: AdminSellerItem }>(`/admin/sellers/${sellerId}/${action}`, {
      method: 'POST',
      token,
      body: { ...(reason ? { reason } : {}) },
    });
  }

  listCategories() {
    return this.request<{ categories: AdminCategoryItem[] }>('/categories');
  }

  createCategory(token: string, payload: Record<string, unknown>) {
    return this.request<{ category: AdminCategoryItem }>('/admin/categories', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  listProducts(token: string, params: { status?: string; search?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ products: AdminProductItem[] }>(`/admin/products${query}`, { token });
  }

  reviewProduct(token: string, productId: string, action: 'approve' | 'reject', reason?: string) {
    return this.request<{ product: AdminProductItem }>(`/admin/products/${productId}/${action}`, {
      method: 'POST',
      token,
      body: { ...(reason ? { reason } : {}), activateImmediately: true },
    });
  }

  listOrders(
    token: string,
    params: { status?: string; paymentMethod?: string; search?: string } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.paymentMethod) qs.set('paymentMethod', params.paymentMethod);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminOrderGroupItem[] }>(`/admin/orders${query}`, { token });
  }

  simulateCarrierEvent(
    token: string,
    orderGroupId: string,
    shipmentId: string,
    status: 'PICKED_UP' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED_DELIVERY' | 'RTO_INITIATED',
  ) {
    return this.request<{ financialNotice: string }>(
      `/admin/orders/${orderGroupId}/carrier-shipments/${shipmentId}/simulate-event`,
      { method: 'POST', token, body: { status } },
    );
  }

  listRiders(token: string, params: { onboardingStatus?: string; dutyStatus?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.onboardingStatus) qs.set('onboardingStatus', params.onboardingStatus);
    if (params.dutyStatus) qs.set('dutyStatus', params.dutyStatus);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminRiderItem[] }>(`/admin/riders${query}`, { token });
  }

  riderDecision(
    token: string,
    riderId: string,
    action: 'approve' | 'reject' | 'request-information' | 'suspend' | 'reactivate',
    reason?: string,
  ) {
    return this.request<{ rider: AdminRiderItem }>(`/admin/riders/${riderId}/${action}`, {
      method: 'POST',
      token,
      body: { ...(reason ? { reason } : {}) },
    });
  }

  listUnassignedJobs(token: string) {
    return this.request<{ items: AdminDeliveryJobItem[] }>('/admin/dispatch/unassigned', { token });
  }

  listEligibleRiders(token: string, jobId: string) {
    return this.request<{ jobId: string; eligibleRiders: AdminEligibleRiderItem[] }>(
      `/admin/dispatch/eligible-riders?jobId=${encodeURIComponent(jobId)}`,
      { token },
    );
  }

  assignJob(
    token: string,
    jobId: string,
    payload: { mode: 'MANUAL' | 'AUTO'; riderProfileId?: string; reason?: string },
  ) {
    return this.request<{ assigned: boolean; fallbackToManual?: boolean }>(
      `/admin/dispatch/${jobId}/assign`,
      { method: 'POST', token, body: payload },
    );
  }

  reassignJob(
    token: string,
    jobId: string,
    payload: { mode: 'MANUAL' | 'AUTO'; riderProfileId?: string; reason: string },
  ) {
    return this.request<{ reassigned: boolean }>(`/admin/dispatch/${jobId}/reassign`, {
      method: 'POST',
      token,
      body: payload,
    });
  }

  listDeliveriesQueue(token: string, queue: 'active' | 'failed' | 'returns') {
    return this.request<{ items: AdminDeliveryJobItem[] }>(`/admin/deliveries/${queue}`, {
      token,
    });
  }

  /* ============================================================================
   * Phase 6: COD, Handovers, Reconciliation, Ledger, Payables, Settlements, Refunds & Audit
   * ============================================================================ */

  getCodOverview(token: string) {
    return this.request<AdminCodOverview>('/admin/finance/cod/overview', { token });
  }

  getReconciliation(token: string) {
    return this.request<AdminCodOverview>('/admin/finance/reconciliation', { token });
  }

  listCodCollections(
    token: string,
    params: { status?: string; exceptionOnly?: boolean; search?: string } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.exceptionOnly) qs.set('exceptionOnly', 'true');
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminCodCollectionItem[] }>(`/admin/finance/cod/collections${query}`, {
      token,
    });
  }

  listHandovers(token: string, params: { status?: string; search?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminHandoverBatchItem[] }>(`/admin/finance/handovers${query}`, {
      token,
    });
  }

  verifyHandover(
    token: string,
    batchId: string,
    payload: { verifiedTotalMinor: string; releaseReserveImmediately?: boolean; verificationNote?: string },
  ) {
    return this.request<{ batch: AdminHandoverBatchItem }>(`/admin/finance/handovers/${batchId}/verify`, {
      method: 'POST',
      token,
      body: payload,
    });
  }

  rejectHandover(token: string, batchId: string, reason: string) {
    return this.request<{ batch: AdminHandoverBatchItem }>(`/admin/finance/handovers/${batchId}/reject`, {
      method: 'POST',
      token,
      body: { reason },
    });
  }

  escalateHandover(
    token: string,
    batchId: string,
    payload: { escalationNote: string; escalationStatus: 'OPEN' | 'UNDER_INVESTIGATION' | 'RESOLVED' },
  ) {
    return this.request<{ batch: AdminHandoverBatchItem }>(`/admin/finance/handovers/${batchId}/escalate`, {
      method: 'POST',
      token,
      body: payload,
    });
  }

  listLedgerAccounts(token: string) {
    return this.request<{
      balanced: boolean;
      netDriftMinor: string;
      transactionCount: number;
      items: AdminLedgerAccountItem[];
    }>('/admin/finance/ledger/accounts', { token });
  }

  listLedgerTransactions(token: string, params: { txType?: string; search?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.txType) qs.set('txType', params.txType);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminLedgerTransactionItem[] }>(
      `/admin/finance/ledger/transactions${query}`,
      { token },
    );
  }

  reverseLedgerTransaction(
    token: string,
    transactionId: string,
    payload: { reason: string; idempotencyKey: string },
  ) {
    return this.request<{ reversalTransaction: { id: string } }>(
      `/admin/finance/ledger/transactions/${transactionId}/reverse`,
      { method: 'POST', token, body: payload },
    );
  }

  listPayables(token: string, params: { sellerId?: string; status?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.sellerId) qs.set('sellerId', params.sellerId);
    if (params.status) qs.set('status', params.status);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminSellerPayableItem[]; adjustments: AdminSellerAdjustmentItem[] }>(
      `/admin/finance/payables${query}`,
      { token },
    );
  }

  releasePayableReserve(token: string, sellerOrderId: string, note?: string) {
    return this.request<{ payable: AdminSellerPayableItem }>(
      `/admin/finance/payables/${sellerOrderId}/release-reserve`,
      { method: 'POST', token, body: { ...(note ? { note } : {}) } },
    );
  }

  adjustPayable(
    token: string,
    sellerOrderId: string,
    payload: { adjustmentType: 'CREDIT' | 'DEBIT'; amountMinor: string; reason: string; idempotencyKey: string },
  ) {
    return this.request<{ payable: AdminSellerPayableItem }>(
      `/admin/finance/payables/${sellerOrderId}/adjust`,
      { method: 'POST', token, body: payload },
    );
  }

  listSettlements(token: string, params: { sellerId?: string; status?: string; search?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.sellerId) qs.set('sellerId', params.sellerId);
    if (params.status) qs.set('status', params.status);
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminSellerSettlementItem[] }>(`/admin/finance/settlements${query}`, {
      token,
    });
  }

  createSettlements(
    token: string,
    payload: {
      sellerId?: string;
      sellerOrderIds?: string[];
      sellerIds?: string[];
      paymentMethod?: 'MOCK_BANK_TRANSFER' | 'MOCK_UPI' | 'MANUAL_NEFT_RTGS';
      supportingDocRef?: string;
      idempotencyKey: string;
    },
  ) {
    return this.request<{ settlements: AdminSellerSettlementItem[] }>('/admin/finance/settlements', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  approveSettlement(token: string, settlementId: string) {
    return this.request<{ settlement: AdminSellerSettlementItem }>(
      `/admin/finance/settlements/${settlementId}/approve`,
      { method: 'POST', token, body: {} },
    );
  }

  initiateSettlementPayment(
    token: string,
    settlementId: string,
    payload: { forceMockFailure?: boolean; supportingDocRef?: string } = {},
  ) {
    return this.request<{ settlement: AdminSellerSettlementItem; initiated: boolean }>(
      `/admin/finance/settlements/${settlementId}/initiate-payment`,
      { method: 'POST', token, body: payload },
    );
  }

  retrySettlementPayment(token: string, settlementId: string) {
    return this.request<{ settlement: AdminSellerSettlementItem; initiated: boolean }>(
      `/admin/finance/settlements/${settlementId}/retry`,
      { method: 'POST', token, body: { forceMockFailure: false } },
    );
  }

  confirmSettlementPayment(
    token: string,
    settlementId: string,
    payload: { bankOrUtrReference: string; supportingDocRef?: string },
  ) {
    return this.request<{ settlement: AdminSellerSettlementItem }>(
      `/admin/finance/settlements/${settlementId}/confirm-payment`,
      { method: 'POST', token, body: payload },
    );
  }

  reverseSettlement(
    token: string,
    settlementId: string,
    payload: { reason: string; idempotencyKey: string },
  ) {
    return this.request<{ settlement: AdminSellerSettlementItem }>(
      `/admin/finance/settlements/${settlementId}/reverse`,
      { method: 'POST', token, body: payload },
    );
  }

  listRefunds(token: string, params: { status?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminRefundItem[] }>(`/admin/finance/refunds${query}`, { token });
  }

  createRefund(
    token: string,
    payload: {
      orderGroupId: string;
      sellerOrderId?: string;
      amountMinor: string;
      reason: string;
      isCodRefundException?: boolean;
      idempotencyKey: string;
    },
  ) {
    return this.request<{ refund: AdminRefundItem }>('/admin/finance/refunds', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  decideRefund(
    token: string,
    refundId: string,
    payload: { decision: 'APPROVE' | 'REJECT'; rejectionReason?: string },
  ) {
    return this.request<{ refund: AdminRefundItem }>(`/admin/finance/refunds/${refundId}/decide`, {
      method: 'POST',
      token,
      body: payload,
    });
  }

  completeRefund(token: string, refundId: string, providerRefundRef?: string) {
    return this.request<{ refund: AdminRefundItem }>(`/admin/finance/refunds/${refundId}/complete`, {
      method: 'POST',
      token,
      body: { ...(providerRefundRef ? { providerRefundRef } : {}) },
    });
  }

  listAuditLogs(token: string, params: { resourceType?: string; action?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.resourceType) qs.set('resourceType', params.resourceType);
    if (params.action) qs.set('action', params.action);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminAuditLogItem[] }>(`/admin/audit-logs${query}`, { token });
  }

  /* ============================================================================
   * Phase 7: Third-Party Courier Providers, Quotes, Shipments, Pickups,
   * Webhooks, Exceptions, RTO & Courier COD Remittance Reconciliation
   * ============================================================================ */

  listCourierProviders(token: string) {
    return this.request<{ items: AdminCourierProviderItem[] }>('/admin/couriers/providers', {
      token,
    });
  }

  createCourierProvider(token: string, payload: Record<string, unknown>) {
    return this.request<{ provider: AdminCourierProviderItem }>('/admin/couriers/providers', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  updateCourierProvider(token: string, code: string, payload: Record<string, unknown>) {
    return this.request<{ provider: AdminCourierProviderItem }>(
      `/admin/couriers/providers/${encodeURIComponent(code)}`,
      { method: 'PATCH', token, body: payload },
    );
  }

  runCourierHealthCheck(token: string, code: string) {
    return this.request<{ provider: AdminCourierProviderItem; healthy: boolean }>(
      `/admin/couriers/providers/${encodeURIComponent(code)}/health-check`,
      { method: 'POST', token, body: {} },
    );
  }

  listCourierIntegrationLogs(token: string, params: { failedOnly?: boolean } = {}) {
    const qs = params.failedOnly ? '?failedOnly=true' : '';
    return this.request<{ items: AdminCourierIntegrationLogItem[] }>(
      `/admin/couriers/integration-logs${qs}`,
      { token },
    );
  }

  requestCourierQuotes(token: string, payload: Record<string, unknown>) {
    return this.request<{ quotes: AdminCourierQuoteItem[]; serviceableCount: number }>(
      '/admin/couriers/quotes',
      { method: 'POST', token, body: payload },
    );
  }

  listCourierQuotes(token: string) {
    return this.request<{ items: AdminCourierQuoteItem[] }>('/admin/couriers/quotes', { token });
  }

  listCourierShipments(
    token: string,
    params: { carrierCode?: string; normalizedStatus?: string; rtoOnly?: boolean; search?: string } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.carrierCode) qs.set('carrierCode', params.carrierCode);
    if (params.normalizedStatus) qs.set('normalizedStatus', params.normalizedStatus);
    if (params.rtoOnly) qs.set('rtoOnly', 'true');
    if (params.search) qs.set('search', params.search);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ items: AdminCourierShipmentItem[] }>(`/admin/couriers/shipments${query}`, {
      token,
    });
  }

  getCourierShipmentDetail(token: string, shipmentId: string) {
    return this.request<AdminCourierShipmentDetail>(`/admin/couriers/shipments/${shipmentId}`, {
      token,
    });
  }

  recoverCourierShipment(token: string, shipmentId: string) {
    return this.request<{ shipment: AdminCourierShipmentItem }>(
      `/admin/couriers/shipments/${shipmentId}/recover`,
      { method: 'POST', token, body: {} },
    );
  }

  cancelCourierShipment(token: string, shipmentId: string, reason: string) {
    return this.request<{ shipment: AdminCourierShipmentItem }>(
      `/admin/couriers/shipments/${shipmentId}/cancel`,
      { method: 'POST', token, body: { reason } },
    );
  }

  getCourierLabel(token: string, shipmentId: string) {
    return this.request<{ signedReadUrl: string; bucket: string; objectKey: string }>(
      `/admin/couriers/shipments/${shipmentId}/label`,
      { token },
    );
  }

  listCourierPickups(token: string) {
    return this.request<{ items: AdminCourierPickupItem[] }>('/admin/couriers/pickups', { token });
  }

  cancelCourierPickup(token: string, pickupId: string, reason: string) {
    return this.request<{ pickup: AdminCourierPickupItem }>(
      `/admin/couriers/pickups/${pickupId}/cancel`,
      { method: 'POST', token, body: { reason } },
    );
  }

  listCourierWebhooks(token: string, params: { failedOnly?: boolean } = {}) {
    const qs = params.failedOnly ? '?failedOnly=true' : '';
    return this.request<{ items: AdminCourierWebhookItem[] }>(`/admin/couriers/webhooks${qs}`, {
      token,
    });
  }

  retryCourierWebhook(token: string, webhookEventId: string) {
    return this.request<{ webhookEventId: string; status: string }>(
      `/admin/couriers/webhooks/${webhookEventId}/retry`,
      { method: 'POST', token, body: {} },
    );
  }

  listCourierExceptions(token: string) {
    return this.request<{ items: AdminCourierExceptionItem[] }>('/admin/couriers/exceptions', {
      token,
    });
  }

  resolveCourierException(
    token: string,
    exceptionId: string,
    payload: { resolutionStatus: string; resolutionNote: string },
  ) {
    return this.request<{ exception: AdminCourierExceptionItem }>(
      `/admin/couriers/exceptions/${exceptionId}/resolve`,
      { method: 'POST', token, body: payload },
    );
  }

  listCourierCodAccounts(token: string) {
    return this.request<{ items: AdminCourierCodAccountItem[] }>('/admin/couriers/cod/accounts', {
      token,
    });
  }

  listCourierRemittances(token: string) {
    return this.request<{ items: AdminCourierRemittanceItem[] }>('/admin/couriers/cod/remittances', {
      token,
    });
  }

  getCourierCodReconciliation(token: string) {
    return this.request<AdminCourierCodReconciliation>('/admin/couriers/cod/reconciliation', {
      token,
    });
  }

  reportCourierRemittance(token: string, payload: Record<string, unknown>) {
    return this.request<{ remittance: AdminCourierRemittanceItem }>(
      '/admin/couriers/cod/remittances',
      { method: 'POST', token, body: payload },
    );
  }

  verifyCourierRemittance(
    token: string,
    remittanceId: string,
    payload: { bankUtr: string; releaseReserveOnFullReconcile?: boolean },
  ) {
    return this.request<{ remittance: AdminCourierRemittanceItem }>(
      `/admin/couriers/cod/remittances/${remittanceId}/verify`,
      { method: 'POST', token, body: payload },
    );
  }

  disputeCourierRemittance(token: string, remittanceId: string, disputeNote: string) {
    return this.request<{ remittance: AdminCourierRemittanceItem }>(
      `/admin/couriers/cod/remittances/${remittanceId}/dispute`,
      { method: 'POST', token, body: { disputeNote } },
    );
  }

  reverseCourierRemittance(
    token: string,
    remittanceId: string,
    payload: { reason: string; idempotencyKey: string },
  ) {
    return this.request<{ remittance: AdminCourierRemittanceItem }>(
      `/admin/couriers/cod/remittances/${remittanceId}/reverse`,
      { method: 'POST', token, body: payload },
    );
  }

  /* ============================================================================
   * Phase 9: Super Admin Dashboard, Customers, Support, Notifications, Reports, RBAC & Audit
   * ============================================================================ */

  getPlatformDashboard(token: string, params: { from?: string; to?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<AdminPlatformDashboardData>(`/admin/platform/dashboard${suffix}`, { token });
  }

  listCustomers(token: string, params: { search?: string; status?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.status) qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ customers: AdminCustomerItem[] }>(`/admin/platform/customers${suffix}`, {
      token,
    });
  }

  getCustomerDetail(token: string, customerUserId: string) {
    return this.request<AdminCustomerDetail>(
      `/admin/platform/customers/${encodeURIComponent(customerUserId)}`,
      { token },
    );
  }

  updateCustomerStatus(
    token: string,
    customerUserId: string,
    payload: { status: string; reason: string },
  ) {
    return this.request<{ customerUserId: string; status: string }>(
      `/admin/platform/customers/${encodeURIComponent(customerUserId)}/status`,
      { method: 'POST', token, body: payload },
    );
  }

  listRolesMatrix(token: string) {
    return this.request<{ roles: AdminRoleMatrixItem[] }>('/admin/platform/roles', { token });
  }

  listAdminUsers(token: string, search?: string) {
    const suffix = search ? `?search=${encodeURIComponent(search)}` : '';
    return this.request<{ adminUsers: AdminDirectoryUserItem[] }>(
      `/admin/platform/admin-users${suffix}`,
      { token },
    );
  }

  assignAdminRole(token: string, userId: string, payload: { roleCode: string; reason: string }) {
    return this.request<{ userId: string; roles: string[] }>(
      `/admin/platform/admin-users/${encodeURIComponent(userId)}/roles`,
      { method: 'POST', token, body: payload },
    );
  }

  updateAdminUserStatus(
    token: string,
    userId: string,
    payload: { status: string; reason: string },
  ) {
    return this.request<{ userId: string; status: string }>(
      `/admin/platform/admin-users/${encodeURIComponent(userId)}/status`,
      { method: 'POST', token, body: payload },
    );
  }

  listSupportCases(token: string, params: { status?: string; category?: string; search?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.category) qs.set('category', params.category);
    if (params.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<{ cases: AdminSupportCaseItem[] }>(
      `/admin/platform/support-cases${suffix}`,
      { token },
    );
  }

  createSupportCase(
    token: string,
    payload: {
      category: string;
      priority: string;
      subject: string;
      description: string;
      customerUserId?: string;
      orderGroupId?: string;
    },
  ) {
    return this.request<{ supportCase: AdminSupportCaseItem }>('/admin/platform/support-cases', {
      method: 'POST',
      token,
      body: payload,
    });
  }

  updateSupportCase(
    token: string,
    caseId: string,
    payload: { status?: string; priority?: string; resolutionSummary?: string },
  ) {
    return this.request<{ supportCase: AdminSupportCaseItem }>(
      `/admin/platform/support-cases/${encodeURIComponent(caseId)}`,
      { method: 'PATCH', token, body: payload },
    );
  }

  addSupportCaseNote(token: string, caseId: string, note: string) {
    return this.request<{ note: { id: string; note: string } }>(
      `/admin/platform/support-cases/${encodeURIComponent(caseId)}/notes`,
      { method: 'POST', token, body: { note } },
    );
  }

  listPlatformNotifications(token: string, category?: string) {
    const suffix = category ? `?category=${encodeURIComponent(category)}` : '';
    return this.request<{
      notifications: AdminPlatformNotificationItem[];
      liveResendDisabledNotice: string;
    }>(`/admin/platform/notifications${suffix}`, { token });
  }

  getBusinessReport(token: string, params: { from?: string; to?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<AdminBusinessReportData>(`/admin/platform/reports/business${suffix}`, {
      token,
    });
  }

  getDeliveryReport(token: string, params: { from?: string; to?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<AdminDeliveryReportData>(`/admin/platform/reports/delivery${suffix}`, {
      token,
    });
  }

  getFinancialReport(token: string, params: { from?: string; to?: string } = {}) {
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<AdminFinancialReportData>(`/admin/platform/reports/financial${suffix}`, {
      token,
    });
  }

  async downloadReportCsv(token: string, type: 'business' | 'delivery' | 'financial'): Promise<string> {
    const res = await this.fetchImpl(
      `${this.baseUrl}/admin/platform/reports/export.csv?type=${encodeURIComponent(type)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!res.ok) {
      throw new Error(`CSV export failed (HTTP ${res.status})`);
    }
    return res.text();
  }

  /* ============================================================================
   * Phase 10: Hub Management, Inbound, Receiving QC, Consolidation & Outbound
   * ============================================================================ */

  getHubDashboard(token: string, hubId?: string) {
    const suffix = hubId ? `?hubId=${encodeURIComponent(hubId)}` : '';
    return this.request<AdminHubDashboardData>(`/hubs/dashboard${suffix}`, { token });
  }

  listHubs(token: string) {
    return this.request<{ hubs: AdminHubItem[] }>('/hubs', { token });
  }

  createHub(token: string, payload: Record<string, unknown>) {
    return this.request<{ hub: AdminHubItem }>('/hubs', { method: 'POST', token, body: payload });
  }

  updateHubStatus(token: string, hubId: string, status: string, reason: string) {
    return this.request<{ hub: AdminHubItem }>(`/hubs/${encodeURIComponent(hubId)}/status`, {
      method: 'PATCH',
      token,
      body: { status, reason },
    });
  }

  listHubConsignments(token: string, hubId?: string) {
    const suffix = hubId ? `?hubId=${encodeURIComponent(hubId)}` : '';
    return this.request<{ consignments: AdminHubConsignmentItem[] }>(`/hubs/consignments${suffix}`, {
      token,
    });
  }

  listHubPackages(token: string, hubId?: string) {
    const suffix = hubId ? `?hubId=${encodeURIComponent(hubId)}` : '';
    return this.request<{ packages: AdminHubPackageItem[] }>(`/hubs/packages${suffix}`, { token });
  }

  listHubExceptions(token: string, hubId?: string) {
    const suffix = hubId ? `?hubId=${encodeURIComponent(hubId)}` : '';
    return this.request<{ exceptions: AdminHubExceptionItem[] }>(`/hubs/exceptions${suffix}`, {
      token,
    });
  }
}

export interface AdminCourierProviderItem {
  id: string;
  code: string;
  name: string;
  adapterType: string;
  isActive: boolean;
  isMockProvider: boolean;
  supportedServices: string[];
  supportsCod: boolean;
  supportsPrepaid: boolean;
  supportsReversePickup: boolean;
  maxWeightGrams: number;
  configVersion: number;
  credentialRef: string;
  circuitState: string;
  consecutiveFailures: number;
  lastHealthStatus: string | null;
  lastErrorMessage: string | null;
}

export interface AdminCourierQuoteItem {
  id: string;
  quoteCode: string;
  providerCode: string;
  serviceCode: string;
  pickupPincode: string;
  dropPincode: string;
  weightGrams: number;
  serviceable: boolean;
  codAvailable: boolean;
  estimatedChargeMinor: string;
  estimatedDaysMin: number | null;
  estimatedDaysMax: number | null;
  failureReason: string | null;
  isMockQuote: boolean;
  expiresAt: string;
}

export interface AdminCourierShipmentItem {
  id: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  carrierCode: string;
  serviceCode: string;
  awbNumber: string;
  bookingState: string;
  isMockShipment: boolean;
  isCod: boolean;
  codAmountMinor: string;
  shippingChargeMinor: string;
  normalizedStatus: string;
  labelObjectKey: string | null;
  createdAt: string;
}

export interface AdminCourierShipmentDetail {
  shipment: AdminCourierShipmentItem;
  trackingEvents: Array<{
    id: string;
    providerEventRef: string;
    originalProviderStatus: string;
    normalizedStatus: string;
    eventTimestamp: string;
    locationText: string | null;
    processingOutcome: string;
  }>;
  exceptions: AdminCourierExceptionItem[];
  pickups: AdminCourierPickupItem[];
}

export interface AdminCourierPickupItem {
  id: string;
  carrierShipmentId: string;
  providerCode: string;
  sellerId: string;
  providerPickupRef: string | null;
  scheduledWindowStart: string;
  scheduledWindowEnd: string;
  status: string;
  failureReason: string | null;
}

export interface AdminCourierWebhookItem {
  id: string;
  providerCode: string;
  providerEventId: string;
  awbNumber: string | null;
  eventType: string;
  signatureVerified: boolean;
  timestampValid: boolean;
  status: string;
  attempts: number;
  lastError: string | null;
  receivedAt: string;
}

export interface AdminCourierExceptionItem {
  id: string;
  carrierShipmentId: string;
  sellerId: string;
  providerCode: string;
  exceptionType: string;
  reason: string;
  resolutionStatus: string;
  resolutionNote: string | null;
  occurredAt: string;
}

export interface AdminCourierIntegrationLogItem {
  id: string;
  providerCode: string;
  operation: string;
  correlationId: string;
  success: boolean;
  httpStatus: number | null;
  latencyMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface AdminCourierRemittanceItem {
  id: string;
  carrierShipmentId: string;
  providerRemittanceRef: string;
  bankUtr: string | null;
  remittedGrossMinor: string;
  deductionsMinor: string;
  bankCreditMinor: string;
  remittanceStatus: string;
  disputeNote: string | null;
  createdAt: string;
}

export interface AdminCourierCodAccountItem {
  id: string;
  carrierShipmentId: string;
  sellerId: string;
  carrierCode: string;
  awbNumber: string;
  expectedCodMinor: string;
  reportedCollectedMinor: string;
  totalRemittedGrossMinor: string;
  outstandingMinor: string;
  status: string;
  remittances: AdminCourierRemittanceItem[];
}

export interface AdminCourierCodReconciliation {
  totalCourierCodShipments: number;
  expectedTotalMinor: string;
  courierReportedCollectedMinor: string;
  remittanceReportedPendingMinor: string;
  remittanceVerifiedMinor: string;
  remittanceDisputedMinor: string;
  outstandingTotalMinor: string;
  ledgerBalanced: boolean;
  ledgerNetDriftMinor: string;
  ledgerTransactionCount: number;
  policyNote: string;
}

export interface AdminCodOverview {
  totalCodOrdersCount: number;
  totalExpectedCodMinor: string;
  totalRiderCollectedMinor: string;
  totalHandoverSubmittedMinor: string;
  totalOpsVerifiedMinor: string;
  totalRiderHeldUnverifiedMinor: string;
  totalShortageDisputedMinor: string;
  expectedVsCollectedDiffMinor: string;
  collectedVsVerifiedDiffMinor: string;
  unresolvedDisputesCount: number;
  pendingHandoversCount: number;
  verifiedHandoversCount: number;
  rejectedHandoversCount: number;
  eligiblePayablesMinor: string;
  pendingPayablesMinor: string;
  settledPayablesMinor: string;
  totalRefundsCompletedMinor: string;
  ledgerBalanced: boolean;
  ledgerNetDriftMinor: string;
  ledgerTransactionCount: number;
  accountingNote: string;
}

export interface AdminCodCollectionItem {
  id: string;
  orderGroupId: string;
  deliveryJobId: string;
  riderId: string | null;
  collectionReference: string | null;
  expectedAmountMinor: string;
  collectedAmountMinor: string;
  verifiedAmountMinor: string;
  shortageAmountMinor: string;
  exceptionType: string;
  exceptionNote: string | null;
  disputeEscalated: boolean;
  status: string;
  handoverBatchId: string | null;
  collectedAt: string | null;
  verifiedAt: string | null;
}

export interface AdminHandoverBatchItem {
  id: string;
  batchCode: string;
  riderId: string;
  collectionIds: string[];
  declaredTotalMinor: string;
  verifiedTotalMinor: string | null;
  shortageTotalMinor: string;
  status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
  depositReference: string | null;
  rejectionReason: string | null;
  escalationStatus: string | null;
  escalationNote: string | null;
  verifiedByAdminId: string | null;
  createdAt: string;
}

export interface AdminLedgerAccountItem {
  id: string;
  code: string;
  accountType: string;
  ownerId: string | null;
  balanceMinor: string;
}

export interface AdminLedgerTransactionItem {
  id: string;
  txType: string;
  referenceType: string;
  referenceId: string;
  description: string;
  reversesTransactionId: string | null;
  totalDebitMinor: string;
  totalCreditMinor: string;
  balanced: boolean;
  createdAt: string;
}

export interface AdminSellerPayableItem {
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
}

export interface AdminSellerAdjustmentItem {
  id: string;
  sellerId: string;
  sellerOrderId: string;
  adjustmentType: 'CREDIT' | 'DEBIT';
  amountMinor: string;
  reason: string;
  createdAt: string;
}

export interface AdminSellerSettlementItem {
  id: string;
  batchCode: string;
  sellerId: string;
  paymentMethod: string;
  payableIds: string[];
  totalNetMinor: string;
  status: string;
  createdByAdminId: string;
  approvedByAdminId: string | null;
  payoutProviderRef: string | null;
  failureReason: string | null;
  reversalReason: string | null;
  createdAt: string;
}

export interface AdminRefundItem {
  id: string;
  orderGroupId: string;
  sellerOrderId: string | null;
  amountMinor: string;
  reason: string;
  status: string;
  isCodRefundException: boolean;
  providerRefundRef: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export interface AdminAuditLogItem {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  createdAt: string;
}

export interface AdminPlatformDashboardData {
  dateFilter: { from: string | null; to: string | null };
  dataSourceNotice: string;
  platformOverview: {
    totalCustomers: number;
    activeCustomers: number;
    totalSellers: number;
    activeSellers: number;
    pendingSellerApprovals: number;
    totalBranches: number;
    totalProducts: number;
    activeRiders: number;
    availableRiders: number;
    totalOrders: number;
    ordersAwaitingProcessing: number;
    ordersBeingFulfilled: number;
    completedOrders: number;
    cancelledOrders: number;
  };
  deliveryOverview: {
    activeLocalDeliveries: number;
    ridersOnDelivery: number;
    unassignedDeliveryJobs: number;
    failedDeliveryAttempts: number;
    activeCourierShipments: number;
    courierExceptions: number;
    rtoShipments: number;
  };
  financialOverview: {
    codAwaitingHandoverMinor: string;
    codAwaitingVerificationMinor: string;
    verifiedCodMinor: string;
    sellerPayableBalanceMinor: string;
    eligibleSellerPayableMinor: string;
    settlementsPendingCount: number;
    settlementsPendingMinor: string;
    refundsPendingCount: number;
    refundsPendingMinor: string;
    reconciliationExceptionsCount: number;
  } | null;
}

export interface AdminCustomerItem {
  id: string;
  fullName: string;
  email: string | null;
  phoneE164: string | null;
  status: string;
  createdAt: string;
}

export interface AdminCustomerDetail {
  customer: AdminCustomerItem & { defaultCity: string | null; defaultPincode: string | null };
  addressesAuthorized: boolean;
  addresses: Array<{ id: string; label: string; addressLine1: string; city: string; pincode: string }>;
  orderSummary: { totalOrders: number; cancelledOrders: number };
  orders: Array<{
    id: string;
    orderGroupCode: string;
    status: string;
    paymentMethod: string;
    paymentStatus: string;
    grandTotalMinor: string;
    deliveryCity: string;
    createdAt: string;
  }>;
  supportCases: AdminSupportCaseItem[];
}

export interface AdminRoleMatrixItem {
  code: string;
  name: string;
  isAdminRole: boolean;
  permissions: string[];
}

export interface AdminDirectoryUserItem {
  id: string;
  fullName: string;
  email: string | null;
  phoneE164: string | null;
  status: string;
  roles: string[];
  createdAt: string;
}

export interface AdminSupportCaseItem {
  id: string;
  caseCode: string;
  category: string;
  priority: string;
  status: string;
  subject: string;
  description: string;
  customerUserId: string | null;
  orderGroupId: string | null;
  resolutionSummary: string | null;
  notes: Array<{ id: string; authorAdminId: string; authorRole: string; note: string; createdAt: string }>;
  createdAt: string;
}

export interface AdminPlatformNotificationItem {
  id: string;
  category: string;
  recipientUserId: string;
  channel: string;
  status: string;
  title: string;
  bodyPreview: string;
  orderGroupId: string | null;
  isMockPush: boolean;
  createdAt: string;
}

export interface AdminBusinessReportData {
  totalOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  ordersByDate: Array<{ date: string; orderCount: number; grossValueMinor: string }>;
  ordersBySeller: Array<{ sellerId: string; sellerOrdersCount: number; grossValueMinor: string }>;
  ordersByCategory: Array<{ category: string; sellerOrdersCount: number }>;
  ordersByFulfilmentMode: Array<{ fulfilmentMode: string; sellerOrdersCount: number }>;
}

export interface AdminDeliveryReportData {
  localDelivery: {
    totalJobs: number;
    deliveredJobs: number;
    failedJobs: number;
    successRatePercent: number | null;
    failedDeliveryReasons: Array<{ reason: string; count: number }>;
    riderPerformance: Array<{ riderProfileId: string; delivered: number; failed: number }>;
  };
  thirdPartyCourier: {
    totalShipments: number;
    deliveredShipments: number;
    rtoShipments: number;
  };
}

export interface AdminFinancialReportData {
  reconciliationSummary: {
    totalCodOrdersCount: number;
    totalExpectedCodMinor: string;
    totalRiderCollectedMinor: string;
    totalHandoverSubmittedMinor: string;
    totalOpsVerifiedMinor: string;
    totalShortageDisputedMinor: string;
    eligiblePayablesMinor: string;
    settledPayablesMinor: string;
    totalRefundsCompletedMinor: string;
  };
  counts: {
    codCollections: number;
    handoverBatches: number;
    sellerPayables: number;
    sellerSettlements: number;
    courierCodAccounts: number;
    refunds: number;
  };
  courierCodSummary: {
    expectedTotalMinor: string;
    remittedGrossTotalMinor: string;
    outstandingTotalMinor: string;
  };
}

export interface AdminHubDashboardData {
  activeHubs: number;
  totalHubs: number;
  inboundConsignments: number;
  awaitingReceiving: number;
  receivingExceptions: number;
  itemsAwaitingSorting: number;
  consolidationPending: number;
  packagesReadyForDispatch: number;
  outboundShipments: number;
}

export interface AdminHubItem {
  id: string;
  hubCode: string;
  name: string;
  city: string;
  pincode: string;
  status: string;
  servicePincodes: string[];
  eligibleCategories: string[];
  allowPerishables: boolean;
  maxDailyConsignments: number;
}

export interface AdminHubConsignmentItem {
  id: string;
  consignmentCode: string;
  hubId: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  category: string;
  status: string;
  custodyState: string;
  receivingCompleted: boolean;
}

export interface AdminHubPackageItem {
  id: string;
  packageCode: string;
  hubId: string;
  orderGroupId: string;
  status: string;
  itemCount?: number;
}

export interface AdminHubExceptionItem {
  id: string;
  exceptionCode: string;
  hubId: string;
  exceptionType: string;
  status: string;
  reason: string;
}

export const opsApi = new OpsApiClient();
