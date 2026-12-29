import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  BusinessCategory,
  DeliveryJobStatus,
  FulfilmentMode,
  OrderGroupStatus,
  PaymentMethodType,
  PermissionCode,
  ProductStatus,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
  SellerOnboardingStatus,
  SellerOrderStatus,
} from '@dc/shared-types';
import { App } from './App';
import { OpsApiClient } from './api/opsApi';
import { AdminCourierWorkspace, COURIER_SCREENS } from './components/AdminCourierWorkspace';
import { AdminFinanceWorkspace, FINANCE_SCREENS } from './components/AdminFinanceWorkspace';
import {
  AdminAuditLogsPanel,
  AdminCustomersPanel,
  AdminNotificationsMonitorPanel,
  AdminSupportCasesPanel,
  AdminUsersRbacPanel,
} from './components/AdminGovernanceWorkspaces';
import { AdminHubOperationsWorkspace } from './components/AdminHubOperationsWorkspace';
import { AdminOrdersPanel } from './components/AdminOrdersPanel';
import {
  AdminDispatchBoardPanel,
  AdminRidersPanel,
} from './components/AdminRiderDispatchPanels';
import {
  AdminCategoriesPanel,
  AdminProductsReviewPanel,
  AdminSellersPanel,
} from './components/AdminSellerPanels';
import {
  AdminReportsAnalyticsWorkspace,
  AdminSuperDashboardPanel,
} from './components/AdminSuperDashboardAndReports';

