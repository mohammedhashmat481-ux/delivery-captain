import * as SecureStore from 'expo-secure-store';

const ACCESS_TOKEN_KEY = 'dc_rider_access_token';
const REFRESH_TOKEN_KEY = 'dc_rider_refresh_token';
const DEVICE_ID_KEY = 'dc_rider_device_id';

export interface SecureTokenBundle {
  accessToken: string;
  refreshToken: string;
  deviceId: string;
}

/**
 * Hardware-backed Android Keystore token storage via expo-secure-store.
 * NEVER stores authentication tokens in plaintext AsyncStorage.
 */
export async function saveSecureTokens(bundle: SecureTokenBundle): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(ACCESS_TOKEN_KEY, bundle.accessToken),
    SecureStore.setItemAsync(REFRESH_TOKEN_KEY, bundle.refreshToken),
    SecureStore.setItemAsync(DEVICE_ID_KEY, bundle.deviceId),
  ]);
}

export async function loadSecureTokens(): Promise<SecureTokenBundle | null> {
  const [accessToken, refreshToken, deviceId] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
    SecureStore.getItemAsync(DEVICE_ID_KEY),
  ]);
  if (!accessToken || !refreshToken || !deviceId) return null;
  return { accessToken, refreshToken, deviceId };
}

export async function clearSecureTokens(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]);
}
