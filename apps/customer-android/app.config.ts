import type { ExpoConfig } from 'expo/config';

declare const process: { env?: Record<string, string | undefined> };

const isProductionBuild = process.env?.DC_APP_ENV === 'production';
const apiBaseUrl =
  process.env?.EXPO_PUBLIC_DC_API_URL || 'http://10.0.2.2:5100/api/dc/v1';

if (
  isProductionBuild &&
  (!apiBaseUrl.startsWith('https://') ||
    apiBaseUrl.includes('10.0.2.2') ||
    apiBaseUrl.includes('REPLACE_PRODUCTION_DOMAIN'))
) {
  throw new Error(
    'FATAL: Customer Android production build requires a valid HTTPS EXPO_PUBLIC_DC_API_URL.',
  );
}

const config: ExpoConfig = {
  name: 'DeliveryCaptain',
  slug: 'deliverycaptain-customer',
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  scheme: 'deliverycaptain-customer',
  newArchEnabled: true,
  android: {
    package: 'in.qelvora.deliverycaptain.customer',
    versionCode: 1,
    adaptiveIcon: {
      backgroundColor: '#173B57',
    },
    // Customer app NEVER requests background location or rider-only permissions.
    permissions: [
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.ACCESS_COARSE_LOCATION',
    ],
  },
  plugins: [
    'expo-dev-client',
    'expo-secure-store',
    './plugins/withDeliveryCaptainCustomerAndroid.js',
  ],
  extra: {
    apiBaseUrl,
    pushProviderMode: isProductionBuild ? 'PROVIDER_CONFIG_PENDING' : 'MOCK_LOCAL_ADAPTER_ONLY',
    phaseStatus: 'PHASE_13_RELEASE_CANDIDATE',
  },
};

export default config;
