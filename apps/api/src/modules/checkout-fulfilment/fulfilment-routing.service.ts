import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { BusinessCategory, FulfilmentMode } from '@dc/shared-types';
import { AppEnvConfig } from '../../config/env';
import { PersistedProductCategory, PersistedSellerBranch } from '../../persistence/repositories/phase3.interfaces';
import { MockCarrierAdapter } from '../adapters/adapters.module';
import { CourierAdapterRegistry } from '../courier-logistics/mock-courier.adapters';

export interface FulfilmentRoutingDecision {
  fulfilmentMode: FulfilmentMode;
  deliveryFeeMinor: bigint;
  etaLabel: string;
  promisedEtaAt: Date;
  codSupported: boolean;
  carrierEstimate?: {
    carrierCode: string;
    carrierAdapterName: string;
    estimatedDaysMin: number;
    estimatedDaysMax: number;
    isMock: true;
  };
}

/**
 * Central configurable category-to-fulfilment-mode routing policy.
 * Never scattered across controllers. Mode C (HUB_CONSOLIDATED_SHIPMENT)
 * is strictly deferred to Phase 7.
 */
const DEFAULT_CATEGORY_FULFILMENT_MAP: Record<BusinessCategory, FulfilmentMode> = {
  [BusinessCategory.FOOD]: FulfilmentMode.INSTANT_DELIVERY,
  [BusinessCategory.GROCERY]: FulfilmentMode.LOCAL_STORE_DELIVERY,
  [BusinessCategory.VEGETABLES_FRUITS]: FulfilmentMode.LOCAL_STORE_DELIVERY,
  [BusinessCategory.MILK_ESSENTIALS]: FulfilmentMode.LOCAL_STORE_DELIVERY,
  [BusinessCategory.FASHION]: FulfilmentMode.THIRD_PARTY_SHIPPING,
  [BusinessCategory.ELECTRONICS]: FulfilmentMode.THIRD_PARTY_SHIPPING,
  [BusinessCategory.GENERAL_RETAIL]: FulfilmentMode.THIRD_PARTY_SHIPPING,
  [BusinessCategory.EXTERNAL_ECOMMERCE]: FulfilmentMode.THIRD_PARTY_SHIPPING,
};

const LOCAL_DELIVERY_FEES_MINOR: Record<
  FulfilmentMode.INSTANT_DELIVERY | FulfilmentMode.LOCAL_STORE_DELIVERY,
  bigint
> = {
  [FulfilmentMode.INSTANT_DELIVERY]: 3500n, // ₹35.00
  [FulfilmentMode.LOCAL_STORE_DELIVERY]: 2500n, // ₹25.00
};

@Injectable()
export class FulfilmentRoutingService {
  constructor(
    @Inject(MockCarrierAdapter) private readonly carrierAdapter: MockCarrierAdapter,
    @Optional() @Inject(CourierAdapterRegistry) private readonly courierRegistry?: CourierAdapterRegistry,
    @Optional() @Inject(AppEnvConfig) private readonly config?: AppEnvConfig,
  ) {}

  resolveDefaultModeForCategory(category: BusinessCategory): FulfilmentMode {
    return DEFAULT_CATEGORY_FULFILMENT_MAP[category];
  }

