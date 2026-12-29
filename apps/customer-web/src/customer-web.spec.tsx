import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  BusinessCategory,
  CustomerNotificationCategory,
  FulfilmentMode,
  PaymentMethodType,
} from '@dc/shared-types';
import { App } from './App';
import {
  CustomerApiClient,
  CustomerApiError,
  CustomerCartState,
  formatPaiseInr,
  StorefrontHomeFeed,
  StorefrontProduct,
  UnifiedOrderTrackingResponse,
} from './api/customerApi';
import { CartView, UnifiedCheckoutView } from './components/CartCheckoutViews';
import { CustomerAuthView } from './components/CustomerAuthView';
import {
  NotificationsView,
  OrderHistoryView,
  UnifiedTrackingView,
} from './components/OrdersTrackingAccountViews';
import { CatalogBrowseView, CustomerHomeView, ProductDetailView } from './components/StorefrontViews';

const sampleFoodProduct: StorefrontProduct = {
  id: 'prod-1',
  sellerId: 'seller-a',
  sellerName: 'Ballari Spice Kitchen',
  branchId: 'branch-a',
  branchName: 'Station Road',
  branchCity: 'Ballari',
  branchPincode: '583101',
  branchIsOpen: true,
  categoryId: 'cat-food',
  categoryName: 'Food & Restaurants',
  marketplaceVertical: BusinessCategory.FOOD,
  fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
  fulfilmentLabel: 'Instant Local Delivery (Food & Meals)',
  name: 'Hyderabadi Veg Biryani',
  slug: 'veg-biryani',
  description: 'Cooked fresh with basmati rice',
  brand: 'Ballari Spice',
  baseSellingPriceMinor: '25000',
  comparisonPriceMinor: '28000',
  primaryImageKey: null,
  images: [],
  isAvailable: true,
  isPurchasable: true,
  variants: [
    {
      id: 'var-1',
      name: 'Regular Bowl',
      sku: 'BIR-REG',
      unitType: 'PIECE',
      sellingPriceMinor: '25000',
      comparisonPriceMinor: '28000',
      isAvailable: true,
      availableQuantity: '12',
      isInStock: true,
    },
  ],
};

