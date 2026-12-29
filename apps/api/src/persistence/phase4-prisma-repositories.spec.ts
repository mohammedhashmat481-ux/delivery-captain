import { describe, expect, it, vi } from 'vitest';
import {
  BusinessCategory,
  FulfilmentMode,
  InventoryReservationStatus,
  InventoryUnitType,
  OrderGroupStatus,
  PaymentMethodType,
  SellerOrderStatus,
} from '@dc/shared-types';
import { PrismaService } from './prisma/prisma.service';
import {
  PrismaCheckoutOrderRepository,
  PrismaInventoryReservationRepository,
} from './repositories/prisma/prisma-checkout-fulfilment.repositories';
import { InMemoryTransactionManager } from './testing/in-memory-repositories';
import { InMemoryInventoryRepository } from './testing/phase3-in-memory-repositories';
import { InMemoryInventoryReservationRepository } from './testing/phase4-in-memory-repositories';
import { MockCarrierAdapter } from '../modules/adapters/adapters.module';
import { computeLineSubtotalMinor } from '../modules/checkout-fulfilment/checkout.service';
import { FulfilmentRoutingService } from '../modules/checkout-fulfilment/fulfilment-routing.service';
import { InventoryReservationService } from '../modules/checkout-fulfilment/inventory-reservation.service';
import { deriveParentOrderGroupStatus } from '../modules/checkout-fulfilment/order-fulfilment.service';

