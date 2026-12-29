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
    'FATAL: Rider Android production build requires a valid HTTPS EXPO_PUBLIC_DC_API_URL.',
  );
}

const config: ExpoConfig = {
  name: 'DeliveryCaptain Rider',
  slug: 'deliverycaptain-rider',
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  scheme: 'deliverycaptain-rider',
  newArchEnabled: true,
  android: {
    package: 'in.qelvora.deliverycaptain.rider',
    versionCode: 1,
    adaptiveIcon: {
      backgroundColor: '#173B57',
    },
    // Background location requires Prominent Disclosure + Play Store review before activation.
    permissions: [
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.CAMERA',
    ],
  },
  plugins: [
    'expo-dev-client',
    'expo-secure-store',
    'expo-sqlite',
    './plugins/withDeliveryCaptainAndroid.js',
  ],
  extra: {
    apiBaseUrl,
    phaseStatus: 'PHASE_13_RELEASE_CANDIDATE',
  },
};

export default config;
