import { describe, expect, it, vi } from 'vitest';
import {
  BusinessCategory,
  FulfilmentMode,
  InventoryUnitType,
  PaymentMethodType,
  ProductStatus,
  RoleCode,
  SellerOnboardingStatus,
} from '@dc/shared-types';
import { loadAppConfig } from '../../config/env';
import type { ICheckoutOrderRepository } from '../../persistence/repositories/phase4.interfaces';
import type { ICodAndSettlementRepository, IOutboxRepository } from '../../persistence/repositories/interfaces';
import type {
  IBranchRepository,
  ICatalogueRepository,
  ICategoryRepository,
  IInventoryRepository,
  ISellerOnboardingRepository,
} from '../../persistence/repositories/phase3.interfaces';
import { InMemoryTransactionManager } from '../../persistence/testing/in-memory-repositories';
import { MockCarrierAdapter, MockPaymentAdapter } from '../adapters/adapters.module';
import type { AuditService } from '../audit/audit.module';
import {
  CourierAdapterRegistry,
  MockExpressAirAdapter,
  MockSurfaceLogisticsAdapter,
} from '../courier-logistics/mock-courier.adapters';
import type { FinancialLedgerService } from '../financial-foundation/ledger.service';
import type { RiskLimitsService } from '../risk-limits/risk-limits.module';
import { CheckoutService } from './checkout.service';
import { FulfilmentRoutingService } from './fulfilment-routing.service';
import type { InventoryReservationService } from './inventory-reservation.service';

describe('Mode C Checkout Routing Guard (HIGH defect fix)', () => {
  it('throws MODE_C_CHECKOUT_NOT_WIRED and NEVER books a third-party CarrierShipment when DC_ENABLE_MODE_C_CHECKOUT=true', async () => {
    const carrierSpy = vi.spyOn(MockExpressAirAdapter.prototype, 'createShipment');
    const registry = new CourierAdapterRegistry(
      new MockExpressAirAdapter(),
      new MockSurfaceLogisticsAdapter(),
    );
    const cfg = loadAppConfig({ DC_ENABLE_MODE_C_CHECKOUT: 'true' });
    const routing = new FulfilmentRoutingService(new MockCarrierAdapter(), registry, cfg);

    const sellerRepo = {
      findSellerById: vi.fn().mockResolvedValue({
        id: 's-1',
        displayName: 'Fashion Store',
        businessCategory: BusinessCategory.FASHION,
        onboardingStatus: SellerOnboardingStatus.APPROVED,
        isActive: true,
        commissionBps: 1000,
      }),
    } as unknown as ISellerOnboardingRepository;

    const branchRepo = {
      findBranchById: vi.fn().mockResolvedValue({
        id: 'br-1',
        sellerId: 's-1',
        name: 'Hub Eligible Store',
        city: 'Bengaluru',
        stateCode: 'KA',
        pincode: '560001',
        addressLine1: '1 MG Rd',
        countryCode: 'IN',
        isActive: true,
        isOpen: true,
        servicePincodes: ['560001'],
        supportedFulfilmentModes: [FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT],
      }),
    } as unknown as IBranchRepository;

    const categoryRepo = {
      findById: vi.fn().mockResolvedValue({
        id: 'cat-1',
        name: 'Shirts',
        marketplaceVertical: BusinessCategory.FASHION,
        isActive: true,
      }),
    } as unknown as ICategoryRepository;

    const catalogueRepo = {
      findProductByIdForSeller: vi.fn().mockResolvedValue({
        id: 'p-1',
        sellerId: 's-1',
        categoryId: 'cat-1',
        name: 'Kurta',
        status: ProductStatus.APPROVED,
        isAvailable: true,
        variants: [],
      }),
      findVariantByIdForSeller: vi.fn().mockResolvedValue({
        id: 'v-1',
        productId: 'p-1',
        name: 'M',
        sku: 'KUR-M',
        unitType: InventoryUnitType.PIECE,
        sellingPriceMinor: 50000n,
        isActive: true,
        isAvailable: true,
        trackInventory: false,
      }),
    } as unknown as ICatalogueRepository;

    const checkoutOrderRepo = {
      findOrderGroupByIdempotencyKey: vi.fn().mockResolvedValue(null),
      createOrderGraph: vi.fn(),
    } as unknown as ICheckoutOrderRepository;

    const service = new CheckoutService(
      sellerRepo,
      branchRepo,
      categoryRepo,
      catalogueRepo,
      {} as IInventoryRepository,
      checkoutOrderRepo,
      {} as ICodAndSettlementRepository,
      {} as IOutboxRepository,
      new InMemoryTransactionManager(),
      routing,
      {} as InventoryReservationService,
      { getLimitBigInt: vi.fn().mockResolvedValue(500000n) } as unknown as RiskLimitsService,
      {} as FinancialLedgerService,
      new MockPaymentAdapter(),
      new MockCarrierAdapter(),
      registry,
      {} as AuditService,
    );

    await expect(
      service.executeCheckout(
        {
          sub: 'cust-1',
          roles: [RoleCode.CUSTOMER],
          permissions: [],
          sessionId: 'sess-1',
          mfaVerified: false,
        },
        {
          idempotencyKey: 'mode-c-test-key',
          paymentMethod: PaymentMethodType.COD,
          requestedFulfilmentMode: FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT,
          deliveryAddress: {
            recipientName: 'Test Buyer',
            phoneE164: '+919000000010',
            addressLine1: '10 Main Rd',
            city: 'Bengaluru',
            stateCode: 'KA',
            pincode: '560001',
            countryCode: 'IN',
          },
          items: [
            { sellerId: 's-1', branchId: 'br-1', productId: 'p-1', variantId: 'v-1', quantity: '1' },
          ],
        },
      ),
    ).rejects.toThrow(/not yet wired inside unified checkout/i);

    expect(carrierSpy).not.toHaveBeenCalled();
    expect(checkoutOrderRepo.createOrderGraph).not.toHaveBeenCalled();
    carrierSpy.mockRestore();
  });
});
