import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BusinessCategory, PaymentMethodType } from '@dc/shared-types';
import {
  CheckoutPreviewResult,
  CustomerAddress,
  CustomerApiClient,
  CustomerApiError,
  CustomerAuthSession,
  CustomerCartState,
  CustomerNotificationItem,
  CustomerOrderSummary,
  CustomerProfile,
  StorefrontHomeFeed,
  StorefrontProduct,
  StorefrontSeller,
  UnifiedOrderTrackingResponse,
} from './api/customerApi';
import { CartView, UnifiedCheckoutView } from './components/CartCheckoutViews';
import { CustomerAuthView } from './components/CustomerAuthView';
import {
  CustomerAccountView,
  NotificationsView,
  OrderHistoryView,
  UnifiedTrackingView,
} from './components/OrdersTrackingAccountViews';
import {
  CatalogBrowseView,
  CustomerHomeView,
  ProductDetailView,
} from './components/StorefrontViews';

export type CustomerWebRoute =
  | 'home'
  | 'browse'
  | 'product'
  | 'cart'
  | 'checkout'
  | 'orders'
  | 'tracking'
  | 'notifications'
  | 'account'
  | 'auth';

export interface AppProps {
  apiClient?: CustomerApiClient;
  initialRoute?: CustomerWebRoute;
  initialSession?: CustomerAuthSession | null;
}