describe('Phase 4 Prisma Repositories (Controlled Mock PrismaClient) & Core Engines', () => {
  it('PrismaInventoryReservationRepository persists, queries expired rows and updates status via PrismaClient', async () => {
    const now = new Date();
    const fakeRow = {
      id: 'res-1',
      inventoryId: 'inv-1',
      orderGroupId: 'og-1',
      sellerOrderId: 'so-1',
      sellerId: 'seller-a',
      branchId: 'br-1',
      variantId: 'var-1',
      quantity: { toString: () => '2.5' },
      status: InventoryReservationStatus.RESERVED,
      idempotencyKey: 'idem-res-1',
      expiresAt: new Date(now.getTime() + 60_000),
      confirmedAt: null,
      releasedAt: null,
      releaseReason: null,
      createdAt: now,
      updatedAt: now,
    };

    const mockClient = {
      inventoryReservation: {
        create: vi.fn().mockResolvedValue(fakeRow),
        findUnique: vi.fn().mockResolvedValue(fakeRow),
        findMany: vi.fn().mockResolvedValue([fakeRow]),
        update: vi.fn().mockResolvedValue({
          ...fakeRow,
          status: InventoryReservationStatus.CONFIRMED,
          confirmedAt: now,
        }),
      },
    };
    const prisma = { resolveClient: () => mockClient } as unknown as PrismaService;
    const repo = new PrismaInventoryReservationRepository(prisma);

    const created = await repo.createReservation({
      inventoryId: 'inv-1',
      orderGroupId: 'og-1',
      sellerOrderId: 'so-1',
      sellerId: 'seller-a',
      branchId: 'br-1',
      variantId: 'var-1',
      quantity: '2.5',
      status: InventoryReservationStatus.RESERVED,
      idempotencyKey: 'idem-res-1',
      expiresAt: fakeRow.expiresAt,
    });
    expect(created.quantity).toBe('2.5');
    expect(mockClient.inventoryReservation.create).toHaveBeenCalledTimes(1);

    const expired = await repo.listExpiredActive(now, 50);
    expect(expired).toHaveLength(1);
    expect(mockClient.inventoryReservation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: [InventoryReservationStatus.PENDING, InventoryReservationStatus.RESERVED] },
        }),
      }),
    );

    const confirmed = await repo.updateReservationStatus('res-1', {
      status: InventoryReservationStatus.CONFIRMED,
      confirmedAt: now,
    });
    expect(confirmed.status).toBe(InventoryReservationStatus.CONFIRMED);
  });

  it('PrismaCheckoutOrderRepository enforces sellerId scoping and persists tracking/history records', async () => {
    const now = new Date();
    const mockSellerOrder = {
      id: 'so-1',
      orderGroupId: 'og-1',
      sellerId: 'seller-a',
      sellerBranchId: 'br-1',
      sellerOrderCode: 'DC-ORD-1-S1',
      businessCategory: BusinessCategory.FOOD,
      fulfilmentMode: FulfilmentMode.INSTANT_DELIVERY,
      itemSubtotalMinor: 30000n,
      commissionMinor: 4500n,
      taxMinor: 0n,
      sellerNetExpectedMinor: 25500n,
      status: SellerOrderStatus.PENDING_ACCEPTANCE,
      prepEstimateMinutes: null,
      rejectionReason: null,
      cancellationReason: null,
      acceptedAt: null,
      preparingAt: null,
      packedAt: null,
      readyAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
      items: [],
      fulfilmentGroups: [],
      deliveryJobs: [],
      carrierShipments: [],
    };
    const mockClient = {
      sellerOrder: {
        findFirst: vi.fn().mockResolvedValue(mockSellerOrder),
      },
      orderStatusHistory: {
        create: vi.fn().mockResolvedValue({
          id: 'hist-1',
          orderGroupId: 'og-1',
          entityType: 'SELLER_ORDER',
          entityId: 'so-1',
          fromStatus: null,
          toStatus: 'PENDING_ACCEPTANCE',
          reason: 'Created',
          actorUserId: 'usr-customer-1',
          actorRole: 'CUSTOMER',
          createdAt: now,
        }),
      },
      deliveryTrackingEvent: {
        create: vi.fn().mockResolvedValue({
          id: 'trk-1',
          orderGroupId: 'og-1',
          sellerOrderId: 'so-1',
          fulfilmentGroupId: null,
          deliveryJobId: null,
          carrierShipmentId: null,
          eventCode: 'ORDER_PLACED',
          eventTitle: 'Order placed',
          eventDescription: null,
          locationText: 'Ballari',
          isMockEvent: false,
          occurredAt: now,
          createdAt: now,
        }),
      },
    };
    const prisma = { resolveClient: () => mockClient } as unknown as PrismaService;
    const repo = new PrismaCheckoutOrderRepository(prisma);

    const found = await repo.findSellerOrderByIdForSeller('seller-a', 'so-1');
    expect(found?.sellerOrderCode).toBe('DC-ORD-1-S1');
    expect(mockClient.sellerOrder.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'so-1', sellerId: 'seller-a' } }),
    );

    const hist = await repo.appendStatusHistory({
      orderGroupId: 'og-1',
      entityType: 'SELLER_ORDER',
      entityId: 'so-1',
      fromStatus: null,
      toStatus: 'PENDING_ACCEPTANCE',
      reason: 'Created',
      actorUserId: 'usr-customer-1',
      actorRole: 'CUSTOMER',
    });
    expect(hist.toStatus).toBe('PENDING_ACCEPTANCE');

    const ev = await repo.appendTrackingEvent({
      orderGroupId: 'og-1',
      sellerOrderId: 'so-1',
      eventCode: 'ORDER_PLACED',
      eventTitle: 'Order placed',
      locationText: 'Ballari',
    });
    expect(ev.eventCode).toBe('ORDER_PLACED');
  });

  it('BigInt line subtotal calculation handles exact fractional weights with zero float drift', () => {
    // 1.5 kg at ₹180.00/kg = ₹270.00 (27000 paise)
    expect(computeLineSubtotalMinor(18000n, 1500n)).toBe(27000n);
    // 0.250 kg at ₹400.00/kg = ₹100.00 (10000 paise)
    expect(computeLineSubtotalMinor(40000n, 250n)).toBe(10000n);
    // 3 pieces at ₹299.99 (29999 paise) = 89997 paise
    expect(computeLineSubtotalMinor(29999n, 3000n)).toBe(89997n);
  });

  it('FulfilmentRoutingService routes Modes A, B, D accurately and rejects Mode C as deferred to Phase 7', async () => {
    const routing = new FulfilmentRoutingService(new MockCarrierAdapter());
    const baseBranch = {
      id: 'br-1',
      sellerId: 'seller-a',
      branchCode: 'MAIN',
      name: 'Ballari Main',
      contactName: null,
      contactPhoneE164: null,
      addressLine1: 'Station Road',
      city: 'Ballari',
      stateCode: 'KA',
      pincode: '583101',
      countryCode: 'IN',
      latitude: 15.1394,
      longitude: 76.9214,
      serviceRadiusMeters: 5000,
      servicePincodes: ['583101', '583102'],
      pickupInstructions: null,
      supportedFulfilmentModes: [
        FulfilmentMode.INSTANT_DELIVERY,
        FulfilmentMode.LOCAL_STORE_DELIVERY,
        FulfilmentMode.THIRD_PARTY_SHIPPING,
      ],
      isOpen: true,
      isActive: true,
      operatingHours: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const makeCat = (vertical: BusinessCategory) => ({
      id: `cat-${vertical}`,
      parentId: null,
      slug: vertical.toLowerCase(),
      name: vertical,
      marketplaceVertical: vertical,
      description: null,
      displayOrder: 0,
      isActive: true,
      requiresProductApproval: true,
      attributes: [],
      createdAt: new Date().toISOString(),
    });

    const foodRoute = await routing.routeFulfilmentGroup({
      branch: baseBranch,
      categories: [makeCat(BusinessCategory.FOOD)],
      sellerDefaultCategory: BusinessCategory.FOOD,
      deliveryAddress: { city: 'Ballari', pincode: '583101' },
      itemSubtotalMinor: 30000n,
      itemCount: 2,
      isCodRequested: true,
    });
    expect(foodRoute.fulfilmentMode).toBe(FulfilmentMode.INSTANT_DELIVERY);
    expect(foodRoute.deliveryFeeMinor).toBe(3500n);

    const groceryRoute = await routing.routeFulfilmentGroup({
      branch: baseBranch,
      categories: [makeCat(BusinessCategory.GROCERY)],
      sellerDefaultCategory: BusinessCategory.GROCERY,
      deliveryAddress: { city: 'Ballari', pincode: '583101' },
      itemSubtotalMinor: 45000n,
      itemCount: 3,
      isCodRequested: true,
    });
    expect(groceryRoute.fulfilmentMode).toBe(FulfilmentMode.LOCAL_STORE_DELIVERY);
    expect(groceryRoute.deliveryFeeMinor).toBe(2500n);

    const fashionRoute = await routing.routeFulfilmentGroup({
      branch: baseBranch,
      categories: [makeCat(BusinessCategory.FASHION)],
      sellerDefaultCategory: BusinessCategory.FASHION,
      deliveryAddress: { city: 'Bengaluru', pincode: '560001' },
      itemSubtotalMinor: 120000n,
      itemCount: 1,
      isCodRequested: true,
    });
    expect(fashionRoute.fulfilmentMode).toBe(FulfilmentMode.THIRD_PARTY_SHIPPING);
    expect(fashionRoute.carrierEstimate?.isMock).toBe(true);

    // Mode C must be rejected cleanly
    await expect(
      routing.routeFulfilmentGroup({
        branch: baseBranch,
        categories: [makeCat(BusinessCategory.FASHION)],
        sellerDefaultCategory: BusinessCategory.FASHION,
        deliveryAddress: { city: 'Bengaluru', pincode: '560001' },
        itemSubtotalMinor: 120000n,
        itemCount: 1,
        isCodRequested: false,
        requestedMode: FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT,
      }),
    ).rejects.toThrow(/Phase 7/i);
  });

  it('InventoryReservationService expires stale reservations and restores exact fractional stock without double release', async () => {
    const invRepo = new InMemoryInventoryRepository();
    const resRepo = new InMemoryInventoryReservationRepository();
    const txManager = new InMemoryTransactionManager();
    const svc = new InventoryReservationService(invRepo, resRepo, txManager);

    await invRepo.createInventory({
      sellerId: 'seller-b',
      branchId: 'br-b1',
      productId: 'prod-rice',
      variantId: 'var-rice-1kg',
      unitType: InventoryUnitType.KILOGRAM,
      availableQuantity: '10',
      reservedQuantity: '0',
      lowStockThreshold: '2',
      allowNegativeStock: false,
    });

    await txManager.runInTransaction(async (tx) => {
      await svc.reserveLineInTx(
        {
          orderGroupId: 'og-exp-1',
          sellerOrderId: 'so-exp-1',
          sellerId: 'seller-b',
          branchId: 'br-b1',
          variantId: 'var-rice-1kg',
          quantity: '2.5',
          trackInventory: true,
          idempotencyKey: 'res-exp-1',
          ttlMinutes: -1, // Already past expiry
        },
        'usr-customer-1',
        tx,
      );
    });

    const afterHold = await invRepo.findByBranchAndVariant('seller-b', 'br-b1', 'var-rice-1kg');
    expect(afterHold?.availableQuantity).toBe('7.5');
    expect(afterHold?.reservedQuantity).toBe('2.5');

    const expiredCount = await svc.expireStaleReservations(new Date());
    expect(expiredCount).toBe(1);

    const afterExpire = await invRepo.findByBranchAndVariant('seller-b', 'br-b1', 'var-rice-1kg');
    expect(afterExpire?.availableQuantity).toBe('10');
    expect(afterExpire?.reservedQuantity).toBe('0');

    // Second sweep is a safe no-op (zero double restore)
    expect(await svc.expireStaleReservations(new Date())).toBe(0);
    const afterSecondSweep = await invRepo.findByBranchAndVariant('seller-b', 'br-b1', 'var-rice-1kg');
    expect(afterSecondSweep?.availableQuantity).toBe('10');
  });

  it('deriveParentOrderGroupStatus never falsely marks parent DELIVERED on partial delivery', () => {
    expect(
      deriveParentOrderGroupStatus([
        { status: SellerOrderStatus.DELIVERED },
        { status: SellerOrderStatus.PREPARING },
      ]),
    ).toBe(OrderGroupStatus.PARTIALLY_DELIVERED);

    expect(
      deriveParentOrderGroupStatus([
        { status: SellerOrderStatus.DELIVERED },
        { status: SellerOrderStatus.CANCELLED },
      ]),
    ).toBe(OrderGroupStatus.PARTIALLY_DELIVERED);

    expect(
      deriveParentOrderGroupStatus([
        { status: SellerOrderStatus.DELIVERED },
        { status: SellerOrderStatus.DELIVERED },
      ]),
    ).toBe(OrderGroupStatus.DELIVERED);

    expect(
      deriveParentOrderGroupStatus([
        { status: SellerOrderStatus.CANCELLED },
        { status: SellerOrderStatus.REJECTED },
      ]),
    ).toBe(OrderGroupStatus.CANCELLED);

    expect(PaymentMethodType.COD).toBe('COD');
  });
});