describe('Operations Admin Console — Seller Approval, Global Categories & Product Review', () => {
  it('calls real /api/dc/v1/admin/* endpoints via OpsApiClient', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { items: [] } }),
    });
    const client = new OpsApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    const res = await client.listSellers('admin-jwt', { onboardingStatus: 'SUBMITTED' });
    expect(res.items).toEqual([]);
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/admin/sellers?onboardingStatus=SUBMITTED',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer admin-jwt' }) }),
    );
  });

  it('renders permission-aware Operations Console navigation and MFA notice when MFA not verified', () => {
    const html = renderToStaticMarkup(
      <App
        initialSession={{
          accessToken: 'tok',
          user: {
            id: 'admin-1',
            fullName: 'Ops Admin',
            roles: ['OPERATIONS_ADMIN'],
            permissions: [
              PermissionCode.OPS_SELLERS_MANAGE,
              PermissionCode.OPS_CATEGORIES_MANAGE,
              PermissionCode.OPS_PRODUCTS_REVIEW,
            ],
            mfaVerified: false,
          },
        }}
      />,
    );
    expect(html).toContain('Sellers &amp; Branches');
    expect(html).toContain('Global Categories');
    expect(html).toContain('Product Oversight');
    expect(html).toContain('MFA Notice');
  });

  it('renders Seller review actions, Global Categories, and Product Review queue', () => {
    const sellersHtml = renderToStaticMarkup(
      <AdminSellersPanel
        mfaVerified={true}
        sellers={[
          {
            id: 's1',
            code: 'SEL-1',
            displayName: 'Ballari Fresh Mart',
            legalName: 'Ballari Fresh Mart',
            contactEmail: 'fresh@dc.local',
            businessCategory: BusinessCategory.GROCERY,
            onboardingStatus: SellerOnboardingStatus.SUBMITTED,
            verificationStatus: 'UNDER_REVIEW',
            city: 'Ballari',
            createdAt: new Date().toISOString(),
          },
        ]}
        onFilter={async () => {}}
        onDecision={async () => {}}
      />,
    );
    expect(sellersHtml).toContain('Ballari Fresh Mart');
    expect(sellersHtml).toContain('Approve');
    expect(sellersHtml).toContain('Request Info');
    expect(sellersHtml).toContain('Reject');

    const catHtml = renderToStaticMarkup(
      <AdminCategoriesPanel
        categories={[
          {
            id: 'cat-food',
            parentId: null,
            slug: 'restaurants-food',
            name: 'Restaurants & Food',
            marketplaceVertical: BusinessCategory.FOOD,
            displayOrder: 1,
            isActive: true,
            requiresProductApproval: true,
          },
        ]}
        onCreate={async () => {}}
      />,
    );
    expect(catHtml).toContain('Restaurants &amp; Food');

    const prodHtml = renderToStaticMarkup(
      <AdminProductsReviewPanel
        products={[
          {
            id: 'p1',
            sellerId: 'seller-a',
            name: 'Dum Biryani',
            sku: 'BIR-1',
            status: ProductStatus.PENDING_REVIEW,
            baseSellingPriceMinor: '25000',
            rejectionReason: null,
          },
        ]}
        onReview={async () => {}}
      />,
    );
    expect(prodHtml).toContain('Dum Biryani');
    expect(prodHtml).toContain('Approve &amp; Activate');
  });

  it('renders Global Orders & Per-Delivery COD Monitor and calls /admin/orders endpoints', async () => {
    const ordersHtml = renderToStaticMarkup(
      <AdminOrdersPanel
        orders={[
          {
            id: 'og-1',
            orderGroupCode: 'DC-ORD-MULTI',
            customerRefId: 'usr-customer-1',
            status: OrderGroupStatus.CONFIRMED,
            paymentMethod: PaymentMethodType.COD,
            itemsSubtotalMinor: '195000',
            deliveryFeeTotalMinor: '10500',
            grandTotalMinor: '205500',
            deliveryCity: 'Ballari',
            deliveryPincode: '583101',
            sellerOrderCount: 2,
            refundCount: 0,
            createdAt: new Date().toISOString(),
            sellerOrders: [
              {
                id: 'so-1',
                sellerId: 'seller-a',
                sellerBranchId: 'br-a1',
                sellerOrderCode: 'DC-ORD-MULTI-S1',
                businessCategory: BusinessCategory.FOOD,
                fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
                itemSubtotalMinor: '30000',
                status: SellerOrderStatus.PENDING_ACCEPTANCE,
                deliveryJobs: [{ id: 'dj-1', status: 'PENDING_ASSIGNMENT', codAmountDueMinor: '33500', riderAssigned: false }],
                carrierShipments: [],
              },
              {
                id: 'so-2',
                sellerId: 'seller-c',
                sellerBranchId: 'br-c1',
                sellerOrderCode: 'DC-ORD-MULTI-S2',
                businessCategory: BusinessCategory.FASHION,
                fulfilmentMode: FulfilmentMode.THIRD_PARTY_SHIPPING,
                itemSubtotalMinor: '165000',
                status: SellerOrderStatus.PENDING_ACCEPTANCE,
                deliveryJobs: [],
                carrierShipments: [{ id: 'cs-1', carrierCode: 'MOCK_3PL_EXPRESS', awbNumber: 'MOCKAWB1234', status: 'CREATED', isMockShipment: true, codAmountMinor: '169500' }],
              },
            ],
            codObligations: [
              { type: 'LOCAL_RIDER_COD', sellerOrderId: 'so-1', deliveryJobId: 'dj-1', expectedAmountMinor: '33500', status: 'COD_AMOUNT_DUE' },
              { type: 'COURIER_COD', sellerOrderId: 'so-2', carrierShipmentId: 'cs-1', expectedAmountMinor: '169500', status: 'COURIER_COD_EXPECTED' },
            ],
          },
        ]}
        onFilter={async () => {}}
        onSimulateCarrierEvent={async () => {}}
      />,
    );
    expect(ordersHtml).toContain('DC-ORD-MULTI');
    expect(ordersHtml).toContain('MOCKAWB1234');
    expect(ordersHtml).toContain('LOCAL_RIDER_COD');
    expect(ordersHtml).toContain('COURIER_COD');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { items: [] } }),
    });
    const client = new OpsApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    await client.listOrders('admin-jwt', { paymentMethod: 'COD' });
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/admin/orders?paymentMethod=COD',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer admin-jwt' }) }),
    );
  });

  it('renders Rider Onboarding & Local Dispatch Board panels and calls /admin/riders & /admin/dispatch APIs', async () => {
    const ridersHtml = renderToStaticMarkup(
      <AdminRidersPanel
        mfaVerified={true}
        riders={[
          {
            id: 'r1',
            riderCode: 'DC-RDR-001',
            fullName: 'Rider One',
            phoneE164: '+919000000020',
            vehicleType: RiderVehicleType.MOTORCYCLE,
            vehicleRegistration: 'KA34AB1234',
            onboardingStatus: RiderOnboardingStatus.APPLICATION_SUBMITTED,
            dutyStatus: RiderDutyStatus.OFFLINE,
            serviceCity: 'Ballari',
            maxConcurrentJobs: 2,
            documents: [{ id: 'd1', documentType: 'IDENTITY_PROOF', status: 'SUBMITTED' }],
            createdAt: new Date().toISOString(),
          },
        ]}
        onDecision={async () => {}}
      />,
    );
    expect(ridersHtml).toContain('DC-RDR-001');
    expect(ridersHtml).toContain('Approve');

    const dispatchHtml = renderToStaticMarkup(
      <AdminDispatchBoardPanel
        unassignedJobs={[
          {
            id: 'job-unassigned-1',
            orderGroupId: 'og-1',
            sellerOrderId: 'so-1',
            sellerId: 'seller-a',
            branchId: 'br-a1',
            jobType: 'INSTANT_FOOD',
            riderProfileId: null,
            status: DeliveryJobStatus.PENDING_ASSIGNMENT,
            priority: 2,
            failureReason: null,
            failureNote: null,
            attempts: [],
            createdAt: new Date().toISOString(),
          },
        ]}
        activeJobs={[]}
        failedJobs={[]}
        returnJobs={[]}
        riders={[]}
        onAutoAssign={async () => {}}
        onManualAssign={async () => {}}
      />,
    );
    expect(dispatchHtml).toContain('Auto-Assign');
    expect(dispatchHtml).toContain('INSTANT_FOOD');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { items: [] } }),
    });
    const client = new OpsApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    await client.listUnassignedJobs('admin-jwt');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/admin/dispatch/unassigned',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer admin-jwt' }) }),
    );
  });

  it('renders Phase 6 12-screen AdminFinanceWorkspace and calls /admin/finance/* endpoints', async () => {
    expect(FINANCE_SCREENS).toHaveLength(12);
    const finHtml = renderToStaticMarkup(
      <AdminFinanceWorkspace token="fin-jwt" mfaVerified={true} currentAdminId="usr-finance-checker-2" />,
    );
    expect(finHtml).toContain('Finance, COD Reconciliation &amp; Seller Settlements');
    expect(finHtml).toContain('1. COD Overview');
    expect(finHtml).toContain('6. Reconciliation');
    expect(finHtml).toContain('7. Financial Ledger');
    expect(finHtml).toContain('9. Settlement Batches');
    expect(finHtml).toContain('11. Refund Management');
    expect(finHtml).toContain('12. Financial Audit Logs');
    expect(finHtml).toContain('MFA Verified Session');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          totalCodOrdersCount: 3,
          totalExpectedCodMinor: '100000',
          ledgerBalanced: true,
        },
      }),
    });
    const client = new OpsApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    const ov = await client.getCodOverview('fin-jwt');
    expect(ov.totalExpectedCodMinor).toBe('100000');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/admin/finance/cod/overview',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer fin-jwt' }) }),
    );
  });

  it('renders Phase 7 14-screen AdminCourierWorkspace and calls /admin/couriers/* endpoints', async () => {
    expect(COURIER_SCREENS).toHaveLength(14);
    const html = renderToStaticMarkup(
      <AdminCourierWorkspace token="ops-jwt" mfaVerified={true} />,
    );
    expect(html).toContain('Third-Party Couriers, Shipments, Webhooks &amp; COD Remittance');
    expect(html).toContain('1. Provider Directory');
    expect(html).toContain('8. Webhook Monitor');
    expect(html).toContain('10. Courier COD Remittance');
    expect(html).toContain('11. Courier COD Reconciliation');
    expect(html).toContain('13. RTO Management');
    expect(html).toContain('14. Integration Health');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          totalCourierCodShipments: 2,
          remittanceVerifiedMinor: '170000',
          outstandingTotalMinor: '30000',
          ledgerBalanced: true,
        },
      }),
    });
    const client = new OpsApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    const recon = await client.getCourierCodReconciliation('fin-jwt');
    expect(recon.outstandingTotalMinor).toBe('30000');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/admin/couriers/cod/reconciliation',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer fin-jwt' }) }),
    );
  });

  it('renders Phase 9 Super Admin Dashboard, Customer Management, Support Cases, Notification Monitor, Reports/CSV, RBAC & Audit Logs', async () => {
    const dashHtml = renderToStaticMarkup(
      <AdminSuperDashboardPanel
        token="super-jwt"
        mfaVerified={true}
        initialData={{
          dateFilter: { from: null, to: null },
          dataSourceNotice: 'Live backend metrics',
          platformOverview: {
            totalCustomers: 12,
            activeCustomers: 11,
            totalSellers: 5,
            activeSellers: 4,
            pendingSellerApprovals: 1,
            totalBranches: 7,
            totalProducts: 42,
            activeRiders: 8,
            availableRiders: 5,
            totalOrders: 19,
            ordersAwaitingProcessing: 2,
            ordersBeingFulfilled: 4,
            completedOrders: 12,
            cancelledOrders: 1,
          },
          deliveryOverview: {
            activeLocalDeliveries: 3,
            ridersOnDelivery: 3,
            unassignedDeliveryJobs: 1,
            failedDeliveryAttempts: 0,
            activeCourierShipments: 2,
            courierExceptions: 0,
            rtoShipments: 0,
          },
          financialOverview: {
            codAwaitingHandoverMinor: '50000',
            codAwaitingVerificationMinor: '30000',
            verifiedCodMinor: '200000',
            sellerPayableBalanceMinor: '180000',
            eligibleSellerPayableMinor: '150000',
            settlementsPendingCount: 1,
            settlementsPendingMinor: '100000',
            refundsPendingCount: 0,
            refundsPendingMinor: '0',
            reconciliationExceptionsCount: 0,
          },
        }}
      />,
    );
    expect(dashHtml).toContain('Super Admin Central Dashboard');
    expect(dashHtml).toContain('₹2000.00');
    expect(dashHtml).toContain('Platform Overview');

    const custHtml = renderToStaticMarkup(
      <AdminCustomersPanel
        token="super-jwt"
        mfaVerified={true}
        initialCustomers={[
          {
            id: 'usr-c1',
            fullName: 'Meera Nair',
            email: 'meera@deliverycaptain.local',
            phoneE164: '+919888001122',
            status: 'ACTIVE',
            createdAt: '2026-12-28T18:00:00Z',
          },
        ]}
      />,
    );
    expect(custHtml).toContain('Customer Management');
    expect(custHtml).toContain('Meera Nair');

    const repHtml = renderToStaticMarkup(
      <AdminReportsAnalyticsWorkspace
        token="super-jwt"
        permissions={[PermissionCode.OPS_ORDERS_READ, PermissionCode.FINANCE_LEDGER_READ]}
      />,
    );
    expect(repHtml).toContain('Export Business CSV');
    expect(repHtml).toContain('Export Financial CSV');

    const supHtml = renderToStaticMarkup(<AdminSupportCasesPanel token="super-jwt" />);
    expect(supHtml).toContain('Support &amp; Dispute Management');

    const notifHtml = renderToStaticMarkup(<AdminNotificationsMonitorPanel token="super-jwt" />);
    expect(notifHtml).toContain('Central Notification Oversight');

    const rbacHtml = renderToStaticMarkup(
      <AdminUsersRbacPanel token="super-jwt" mfaVerified={true} />,
    );
    expect(rbacHtml).toContain('Admin Users &amp; RBAC Governance');

    const auditHtml = renderToStaticMarkup(<AdminAuditLogsPanel token="super-jwt" />);
    expect(auditHtml).toContain('Immutable Audit Log Explorer');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => 'orderGroupCode,status\nDC-OG-1,CONFIRMED\n',
    });
    const client = new OpsApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    const csv = await client.downloadReportCsv('super-jwt', 'business');
    expect(csv).toContain('orderGroupCode');
  });

  it('renders Phase 10 AdminHubOperationsWorkspace with real dashboard metrics', () => {
    const html = renderToStaticMarkup(
      <AdminHubOperationsWorkspace
        token="hub-jwt"
        mfaVerified={true}
        initialDashboard={{
          activeHubs: 1,
          totalHubs: 2,
          inboundConsignments: 5,
          awaitingReceiving: 1,
          receivingExceptions: 1,
          itemsAwaitingSorting: 4,
          consolidationPending: 0,
          packagesReadyForDispatch: 2,
          outboundShipments: 3,
        }}
      />,
    );
    expect(html).toContain('Hub Management &amp; Consolidated Fulfilment (Mode C)');
    expect(html).toContain('1 / 2');
    expect(html).toContain('Inbound Consignments');
  });
});