  /**
   * Resolves and validates the exact fulfilment mode, serviceability, delivery fee (BigInt paise),
   * COD eligibility and honest ETA window for a single seller-branch fulfilment group.
   */
  async routeFulfilmentGroup(input: {
    branch: PersistedSellerBranch;
    categories: PersistedProductCategory[];
    sellerDefaultCategory: BusinessCategory;
    deliveryAddress: { city: string; pincode: string };
    itemSubtotalMinor: bigint;
    itemCount: number;
    isCodRequested: boolean;
    requestedMode?: FulfilmentMode;
  }): Promise<FulfilmentRoutingDecision> {
    if (!input.branch.isActive || !input.branch.isOpen) {
      throw new BadRequestException({
        code: 'BRANCH_UNAVAILABLE_FOR_FULFILMENT',
        message: `Branch '${input.branch.name}' is currently inactive or closed.`,
      });
    }

    if (
      input.requestedMode === FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT &&
      !this.config?.DC_ENABLE_MODE_C_CHECKOUT
    ) {
      throw new BadRequestException({
        code: 'MODE_C_DEFERRED_TO_PHASE_7',
        message:
          'HUB_CONSOLIDATED_SHIPMENT (Mode C) is architecturally deferred to Phase 7 and is not active for checkout.',
      });
    }

    const verticals = new Set<BusinessCategory>(
      input.categories.length > 0
        ? input.categories.map((c) => c.marketplaceVertical)
        : [input.sellerDefaultCategory],
    );

    const modeSet = new Set<FulfilmentMode>();
    for (const vertical of verticals) {
      modeSet.add(this.resolveDefaultModeForCategory(vertical));
    }

    if (modeSet.size > 1) {
      throw new BadRequestException({
        code: 'MIXED_FULFILMENT_MODES_IN_SINGLE_BRANCH_GROUP',
        message:
          'Products requiring incompatible fulfilment modes cannot be combined into a single physical fulfilment group.',
      });
    }

    let resolvedMode = input.requestedMode ?? Array.from(modeSet)[0]!;

    // Allow GENERAL_RETAIL branches configured exclusively for local delivery to route to Mode B
    if (
      !input.requestedMode &&
      resolvedMode === FulfilmentMode.THIRD_PARTY_SHIPPING &&
      verticals.size === 1 &&
      verticals.has(BusinessCategory.GENERAL_RETAIL) &&
      !input.branch.supportedFulfilmentModes.includes(FulfilmentMode.THIRD_PARTY_SHIPPING) &&
      input.branch.supportedFulfilmentModes.includes(FulfilmentMode.LOCAL_STORE_DELIVERY)
    ) {
      resolvedMode = FulfilmentMode.LOCAL_STORE_DELIVERY;
    }

    if (
      resolvedMode === FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT &&
      !this.config?.DC_ENABLE_MODE_C_CHECKOUT
    ) {
      throw new BadRequestException({
        code: 'MODE_C_DEFERRED_TO_PHASE_7',
        message: 'HUB_CONSOLIDATED_SHIPMENT (Mode C) is deferred to Phase 7.',
      });
    }

    if (
      resolvedMode === FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT &&
      this.config?.DC_ENABLE_MODE_C_CHECKOUT
    ) {
      const hasPerishable = input.categories.some(
        (c) =>
          c.marketplaceVertical === BusinessCategory.FOOD ||
          c.marketplaceVertical === BusinessCategory.MILK_ESSENTIALS ||
          c.marketplaceVertical === BusinessCategory.VEGETABLES_FRUITS,
      );
      if (hasPerishable) {
        throw new BadRequestException({
          code: 'MODE_C_PERISHABLE_NOT_ELIGIBLE',
          message: 'Perishable categories cannot be routed via HUB_CONSOLIDATED_SHIPMENT (Mode C).',
        });
      }
      return {
        fulfilmentMode: FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT,
        deliveryFeeMinor: 4000n,
        etaLabel: '2–4 business days (Hub Consolidated — Mode C Opt-In)',
        promisedEtaAt: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000),
        codSupported: true,
      };
    }

    if (!input.branch.supportedFulfilmentModes.includes(resolvedMode)) {
      throw new BadRequestException({
        code: 'BRANCH_FULFILMENT_MODE_UNSUPPORTED',
        message: `Branch '${input.branch.name}' does not support fulfilment mode ${resolvedMode}.`,
      });
    }

    const now = Date.now();

    if (
      resolvedMode === FulfilmentMode.INSTANT_DELIVERY ||
      resolvedMode === FulfilmentMode.LOCAL_STORE_DELIVERY
    ) {
      // Honest serviceability validation: require explicit PIN coverage if configured, otherwise same-city match
      if (input.branch.servicePincodes.length > 0) {
        if (!input.branch.servicePincodes.includes(input.deliveryAddress.pincode)) {
          throw new BadRequestException({
            code: 'DELIVERY_ADDRESS_OUT_OF_SERVICE_AREA',
            message: `Branch '${input.branch.name}' does not deliver to PIN ${input.deliveryAddress.pincode}.`,
          });
        }
      } else if (
        input.branch.city.trim().toLowerCase() !== input.deliveryAddress.city.trim().toLowerCase()
      ) {
        throw new BadRequestException({
          code: 'DELIVERY_ADDRESS_OUT_OF_CITY_COVERAGE',
          message: `Local delivery branch '${input.branch.name}' (${input.branch.city}) cannot deliver to ${input.deliveryAddress.city}.`,
        });
      }

      const feeMinor = LOCAL_DELIVERY_FEES_MINOR[resolvedMode];
      const etaMinutes = resolvedMode === FulfilmentMode.INSTANT_DELIVERY ? 40 : 75;
      const etaLabel =
        resolvedMode === FulfilmentMode.INSTANT_DELIVERY
          ? '30–45 mins (Local Instant Delivery)'
          : '45–90 mins (Local Store Delivery)';

      return {
        fulfilmentMode: resolvedMode,
        deliveryFeeMinor: feeMinor,
        etaLabel,
        promisedEtaAt: new Date(now + etaMinutes * 60 * 1000),
        codSupported: true,
      };
    }

