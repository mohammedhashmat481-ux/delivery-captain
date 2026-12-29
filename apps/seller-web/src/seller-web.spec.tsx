import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  FulfilmentMode,
  InventoryUnitType,
  ProductStatus,
  SellerOnboardingStatus,
  SellerOrderStatus,
  BusinessCategory,
} from '@dc/shared-types';
import { App } from './App';
import {
  ApiClientError,
  formatPaiseToInr,
  rupeesToPaiseString,
  SellerApiClient,
} from './api/sellerApi';
import {
  BranchesPanel,
  CataloguePanel,
  DashboardPanel,
  InventoryPanel,
} from './components/SellerPanels';
import { OrdersPanel } from './components/OrdersPanel';
import { SellerDeliveryPanel } from './components/SellerDeliveryPanel';
import { SellerFinancePanel } from './components/SellerFinancePanel';
import { SellerHubPanel } from './components/SellerHubPanel';
import { SellerShippingPanel } from './components/SellerShippingPanel';

describe('Seller Web Panel — API Client, Integer Pricing, Auth, Dashboard & Catalogue Views', () => {
  it('converts rupees to exact integer paise strings without float drift and formats INR cleanly', () => {
    expect(rupeesToPaiseString('199.99')).toBe('19999');
    expect(rupeesToPaiseString('250')).toBe('25000');
    expect(rupeesToPaiseString('0.5')).toBe('50');
    expect(() => rupeesToPaiseString('12.345')).toThrow();
    expect(formatPaiseToInr('25050')).toBe('₹250.50');
  });

  it('calls real /api/dc/v1 endpoints via SellerApiClient and surfaces structured API errors cleanly', async () => {
    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          sellerId: 'seller-a',
          displayName: 'Restaurant A',
          onboardingStatus: SellerOnboardingStatus.APPROVED,
          verificationStatus: 'APPROVED',
          metrics: { activeBranches: 1, totalBranches: 1, totalProducts: 2, activeProducts: 1, pendingProductApprovals: 1, lowStockItems: 0, outOfStockItems: 0 },
          notifications: [],
        },
      }),
    });
    const client = new SellerApiClient('/api/dc/v1', okFetch as unknown as typeof fetch);
    const dash = await client.getDashboard('jwt-tok');
    expect(dash.displayName).toBe('Restaurant A');
    expect(okFetch).toHaveBeenCalledWith(
      '/api/dc/v1/seller/dashboard',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer jwt-tok' }) }),
    );

    const errFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Database unavailable.' } }),
    });
    const errClient = new SellerApiClient('/api/dc/v1', errFetch as unknown as typeof fetch);
    await expect(errClient.getDashboard('jwt-tok')).rejects.toBeInstanceOf(ApiClientError);
  });

  it('renders Seller Login / Registration gate when unauthenticated and all 10 navigation tabs when signed in', () => {
    const loginHtml = renderToStaticMarkup(<App />);
    expect(loginHtml).toContain('DeliveryCaptain Seller Panel');
    expect(loginHtml).toContain('Sign In to Seller Panel');
    expect(loginHtml).toContain('New Seller Registration');

    const authedHtml = renderToStaticMarkup(
      <App
        initialSession={{
          accessToken: 'tok',
          refreshToken: 'ref',
          user: {
            id: 'u1',
            fullName: 'Owner One',
            email: 'owner@dc.local',
            phoneE164: null,
            roles: ['SELLER_OWNER'],
            permissions: [],
            sellerId: 'seller-a',
          },
        }}
      />,
    );
    expect(authedHtml).toContain('Dashboard');
    expect(authedHtml).toContain('My Business');
    expect(authedHtml).toContain('Verification');
    expect(authedHtml).toContain('Stores &amp; Branches');
    expect(authedHtml).toContain('Staff &amp; Permissions');
    expect(authedHtml).toContain('Product Catalogue');
    expect(authedHtml).toContain('Categories');
    expect(authedHtml).toContain('Product Variants');
    expect(authedHtml).toContain('Inventory');
    expect(authedHtml).toContain('Hub Consignments');
    expect(authedHtml).toContain('Account Settings');
  });

  it('renders Loading, Empty, Dashboard, Branch, Catalogue, and Inventory panels with real data and zero fake sales stats', () => {
    expect(renderToStaticMarkup(<DashboardPanel dashboard={null} loading={true} />)).toContain('Loading seller dashboard');

    const dashHtml = renderToStaticMarkup(
      <DashboardPanel
        loading={false}
        dashboard={{
          sellerId: 'seller-a',
          displayName: 'Ballari Kitchen',
          onboardingStatus: SellerOnboardingStatus.APPROVED,
          verificationStatus: 'APPROVED',
          metrics: { activeBranches: 2, totalBranches: 2, totalProducts: 12, activeProducts: 10, pendingProductApprovals: 2, lowStockItems: 1, outOfStockItems: 0 },
          notifications: [{ tone: 'success', message: 'Your seller account is approved and active.' }],
        }}
      />,
    );
    expect(dashHtml).toContain('Ballari Kitchen');
    expect(dashHtml).toContain('Pending Approvals');
    expect(dashHtml).not.toContain('Total Revenue');

    const emptyBranches = renderToStaticMarkup(
      <BranchesPanel branches={[]} onCreate={async () => {}} onToggle={async () => {}} />,
    );
    expect(emptyBranches).toContain('No branches added yet');

    const catHtml = renderToStaticMarkup(
      <CataloguePanel
        products={[
          {
            id: 'p1',
            categoryId: 'cat-food',
            subcategoryId: null,
            name: 'Masala Dosa',
            sku: 'DOSA-01',
            brand: null,
            description: null,
            taxClassificationCode: null,
            status: ProductStatus.ACTIVE,
            hasVariants: false,
            baseSellingPriceMinor: '8500',
            comparisonPriceMinor: null,
            isAvailable: true,
            rejectionReason: null,
            variants: [],
            images: [],
          },
        ]}
        categories={[]}
        onCreate={async () => {}}
        onSubmitForReview={async () => {}}
        onArchive={async () => {}}
        onSearch={async () => {}}
      />,
    );
    expect(catHtml).toContain('Masala Dosa');
    expect(catHtml).toContain('₹85.00');

    const invHtml = renderToStaticMarkup(
      <InventoryPanel
        branches={[
          {
            id: 'b1',
            branchCode: 'B1',
            name: 'Central',
            contactName: null,
            contactPhoneE164: null,
            addressLine1: 'Main Rd',
            city: 'Ballari',
            stateCode: 'KA',
            pincode: '583101',
            countryCode: 'IN',
            latitude: 15.14,
            longitude: 76.92,
            serviceRadiusMeters: null,
            servicePincodes: [],
            pickupInstructions: null,
            supportedFulfilmentModes: [FulfilmentMode.LOCAL_STORE_DELIVERY],
            isOpen: true,
            isActive: true,
            operatingHours: [],
          },
        ]}
        products={[]}
        inventory={[
          {
            id: 'inv1',
            branchId: 'b1',
            productId: 'p1',
            variantId: 'v1',
            unitType: InventoryUnitType.KILOGRAM,
            availableQuantity: '0.75',
            reservedQuantity: '0',
            lowStockThreshold: '1',
            version: 2,
            stockState: 'LOW_STOCK',
          },
        ]}
        movements={[]}
        onAdjust={async () => {}}
      />,
    );
    expect(invHtml).toContain('0.75 KILOGRAM');
    expect(invHtml).toContain('LOW_STOCK');
  });

  it('renders Seller Orders & Fulfilment panel with workflow actions and calls /seller/orders endpoints', async () => {
    const ordersHtml = renderToStaticMarkup(
      <OrdersPanel
        orders={[
          {
            id: 'so-1',
            orderGroupId: 'og-1',
            sellerId: 'seller-a',
            sellerBranchId: 'br-a1',
            sellerOrderCode: 'DC-ORD-1001-S1',
            businessCategory: BusinessCategory.FOOD,
            fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
            itemSubtotalMinor: '30000',
            commissionMinor: '4500',
            taxMinor: '0',
            sellerNetExpectedMinor: '25500',
            status: SellerOrderStatus.PENDING_ACCEPTANCE,
            prepEstimateMinutes: null,
            rejectionReason: null,
            cancellationReason: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            items: [
              {
                id: 'item-1',
                productId: 'p1',
                variantId: 'v1',
                productName: 'Chicken Biryani',
                variantName: 'Full',
                sku: 'BIR-FULL',
                unitType: InventoryUnitType.PIECE,
                quantity: '1',
                unitPriceMinor: '30000',
                lineSubtotalMinor: '30000',
              },
            ],
            fulfilmentGroups: [
              {
                id: 'fg-1',
                fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
                deliveryFeeMinor: '3500',
                codExpectedMinor: '33500',
                status: 'PLANNED',
                promisedEtaAt: null,
              },
            ],
            deliveryJobs: [
              {
                id: 'dj-1',
                jobType: 'INSTANT_DELIVERY',
                status: 'PENDING_ASSIGNMENT',
                riderAssigned: false,
                deliveryFeeMinor: '3500',
                codAmountDueMinor: '33500',
              },
            ],
            carrierShipments: [],
          },
        ]}
        onAccept={async () => {}}
        onReject={async () => {}}
        onMarkPreparing={async () => {}}
        onMarkPacked={async () => {}}
        onMarkReady={async () => {}}
        onUpdatePrep={async () => {}}
        onCancel={async () => {}}
      />,
    );
    expect(ordersHtml).toContain('DC-ORD-1001-S1');
    expect(ordersHtml).toContain('Accept Order');
    expect(ordersHtml).toContain('Reject Order');
    expect(ordersHtml).toContain('₹300.00');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } }),
    });
    const client = new SellerApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    await client.listOrders('seller-jwt', { status: SellerOrderStatus.PENDING_ACCEPTANCE });
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/seller/orders?status=PENDING_ACCEPTANCE',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer seller-jwt' }) }),
    );
  });

  it('renders read-only Seller Delivery Visibility without rider KYC exposure and calls /seller/delivery-jobs', async () => {
    const html = renderToStaticMarkup(
      <SellerDeliveryPanel
        deliveryJobs={[
          {
            id: 'job-sel-1',
            orderGroupId: 'og-1',
            sellerOrderId: 'so-1',
            branchId: 'br-a1',
            jobType: 'INSTANT_FOOD',
            status: 'PICKUP_CONFIRMED',
            riderAssigned: true,
            riderSummary: { riderCode: 'DC-RDR-001', displayName: 'Rider One', vehicleType: 'MOTORCYCLE' },
            pickupConfirmed: true,
            pickedUpAt: new Date().toISOString(),
            deliveredAt: null,
            failureReason: null,
            failureNote: null,
            returnInitiatedAt: null,
            returnedToSellerAt: null,
            attemptCount: 0,
            updatedAt: new Date().toISOString(),
          },
        ]}
      />,
    );
    expect(html).toContain('Local Delivery Visibility (Read-Only)');
    expect(html).toContain('Rider One (MOTORCYCLE)');
    expect(html).toContain('PICKUP_CONFIRMED');
    expect(html).not.toContain('Assign Rider');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { items: [] } }),
    });
    const client = new SellerApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    await client.listDeliveryJobs('seller-jwt');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/seller/delivery-jobs',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer seller-jwt' }) }),
    );
  });

  it('renders Read-Only Seller Financial Portal without payout approval controls and calls /seller/finance/*', async () => {
    const html = renderToStaticMarkup(
      <SellerFinancePanel
        summary={{
          sellerId: 'seller-a',
          readOnlyPortal: true,
          grossSalesMinor: '50000',
          commissionTotalMinor: '5000',
          deductionsTotalMinor: '0',
          refundsDeductedMinor: '0',
          pendingVerificationPayableMinor: '0',
          onHoldReservePayableMinor: '0',
          eligiblePayableMinor: '45000',
          settledPayableMinor: '0',
          payablesCount: 1,
          settlementsCount: 0,
          adjustmentsCount: 0,
          policyNote: 'Only verified collections become Eligible for Settlement.',
        }}
        payables={[
          {
            id: 'pay-1',
            orderGroupId: 'og-1',
            sellerOrderId: 'so-1',
            sellerId: 'seller-a',
            grossMinor: '50000',
            commissionMinor: '5000',
            deductionsMinor: '0',
            refundsDeductedMinor: '0',
            netPayableMinor: '45000',
            status: 'ELIGIBLE',
            reserveCleared: true,
            settlementId: null,
            createdAt: new Date().toISOString(),
          },
        ]}
        adjustments={[]}
        settlements={[]}
        onDownloadStatement={async () => {}}
      />,
    );
    expect(html).toContain('Finance &amp; Settlements (Read-Only)');
    expect(html).toContain('₹500.00');
    expect(html).toContain('₹450.00');
    expect(html).toContain('Download CSV Statement');
    expect(html).not.toContain('Approve Settlement');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { sellerId: 'seller-a', readOnlyPortal: true } }),
    });
    const client = new SellerApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    const sum = await client.getFinanceSummary('seller-jwt');
    expect(sum.readOnlyPortal).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/seller/finance/summary',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer seller-jwt' }) }),
    );
  });

  it('renders Phase 7 SellerShippingPanel and calls /seller/shipping/* endpoints', async () => {
    const html = renderToStaticMarkup(
      <SellerShippingPanel
        shipments={[
          {
            id: 'ship-1',
            orderGroupId: 'og-1',
            sellerOrderId: 'so-1',
            carrierCode: 'MOCK_EXPRESS_AIR',
            serviceCode: 'EXPRESS_AIR',
            awbNumber: 'MXAIR123456',
            normalizedStatus: 'SHIPMENT_BOOKED',
            isCod: true,
            codAmountMinor: '200000',
            shippingChargeMinor: '6500',
            isMockShipment: true,
            labelObjectKey: null,
            trackingUrl: null,
            createdAt: new Date().toISOString(),
          },
        ]}
        pickups={[]}
        exceptions={[]}
        courierCodAccounts={[
          {
            id: 'ccod-1',
            carrierShipmentId: 'ship-1',
            awbNumber: 'MXAIR123456',
            carrierCode: 'MOCK_EXPRESS_AIR',
            expectedCodMinor: '200000',
            reportedCollectedMinor: '200000',
            totalRemittedGrossMinor: '100000',
            outstandingMinor: '100000',
            status: 'COURIER_PARTIALLY_REMITTED',
          },
        ]}
        quotes={[]}
        onCheckQuotes={async () => {}}
        onPrepareParcel={async () => {}}
        onDownloadLabel={async () => {}}
        onRequestPickup={async () => {}}
      />,
    );
    expect(html).toContain('Third-Party Shipping &amp; Courier Tracking');
    expect(html).toContain('MXAIR123456');
    expect(html).toContain('Private Label (PDF)');
    expect(html).toContain('Courier COD Remittance Status (Read-Only)');
    expect(html).not.toContain('Verify Remittance');

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: { items: [] } }),
    });
    const client = new SellerApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    await client.listShipments('seller-jwt');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/dc/v1/seller/shipping/shipments',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer seller-jwt' }) }),
    );
  });

  it('renders SellerHubPanel for Mode C hub inbound consignments without hub edit controls', () => {
    const html = renderToStaticMarkup(
      <SellerHubPanel
        consignments={[
          {
            id: 'c-1',
            consignmentCode: 'HUB-IN-001',
            orderGroupId: 'og-1',
            sellerOrderId: 'so-1',
            category: 'FASHION',
            status: 'CREATED',
            custodyState: 'SELLER_OWNED_AT_SELLER',
            pickupInstructions: 'Gate 1',
            items: [
              {
                id: 'i-1',
                productName: 'Cotton Shirt',
                expectedQty: 2,
                receivedQty: 0,
                acceptedQty: 0,
                damagedQty: 0,
                missingQty: 0,
              },
            ],
          },
        ]}
        onMarkReady={() => undefined}
      />,
    );
    expect(html).toContain('HUB-IN-001');
    expect(html).toContain('Mark Ready for Hub Pickup');
  });
});
