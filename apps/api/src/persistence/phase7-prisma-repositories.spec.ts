import crypto from 'crypto';
import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import {
  CourierNormalizedStatus,
  CourierPickupStatus,
  CourierRemittanceVerificationStatus,
} from '@dc/shared-types';
import {
  CourierAdapterRegistry,
  CourierProviderTimeoutError,
  MockExpressAirAdapter,
  MockSurfaceLogisticsAdapter,
} from '../modules/courier-logistics/mock-courier.adapters';
import { PrismaService } from './prisma/prisma.service';
import { PrismaPhase7CourierRepository } from './repositories/prisma/prisma-phase7-courier.repository';

function createMockPrisma() {
  const mockClient = {
    carrierShipment: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    courierParcel: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    courierPickup: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    courierRemittanceTransaction: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    courierProvider: { findMany: vi.fn() },
  };
  const prismaService = {
    resolveClient: vi.fn(() => mockClient),
  } as unknown as PrismaService;
  return { mockClient, prismaService };
}

describe('Phase 7 Courier Adapter Contracts & PrismaPhase7CourierRepository Unit Verification', () => {
  it('verifies multi-provider ICourierProviderAdapter contract across MockExpressAir & MockSurfaceLogistics', async () => {
    const air = new MockExpressAirAdapter();
    const surface = new MockSurfaceLogisticsAdapter();
    const registry = new CourierAdapterRegistry(air, surface);

    expect(registry.resolve('MOCK_EXPRESS_AIR')).toBe(air);
    expect(registry.resolve('MOCK_SURFACE_LOGISTICS')).toBe(surface);
    expect(registry.resolve('MOCK_3PL_EXPRESS')).toBe(air);

    // Serviceable quote vs non-serviceable 999xxx pincode & weight limit
    const okAir = await air.calculateShippingRate({
      pickupPincode: '583101',
      dropPincode: '560001',
      weightGrams: 1000,
      lengthCm: 20,
      widthCm: 15,
      heightCm: 10,
      declaredValueMinor: 100000n,
      isCod: true,
      codAmountMinor: 100000n,
    });
    expect(okAir.serviceable).toBe(true);
    expect(okAir.isMock).toBe(true);
    expect(okAir.estimatedChargeMinor > 0n).toBe(true);

    const blockedPin = await surface.checkServiceability({
      pickupPincode: '583101',
      dropPincode: '999001',
      weightGrams: 1000,
      lengthCm: 20,
      widthCm: 15,
      heightCm: 10,
      declaredValueMinor: 50000n,
      isCod: false,
      codAmountMinor: 0n,
    });
    expect(blockedPin.serviceable).toBe(false);
    expect(blockedPin.failureReason).toContain('not serviceable');

    // Timeout simulation persists provider booking for duplicate-free getShipmentStatus recovery
    await expect(
      air.createShipment({
        shipmentId: 'ship-t1',
        sellerOrderId: 'so-t1',
        serviceCode: 'EXPRESS_AIR',
        pickupPincode: '583101',
        dropPincode: '560001',
        weightGrams: 500,
        isCod: true,
        codAmountMinor: 100000n,
        idempotencyKey: 'idem-timeout-recovery-1',
        simulateProviderTimeoutAfterBooking: true,
      }),
    ).rejects.toBeInstanceOf(CourierProviderTimeoutError);

    const recovered = await air.getShipmentStatus({ idempotencyKey: 'idem-timeout-recovery-1' });
    expect(recovered.found).toBe(true);
    expect(recovered.awbNumber).toMatch(/^MXAIR/);

    // Status normalization & webhook HMAC + replay timestamp validation
    expect(air.normalizeProviderStatus('OFD')).toBe(CourierNormalizedStatus.OUT_FOR_DELIVERY);
    expect(air.normalizeProviderStatus('RTO_DELIVERED')).toBe(
      CourierNormalizedStatus.RETURNED_TO_SELLER,
    );

    const rawBody = JSON.stringify({ eventId: 'ev-1' });
    const ts = String(Math.floor(Date.now() / 1000));
    const secret = 'test-webhook-secret';
    const sig = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');

    expect(
      air.verifyWebhook({ rawBody, signatureHex: sig, timestampHeader: ts, secret }),
    ).toEqual({ signatureValid: true, timestampValid: true });

    const expiredTs = String(Math.floor(Date.now() / 1000) - 900);
    const expiredSig = crypto
      .createHmac('sha256', secret)
      .update(`${expiredTs}.${rawBody}`)
      .digest('hex');
    expect(
      air.verifyWebhook({ rawBody, signatureHex: expiredSig, timestampHeader: expiredTs, secret })
        .timestampValid,
    ).toBe(false);
  });

  it('enforces optimistic concurrency locks on Shipment, Parcel, Pickup & CourierRemittance in PrismaPhase7CourierRepository', async () => {
    const { mockClient, prismaService } = createMockPrisma();
    const repo = new PrismaPhase7CourierRepository(prismaService);

    mockClient.carrierShipment.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.updateShipmentOptimistic('ship-1', 1, {
        normalizedStatus: CourierNormalizedStatus.IN_TRANSIT,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    mockClient.courierParcel.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.updateParcelOptimistic('pcl-1', 1, { isPackedConfirmed: true }),
    ).rejects.toBeInstanceOf(ConflictException);

    mockClient.courierPickup.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.updatePickupOptimistic('pkp-1', 1, { status: CourierPickupStatus.PICKUP_CANCELLED }),
    ).rejects.toBeInstanceOf(ConflictException);

    mockClient.courierRemittanceTransaction.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.updateRemittanceOptimistic('rem-1', 1, {
        remittanceStatus: CourierRemittanceVerificationStatus.VERIFIED,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