    // Mode D — THIRD_PARTY_SHIPPING unified onto Phase 7 CourierAdapterRegistry (MOCK_3PL_EXPRESS -> MockExpressAirAdapter)
    const estimatedWeightGrams = Math.max(250, input.itemCount * 350);
    const registryAdapter = this.courierRegistry?.resolve('MOCK_3PL_EXPRESS');
    if (registryAdapter) {
      const regCheck = await registryAdapter.checkServiceability({
        pickupPincode: input.branch.pincode,
        dropPincode: input.deliveryAddress.pincode,
        weightGrams: estimatedWeightGrams,
        lengthCm: 20,
        widthCm: 15,
        heightCm: 10,
        declaredValueMinor: input.itemSubtotalMinor,
        isCod: input.isCodRequested,
        codAmountMinor: input.isCodRequested ? input.itemSubtotalMinor : 0n,
      });
      if (!regCheck.serviceable) {
        throw new BadRequestException({
          code: 'CARRIER_NOT_SERVICEABLE',
          message:
            regCheck.failureReason ??
            `Third-party courier delivery is not serviceable between PIN ${input.branch.pincode} and ${input.deliveryAddress.pincode}.`,
        });
      }
      if (input.isCodRequested && !regCheck.codAvailable) {
        throw new BadRequestException({
          code: 'CARRIER_COD_NOT_SUPPORTED',
          message: 'Requested COD amount is not eligible for third-party courier shipping.',
        });
      }
      const minDays = regCheck.estimatedDaysMin ?? 2;
      const maxDays = regCheck.estimatedDaysMax ?? 4;
      // Preserve existing Phase 4 checkout shipping fee policy (₹45 <= 1kg, ₹75 > 1kg) until owner approves new pricing table
      const unifiedCheckoutFeeMinor = estimatedWeightGrams > 1000 ? 7500n : 4500n;
      return {
        fulfilmentMode: FulfilmentMode.THIRD_PARTY_SHIPPING,
        deliveryFeeMinor: unifiedCheckoutFeeMinor,
        etaLabel: `${minDays}–${maxDays} business days (Third-Party Courier — Unified Registry Mock)`,
        promisedEtaAt: new Date(now + maxDays * 24 * 60 * 60 * 1000),
        codSupported: regCheck.codAvailable,
        carrierEstimate: {
          carrierCode: regCheck.providerCode,
          carrierAdapterName: registryAdapter.adapterType,
          estimatedDaysMin: minDays,
          estimatedDaysMax: maxDays,
          isMock: true,
        },
      };
    }

    const carrierCheck = await this.carrierAdapter.checkServiceability({
      pickupPin: input.branch.pincode,
      dropPin: input.deliveryAddress.pincode,
      weightGrams: estimatedWeightGrams,
      codAmountMinor: input.isCodRequested ? input.itemSubtotalMinor : 0n,
    });

    if (!carrierCheck.serviceable) {
      throw new BadRequestException({
        code: 'CARRIER_NOT_SERVICEABLE',
        message: `Third-party courier delivery is not serviceable between PIN ${input.branch.pincode} and ${input.deliveryAddress.pincode}.`,
      });
    }

    if (input.isCodRequested && !carrierCheck.codSupported) {
      throw new BadRequestException({
        code: 'CARRIER_COD_NOT_SUPPORTED',
        message: 'Requested COD amount is not eligible for third-party courier shipping.',
      });
    }

    return {
      fulfilmentMode: FulfilmentMode.THIRD_PARTY_SHIPPING,
      deliveryFeeMinor: carrierCheck.estimatedChargeMinor,
      etaLabel: `${carrierCheck.estimatedDaysMin}–${carrierCheck.estimatedDaysMax} business days (Third-Party Courier — Local Mock)`,
      promisedEtaAt: new Date(now + carrierCheck.estimatedDaysMax * 24 * 60 * 60 * 1000),
      codSupported: carrierCheck.codSupported,
      carrierEstimate: {
        carrierCode: 'MOCK_3PL_EXPRESS',
        carrierAdapterName: this.carrierAdapter.providerName,
        estimatedDaysMin: carrierCheck.estimatedDaysMin,
        estimatedDaysMax: carrierCheck.estimatedDaysMax,
        isMock: true,
      },
    };
  }
}