describe('DeliveryCaptain Customer Website (@dc/customer-web)', () => {
  it('formats paise accurately without float drift & handles API errors + refresh token rotation in CustomerApiClient', async () => {
    expect(formatPaiseInr('139950')).toBe('₹1399.50');
    expect(formatPaiseInr('0')).toBe('₹0.00');

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: { code: 'UNAUTHORIZED', message: 'Expired token' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: { accessToken: 'new-access', refreshToken: 'new-refresh' },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: { addresses: [] } }),
      });

    const client = new CustomerApiClient('/api/dc/v1', mockFetch as unknown as typeof fetch);
    client.setTokens('expired-access', 'valid-refresh');
    const res = await client.listAddresses();
    expect(res.addresses).toEqual([]);
    expect(client.getAccessToken()).toBe('new-access');

    const errFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: { code: 'ORDER_OWNERSHIP_DENIED', message: 'Forbidden' } }),
    });
    const errClient = new CustomerApiClient('/api/dc/v1', errFetch as unknown as typeof fetch);
    await expect(errClient.getUnifiedOrderTracking('og-other')).rejects.toBeInstanceOf(
      CustomerApiError,
    );
  });

  it('renders Home, empty states, Browse/Search, Product Detail & Auth views cleanly with DeliveryCaptain branding', () => {
    const emptyFeed: StorefrontHomeFeed = {
      location: { city: 'Ballari', pincode: '583101' },
      categories: [],
      featuredSellers: [],
      popularProducts: [],
      sections: [{ vertical: BusinessCategory.FOOD, title: 'Food & Restaurants', products: [] }],
      offers: [],
    };
    const emptyHtml = renderToStaticMarkup(
      <CustomerHomeView
        feed={emptyFeed}
        loading={false}
        error={null}
        city="Ballari"
        pincode="583101"
        onLocationChange={() => undefined}
        onSearchSubmit={() => undefined}
        onSelectVertical={() => undefined}
        onOpenSeller={() => undefined}
        onOpenProduct={() => undefined}
        onQuickAdd={() => undefined}
      />,
    );
    expect(emptyHtml).toContain('DeliveryCaptain Marketplace');
    expect(emptyHtml).toContain('No active categories published by the backend yet.');

    const browseHtml = renderToStaticMarkup(
      <CatalogBrowseView
        products={[sampleFoodProduct]}
        loading={false}
        searchQuery=""
        selectedVertical=""
        sortBy="name"
        sortOrder="asc"
        inStockOnly={false}
        onFiltersChange={() => undefined}
        onOpenProduct={() => undefined}
        onQuickAdd={() => undefined}
      />,
    );
    expect(browseHtml).toContain('Hyderabadi Veg Biryani');
    expect(browseHtml).toContain('₹250.00');

    const detailHtml = renderToStaticMarkup(
      <ProductDetailView
        product={sampleFoodProduct}
        sellerBranches={[]}
        onBack={() => undefined}
        onAddToCart={async () => undefined}
      />,
    );
    expect(detailHtml).toContain('Add to Unified Cart');
    expect(detailHtml).toContain('Regular Bowl');

    const authHtml = renderToStaticMarkup(
      <CustomerAuthView api={new CustomerApiClient()} onAuthenticated={() => undefined} />,
    );
    expect(authHtml).toContain('Sign in to continue');
  });

  it('renders Multi-Seller Cart, Unified Checkout (with honest COD & mock online payment notice), Order History, Multi-Delivery Tracking & Notifications', () => {
    const multiCart: CustomerCartState = {
      itemCount: 2,
      sellerGroupCount: 2,
      unavailableItemCount: 0,
      canCheckout: true,
      itemsSubtotalMinor: '114900',
      multiDeliveryNotice: 'Your cart contains items from 2 separate sellers/branches.',
      sellerGroups: [
        {
          sellerId: 'seller-a',
          sellerName: 'Ballari Spice Kitchen',
          branchId: 'branch-a',
          branchName: 'Station Road',
          branchIsOpen: true,
          fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
          subtotalMinor: '25000',
          items: [
            {
              cartItemId: 'ci-1',
              sellerId: 'seller-a',
              branchId: 'branch-a',
              productId: 'prod-1',
              variantId: 'var-1',
              productName: 'Hyderabadi Veg Biryani',
              variantName: 'Regular Bowl',
              unitType: 'PIECE',
              quantity: '1',
              unitPriceMinor: '25000',
              lineSubtotalMinor: '25000',
              availableQuantity: '12',
              isAvailable: true,
              unavailableReason: null,
            },
          ],
        },
        {
          sellerId: 'seller-b',
          sellerName: 'Deccan Fashion House',
          branchId: 'branch-b',
          branchName: 'Bengaluru Warehouse',
          branchIsOpen: true,
          fulfilmentMode: FulfilmentMode.THIRD_PARTY_SHIPPING,
          subtotalMinor: '89900',
          items: [
            {
              cartItemId: 'ci-2',
              sellerId: 'seller-b',
              branchId: 'branch-b',
              productId: 'prod-2',
              variantId: 'var-2',
              productName: 'Handloom Cotton Kurta',
              variantName: 'Size L',
              unitType: 'PIECE',
              quantity: '1',
              unitPriceMinor: '89900',
              lineSubtotalMinor: '89900',
              availableQuantity: '10',
              isAvailable: true,
              unavailableReason: null,
            },
          ],
        },
      ],
    };

    const cartHtml = renderToStaticMarkup(
      <CartView
        cart={multiCart}
        loading={false}
        onUpdateQty={() => undefined}
        onRemoveItem={() => undefined}
        onClearCart={() => undefined}
        onProceedCheckout={() => undefined}
      />,
    );
    expect(cartHtml).toContain('Unified Multi-Seller Cart');
    expect(cartHtml).toContain('2 separate sellers/branches');
    expect(cartHtml).toContain('₹1149.00');

    const checkoutHtml = renderToStaticMarkup(
      <UnifiedCheckoutView
        cart={multiCart}
        addresses={[]}
        selectedAddress={null}
        paymentMethod={PaymentMethodType.COD}
        preview={null}
        submitting={false}
        confirmedOrder={null}
        onSelectAddress={() => undefined}
        onPaymentMethodChange={() => undefined}
        onCreateAddress={async () => undefined}
        onSetDefaultAddress={async () => undefined}
        onDeleteAddress={async () => undefined}
        onRefreshPreview={() => undefined}
        onPlaceOrder={() => undefined}
        onTrackOrder={() => undefined}
      />,
    );
    expect(checkoutHtml).toContain('Cash on Delivery (COD)');
    expect(checkoutHtml).toContain('Local Dev Mock Only');

    const trackingData: UnifiedOrderTrackingResponse = {
      orderGroupId: 'og-1',
      orderGroupCode: 'DC-OG-001',
      overallStatus: 'IN_PROGRESS',
      paymentMethod: PaymentMethodType.COD,
      paymentStatus: 'PENDING',
      grandTotalMinor: '122900',
      separateDeliveriesCount: 2,
      honestDeliveryNotice: 'This order consists of 2 separate deliveries.',
      liveLocationSupported: false,
      pollingRecommendedIntervalMs: 15000,
      refunds: [],
      deliveries: [
        {
          sellerOrderId: 'so-1',
          sellerOrderCode: 'DC-SO-1',
          sellerId: 'seller-a',
          sellerName: 'Ballari Spice Kitchen',
          businessCategory: BusinessCategory.FOOD,
          fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
          sellerOrderStatus: 'PREPARING',
          prepEstimateMinutes: 20,
          itemSubtotalMinor: '25000',
          deliveryFeeMinor: '3500',
          codPayableOnDeliveryMinor: '28500',
          promisedEtaAt: null,
          items: [],
          localDelivery: {
            deliveryJobId: 'dj-1',
            status: 'ASSIGNED',
            riderAssigned: true,
            liveLocationAvailable: false,
            trackingNotice: 'Status-based tracking active.',
            deliveredAt: null,
            failureReason: null,
          },
          courierShipment: null,
          orderTimeline: [],
        },
        {
          sellerOrderId: 'so-2',
          sellerOrderCode: 'DC-SO-2',
          sellerId: 'seller-b',
          sellerName: 'Deccan Fashion House',
          businessCategory: BusinessCategory.FASHION,
          fulfilmentMode: FulfilmentMode.THIRD_PARTY_SHIPPING,
          sellerOrderStatus: 'DISPATCHED',
          prepEstimateMinutes: null,
          itemSubtotalMinor: '89900',
          deliveryFeeMinor: '4500',
          codPayableOnDeliveryMinor: '94400',
          promisedEtaAt: null,
          items: [],
          localDelivery: null,
          courierShipment: {
            shipmentId: 'ship-1',
            carrierCode: 'MOCK_EXPRESS_AIR',
            awbNumber: 'MOCKAIR1234',
            normalizedStatus: 'IN_TRANSIT',
            trackingUrl: null,
            estimatedDeliveryAt: null,
            isMockShipment: true,
            timeline: [],
          },
          orderTimeline: [],
        },
      ],
    };

    const trackingHtml = renderToStaticMarkup(
      <UnifiedTrackingView
        tracking={trackingData}
        loading={false}
        onBack={() => undefined}
        onRefresh={() => undefined}
        onCancelDelivery={async () => undefined}
      />,
    );
    expect(trackingHtml).toContain('Delivery 1 of 2');
    expect(trackingHtml).toContain('Delivery 2 of 2');
    expect(trackingHtml).toContain('MOCKAIR1234');
    expect(trackingHtml).toContain('Status-based tracking active');

    const ordersHtml = renderToStaticMarkup(
      <OrderHistoryView orders={[]} loading={false} onSelectOrder={() => undefined} />,
    );
    expect(ordersHtml).toContain('My Orders');

    const notifHtml = renderToStaticMarkup(
      <NotificationsView
        notifications={[
          {
            id: 'n-1',
            category: CustomerNotificationCategory.ORDER_CONFIRMATION,
            title: 'Order DC-OG-001 Confirmed',
            body: 'Two separate deliveries scheduled.',
            orderGroupId: 'og-1',
            sellerOrderId: null,
            shipmentId: null,
            actionRoute: '/orders/og-1',
            isRead: false,
            readAt: null,
            isMockPush: true,
            createdAt: '2026-12-28T18:00:00Z',
          },
        ]}
        unreadCount={1}
        onMarkRead={() => undefined}
        onMarkAllRead={() => undefined}
        onOpenOrder={() => undefined}
      />,
    );
    expect(notifHtml).toContain('Order DC-OG-001 Confirmed');
    expect(notifHtml).toContain('Mark All Read');

    const appHtml = renderToStaticMarkup(<App initialRoute="home" />);
    expect(appHtml).toContain('DeliveryCaptain');
    expect(appHtml).toContain('Sign In');
  });
});
