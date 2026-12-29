import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  setItemAsync: vi.fn(),
  getItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

import { PaymentMethodType } from '@dc/shared-types';
import appConfig from '../app.config';
import {
  CustomerMobileApiClient,
  CustomerMobileApiError,
  formatMobilePaiseInr,
} from './api/customerMobileApi';
import {
  CUSTOMER_ANDROID_NOTIFICATION_CHANNELS,
  MockCustomerPushAdapter,
} from './notifications/customerChannels';
import { CUSTOMER_ANDROID_SCREENS, resolveGuardedRoute } from './screens/screenRegistry';
import {
  clearCustomerTokens,
  CUSTOMER_ACCESS_TOKEN_KEY,
  CUSTOMER_REFRESH_TOKEN_KEY,
  KeyValueSecureAdapter,
  loadCustomerTokens,
  saveCustomerTokens,
} from './storage/secureTokens';

describe('DeliveryCaptain Customer Android App (@dc/customer-android)', () => {
  it('maintains strict separation from Rider Android package, permissions & Expo CNG config', () => {
    expect(appConfig.android?.package).toBe('in.qelvora.deliverycaptain.customer');
    expect(appConfig.scheme).toBe('deliverycaptain-customer');
    expect(appConfig.android?.permissions).toContain('android.permission.POST_NOTIFICATIONS');
    // Customer app MUST NEVER request background location permission!
    expect(appConfig.android?.permissions).not.toContain(
      'android.permission.ACCESS_BACKGROUND_LOCATION',
    );
    expect(appConfig.plugins).toContain('expo-dev-client');
    expect(appConfig.plugins).toContain('expo-secure-store');
  });

  it('isolates customer Keystore token keys from rider tokens and clears tokens cleanly on logout', async () => {
    const store = new Map<string, string>();
    const adapter: KeyValueSecureAdapter = {
      setItemAsync: async (k, v) => {
        store.set(k, v);
      },
      getItemAsync: async (k) => store.get(k) ?? null,
      deleteItemAsync: async (k) => {
        store.delete(k);
      },
    };

    expect(CUSTOMER_ACCESS_TOKEN_KEY).toBe('dc_customer_access_token');
    expect(CUSTOMER_REFRESH_TOKEN_KEY).toBe('dc_customer_refresh_token');

    await saveCustomerTokens(
      { accessToken: 'cust-jwt', refreshToken: 'cust-ref', deviceId: 'android-cust-1' },
      adapter,
    );
    const loaded = await loadCustomerTokens(adapter);
    expect(loaded?.accessToken).toBe('cust-jwt');

    await clearCustomerTokens(adapter);
    expect(await loadCustomerTokens(adapter)).toBeNull();
  });

  it('guards authenticated customer screens and exposes all customer navigation screens', () => {
    expect(CUSTOMER_ANDROID_SCREENS.length).toBeGreaterThanOrEqual(11);
    expect(resolveGuardedRoute('HOME', false)).toBe('HOME');
    expect(resolveGuardedRoute('BROWSE', false)).toBe('BROWSE');
    expect(resolveGuardedRoute('CART', false)).toBe('AUTH');
    expect(resolveGuardedRoute('CHECKOUT', false)).toBe('AUTH');
    expect(resolveGuardedRoute('ORDERS', false)).toBe('AUTH');
    expect(resolveGuardedRoute('TRACKING', false)).toBe('AUTH');
    expect(resolveGuardedRoute('NOTIFICATIONS', false)).toBe('AUTH');
    expect(resolveGuardedRoute('CART', true)).toBe('CART');
  });

  it('handles Android notification permissions (granted & denied) via provider-independent mock push adapter', async () => {
    expect(CUSTOMER_ANDROID_NOTIFICATION_CHANNELS).toHaveLength(3);

    const grantedAdapter = new MockCustomerPushAdapter('granted');
    expect(await grantedAdapter.requestNotificationPermission()).toBe('granted');
    const tok = await grantedAdapter.obtainPushToken('dev-1');
    expect(tok?.isMockToken).toBe(true);
    expect(tok?.token).toContain('mock-android-push-token');

    const deniedAdapter = new MockCustomerPushAdapter('denied');
    expect(await deniedAdapter.requestNotificationPermission()).toBe('denied');
    expect(await deniedAdapter.obtainPushToken('dev-1')).toBeNull();
  });

  it('classifies offline network failures honestly and executes CustomerMobileApiClient checkout/tracking/notification calls', async () => {
    expect(formatMobilePaiseInr('28500')).toBe('₹285.00');

    const offlineFetch = vi.fn().mockRejectedValue(new TypeError('Network request failed'));
    const offlineClient = new CustomerMobileApiClient(
      'http://10.0.2.2:5100/api/dc/v1',
      offlineFetch as unknown as typeof fetch,
    );
    await expect(offlineClient.getHomeFeed('Ballari', '583101')).rejects.toMatchObject({
      code: 'NETWORK_OFFLINE',
      isNetworkError: true,
    });

    const okFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({
          data: {
            duplicatePrevented: false,
            orderGroup: {
              id: 'og-1',
              orderGroupCode: 'DC-OG-1',
              status: 'CONFIRMED',
              paymentMethod: PaymentMethodType.COD,
              grandTotalMinor: '122900',
              separateDeliveriesCount: 2,
              createdAt: '2026-12-28T18:00:00Z',
            },
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: { code: 'UNAUTHORIZED', message: 'Token expired' } }),
      });

    const client = new CustomerMobileApiClient(
      'http://10.0.2.2:5100/api/dc/v1',
      okFetch as unknown as typeof fetch,
    );
    client.setTokens('valid-token', 'valid-refresh');
    const co = await client.submitCheckout({
      idempotencyKey: 'android-idem-1',
      items: [],
      deliveryAddress: {
        recipientName: 'Aarav',
        phoneE164: '+919876543210',
        addressLine1: '10 MG Road',
        city: 'Ballari',
        stateCode: 'KA',
        pincode: '583101',
        countryCode: 'IN',
      },
      paymentMethod: PaymentMethodType.COD,
    });
    expect(co.orderGroup.separateDeliveriesCount).toBe(2);
    await expect(client.listOrders()).rejects.toBeInstanceOf(CustomerMobileApiError);
  });
});
