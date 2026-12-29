import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { PaymentMethodType } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import {
  formatMobilePaiseInr,
  MobileCustomerAddress,
  MobileCustomerCart,
  MobileCustomerNotification,
  MobileHomeFeed,
  MobileOrderSummary,
  MobileStorefrontProduct,
  MobileUnifiedTracking,
} from '../api/customerMobileApi';
import { CUSTOMER_NOTIFICATION_PERMISSION_RATIONALE } from '../notifications/customerChannels';

export function HomeScreen({
  feed,
  city,
  pincode,
  onSelectProduct,
  onOpenBrowse,
}: {
  feed: MobileHomeFeed | null;
  city: string;
  pincode: string;
  onSelectProduct: (p: MobileStorefrontProduct) => void;
  onOpenBrowse: () => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.heroCard}>
        <Text style={styles.heroEyebrow}>DELIVERYCAPTAIN</Text>
        <Text style={styles.heroTitle}>Food, Grocery &amp; Marketplace Delivery</Text>
        <Text style={styles.heroSub}>
          Delivering to {city} ({pincode})
        </Text>
        <Pressable style={styles.ctaButton} onPress={onOpenBrowse}>
          <Text style={styles.ctaText}>Search Products &amp; Stores</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionTitle}>Categories</Text>
      {!feed || feed.categories.length === 0 ? (
        <Text style={styles.emptyText}>No categories published yet. Pull to refresh.</Text>
      ) : (
        <View style={styles.chipWrap}>
          {feed.categories.map((c) => (
            <Pressable key={c.id} style={styles.chip} onPress={onOpenBrowse}>
              <Text style={styles.chipText}>{c.name}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <Text style={styles.sectionTitle}>Popular Products</Text>
      {!feed || feed.popularProducts.length === 0 ? (
        <Text style={styles.emptyText}>No active products available for this area yet.</Text>
      ) : (
        feed.popularProducts.map((p) => (
          <Pressable key={p.id} style={styles.card} onPress={() => onSelectProduct(p)}>
            <Text style={styles.badgeText}>{p.fulfilmentLabel}</Text>
            <Text style={styles.cardTitle}>{p.name}</Text>
            <Text style={styles.cardMeta}>
              {p.sellerName} · {p.branchCity}
            </Text>
            <Text style={styles.priceText}>{formatMobilePaiseInr(p.baseSellingPriceMinor)}</Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

export function ProductDetailScreen({
  product,
  onBack,
  onAddToCart,
}: {
  product: MobileStorefrontProduct;
  onBack: () => void;
  onAddToCart: (variantId: string) => void;
}) {
  const [variantId, setVariantId] = useState(product.variants[0]?.id ?? '');
  const active = product.variants.find((v) => v.id === variantId) ?? product.variants[0];

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Pressable style={styles.secondaryButton} onPress={onBack}>
        <Text style={styles.secondaryButtonText}>← Back</Text>
      </Pressable>
      <View style={styles.card}>
        <Text style={styles.badgeText}>{product.fulfilmentLabel}</Text>
        <Text style={styles.screenTitle}>{product.name}</Text>
        <Text style={styles.cardMeta}>
          Sold by {product.sellerName} ({product.branchName})
        </Text>
        {product.description ? <Text style={styles.bodyText}>{product.description}</Text> : null}
        <Text style={styles.priceLarge}>
          {formatMobilePaiseInr(active?.sellingPriceMinor ?? product.baseSellingPriceMinor)}
        </Text>
        <View style={styles.chipWrap}>
          {product.variants.map((v) => (
            <Pressable
              key={v.id}
              style={[styles.chip, v.id === active?.id && styles.chipSelected]}
              onPress={() => setVariantId(v.id)}
            >
              <Text style={[styles.chipText, v.id === active?.id && styles.chipTextSelected]}>
                {v.name}
              </Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          disabled={!product.isPurchasable || !active?.isInStock}
          style={[styles.ctaButton, (!product.isPurchasable || !active?.isInStock) && styles.disabledBtn]}
          onPress={() => active && onAddToCart(active.id)}
        >
          <Text style={styles.ctaText}>
            {product.isPurchasable && active?.isInStock ? 'Add to Unified Cart' : 'Out of Stock'}
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

export function CartAndCheckoutScreen({
  cart,
  addresses,
  paymentMethod,
  onPaymentChange,
  onPlaceOrder,
}: {
  cart: MobileCustomerCart | null;
  addresses: MobileCustomerAddress[];
  paymentMethod: PaymentMethodType;
  onPaymentChange: (m: PaymentMethodType) => void;
  onPlaceOrder: () => void;
}) {
  if (!cart || cart.itemCount === 0) {
    return (
      <View style={styles.container}>
        <Text style={styles.screenTitle}>Your Cart is Empty</Text>
        <Text style={styles.emptyText}>
          Add products from one or multiple sellers for one unified checkout.
        </Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.screenTitle}>Unified Multi-Seller Cart</Text>
      {cart.multiDeliveryNotice ? (
        <View style={styles.infoBox}>
          <Text style={styles.infoText}>{cart.multiDeliveryNotice}</Text>
        </View>
      ) : null}

      {cart.sellerGroups.map((g) => (
        <View key={`${g.sellerId}-${g.branchId}`} style={styles.card}>
          <Text style={styles.cardTitle}>{g.sellerName}</Text>
          <Text style={styles.cardMeta}>
            {g.branchName} · {g.fulfilmentMode.replace(/_/g, ' ')}
          </Text>
          {g.items.map((item) => (
            <Text key={item.cartItemId} style={styles.bodyText}>
              {item.productName} × {item.quantity} — {formatMobilePaiseInr(item.lineSubtotalMinor)}
            </Text>
          ))}
        </View>
      ))}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Delivery Address</Text>
        <Text style={styles.bodyText}>
          {addresses[0]
            ? `${addresses[0].label}: ${addresses[0].addressLine1}, ${addresses[0].city} ${addresses[0].pincode}`
            : 'No saved address yet. Add a delivery address in Account.'}
        </Text>
        <View style={styles.chipWrap}>
          <Pressable
            style={[styles.chip, paymentMethod === PaymentMethodType.COD && styles.chipSelected]}
            onPress={() => onPaymentChange(PaymentMethodType.COD)}
          >
            <Text
              style={[
                styles.chipText,
                paymentMethod === PaymentMethodType.COD && styles.chipTextSelected,
              ]}
            >
              Cash on Delivery
            </Text>
          </Pressable>
          <Pressable
            style={[styles.chip, paymentMethod === PaymentMethodType.ONLINE && styles.chipSelected]}
            onPress={() => onPaymentChange(PaymentMethodType.ONLINE)}
          >
            <Text
              style={[
                styles.chipText,
                paymentMethod === PaymentMethodType.ONLINE && styles.chipTextSelected,
              ]}
            >
              Online (Dev Mock Only)
            </Text>
          </Pressable>
        </View>
        <Text style={styles.priceLarge}>Subtotal: {formatMobilePaiseInr(cart.itemsSubtotalMinor)}</Text>
        <Pressable
          disabled={!cart.canCheckout || addresses.length === 0}
          style={[styles.ctaButton, (!cart.canCheckout || addresses.length === 0) && styles.disabledBtn]}
          onPress={onPlaceOrder}
        >
          <Text style={styles.ctaText}>Place Unified Order</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

export function OrdersAndTrackingScreen({
  orders,
  tracking,
  onSelectOrder,
  onCloseTracking,
  onRefreshTracking,
}: {
  orders: MobileOrderSummary[];
  tracking: MobileUnifiedTracking | null;
  onSelectOrder: (orderGroupId: string) => void;
  onCloseTracking: () => void;
  onRefreshTracking: () => void;
}) {
  if (tracking) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <Pressable style={styles.secondaryButton} onPress={onCloseTracking}>
          <Text style={styles.secondaryButtonText}>← All Orders</Text>
        </Pressable>
        <View style={styles.card}>
          <Text style={styles.screenTitle}>{tracking.orderGroupCode}</Text>
          <Text style={styles.badgeText}>{tracking.overallStatus}</Text>
          <Text style={styles.bodyText}>{tracking.honestDeliveryNotice}</Text>
          <Pressable style={styles.secondaryButton} onPress={onRefreshTracking}>
            <Text style={styles.secondaryButtonText}>Refresh Status</Text>
          </Pressable>
        </View>
        {tracking.deliveries.map((d, i) => (
          <View key={d.sellerOrderId} style={styles.card}>
            <Text style={styles.badgeText}>
              Delivery {i + 1} of {tracking.separateDeliveriesCount} · {d.fulfilmentMode}
            </Text>
            <Text style={styles.cardTitle}>
              {d.sellerName} ({d.sellerOrderCode})
            </Text>
            <Text style={styles.bodyText}>Status: {d.sellerOrderStatus}</Text>
            <Text style={styles.bodyText}>
              COD on delivery: {formatMobilePaiseInr(d.codPayableOnDeliveryMinor)}
            </Text>
            {d.localDelivery ? (
              <Text style={styles.cardMeta}>
                Local Delivery: {d.localDelivery.status} · {d.localDelivery.trackingNotice}
              </Text>
            ) : null}
            {d.courierShipment ? (
              <Text style={styles.cardMeta}>
                Courier {d.courierShipment.carrierCode} (AWB {d.courierShipment.awbNumber}):{' '}
                {d.courierShipment.normalizedStatus}
              </Text>
            ) : null}
          </View>
        ))}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.screenTitle}>My Orders</Text>
      {orders.length === 0 ? (
        <Text style={styles.emptyText}>No orders yet.</Text>
      ) : (
        orders.map((o) => (
          <Pressable key={o.id} style={styles.card} onPress={() => onSelectOrder(o.id)}>
            <Text style={styles.cardTitle}>{o.orderGroupCode}</Text>
            <Text style={styles.cardMeta}>
              {o.status} · {o.separateDeliveriesCount} delivery group(s) · {o.paymentMethod}
            </Text>
            <Text style={styles.priceText}>{formatMobilePaiseInr(o.grandTotalMinor)}</Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

export function AccountAndNotificationsScreen({
  userFullName,
  notifications,
  pushPermissionNotice,
  onEnablePush,
  onMarkRead,
  onLogout,
}: {
  userFullName: string;
  notifications: MobileCustomerNotification[];
  pushPermissionNotice: string | null;
  onEnablePush: () => void;
  onMarkRead: (id: string) => void;
  onLogout: () => void;
}) {
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.screenTitle}>{userFullName}</Text>
        <Text style={styles.bodyText}>{CUSTOMER_NOTIFICATION_PERMISSION_RATIONALE.body}</Text>
        {pushPermissionNotice ? <Text style={styles.badgeText}>{pushPermissionNotice}</Text> : null}
        <Pressable style={styles.ctaButton} onPress={onEnablePush}>
          <Text style={styles.ctaText}>Enable Android Order Notifications</Text>
        </Pressable>
        <Pressable style={styles.secondaryButton} onPress={onLogout}>
          <Text style={styles.secondaryButtonText}>Sign Out</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionTitle}>Recent Notifications</Text>
      {notifications.length === 0 ? (
        <Text style={styles.emptyText}>No notifications yet.</Text>
      ) : (
        notifications.map((n) => (
          <Pressable key={n.id} style={styles.card} onPress={() => onMarkRead(n.id)}>
            <Text style={styles.badgeText}>
              {n.category.replace(/_/g, ' ')} {n.isRead ? '(Read)' : '(Unread)'}
            </Text>
            <Text style={styles.cardTitle}>{n.title}</Text>
            <Text style={styles.bodyText}>{n.body}</Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

export function CustomerMobileAuthScreen({
  onLogin,
}: {
  onLogin: (identifier: string, password: string) => Promise<void>;
}) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.screenTitle}>Sign In to DeliveryCaptain</Text>
        <TextInput
          value={identifier}
          onChangeText={setIdentifier}
          placeholder="Email or +91 mobile number"
          autoCapitalize="none"
          style={styles.input}
        />
        <TextInput
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          secureTextEntry
          style={styles.input}
        />
        <Pressable style={styles.ctaButton} onPress={() => void onLogin(identifier, password)}>
          <Text style={styles.ctaText}>Sign In</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  heroCard: { backgroundColor: dcColors.navy, borderRadius: 16, padding: 18 },
  heroEyebrow: { color: dcColors.coral, fontSize: 12, fontWeight: '700' },
  heroTitle: { color: dcColors.white, fontSize: 22, fontWeight: '800', marginTop: 4 },
  heroSub: { color: '#DCE3EB', fontSize: 13, marginTop: 4 },
  sectionTitle: { color: dcColors.navy, fontSize: 17, fontWeight: '700', marginTop: 8 },
  screenTitle: { color: dcColors.navy, fontSize: 20, fontWeight: '800', marginBottom: 6 },
  card: {
    backgroundColor: dcColors.white,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#DCE3EB',
    gap: 6,
  },
  cardTitle: { color: dcColors.navy, fontSize: 16, fontWeight: '700' },
  cardMeta: { color: '#4B5E71', fontSize: 13 },
  bodyText: { color: '#243748', fontSize: 14 },
  badgeText: { color: '#C8431B', fontSize: 11, fontWeight: '700' },
  priceText: { color: dcColors.navy, fontSize: 15, fontWeight: '800' },
  priceLarge: { color: dcColors.navy, fontSize: 20, fontWeight: '800', marginVertical: 4 },
  ctaButton: {
    backgroundColor: dcColors.coral,
    borderRadius: 12,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 8,
  },
  ctaText: { color: dcColors.white, fontSize: 15, fontWeight: '700' },
  disabledBtn: { backgroundColor: '#CBD5E1' },
  secondaryButton: {
    borderWidth: 1,
    borderColor: '#DCE3EB',
    backgroundColor: dcColors.white,
    borderRadius: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryButtonText: { color: dcColors.navy, fontSize: 14, fontWeight: '700' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: '#DCE3EB',
    backgroundColor: dcColors.white,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  chipSelected: { backgroundColor: dcColors.navy, borderColor: dcColors.navy },
  chipText: { color: dcColors.navy, fontSize: 13, fontWeight: '600' },
  chipTextSelected: { color: dcColors.white },
  infoBox: { backgroundColor: '#EBF2F7', borderRadius: 12, padding: 12 },
  infoText: { color: dcColors.navy, fontSize: 13 },
  emptyText: { color: '#5D7083', fontSize: 14 },
  input: {
    borderWidth: 1,
    borderColor: '#DCE3EB',
    borderRadius: 12,
    paddingHorizontal: 14,
    minHeight: 48,
    backgroundColor: dcColors.white,
    fontSize: 15,
  },
});
