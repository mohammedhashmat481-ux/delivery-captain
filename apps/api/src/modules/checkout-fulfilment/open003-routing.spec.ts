import { describe, expect, it } from 'vitest';
import { BusinessCategory, FulfilmentMode } from '@dc/shared-types';
import { loadAppConfig } from '../../config/env';
import type { PersistedProductCategory, PersistedSellerBranch } from '../../persistence/repositories/phase3.interfaces';
import { MockCarrierAdapter } from '../adapters/adapters.module';
import {
  CourierAdapterRegistry,
  MockExpressAirAdapter,
  MockSurfaceLogisticsAdapter,
} from '../courier-logistics/mock-courier.adapters';
import { FulfilmentRoutingService } from './fulfilment-routing.service';

const baseBranch = (modes: FulfilmentMode[]): PersistedSellerBranch => ({
  id: 'br-1',
  sellerId: 's-1',
  branchCode: 'B1',
  name: 'Main Store',
  contactName: 'Mgr',
  contactPhoneE164: '+919000000001',
  addressLine1: '1 Main Rd',
  city: 'Ballari',
  stateCode: 'KA',
  pincode: '583101',
  countryCode: 'IN',
  latitude: 15.14,
  longitude: 76.92,
  serviceRadiusMeters: 5000,
  servicePincodes: ['583101'],
  pickupInstructions: null,
  supportedFulfilmentModes: modes,
  isOpen: true,
  isActive: true,
  operatingHours: [],
  createdAt: '',
  updatedAt: '',
});

const cat = (vertical: BusinessCategory): PersistedProductCategory => ({
  id: `cat-${vertical}`,
  parentId: null,
  slug: vertical.toLowerCase(),
  name: vertical,
  marketplaceVertical: vertical,
  description: null,
  displayOrder: 1,
  isActive: true,
  requiresProductApproval: true,
  attributes: [],
  createdAt: '',
  updatedAt: '',
});

describe('OPEN-003: Mode C opt-in routing & Phase 4→7 CourierAdapterRegistry unification', () => {
  const registry = new CourierAdapterRegistry(
    new MockExpressAirAdapter(),
    new MockSurfaceLogisticsAdapter(),
  );
  const legacyMock = new MockCarrierAdapter();

  it('keeps Mode C deferred by default (preserves Phase 4 contract)', async () => {
    const svc = new FulfilmentRoutingService(
      legacyMock,
      registry,
      loadAppConfig({ DC_ENABLE_MODE_C_CHECKOUT: 'false' }),
    );
    await expect(
      svc.routeFulfilmentGroup({
        branch: baseBranch([FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT]),
        categories: [cat(BusinessCategory.FASHION)],
        sellerDefaultCategory: BusinessCategory.FASHION,
        deliveryAddress: { city: 'Bengaluru', pincode: '560001' },
        itemSubtotalMinor: 50000n,
        itemCount: 1,
        isCodRequested: false,
        requestedMode: FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT,
      }),
    ).rejects.toThrow(/deferred/i);
  });

  it('allows non-perishable Mode C checkout when DC_ENABLE_MODE_C_CHECKOUT=true and blocks perishables', async () => {
    const svc = new FulfilmentRoutingService(
      legacyMock,
      registry,
      loadAppConfig({ DC_ENABLE_MODE_C_CHECKOUT: 'true' }),
    );
    const ok = await svc.routeFulfilmentGroup({
      branch: baseBranch([FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT]),
      categories: [cat(BusinessCategory.FASHION)],
      sellerDefaultCategory: BusinessCategory.FASHION,
      deliveryAddress: { city: 'Bengaluru', pincode: '560001' },
      itemSubtotalMinor: 50000n,
      itemCount: 1,
      isCodRequested: true,
      requestedMode: FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT,
    });
    expect(ok.fulfilmentMode).toBe(FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT);

    await expect(
      svc.routeFulfilmentGroup({
        branch: baseBranch([FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT]),
        categories: [cat(BusinessCategory.FOOD)],
        sellerDefaultCategory: BusinessCategory.FOOD,
        deliveryAddress: { city: 'Bengaluru', pincode: '560001' },
        itemSubtotalMinor: 30000n,
        itemCount: 1,
        isCodRequested: false,
        requestedMode: FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT,
      }),
    ).rejects.toThrow(/Perishable/i);
  });

  it('routes Mode D shipping through Phase 7 CourierAdapterRegistry (MockExpressAirAdapter)', async () => {
    const svc = new FulfilmentRoutingService(legacyMock, registry, loadAppConfig({}));
    const routed = await svc.routeFulfilmentGroup({
      branch: baseBranch([FulfilmentMode.THIRD_PARTY_SHIPPING]),
      categories: [cat(BusinessCategory.FASHION)],
      sellerDefaultCategory: BusinessCategory.FASHION,
      deliveryAddress: { city: 'Bengaluru', pincode: '560001' },
      itemSubtotalMinor: 80000n,
      itemCount: 1,
      isCodRequested: true,
    });
    expect(routed.fulfilmentMode).toBe(FulfilmentMode.THIRD_PARTY_SHIPPING);
    expect(routed.carrierEstimate?.carrierCode).toBe('MOCK_EXPRESS_AIR');
    expect(routed.carrierEstimate?.isMock).toBe(true);
  });
});
