export interface CustomerAndroidNotificationChannel {
  id: string;
  name: string;
  importance: 'HIGH' | 'DEFAULT' | 'LOW';
  sound: boolean;
  vibration: boolean;
  description: string;
}

export const CUSTOMER_ANDROID_NOTIFICATION_CHANNELS: readonly CustomerAndroidNotificationChannel[] =
  [
    {
      id: 'customer_order_updates',
      name: 'Order Confirmations & Status',
      importance: 'HIGH',
      sound: true,
      vibration: true,
      description: 'Order placement, seller acceptance, preparation, and cancellation updates.',
    },
    {
      id: 'customer_delivery_alerts',
      name: 'Delivery & Courier Tracking',
      importance: 'HIGH',
      sound: true,
      vibration: true,
      description: 'Rider assignment, out-for-delivery alerts, courier scans, and delivery completion.',
    },
    {
      id: 'customer_refunds_account',
      name: 'Refunds & Account Notices',
      importance: 'DEFAULT',
      sound: true,
      vibration: false,
      description: 'Refund updates, payment confirmations, and security notices.',
    },
  ] as const;

export type AndroidPermissionStatus = 'granted' | 'denied' | 'undetermined';

export interface CustomerPushProviderAdapter {
  readonly providerName: string;
  readonly isMock: boolean;
  requestNotificationPermission(): Promise<AndroidPermissionStatus>;
  obtainPushToken(deviceId: string): Promise<{ token: string; isMockToken: boolean } | null>;
}

/**
 * Provider-independent Mock Push Adapter for Local Development.
 * Firebase / FCM is not configured in local dev; this adapter cleanly demonstrates the
 * registration contract without falsely claiming real FCM delivery.
 */
export class MockCustomerPushAdapter implements CustomerPushProviderAdapter {
  readonly providerName = 'MOCK_CUSTOMER_PUSH_ADAPTER_LOCAL_ONLY';
  readonly isMock = true;

  constructor(private permissionStatus: AndroidPermissionStatus = 'granted') {}

  async requestNotificationPermission(): Promise<AndroidPermissionStatus> {
    return this.permissionStatus;
  }

  async obtainPushToken(deviceId: string): Promise<{ token: string; isMockToken: boolean } | null> {
    if (this.permissionStatus !== 'granted') return null;
    return {
      token: `mock-android-push-token-${deviceId}`,
      isMockToken: true,
    };
  }
}

export const CUSTOMER_NOTIFICATION_PERMISSION_RATIONALE = {
  title: 'Stay Updated on Your Deliveries',
  body: 'Allow DeliveryCaptain notifications to receive order confirmations, rider arrival alerts, third-party shipment scans, and refund updates. You can turn this off anytime in Account settings.',
  allowLabel: 'Allow Notifications',
  skipLabel: 'Not Now',
} as const;
