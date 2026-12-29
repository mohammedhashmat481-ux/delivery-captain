export type CustomerAndroidRoute =
  | 'HOME'
  | 'BROWSE'
  | 'PRODUCT_DETAIL'
  | 'CART'
  | 'ADDRESSES'
  | 'CHECKOUT'
  | 'ORDERS'
  | 'TRACKING'
  | 'NOTIFICATIONS'
  | 'ACCOUNT'
  | 'AUTH';

export interface CustomerScreenDescriptor {
  route: CustomerAndroidRoute;
  title: string;
  requiresAuth: boolean;
  bottomTab: 'HOME' | 'BROWSE' | 'CART' | 'ORDERS' | 'ACCOUNT' | null;
}

/**
 * Canonical Customer Android Screen Registry.
 * Strictly isolated from Rider Android screens, roles, and navigation.
 */
export const CUSTOMER_ANDROID_SCREENS: readonly CustomerScreenDescriptor[] = [
  { route: 'HOME', title: 'DeliveryCaptain Home', requiresAuth: false, bottomTab: 'HOME' },
  { route: 'BROWSE', title: 'Browse & Search', requiresAuth: false, bottomTab: 'BROWSE' },
  { route: 'PRODUCT_DETAIL', title: 'Product Details', requiresAuth: false, bottomTab: null },
  { route: 'CART', title: 'Unified Cart', requiresAuth: true, bottomTab: 'CART' },
  { route: 'ADDRESSES', title: 'Delivery Addresses', requiresAuth: true, bottomTab: null },
  { route: 'CHECKOUT', title: 'Unified Checkout', requiresAuth: true, bottomTab: null },
  { route: 'ORDERS', title: 'My Orders', requiresAuth: true, bottomTab: 'ORDERS' },
  { route: 'TRACKING', title: 'Order Tracking', requiresAuth: true, bottomTab: null },
  { route: 'NOTIFICATIONS', title: 'Notifications', requiresAuth: true, bottomTab: null },
  { route: 'ACCOUNT', title: 'My Account & Support', requiresAuth: true, bottomTab: 'ACCOUNT' },
  { route: 'AUTH', title: 'Customer Sign In', requiresAuth: false, bottomTab: null },
] as const;

export function resolveGuardedRoute(
  requested: CustomerAndroidRoute,
  isAuthenticated: boolean,
): CustomerAndroidRoute {
  const desc = CUSTOMER_ANDROID_SCREENS.find((s) => s.route === requested);
  if (desc?.requiresAuth && !isAuthenticated) {
    return 'AUTH';
  }
  return requested;
}