export function App({ apiClient, initialRoute = 'home', initialSession = null }: AppProps) {
  const api = useMemo(() => apiClient ?? new CustomerApiClient(), [apiClient]);
  const [route, setRoute] = useState<CustomerWebRoute>(initialRoute);
  const [session, setSession] = useState<CustomerAuthSession | null>(initialSession);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerInfo, setBannerInfo] = useState<string | null>(null);

  const [city, setCity] = useState('Ballari');
  const [pincode, setPincode] = useState('583101');
  const [homeFeed, setHomeFeed] = useState<StorefrontHomeFeed | null>(null);
  const [homeLoading, setHomeLoading] = useState(false);

  const [browseProducts, setBrowseProducts] = useState<StorefrontProduct[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVertical, setSelectedVertical] = useState<BusinessCategory | ''>('');
  const [sortBy, setSortBy] = useState<'name' | 'price'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [inStockOnly, setInStockOnly] = useState(false);

  const [selectedProduct, setSelectedProduct] = useState<StorefrontProduct | null>(null);
  const [selectedSellerBranches, setSelectedSellerBranches] = useState<
    StorefrontSeller['branches']
  >([]);

  const [cart, setCart] = useState<CustomerCartState | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<CustomerAddress | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>(PaymentMethodType.COD);
  const [checkoutPreview, setCheckoutPreview] = useState<CheckoutPreviewResult | null>(null);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<CustomerOrderSummary | null>(null);
  const checkoutAttemptKeyRef = useRef<string | null>(null);

  const [orders, setOrders] = useState<CustomerOrderSummary[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [activeTracking, setActiveTracking] = useState<UnifiedOrderTrackingResponse | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);

  const [notifications, setNotifications] = useState<CustomerNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);

  const loadHome = useCallback(
    async (c = city, pin = pincode) => {
      setHomeLoading(true);
      setBannerError(null);
      try {
        const data = await api.getHomeFeed({ city: c || undefined, pincode: pin || undefined });
        setHomeFeed(data);
      } catch (err) {
        setBannerError(
          err instanceof CustomerApiError ? err.message : 'Unable to load DeliveryCaptain storefront.',
        );
      } finally {
        setHomeLoading(false);
      }
    },
    [api, city, pincode],
  );

  const loadAuthenticatedState = useCallback(async () => {
    if (!session) return;
    try {
      const [cartRes, addrRes, notifRes, profRes] = await Promise.all([
        api.getCart(),
        api.listAddresses(),
        api.listNotifications(),
        api.getProfile(),
      ]);
      setCart(cartRes.cart);
      setAddresses(addrRes.addresses);
      setSelectedAddress(
        addrRes.addresses.find((a) => a.isDefault) ?? addrRes.addresses[0] ?? null,
      );
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unreadCount);
      setProfile(profRes.profile);
    } catch (err) {
      if (err instanceof CustomerApiError && err.statusCode === 401) {
        setSession(null);
        setRoute('auth');
      }
    }
  }, [api, session]);

  useEffect(() => {
    if (initialSession) {
      api.setTokens(initialSession.accessToken, initialSession.refreshToken);
    }
  }, [api, initialSession]);

  useEffect(() => {
    void loadHome();
  }, [loadHome]);

  useEffect(() => {
    if (session) {
      void loadAuthenticatedState();
    }
  }, [session, loadAuthenticatedState]);

  const runBrowseSearch = useCallback(
    async (opts: {
      searchQuery: string;
      selectedVertical: BusinessCategory | '';
      sortBy: 'name' | 'price';
      sortOrder: 'asc' | 'desc';
      inStockOnly: boolean;
    }) => {
      setBrowseLoading(true);
      try {
        const res = await api.searchProducts({
          search: opts.searchQuery || undefined,
          vertical: opts.selectedVertical || undefined,
          city: city || undefined,
          pincode: pincode || undefined,
          sortBy: opts.sortBy,
          sortOrder: opts.sortOrder,
          inStockOnly: opts.inStockOnly,
        });
        setBrowseProducts(res.products);
      } catch (err) {
        setBannerError(err instanceof CustomerApiError ? err.message : 'Search failed.');
      } finally {
        setBrowseLoading(false);
      }
    },
    [api, city, pincode],
  );

  async function openProduct(product: StorefrontProduct) {
    setSelectedProduct(product);
    setRoute('product');
    try {
      const detail = await api.getProductDetail(product.id);
      setSelectedProduct(detail.product);
      setSelectedSellerBranches(detail.sellerBranches);
    } catch {
      setSelectedSellerBranches([]);
    }
  }

  async function addToCartItem(input: {
    sellerId: string;
    branchId: string;
    productId: string;
    variantId: string;
    quantity: string;
  }) {
    if (!session) {
      setBannerInfo('Sign in to add items to your unified DeliveryCaptain cart.');
      setRoute('auth');
      return;
    }
    setBannerError(null);
    try {
      const res = await api.addToCart(input);
      setCart(res.cart);
      setBannerInfo('Added to cart.');
    } catch (err) {
      setBannerError(err instanceof CustomerApiError ? err.message : 'Could not add item to cart.');
    }
  }

  async function refreshCheckoutPreview(addr = selectedAddress, pm = paymentMethod) {
    if (!cart || !addr) return;
    const flatItems = cart.sellerGroups.flatMap((g) =>
      g.items.map((i) => ({
        sellerId: i.sellerId,
        branchId: i.branchId,
        productId: i.productId,
        variantId: i.variantId,
        quantity: i.quantity,
      })),
    );
    if (flatItems.length === 0) return;
    try {
      const preview = await api.previewCheckout({
        items: flatItems,
        deliveryAddress: {
          recipientName: addr.recipientName,
          phoneE164: addr.phoneE164,
          addressLine1: addr.addressLine1,
          addressLine2: addr.addressLine2,
          landmark: addr.landmark,
          city: addr.city,
          stateCode: addr.stateCode,
          pincode: addr.pincode,
          countryCode: addr.countryCode,
        },
        paymentMethod: pm,
        deliveryInstructions: addr.deliveryInstructions,
      });
      setCheckoutPreview(preview);
    } catch (err) {
      setBannerError(
        err instanceof CustomerApiError ? err.message : 'Could not preview checkout totals.',
      );
    }
  }

  async function placeUnifiedOrder() {
    if (!cart || !selectedAddress || placingOrder) return;
    setPlacingOrder(true);
    setBannerError(null);
    try {
      const flatItems = cart.sellerGroups.flatMap((g) =>
        g.items.map((i) => ({
          sellerId: i.sellerId,
          branchId: i.branchId,
          productId: i.productId,
          variantId: i.variantId,
          quantity: i.quantity,
        })),
      );
      // OPEN-008 fix: pin idempotency key per checkout attempt so retries/double-submits deduplicate
      if (!checkoutAttemptKeyRef.current) {
        const randomPart =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${performance.now().toString(36).replace('.', '')}`;
        checkoutAttemptKeyRef.current = `web-ord-${randomPart}`;
      }
      const idempotencyKey = checkoutAttemptKeyRef.current;
      const res = await api.submitCheckout({
        idempotencyKey,
        items: flatItems,
        deliveryAddress: {
          recipientName: selectedAddress.recipientName,
          phoneE164: selectedAddress.phoneE164,
          addressLine1: selectedAddress.addressLine1,
          addressLine2: selectedAddress.addressLine2,
          landmark: selectedAddress.landmark,
          city: selectedAddress.city,
          stateCode: selectedAddress.stateCode,
          pincode: selectedAddress.pincode,
          countryCode: selectedAddress.countryCode,
        },
        paymentMethod,
        deliveryInstructions: selectedAddress.deliveryInstructions,
      });
      checkoutAttemptKeyRef.current = null;
      setConfirmedOrder(res.orderGroup);
      setCheckoutPreview(null);
      await loadAuthenticatedState();
    } catch (err) {
      setBannerError(err instanceof CustomerApiError ? err.message : 'Order placement failed.');
    } finally {
      setPlacingOrder(false);
    }
  }

  async function openOrderTracking(orderGroupId: string) {
    setRoute('tracking');
    setTrackingLoading(true);
    try {
      const data = await api.getUnifiedOrderTracking(orderGroupId);
      setActiveTracking(data);
    } catch (err) {
      setBannerError(err instanceof CustomerApiError ? err.message : 'Could not load tracking.');
    } finally {
      setTrackingLoading(false);
    }
  }

  async function openOrders() {
    if (!session) {
      setRoute('auth');
      return;
    }
    setRoute('orders');
    setOrdersLoading(true);
    try {
      const res = await api.listOrders();
      setOrders(res.orders);
    } catch (err) {
      setBannerError(err instanceof CustomerApiError ? err.message : 'Could not load orders.');
    } finally {
      setOrdersLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-[#122333]">
      <header className="sticky top-0 z-20 border-b border-[#DCE3EB] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => setRoute('home')}
            className="flex items-center gap-2 text-left"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#173B57] text-sm font-black text-white">
              DC
            </span>
            <div>
              <p className="text-base font-extrabold leading-none text-[#173B57]">
                DeliveryCaptain
              </p>
              <p className="text-[11px] font-medium text-slate-500">
                Delivering to {city || 'All Areas'} {pincode ? `(${pincode})` : ''}
              </p>
            </div>
          </button>

          <nav aria-label="Primary customer navigation" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRoute('home')}
              className={`rounded-lg px-3 py-2 ${route === 'home' ? 'bg-[#173B57] text-white' : 'text-[#173B57] hover:bg-[#F5F7FA]'}`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => {
                setRoute('browse');
                void runBrowseSearch({
                  searchQuery,
                  selectedVertical,
                  sortBy,
                  sortOrder,
                  inStockOnly,
                });
              }}
              className={`rounded-lg px-3 py-2 ${route === 'browse' ? 'bg-[#173B57] text-white' : 'text-[#173B57] hover:bg-[#F5F7FA]'}`}
            >
              Browse
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!session) {
                  setRoute('auth');
                  return;
                }
                setRoute('cart');
                setCartLoading(true);
                try {
                  const res = await api.getCart();
                  setCart(res.cart);
                } finally {
                  setCartLoading(false);
                }
              }}
              className={`rounded-lg px-3 py-2 ${route === 'cart' ? 'bg-[#FF7043] text-white' : 'bg-[#FF7043]/15 text-[#C8431B]'}`}
            >
              Cart ({cart?.itemCount ?? 0})
            </button>
            <button
              type="button"
              onClick={() => void openOrders()}
              className={`rounded-lg px-3 py-2 ${route === 'orders' || route === 'tracking' ? 'bg-[#173B57] text-white' : 'text-[#173B57] hover:bg-[#F5F7FA]'}`}
            >
              Orders
            </button>
            <button
              type="button"
              onClick={() => {
                if (!session) {
                  setRoute('auth');
                  return;
                }
                setRoute('notifications');
              }}
              className={`rounded-lg px-3 py-2 ${route === 'notifications' ? 'bg-[#173B57] text-white' : 'text-[#173B57] hover:bg-[#F5F7FA]'}`}
            >
              Alerts {unreadCount > 0 ? `(${unreadCount})` : ''}
            </button>
            {session ? (
              <button
                type="button"
                onClick={() => setRoute('account')}
                className={`rounded-lg px-3 py-2 ${route === 'account' ? 'bg-[#173B57] text-white' : 'border border-[#DCE3EB] text-[#173B57]'}`}
              >
                {session.user.fullName}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setRoute('auth')}
                className="rounded-lg bg-[#FF7043] px-3.5 py-2 text-white hover:bg-[#e65e33]"
              >
                Sign In
              </button>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {bannerError ? (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
          >
            <span>{bannerError}</span>
            <button type="button" onClick={() => setBannerError(null)} className="text-xs font-bold">
              Dismiss
            </button>
          </div>
        ) : null}

        {bannerInfo ? (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-[#249B65]/30 bg-[#249B65]/10 px-4 py-2.5 text-sm text-[#173B57]">
            <span>{bannerInfo}</span>
            <button type="button" onClick={() => setBannerInfo(null)} className="text-xs font-bold">
              OK
            </button>
          </div>
        ) : null}

        {route === 'home' ? (
          <CustomerHomeView
            feed={homeFeed}
            loading={homeLoading}
            error={null}
            city={city}
            pincode={pincode}
            onLocationChange={(c, p) => {
              setCity(c);
              setPincode(p);
              void loadHome(c, p);
            }}
            onSearchSubmit={(q) => {
              setSearchQuery(q);
              setRoute('browse');
              void runBrowseSearch({
                searchQuery: q,
                selectedVertical,
                sortBy,
                sortOrder,
                inStockOnly,
              });
            }}
            onSelectVertical={(v) => {
              setSelectedVertical(v);
              setRoute('browse');
              void runBrowseSearch({
                searchQuery,
                selectedVertical: v,
                sortBy,
                sortOrder,
                inStockOnly,
              });
            }}
            onOpenSeller={(sellerId) => {
              setRoute('browse');
              setBrowseLoading(true);
              void api
                .getSellerDetail(sellerId)
                .then((res) => setBrowseProducts(res.products))
                .finally(() => setBrowseLoading(false));
            }}
            onOpenProduct={(p) => void openProduct(p)}
            onQuickAdd={(p) => {
              const firstVar = p.variants.find((v) => v.isInStock) ?? p.variants[0];
              if (!firstVar) return;
              void addToCartItem({
                sellerId: p.sellerId,
                branchId: p.branchId,
                productId: p.id,
                variantId: firstVar.id,
                quantity: '1',
              });
            }}
          />
        ) : null}

        {route === 'browse' ? (
          <CatalogBrowseView
            products={browseProducts}
            loading={browseLoading}
            searchQuery={searchQuery}
            selectedVertical={selectedVertical}
            sortBy={sortBy}
            sortOrder={sortOrder}
            inStockOnly={inStockOnly}
            onFiltersChange={(next) => {
              setSearchQuery(next.searchQuery);
              setSelectedVertical(next.selectedVertical);
              setSortBy(next.sortBy);
              setSortOrder(next.sortOrder);
              setInStockOnly(next.inStockOnly);
              void runBrowseSearch(next);
            }}
            onOpenProduct={(p) => void openProduct(p)}
            onQuickAdd={(p) => {
              const firstVar = p.variants.find((v) => v.isInStock) ?? p.variants[0];
              if (!firstVar) return;
              void addToCartItem({
                sellerId: p.sellerId,
                branchId: p.branchId,
                productId: p.id,
                variantId: firstVar.id,
                quantity: '1',
              });
            }}
          />
        ) : null}

        {route === 'product' && selectedProduct ? (
          <ProductDetailView
            product={selectedProduct}
            sellerBranches={selectedSellerBranches}
            onBack={() => setRoute('browse')}
            onAddToCart={addToCartItem}
          />
        ) : null}

        {route === 'cart' ? (
          <CartView
            cart={cart}
            loading={cartLoading}
            onUpdateQty={(id, q) =>
              void api.updateCartItem(id, q).then((res) => setCart(res.cart))
            }
            onRemoveItem={(id) => void api.removeCartItem(id).then((res) => setCart(res.cart))}
            onClearCart={() => void api.clearCart().then((res) => setCart(res.cart))}
            onProceedCheckout={() => {
              checkoutAttemptKeyRef.current = null;
              setConfirmedOrder(null);
              setRoute('checkout');
              void refreshCheckoutPreview();
            }}
          />
        ) : null}

        {route === 'checkout' ? (
          <UnifiedCheckoutView
            cart={cart}
            addresses={addresses}
            selectedAddress={selectedAddress}
            paymentMethod={paymentMethod}
            preview={checkoutPreview}
            submitting={placingOrder}
            confirmedOrder={confirmedOrder}
            onSelectAddress={(addr) => {
              checkoutAttemptKeyRef.current = null;
              setSelectedAddress(addr);
              void refreshCheckoutPreview(addr, paymentMethod);
            }}
            onPaymentMethodChange={(pm) => {
              checkoutAttemptKeyRef.current = null;
              setPaymentMethod(pm);
              void refreshCheckoutPreview(selectedAddress, pm);
            }}
            onCreateAddress={async (input) => {
              const created = await api.createAddress(input);
              const list = await api.listAddresses();
              setAddresses(list.addresses);
              setSelectedAddress(created.address);
              await refreshCheckoutPreview(created.address, paymentMethod);
            }}
            onSetDefaultAddress={async (id) => {
              await api.setDefaultAddress(id);
              const list = await api.listAddresses();
              setAddresses(list.addresses);
            }}
            onDeleteAddress={async (id) => {
              await api.deleteAddress(id);
              const list = await api.listAddresses();
              setAddresses(list.addresses);
            }}
            onRefreshPreview={() => void refreshCheckoutPreview()}
            onPlaceOrder={() => void placeUnifiedOrder()}
            onTrackOrder={(orderId) => void openOrderTracking(orderId)}
          />
        ) : null}

        {route === 'orders' ? (
          <OrderHistoryView
            orders={orders}
            loading={ordersLoading}
            onSelectOrder={(orderId) => void openOrderTracking(orderId)}
          />
        ) : null}

        {route === 'tracking' ? (
          <UnifiedTrackingView
            tracking={activeTracking}
            loading={trackingLoading}
            onBack={() => void openOrders()}
            onRefresh={() => {
              if (activeTracking) void openOrderTracking(activeTracking.orderGroupId);
            }}
            onCancelDelivery={async (orderGroupId, sellerOrderId) => {
              await api.cancelOrder(orderGroupId, 'Cancelled by customer', sellerOrderId);
              await openOrderTracking(orderGroupId);
            }}
          />
        ) : null}

        {route === 'notifications' ? (
          <NotificationsView
            notifications={notifications}
            unreadCount={unreadCount}
            onMarkRead={(id) =>
              void api.markNotificationRead(id).then((res) => {
                setUnreadCount(res.unreadCount);
                setNotifications((prev) =>
                  prev.map((item) => (item.id === id ? res.notification : item)),
                );
              })
            }
            onMarkAllRead={() =>
              void api.markAllNotificationsRead().then(() => {
                setUnreadCount(0);
                setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
              })
            }
            onOpenOrder={(orderGroupId) => void openOrderTracking(orderGroupId)}
          />
        ) : null}

        {route === 'account' ? (
          <CustomerAccountView
            profile={profile}
            addresses={addresses}
            onSaveProfile={async (patch) => {
              const res = await api.updateProfile(patch);
              setProfile(res.profile);
            }}
            onCreateAddress={async (input) => {
              await api.createAddress(input);
              const list = await api.listAddresses();
              setAddresses(list.addresses);
            }}
            onSetDefaultAddress={async (id) => {
              await api.setDefaultAddress(id);
              const list = await api.listAddresses();
              setAddresses(list.addresses);
            }}
            onDeleteAddress={async (id) => {
              await api.deleteAddress(id);
              const list = await api.listAddresses();
              setAddresses(list.addresses);
            }}
            onLogout={() => {
              void api.logout();
              setSession(null);
              setCart(null);
              setOrders([]);
              setNotifications([]);
              setUnreadCount(0);
              setRoute('home');
            }}
          />
        ) : null}

        {route === 'auth' ? (
          <CustomerAuthView
            api={api}
            onAuthenticated={(newSession) => {
              setSession(newSession);
              setBannerInfo(`Signed in as ${newSession.user.fullName}`);
              setRoute('home');
            }}
            onCancel={() => setRoute('home')}
          />
        ) : null}
      </main>
    </div>
  );
}
