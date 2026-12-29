import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { PaymentMethodType } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import {
  CustomerMobileApiClient,
  CustomerMobileApiError,
  MobileCustomerAddress,
  MobileCustomerCart,
  MobileCustomerNotification,
  MobileCustomerSession,
  MobileHomeFeed,
  MobileOrderSummary,
  MobileStorefrontProduct,
  MobileUnifiedTracking,
} from './api/customerMobileApi';
import { MockCustomerPushAdapter } from './notifications/customerChannels';
import {
  AccountAndNotificationsScreen,
  CartAndCheckoutScreen,
  CustomerMobileAuthScreen,
  HomeScreen,
  OrdersAndTrackingScreen,
  ProductDetailScreen,
} from './screens/CustomerMobileScreens';
import { CustomerAndroidRoute, resolveGuardedRoute } from './screens/screenRegistry';
import {
  clearCustomerTokens,
  loadCustomerTokens,
  saveCustomerTokens,
} from './storage/secureTokens';

export function App() {
  const api = useMemo(() => new CustomerMobileApiClient(), []);
  const pushAdapter = useMemo(() => new MockCustomerPushAdapter('granted'), []);

  const [route, setRoute] = useState<CustomerAndroidRoute>('HOME');
  const [session, setSession] = useState<MobileCustomerSession | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [feed, setFeed] = useState<MobileHomeFeed | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<MobileStorefrontProduct | null>(null);
  const [cart, setCart] = useState<MobileCustomerCart | null>(null);
  const [addresses, setAddresses] = useState<MobileCustomerAddress[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>(PaymentMethodType.COD);
  const [orders, setOrders] = useState<MobileOrderSummary[]>([]);
  const [tracking, setTracking] = useState<MobileUnifiedTracking | null>(null);
  const [notifications, setNotifications] = useState<MobileCustomerNotification[]>([]);
  const [pushNotice, setPushNotice] = useState<string | null>(null);

  useEffect(() => {
    void loadCustomerTokens().then((tokens) => {
      if (tokens) api.setTokens(tokens.accessToken, tokens.refreshToken);
    });
    void api
      .getHomeFeed('Ballari', '583101')
      .then(setFeed)
      .catch((err: unknown) => {
        setErrorBanner(
          err instanceof CustomerMobileApiError ? err.message : 'Unable to connect to server.',
        );
      });
  }, [api]);

  function navigate(target: CustomerAndroidRoute) {
    setErrorBanner(null);
    setRoute(resolveGuardedRoute(target, Boolean(session)));
  }

  return (
    <SafeAreaView style={styles.root}>
      {errorBanner ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{errorBanner}</Text>
        </View>
      ) : null}

      <View style={styles.body}>
        {route === 'HOME' || route === 'BROWSE' ? (
          <HomeScreen
            feed={feed}
            city="Ballari"
            pincode="583101"
            onSelectProduct={(p) => {
              setSelectedProduct(p);
              setRoute('PRODUCT_DETAIL');
            }}
            onOpenBrowse={() => navigate('BROWSE')}
          />
        ) : null}

        {route === 'PRODUCT_DETAIL' && selectedProduct ? (
          <ProductDetailScreen
            product={selectedProduct}
            onBack={() => navigate('HOME')}
            onAddToCart={(variantId) => {
              if (!session) {
                setRoute('AUTH');
                return;
              }
              void api
                .addToCart({
                  sellerId: selectedProduct.sellerId,
                  branchId: selectedProduct.branchId,
                  productId: selectedProduct.id,
                  variantId,
                  quantity: '1',
                })
                .then((res) => {
                  setCart(res.cart);
                  setRoute('CART');
                })
                .catch((err: unknown) =>
                  setErrorBanner(err instanceof Error ? err.message : 'Add to cart failed.'),
                );
            }}
          />
        ) : null}

        {route === 'CART' || route === 'CHECKOUT' ? (
          <CartAndCheckoutScreen
            cart={cart}
            addresses={addresses}
            paymentMethod={paymentMethod}
            onPaymentChange={setPaymentMethod}
            onPlaceOrder={() => {
              if (!cart || !addresses[0]) return;
              const items = cart.sellerGroups.flatMap((g) =>
                g.items.map((i) => ({
                  sellerId: i.sellerId,
                  branchId: i.branchId,
                  productId: i.productId,
                  variantId: i.variantId,
                  quantity: i.quantity,
                })),
              );
              void api
                .submitCheckout({
                  idempotencyKey: `android-ord-${Date.now()}`,
                  items,
                  deliveryAddress: addresses[0],
                  paymentMethod,
                })
                .then((res) => api.getUnifiedTracking(res.orderGroup.id))
                .then((t) => {
                  setTracking(t);
                  setRoute('ORDERS');
                })
                .catch((err: unknown) =>
                  setErrorBanner(err instanceof Error ? err.message : 'Checkout failed.'),
                );
            }}
          />
        ) : null}

        {route === 'ORDERS' || route === 'TRACKING' ? (
          <OrdersAndTrackingScreen
            orders={orders}
            tracking={tracking}
            onSelectOrder={(orderGroupId) =>
              void api.getUnifiedTracking(orderGroupId).then(setTracking)
            }
            onCloseTracking={() => setTracking(null)}
            onRefreshTracking={() => {
              if (tracking) void api.getUnifiedTracking(tracking.orderGroupId).then(setTracking);
            }}
          />
        ) : null}

        {route === 'ACCOUNT' || route === 'NOTIFICATIONS' ? (
          <AccountAndNotificationsScreen
            userFullName={session?.user.fullName ?? 'Customer'}
            notifications={notifications}
            pushPermissionNotice={pushNotice}
            onEnablePush={() => {
              void pushAdapter.requestNotificationPermission().then(async (perm) => {
                if (perm !== 'granted') {
                  setPushNotice('Notification permission denied.');
                  return;
                }
                const deviceId = 'android-cust-dev-1';
                const tokenRes = await pushAdapter.obtainPushToken(deviceId);
                if (tokenRes) {
                  await api.registerAndroidPushToken(deviceId, tokenRes.token);
                  setPushNotice('Registered with local mock push adapter (FCM not live).');
                }
              });
            }}
            onMarkRead={(id) => void api.markNotificationRead(id)}
            onLogout={() => {
              void api.logout();
              void clearCustomerTokens();
              setSession(null);
              setRoute('HOME');
            }}
          />
        ) : null}

        {route === 'AUTH' ? (
          <CustomerMobileAuthScreen
            onLogin={async (identifier, password) => {
              const deviceId = 'android-cust-dev-1';
              const s = await api.login(identifier, password, deviceId);
              await saveCustomerTokens({
                accessToken: s.accessToken,
                refreshToken: s.refreshToken,
                deviceId,
              });
              setSession(s);
              const [cRes, aRes, oRes, nRes] = await Promise.all([
                api.getCart(),
                api.listAddresses(),
                api.listOrders(),
                api.listNotifications(),
              ]);
              setCart(cRes.cart);
              setAddresses(aRes.addresses);
              setOrders(oRes.orders);
              setNotifications(nRes.notifications);
              setRoute('HOME');
            }}
          />
        ) : null}
      </View>

      <View style={styles.tabBar}>
        {(['HOME', 'BROWSE', 'CART', 'ORDERS', 'ACCOUNT'] as const).map((tab) => (
          <Pressable key={tab} style={styles.tabBtn} onPress={() => navigate(tab)}>
            <Text style={[styles.tabLabel, route === tab && styles.tabLabelActive]}>
              {tab === 'CART' ? `CART (${cart?.itemCount ?? 0})` : tab}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: dcColors.softGrey },
  body: { flex: 1 },
  errorBanner: { backgroundColor: '#FEE2E2', padding: 12 },
  errorText: { color: '#991B1B', fontSize: 13, fontWeight: '600' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: dcColors.white,
    borderTopWidth: 1,
    borderTopColor: '#DCE3EB',
    minHeight: 56,
  },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontSize: 11, fontWeight: '700', color: '#5D7083' },
  tabLabelActive: { color: dcColors.coral },
});
