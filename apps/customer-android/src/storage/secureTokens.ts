import * as SecureStore from 'expo-secure-store';

export const CUSTOMER_ACCESS_TOKEN_KEY = 'dc_customer_access_token';
export const CUSTOMER_REFRESH_TOKEN_KEY = 'dc_customer_refresh_token';
export const CUSTOMER_DEVICE_ID_KEY = 'dc_customer_device_id';

export interface CustomerSecureTokenBundle {
  accessToken: string;
  refreshToken: string;
  deviceId: string;
}

export interface KeyValueSecureAdapter {
  setItemAsync(key: string, value: string): Promise<void>;
  getItemAsync(key: string): Promise<string | null>;
  deleteItemAsync(key: string): Promise<void>;
}

const defaultSecureStoreAdapter: KeyValueSecureAdapter = {
  setItemAsync: (k, v) => SecureStore.setItemAsync(k, v),
  getItemAsync: (k) => SecureStore.getItemAsync(k),
  deleteItemAsync: (k) => SecureStore.deleteItemAsync(k),
};

/**
 * Hardware-backed Android Keystore token storage strictly isolated to DeliveryCaptain Customer.
 * Uses distinct `dc_customer_*` keys — NEVER shares or reads Rider authentication keys.
 */
export async function saveCustomerTokens(
  bundle: CustomerSecureTokenBundle,
  adapter: KeyValueSecureAdapter = defaultSecureStoreAdapter,
): Promise<void> {
  await Promise.all([
    adapter.setItemAsync(CUSTOMER_ACCESS_TOKEN_KEY, bundle.accessToken),
    adapter.setItemAsync(CUSTOMER_REFRESH_TOKEN_KEY, bundle.refreshToken),
    adapter.setItemAsync(CUSTOMER_DEVICE_ID_KEY, bundle.deviceId),
  ]);
}

export async function loadCustomerTokens(
  adapter: KeyValueSecureAdapter = defaultSecureStoreAdapter,
): Promise<CustomerSecureTokenBundle | null> {
  const [accessToken, refreshToken, deviceId] = await Promise.all([
    adapter.getItemAsync(CUSTOMER_ACCESS_TOKEN_KEY),
    adapter.getItemAsync(CUSTOMER_REFRESH_TOKEN_KEY),
    adapter.getItemAsync(CUSTOMER_DEVICE_ID_KEY),
  ]);
  if (!accessToken || !refreshToken || !deviceId) return null;
  return { accessToken, refreshToken, deviceId };
}

export async function clearCustomerTokens(
  adapter: KeyValueSecureAdapter = defaultSecureStoreAdapter,
): Promise<void> {
  await Promise.all([
    adapter.deleteItemAsync(CUSTOMER_ACCESS_TOKEN_KEY),
    adapter.deleteItemAsync(CUSTOMER_REFRESH_TOKEN_KEY),
  ]);
}
