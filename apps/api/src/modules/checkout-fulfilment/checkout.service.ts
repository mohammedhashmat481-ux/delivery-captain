import crypto from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  assertNonNegativePaise,
  assertPositivePaise,
  BusinessCategory,
  CourierCodStatus,
  DeliveryJobType,
  FulfilmentMode,
  InventoryReservationStatus,
  InventoryUnitType,
  LedgerAccountType,
  LedgerEntryDirection,
  LocalCodStatus,
  OrderGroupStatus,
  PaymentMethodType,
  ProductStatus,
  SellerOnboardingStatus,
  SellerOrderStatus,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  COD_SETTLEMENT_REPOSITORY,
  ICodAndSettlementRepository,
  OUTBOX_REPOSITORY,
  IOutboxRepository,
  PersistenceTx,
} from '../../persistence/repositories/interfaces';
import {
  BRANCH_REPOSITORY,
  CATALOGUE_REPOSITORY,
  CATEGORY_REPOSITORY,
  IBranchRepository,
  ICatalogueRepository,
  ICategoryRepository,
  IInventoryRepository,
  INVENTORY_REPOSITORY,
  ISellerOnboardingRepository,
  PersistedProductCategory,
  PersistedSellerBranch,
  PersistedSellerTenant,
  SELLER_ONBOARDING_REPOSITORY,
} from '../../persistence/repositories/phase3.interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  ICheckoutOrderRepository,
  PersistedPhase4OrderGroup,
} from '../../persistence/repositories/phase4.interfaces';
import { MockCarrierAdapter, MockPaymentAdapter } from '../adapters/adapters.module';
import { CourierAdapterRegistry } from '../courier-logistics/mock-courier.adapters';
import { AuditService } from '../audit/audit.module';
import { FinancialLedgerService } from '../financial-foundation/ledger.service';
import {
  formatMilliUnitsToDecimal,
  parseDecimalToMilliUnits,
} from '../inventory/inventory.module';
import { RiskLimitsService } from '../risk-limits/risk-limits.module';
import { FulfilmentRoutingDecision, FulfilmentRoutingService } from './fulfilment-routing.service';
import { InventoryReservationService } from './inventory-reservation.service';

export interface CheckoutAddressInput {
  recipientName: string;
  phoneE164: string;
  addressLine1: string;
  addressLine2?: string | null;
  landmark?: string | null;
  city: string;
  stateCode: string;
  pincode: string;
  countryCode: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface CheckoutItemRequest {
  sellerId: string;
  branchId: string;
  productId: string;
  variantId: string;
  quantity: string;
}

export interface CheckoutPreviewRequest {
  items: CheckoutItemRequest[];
  deliveryAddress: CheckoutAddressInput;
  paymentMethod: PaymentMethodType;
  deliveryInstructions?: string | null;
  requestedFulfilmentMode?: FulfilmentMode;
}

export interface CheckoutSubmitRequest extends CheckoutPreviewRequest {
  idempotencyKey: string;
}

interface PlannedOrderLine {
  productId: string;
  variantId: string;
  productNameSnapshot: string;
  variantNameSnapshot: string;
  skuSnapshot: string;
  unitType: InventoryUnitType;
  quantity: string;
  qtyMilli: bigint;
  unitPriceMinor: bigint;
  lineSubtotalMinor: bigint;
  taxMinor: bigint;
  trackInventory: boolean;
}

interface PlannedSellerBranchGroup {
  seller: PersistedSellerTenant;
  branch: PersistedSellerBranch;
  businessCategory: BusinessCategory;
  routing: FulfilmentRoutingDecision;
  lines: PlannedOrderLine[];
  itemSubtotalMinor: bigint;
  commissionMinor: bigint;
  taxMinor: bigint;
  sellerNetExpectedMinor: bigint;
  deliveryFeeMinor: bigint;
  perDeliveryPayableMinor: bigint;
  codEligible: boolean;
}

interface CheckoutPlan {
  groups: PlannedSellerBranchGroup[];
  itemsSubtotalMinor: bigint;
  deliveryFeeTotalMinor: bigint;
  taxTotalMinor: bigint;
  grandTotalMinor: bigint;
  maxCodPerDeliveryMinor: bigint;
  allGroupsCodEligible: boolean;
}

/**
 * Exact BigInt line subtotal calculation for integer or fractional milli-unit quantities.
 * Rounds half-up to the nearest integer paisa — ZERO floating-point arithmetic.
 */
export function computeLineSubtotalMinor(unitPriceMinor: bigint, qtyMilli: bigint): bigint {
  assertPositivePaise(unitPriceMinor, 'unitPriceMinor');
  if (qtyMilli <= 0n) {
    throw new BadRequestException({
      code: 'INVALID_QUANTITY',
      message: 'Line quantity must be strictly positive.',
    });
  }
  return (unitPriceMinor * qtyMilli + 500n) / 1000n;
}

/**
 * Unified Multi-Seller Checkout Engine.
 *
 * Guarantees:
 * - Server calculates EVERY price, subtotal, commission, delivery fee & grand total in BigInt paise.
 * - Client-supplied prices, discounts, delivery fees or totals are NEVER trusted or accepted.
 * - Groups items cleanly by (sellerId, branchId) -> 1 SellerOrder + 1 FulfilmentGroup per branch.
 * - Routes Modes A, B, and D via central FulfilmentRoutingService (Mode C deferred to Phase 7).
 * - Multi-seller COD allocates independent per-delivery CodCollection / CourierCodAccount records.
 * - Preview NEVER reserves inventory permanently.
 * - Final checkout executes atomically inside a PostgreSQL Serializable transaction with idempotency.
 */
@Injectable()
export class CheckoutService {
  constructor(
    @Inject(SELLER_ONBOARDING_REPOSITORY)
    private readonly sellerRepo: ISellerOnboardingRepository,
    @Inject(BRANCH_REPOSITORY) private readonly branchRepo: IBranchRepository,
    @Inject(CATEGORY_REPOSITORY) private readonly categoryRepo: ICategoryRepository,
    @Inject(CATALOGUE_REPOSITORY) private readonly catalogueRepo: ICatalogueRepository,
    @Inject(INVENTORY_REPOSITORY) private readonly inventoryRepo: IInventoryRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY)
    private readonly checkoutOrderRepo: ICheckoutOrderRepository,
    @Inject(COD_SETTLEMENT_REPOSITORY) private readonly codRepo: ICodAndSettlementRepository,
    @Inject(OUTBOX_REPOSITORY) private readonly outboxRepo: IOutboxRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(FulfilmentRoutingService) private readonly routingService: FulfilmentRoutingService,
    @Inject(InventoryReservationService)
    private readonly reservationService: InventoryReservationService,
    @Inject(RiskLimitsService) private readonly riskLimits: RiskLimitsService,
    @Inject(FinancialLedgerService) private readonly ledger: FinancialLedgerService,
    @Inject(MockPaymentAdapter) private readonly paymentAdapter: MockPaymentAdapter,
    @Inject(MockCarrierAdapter) private readonly carrierAdapter: MockCarrierAdapter,
    @Inject(CourierAdapterRegistry) private readonly courierRegistry: CourierAdapterRegistry,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async validateAndPlanCheckout(
    input: CheckoutPreviewRequest,
    tx?: PersistenceTx,
  ): Promise<CheckoutPlan> {
    if (!input.items || input.items.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_CHECKOUT_CART',
        message: 'Checkout requires at least one product item.',
      });
    }

    // 1. Consolidate duplicate (sellerId, branchId, productId, variantId) lines deterministically
    const mergedLineMap = new Map<
      string,
      { sellerId: string; branchId: string; productId: string; variantId: string; qtyMilli: bigint }
    >();
    for (const rawItem of input.items) {
      const qtyMilli = parseDecimalToMilliUnits(rawItem.quantity);
      if (qtyMilli <= 0n) {
        throw new BadRequestException({
          code: 'INVALID_QUANTITY',
          message: `Item quantity must be strictly positive (got '${rawItem.quantity}').`,
        });
      }
      const key = `${rawItem.sellerId}::${rawItem.branchId}::${rawItem.productId}::${rawItem.variantId}`;
      const existing = mergedLineMap.get(key);
      if (existing) {
        existing.qtyMilli += qtyMilli;
      } else {
        mergedLineMap.set(key, {
          sellerId: rawItem.sellerId,
          branchId: rawItem.branchId,
          productId: rawItem.productId,
          variantId: rawItem.variantId,
          qtyMilli,
        });
      }
    }

    // 2. Group merged items strictly by (sellerId, branchId)
    const groupedByBranch = new Map<
      string,
      Array<{ sellerId: string; branchId: string; productId: string; variantId: string; qtyMilli: bigint }>
    >();
    for (const line of mergedLineMap.values()) {
      const groupKey = `${line.sellerId}::${line.branchId}`;
      const arr = groupedByBranch.get(groupKey) ?? [];
      arr.push(line);
      groupedByBranch.set(groupKey, arr);
    }

    const maxCodPerDeliveryMinor = await this.riskLimits.getLimitBigInt(
      'max_cod_per_delivery_minor',
      tx,
    );

    const plannedGroups: PlannedSellerBranchGroup[] = [];
    let itemsSubtotalMinor = 0n;
    let deliveryFeeTotalMinor = 0n;
    const taxTotalMinor = 0n; // Tax engine requires verified CA/GST configuration (Phase 0.4)

    for (const groupItems of groupedByBranch.values()) {
      const { sellerId, branchId } = groupItems[0]!;

      const seller = await this.sellerRepo.findSellerById(sellerId, tx);
      if (!seller) {
        throw new BadRequestException({
          code: 'SELLER_NOT_FOUND',
          message: `Seller '${sellerId}' does not exist.`,
        });
      }
      if (!seller.isActive || seller.onboardingStatus !== SellerOnboardingStatus.APPROVED) {
        throw new BadRequestException({
          code: 'SELLER_NOT_ELIGIBLE_FOR_CHECKOUT',
          message: `Seller '${seller.displayName}' is not active/approved for orders (status: ${seller.onboardingStatus}).`,
        });
      }

      const branch = await this.branchRepo.findBranchById(sellerId, branchId, tx);
      if (!branch) {
        throw new BadRequestException({
          code: 'BRANCH_NOT_FOUND',
          message: `Branch '${branchId}' does not belong to seller '${seller.displayName}'.`,
        });
      }
      if (!branch.isActive || !branch.isOpen) {
        throw new BadRequestException({
          code: 'BRANCH_INACTIVE_OR_CLOSED',
          message: `Branch '${branch.name}' is currently inactive or closed.`,
        });
      }

      const plannedLines: PlannedOrderLine[] = [];
      const categories: PersistedProductCategory[] = [];
      let groupItemsSubtotalMinor = 0n;

      for (const item of groupItems) {
        const product = await this.catalogueRepo.findProductByIdForSeller(
          sellerId,
          item.productId,
          tx,
        );
        if (!product) {
          throw new BadRequestException({
            code: 'PRODUCT_NOT_FOUND',
            message: `Product '${item.productId}' not found for seller '${seller.displayName}'.`,
          });
        }
        if (product.status !== ProductStatus.APPROVED || !product.isAvailable) {
          throw new BadRequestException({
            code: 'PRODUCT_NOT_AVAILABLE',
            message: `Product '${product.name}' is not approved or currently unavailable (status: ${product.status}).`,
          });
        }

        const variant = await this.catalogueRepo.findVariantByIdForSeller(
          sellerId,
          item.variantId,
          tx,
        );
        if (!variant || variant.productId !== product.id) {
          throw new BadRequestException({
            code: 'VARIANT_NOT_FOUND',
            message: `Variant '${item.variantId}' does not belong to product '${product.name}'.`,
          });
        }
        if (!variant.isActive || !variant.isAvailable) {
          throw new BadRequestException({
            code: 'VARIANT_UNAVAILABLE',
            message: `Variant '${variant.name}' of '${product.name}' is currently unavailable.`,
          });
        }

        const category = await this.categoryRepo.findById(product.categoryId, tx);
        if (!category || !category.isActive) {
          throw new BadRequestException({
            code: 'CATEGORY_INACTIVE',
            message: `Product category for '${product.name}' is inactive or missing.`,
          });
        }
        categories.push(category);

        if (variant.trackInventory) {
          const inv = await this.inventoryRepo.findByBranchAndVariant(
            sellerId,
            branchId,
            variant.id,
            tx,
          );
          if (!inv) {
            throw new BadRequestException({
              code: 'BRANCH_STOCK_NOT_CONFIGURED',
              message: `'${product.name} — ${variant.name}' is not stocked at branch '${branch.name}'.`,
            });
          }
          const availMilli = parseDecimalToMilliUnits(inv.availableQuantity);
          if (availMilli < item.qtyMilli) {
            throw new BadRequestException({
              code: 'INSUFFICIENT_BRANCH_INVENTORY',
              message: `Insufficient stock for '${product.name} — ${variant.name}' at '${branch.name}' (available: ${inv.availableQuantity}, requested: ${formatMilliUnitsToDecimal(item.qtyMilli)}).`,
            });
          }
        }

        // Authoritative SERVER-SIDE pricing ONLY (BigInt paise)
        const lineSubtotalMinor = computeLineSubtotalMinor(
          variant.sellingPriceMinor,
          item.qtyMilli,
        );
        groupItemsSubtotalMinor += lineSubtotalMinor;

        plannedLines.push({
          productId: product.id,
          variantId: variant.id,
          productNameSnapshot: product.name,
          variantNameSnapshot: variant.name,
          skuSnapshot: variant.sku,
          unitType: variant.unitType,
          quantity: formatMilliUnitsToDecimal(item.qtyMilli),
          qtyMilli: item.qtyMilli,
          unitPriceMinor: variant.sellingPriceMinor,
          lineSubtotalMinor,
          taxMinor: 0n,
          trackInventory: variant.trackInventory,
        });
      }

      const routing = await this.routingService.routeFulfilmentGroup({
        branch,
        categories,
        sellerDefaultCategory: seller.businessCategory,
        deliveryAddress: {
          city: input.deliveryAddress.city,
          pincode: input.deliveryAddress.pincode,
        },
        itemSubtotalMinor: groupItemsSubtotalMinor,
        itemCount: plannedLines.length,
        isCodRequested: input.paymentMethod === PaymentMethodType.COD,
        requestedMode: input.requestedFulfilmentMode,
      });

      assertNonNegativePaise(routing.deliveryFeeMinor, 'deliveryFeeMinor');
      const commissionMinor =
        (groupItemsSubtotalMinor * BigInt(seller.commissionBps)) / 10000n;
      const sellerNetExpectedMinor = groupItemsSubtotalMinor - commissionMinor;
      const perDeliveryPayableMinor = groupItemsSubtotalMinor + routing.deliveryFeeMinor;
      const codEligible =
        routing.codSupported && perDeliveryPayableMinor <= maxCodPerDeliveryMinor;

      if (input.paymentMethod === PaymentMethodType.COD && !codEligible) {
        throw new BadRequestException({
          code: 'COD_DELIVERY_LIMIT_EXCEEDED',
          message: `Delivery for '${seller.displayName} — ${branch.name}' (${perDeliveryPayableMinor.toString()} paise) exceeds max_cod_per_delivery_minor (${maxCodPerDeliveryMinor.toString()} paise).`,
        });
      }

      const primaryVertical = categories[0]?.marketplaceVertical ?? seller.businessCategory;

      plannedGroups.push({
        seller,
        branch,
        businessCategory: primaryVertical,
        routing,
        lines: plannedLines,
        itemSubtotalMinor: groupItemsSubtotalMinor,
        commissionMinor,
        taxMinor: 0n,
        sellerNetExpectedMinor,
        deliveryFeeMinor: routing.deliveryFeeMinor,
        perDeliveryPayableMinor,
        codEligible,
      });

      itemsSubtotalMinor += groupItemsSubtotalMinor;
      deliveryFeeTotalMinor += routing.deliveryFeeMinor;
    }

    const grandTotalMinor = itemsSubtotalMinor + deliveryFeeTotalMinor + taxTotalMinor;
    const allGroupsCodEligible = plannedGroups.every((g) => g.codEligible);

    return {
      groups: plannedGroups,
      itemsSubtotalMinor,
      deliveryFeeTotalMinor,
      taxTotalMinor,
      grandTotalMinor,
      maxCodPerDeliveryMinor,
      allGroupsCodEligible,
    };
  }

  /**
   * Read-only Checkout Preview: validates all sellers, branches, products, variants,
   * stock availability, fulfilment routing, delivery charges and per-delivery COD limits.
   * NEVER creates orders or permanently reserves inventory.
   */
  async previewCheckout(principal: AuthenticatedPrincipal, input: CheckoutPreviewRequest) {
    const plan = await this.validateAndPlanCheckout(input);
    const deliveryCount = plan.groups.length;

    return {
      isPreviewOnly: true,
      customerId: principal.sub,
      currencyCode: 'INR',
      deliveryCount,
      separateDeliveriesRequired: deliveryCount > 1,
      honestDeliveryNotice:
        deliveryCount > 1
          ? `Your checkout contains ${deliveryCount} separate seller/branch deliveries. Each delivery arrives independently with its own ETA and per-delivery payable amount.`
          : 'Single seller-branch delivery.',
      fulfilmentGroups: plan.groups.map((g, idx) => ({
        groupIndex: idx + 1,
        sellerId: g.seller.id,
        sellerDisplayName: g.seller.displayName,
        branchId: g.branch.id,
        branchName: g.branch.name,
        businessCategory: g.businessCategory,
        fulfilmentMode: g.routing.fulfilmentMode,
        etaLabel: g.routing.etaLabel,
        promisedEtaAt: g.routing.promisedEtaAt.toISOString(),
        itemSubtotalMinor: g.itemSubtotalMinor.toString(),
        deliveryFeeMinor: g.deliveryFeeMinor.toString(),
        taxMinor: g.taxMinor.toString(),
        perDeliveryPayableMinor: g.perDeliveryPayableMinor.toString(),
        codEligible: g.codEligible,
        codPayableOnThisDeliveryMinor:
          input.paymentMethod === PaymentMethodType.COD
            ? g.perDeliveryPayableMinor.toString()
            : '0',
        items: g.lines.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          productName: l.productNameSnapshot,
          variantName: l.variantNameSnapshot,
          sku: l.skuSnapshot,
          unitType: l.unitType,
          quantity: l.quantity,
          unitPriceMinor: l.unitPriceMinor.toString(),
          lineSubtotalMinor: l.lineSubtotalMinor.toString(),
        })),
      })),
      totals: {
        itemsSubtotalMinor: plan.itemsSubtotalMinor.toString(),
        deliveryFeeTotalMinor: plan.deliveryFeeTotalMinor.toString(),
        taxTotalMinor: plan.taxTotalMinor.toString(),
        grandTotalMinor: plan.grandTotalMinor.toString(),
        taxNotice:
          'Taxes remain 0 paise pending verified GST/TCS/TDS configuration approved by qualified CA.',
      },
      paymentOptions: [
        {
          method: PaymentMethodType.COD,
          eligible: plan.allGroupsCodEligible,
          maxCodPerDeliveryMinor: plan.maxCodPerDeliveryMinor.toString(),
          policyNote:
            'COD is collected independently per physical delivery. A local rider only collects cash for their own delivery job.',
        },
        {
          method: PaymentMethodType.ONLINE,
          eligible: true,
          policyNote:
            'LOCAL_DEV_MOCK_ONLY — PAYMENT_GATEWAY_STATUS = NOT_VERIFIED. No real gateway called.',
        },
      ],
    };
  }

  /**
   * Final Atomic Multi-Seller Checkout:
   * Executes inside a single PostgreSQL Serializable transaction with strict idempotency,
   * server-side pricing, optimistic inventory reservation, fulfilment mode dispatch,
   * and per-delivery COD / SellerPayable allocation.
   */
  async executeCheckout(
    principal: AuthenticatedPrincipal,
    input: CheckoutSubmitRequest,
  ): Promise<{
    orderGroup: PersistedPhase4OrderGroup;
    duplicatePrevented: boolean;
    codObligations: Array<{
      type: 'LOCAL_RIDER_COD' | 'COURIER_COD';
      sellerOrderId: string;
      deliveryJobId?: string;
      carrierShipmentId?: string;
      expectedAmountMinor: string;
      status: string;
    }>;
  }> {
    return this.txManager.runInTransaction(
      async (tx) => {
        // 1. Idempotency guard (prevent duplicate checkout orders & duplicate reservations)
        const existing = await this.checkoutOrderRepo.findOrderGroupByIdempotencyKey(
          input.idempotencyKey,
          tx,
        );
        if (existing) {
          if (existing.customerRefId !== principal.sub) {
            throw new ForbiddenException({
              code: 'IDEMPOTENCY_KEY_OWNERSHIP_MISMATCH',
              message: 'Idempotency key belongs to another customer.',
            });
          }
          const codObligations = await this.loadCodObligationsSummary(existing, tx);
          return { orderGroup: existing, duplicatePrevented: true, codObligations };
        }

        // 2. Re-validate live sellers, branches, products, variants, stock, routing & server prices
        const plan = await this.validateAndPlanCheckout(input, tx);

        // 3. Prepare order graph IDs & mock payment / mock carrier references
        const orderGroupId = crypto.randomUUID();
        const orderGroupCode = `DC-ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        let paymentProviderCode = 'COD_OFFLINE_COLLECTION';
        let paymentProviderOrderRef: string | null = null;
        let paymentStatus: 'INITIATED' | 'CAPTURED' = 'INITIATED';
        let paymentCapturedAt: Date | null = null;

        if (input.paymentMethod === PaymentMethodType.ONLINE) {
          const mockIntent = await this.paymentAdapter.createPaymentIntent({
            orderGroupId,
            amountMinor: plan.grandTotalMinor,
            idempotencyKey: `pay-${input.idempotencyKey}`,
          });
          paymentProviderCode = this.paymentAdapter.providerName;
          paymentProviderOrderRef = mockIntent.gatewayOrderId;
          paymentStatus = 'CAPTURED'; // Local dev mock capture only — NOT a real payment gateway
          paymentCapturedAt = new Date();
        }

        const sellerOrderBuildList: Array<{
          planGroup: PlannedSellerBranchGroup;
          sellerOrderId: string;
          sellerOrderCode: string;
          fulfilmentGroupId: string;
          deliveryJobId?: string;
          carrierShipmentId?: string;
          awbNumber?: string;
          carrierCode?: string;
        }> = [];

        const graphSellerOrders = [];
        for (let idx = 0; idx < plan.groups.length; idx += 1) {
          const g = plan.groups[idx]!;
          const sellerOrderId = crypto.randomUUID();
          const sellerOrderCode = `${orderGroupCode}-S${idx + 1}`;
          const fulfilmentGroupId = crypto.randomUUID();

          const pickupAddressJson: Record<string, unknown> = {
            branchId: g.branch.id,
            branchName: g.branch.name,
            addressLine1: g.branch.addressLine1,
            city: g.branch.city,
            stateCode: g.branch.stateCode,
            pincode: g.branch.pincode,
            pickupInstructions: g.branch.pickupInstructions,
          };
          const dropAddressJson: Record<string, unknown> = {
            recipientName: input.deliveryAddress.recipientName,
            phoneE164: input.deliveryAddress.phoneE164,
            addressLine1: input.deliveryAddress.addressLine1,
            addressLine2: input.deliveryAddress.addressLine2 ?? null,
            landmark: input.deliveryAddress.landmark ?? null,
            city: input.deliveryAddress.city,
            stateCode: input.deliveryAddress.stateCode,
            pincode: input.deliveryAddress.pincode,
            countryCode: input.deliveryAddress.countryCode,
          };
          const packageSummaryJson: Record<string, unknown> = {
            itemCount: g.lines.length,
            category: g.businessCategory,
            items: g.lines.map((l) => ({
              sku: l.skuSnapshot,
              name: l.productNameSnapshot,
              qty: l.quantity,
              unitType: l.unitType,
            })),
          };

          const isCod = input.paymentMethod === PaymentMethodType.COD;
          const codForThisDeliveryMinor = isCod ? g.perDeliveryPayableMinor : 0n;

          let deliveryJobInput:
            | {
                id: string;
                jobType: DeliveryJobType;
                deliveryFeeMinor: bigint;
                codAmountDueMinor: bigint;
                pickupAddressJson: Record<string, unknown>;
                dropAddressJson: Record<string, unknown>;
                deliveryInstructions: string | null;
                packageSummaryJson: Record<string, unknown>;
              }
            | undefined;

          let carrierShipmentInput:
            | {
                id: string;
                carrierCode: string;
                carrierAdapterName: string;
                isMockShipment: boolean;
                awbNumber: string;
                idempotencyKey: string;
                isCod: boolean;
                codAmountMinor: bigint;
                shippingChargeMinor: bigint;
                pickupAddressJson: Record<string, unknown>;
                dropAddressJson: Record<string, unknown>;
                packageSummaryJson: Record<string, unknown>;
                trackingUrl: string | null;
              }
            | undefined;

          if (
            g.routing.fulfilmentMode === FulfilmentMode.INSTANT_DELIVERY ||
            g.routing.fulfilmentMode === FulfilmentMode.LOCAL_STORE_DELIVERY
          ) {
            const deliveryJobId = crypto.randomUUID();
            deliveryJobInput = {
              id: deliveryJobId,
              jobType:
                g.routing.fulfilmentMode === FulfilmentMode.INSTANT_DELIVERY
                  ? DeliveryJobType.INSTANT_FOOD
                  : DeliveryJobType.LOCAL_STORE,
              deliveryFeeMinor: g.deliveryFeeMinor,
              codAmountDueMinor: codForThisDeliveryMinor,
              pickupAddressJson,
              dropAddressJson,
              deliveryInstructions: input.deliveryInstructions ?? null,
              packageSummaryJson,
            };
            sellerOrderBuildList.push({
              planGroup: g,
              sellerOrderId,
              sellerOrderCode,
              fulfilmentGroupId,
              deliveryJobId,
            });
          } else if (g.routing.fulfilmentMode === FulfilmentMode.THIRD_PARTY_SHIPPING) {
            // Mode D — THIRD_PARTY_SHIPPING unified onto Phase 7 CourierAdapterRegistry (with idempotency key)
            const carrierShipmentId = crypto.randomUUID();
            const carrierIdemKey = `ship-${input.idempotencyKey}-${idx}`;
            const carrierCode = g.routing.carrierEstimate?.carrierCode ?? 'MOCK_3PL_EXPRESS';
            const totalQtyUnits = g.lines.reduce(
              (sum, line) => sum + Math.max(1, Math.ceil(Number(line.qtyMilli) / 1000)),
              0,
            );
            const estimatedWeightGrams = Math.max(250, totalQtyUnits * 350);
            const registryAdapter = this.courierRegistry?.resolve(carrierCode);
            const booked = registryAdapter
              ? await registryAdapter.createShipment({
                  shipmentId: carrierShipmentId,
                  sellerOrderId,
                  serviceCode: 'EXPRESS_AIR',
                  pickupPincode: g.branch.pincode,
                  dropPincode: input.deliveryAddress.pincode,
                  weightGrams: estimatedWeightGrams,
                  isCod,
                  codAmountMinor: codForThisDeliveryMinor,
                  idempotencyKey: carrierIdemKey,
                })
              : await this.carrierAdapter.createShipment({
                  shipmentId: carrierShipmentId,
                  codAmountMinor: codForThisDeliveryMinor,
                  idempotencyKey: carrierIdemKey,
                });
            carrierShipmentInput = {
              id: carrierShipmentId,
              carrierCode,
              carrierAdapterName: registryAdapter
                ? registryAdapter.adapterType
                : this.carrierAdapter.providerName,
              isMockShipment: true,
              awbNumber: booked.awbNumber,
              idempotencyKey: carrierIdemKey,
              isCod,
              codAmountMinor: codForThisDeliveryMinor,
              shippingChargeMinor: g.deliveryFeeMinor,
              pickupAddressJson,
              dropAddressJson,
              packageSummaryJson,
              trackingUrl: `https://mock-carrier.deliverycaptain.local/track/${booked.awbNumber}`,
            };
            sellerOrderBuildList.push({
              planGroup: g,
              sellerOrderId,
              sellerOrderCode,
              fulfilmentGroupId,
              carrierShipmentId,
              awbNumber: booked.awbNumber,
              carrierCode,
            });
          } else if (g.routing.fulfilmentMode === FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT) {
            // HIGH defect fix: NEVER allow Mode C to fall into Mode D CarrierShipment booking!
            throw new BadRequestException({
              code: 'MODE_C_CHECKOUT_NOT_WIRED',
              message:
                'HUB_CONSOLIDATED_SHIPMENT (Mode C) inbound consignment creation is not yet wired inside unified checkout. Keep DC_ENABLE_MODE_C_CHECKOUT=false or create consignments via Phase 10 hub endpoints.',
            });
          } else {
            throw new BadRequestException({
              code: 'UNSUPPORTED_FULFILMENT_MODE',
              message: `Unsupported fulfilment mode: ${String(g.routing.fulfilmentMode)}.`,
            });
          }

          graphSellerOrders.push({
            id: sellerOrderId,
            sellerId: g.seller.id,
            sellerBranchId: g.branch.id,
            sellerOrderCode,
            businessCategory: g.businessCategory,
            fulfilmentMode: g.routing.fulfilmentMode,
            itemSubtotalMinor: g.itemSubtotalMinor,
            commissionMinor: g.commissionMinor,
            taxMinor: g.taxMinor,
            sellerNetExpectedMinor: g.sellerNetExpectedMinor,
            items: g.lines.map((l) => ({
              productId: l.productId,
              variantId: l.variantId,
              productNameSnapshot: l.productNameSnapshot,
              variantNameSnapshot: l.variantNameSnapshot,
              skuSnapshot: l.skuSnapshot,
              unitType: l.unitType,
              quantity: l.quantity,
              unitPriceMinor: l.unitPriceMinor,
              lineSubtotalMinor: l.lineSubtotalMinor,
              taxMinor: l.taxMinor,
            })),
            fulfilmentGroup: {
              id: fulfilmentGroupId,
              fulfilmentMode: g.routing.fulfilmentMode,
              deliveryFeeMinor: g.deliveryFeeMinor,
              codExpectedMinor: codForThisDeliveryMinor,
              promisedEtaAt: g.routing.promisedEtaAt,
            },
            deliveryJob: deliveryJobInput,
            carrierShipment: carrierShipmentInput,
          });
        }

        // 4. Reserve branch inventory FIRST before persisting order graph (or compensate if any line conflicts)
        const reservedSellerOrderIds: string[] = [];
        try {
          for (const built of sellerOrderBuildList) {
            for (const line of built.planGroup.lines) {
              if (!line.trackInventory) continue;
              await this.reservationService.reserveLineInTx(
                {
                  orderGroupId,
                  sellerOrderId: built.sellerOrderId,
                  sellerId: built.planGroup.seller.id,
                  branchId: built.planGroup.branch.id,
                  variantId: line.variantId,
                  quantity: line.quantity,
                  trackInventory: line.trackInventory,
                  idempotencyKey: `res-${input.idempotencyKey}-${built.sellerOrderId}-${line.variantId}`,
                },
                principal.sub,
                tx,
              );
            }
            reservedSellerOrderIds.push(built.sellerOrderId);
          }
        } catch (err) {
          // Defensive compensation for test adapters lacking native DB rollback; real PostgreSQL rolls back automatically
          for (const soId of reservedSellerOrderIds) {
            await this.reservationService.releaseForSellerOrderInTx(
              {
                sellerOrderId: soId,
                targetStatus: InventoryReservationStatus.RELEASED,
                reason: 'CHECKOUT_TRANSACTION_ABORTED',
                actorUserId: principal.sub,
              },
              tx,
            );
          }
          throw err;
        }

        // 5. Persist Parent CustomerOrderGroup + SellerOrders + Items + FulfilmentGroups + Jobs/Shipments
        const orderGroup = await this.checkoutOrderRepo.createCheckoutOrderGraph(
          {
            id: orderGroupId,
            orderGroupCode,
            externalSource: 'DIRECT_API',
            customerRefId: principal.sub,
            idempotencyKey: input.idempotencyKey,
            itemsSubtotalMinor: plan.itemsSubtotalMinor,
            deliveryFeeTotalMinor: plan.deliveryFeeTotalMinor,
            taxTotalMinor: plan.taxTotalMinor,
            grandTotalMinor: plan.grandTotalMinor,
            paymentMethod: input.paymentMethod,
            status: OrderGroupStatus.CONFIRMED,
            deliveryCity: input.deliveryAddress.city,
            deliveryPincode: input.deliveryAddress.pincode,
            deliveryAddressJson: input.deliveryAddress as unknown as Record<string, unknown>,
            deliveryInstructions: input.deliveryInstructions ?? null,
            paymentRecord: {
              idempotencyKey: `pay-${input.idempotencyKey}`,
              paymentMethod: input.paymentMethod,
              providerCode: paymentProviderCode,
              providerOrderRef: paymentProviderOrderRef,
              amountMinor: plan.grandTotalMinor,
              status: paymentStatus,
              capturedAt: paymentCapturedAt,
            },
            sellerOrders: graphSellerOrders,
          },
          tx,
        );

        // 6. Per-delivery COD allocation & SellerPayables (STRICT per-physical-delivery isolation)
        const codObligations: Array<{
          type: 'LOCAL_RIDER_COD' | 'COURIER_COD';
          sellerOrderId: string;
          deliveryJobId?: string;
          carrierShipmentId?: string;
          expectedAmountMinor: string;
          status: string;
        }> = [];

        for (const built of sellerOrderBuildList) {
          const g = built.planGroup;

          // Pending seller payable created for every seller order — NOT eligible for payout yet!
          await this.codRepo.createPayable(
            {
              orderGroupId,
              sellerOrderId: built.sellerOrderId,
              sellerId: g.seller.id,
              grossMinor: g.itemSubtotalMinor,
              commissionMinor: g.commissionMinor,
              refundsDeductedMinor: 0n,
              netPayableMinor: g.sellerNetExpectedMinor,
              status: 'PENDING_VERIFICATION',
              reserveCleared: false,
              settlementId: null,
            },
            tx,
          );

          if (input.paymentMethod === PaymentMethodType.COD) {
            if (built.deliveryJobId) {
              const cod = await this.codRepo.createLocalCod(
                {
                  orderGroupId,
                  fulfilmentGroupId: built.fulfilmentGroupId,
                  deliveryJobId: built.deliveryJobId,
                  riderId: null, // Unassigned in Phase 4 — Phase 5 Rider Dispatch attaches rider
                  expectedAmountMinor: g.perDeliveryPayableMinor,
                  deliveryFeeMinor: g.deliveryFeeMinor,
                  collectedAmountMinor: 0n,
                  verifiedAmountMinor: 0n,
                  shortageAmountMinor: 0n,
                  status: LocalCodStatus.COD_AMOUNT_DUE,
                  handoverBatchId: null,
                  allocations: [
                    {
                      sellerOrderId: built.sellerOrderId,
                      sellerId: g.seller.id,
                      itemSubtotalMinor: g.itemSubtotalMinor,
                      commissionMinor: g.commissionMinor,
                    },
                  ],
                  collectIdempotencyKey: null,
                  cancelled: false,
                },
                tx,
              );
              codObligations.push({
                type: 'LOCAL_RIDER_COD',
                sellerOrderId: built.sellerOrderId,
                deliveryJobId: built.deliveryJobId,
                expectedAmountMinor: cod.expectedAmountMinor.toString(),
                status: cod.status,
              });
            } else if (built.carrierShipmentId && built.awbNumber && built.carrierCode) {
              const courierCod = await this.codRepo.createCourierCod(
                {
                  orderGroupId,
                  sellerOrderId: built.sellerOrderId,
                  sellerId: g.seller.id,
                  carrierShipmentId: built.carrierShipmentId,
                  carrierCode: built.carrierCode,
                  awbNumber: built.awbNumber,
                  expectedCodMinor: g.perDeliveryPayableMinor,
                  shippingFeeMinor: g.deliveryFeeMinor,
                  commissionMinor: g.commissionMinor,
                  reportedCollectedMinor: 0n,
                  totalRemittedGrossMinor: 0n,
                  totalDeductionsMinor: 0n,
                  totalBankCreditMinor: 0n,
                  outstandingMinor: g.perDeliveryPayableMinor,
                  status: CourierCodStatus.COURIER_COD_EXPECTED,
                  remittanceDueAtMs: null,
                  processedWebhookEventIds: [],
                },
                tx,
              );
              codObligations.push({
                type: 'COURIER_COD',
                sellerOrderId: built.sellerOrderId,
                carrierShipmentId: built.carrierShipmentId,
                expectedAmountMinor: courierCod.expectedCodMinor.toString(),
                status: courierCod.status,
              });
            }
          }
        }

        // For ONLINE payments (mock local adapter only), post a balanced double-entry clearing ledger transaction
        if (input.paymentMethod === PaymentMethodType.ONLINE) {
          const clearingAcc = await this.ledger.getOrCreateAccount(
            LedgerAccountType.COMPANY_CASH_OR_BANK,
            'platform',
            tx,
          );
          const liabilityAcc = await this.ledger.getOrCreateAccount(
            LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
            'platform',
            tx,
          );
          await this.ledger.postTransaction(
            {
              idempotencyKey: `ldg-online-checkout-${orderGroupId}`,
              txType: 'ONLINE_CHECKOUT_CAPTURED_MOCK',
              referenceType: 'CustomerOrderGroup',
              referenceId: orderGroupId,
              description: `Local mock online checkout captured for ${orderGroupCode} (PAYMENT_GATEWAY_STATUS = NOT_VERIFIED)`,
              createdByActorId: principal.sub,
              entries: [
                {
                  accountId: clearingAcc.id,
                  direction: LedgerEntryDirection.DEBIT,
                  amountMinor: plan.grandTotalMinor,
                },
                {
                  accountId: liabilityAcc.id,
                  direction: LedgerEntryDirection.CREDIT,
                  amountMinor: plan.grandTotalMinor,
                },
              ],
            },
            tx,
          );
        }

        // 7. Immutable status history, initial tracking events, outbox & audit log
        await this.checkoutOrderRepo.appendStatusHistory(
          {
            orderGroupId,
            entityType: 'ORDER_GROUP',
            entityId: orderGroupId,
            fromStatus: null,
            toStatus: OrderGroupStatus.CONFIRMED,
            reason: `Unified checkout created (${sellerOrderBuildList.length} seller order(s))`,
            actorUserId: principal.sub,
            actorRole: principal.roles[0] ?? 'CUSTOMER',
          },
          tx,
        );

        for (const built of sellerOrderBuildList) {
          await this.checkoutOrderRepo.appendStatusHistory(
            {
              orderGroupId,
              entityType: 'SELLER_ORDER',
              entityId: built.sellerOrderId,
              fromStatus: null,
              toStatus: SellerOrderStatus.PENDING_ACCEPTANCE,
              reason: `Routed via ${built.planGroup.routing.fulfilmentMode}`,
              actorUserId: principal.sub,
              actorRole: principal.roles[0] ?? 'CUSTOMER',
            },
            tx,
          );

          await this.checkoutOrderRepo.appendTrackingEvent(
            {
              orderGroupId,
              sellerOrderId: built.sellerOrderId,
              fulfilmentGroupId: built.fulfilmentGroupId,
              deliveryJobId: built.deliveryJobId ?? null,
              carrierShipmentId: built.carrierShipmentId ?? null,
              eventCode: 'ORDER_PLACED',
              eventTitle: 'Order placed — awaiting seller acceptance',
              eventDescription: built.carrierShipmentId
                ? `Mock 3PL shipment ${built.awbNumber} created; awaiting seller packing.`
                : `Local delivery job queued (unassigned) for ${built.planGroup.branch.name}.`,
              locationText: `${built.planGroup.branch.city} (${built.planGroup.branch.pincode})`,
              isMockEvent: Boolean(built.carrierShipmentId),
            },
            tx,
          );
        }

        await this.outboxRepo.enqueue(
          {
            aggregateType: 'CustomerOrderGroup',
            aggregateId: orderGroupId,
            eventType: 'CHECKOUT_ORDER_CREATED',
            payloadJson: {
              orderGroupId,
              orderGroupCode,
              sellerOrderIds: sellerOrderBuildList.map((b) => b.sellerOrderId),
              paymentMethod: input.paymentMethod,
              grandTotalMinor: plan.grandTotalMinor.toString(),
            },
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'CUSTOMER',
            action: 'CHECKOUT_ORDER_CREATED',
            resourceType: 'CustomerOrderGroup',
            resourceId: orderGroupId,
            afterJson: {
              orderGroupCode,
              sellerOrderCount: sellerOrderBuildList.length,
              paymentMethod: input.paymentMethod,
              grandTotalMinor: plan.grandTotalMinor.toString(),
            },
          },
          tx,
        );

        const refreshed =
          (await this.checkoutOrderRepo.findOrderGroupById(orderGroupId, tx)) ?? orderGroup;
        return { orderGroup: refreshed, duplicatePrevented: false, codObligations };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async loadCodObligationsSummary(
    orderGroup: PersistedPhase4OrderGroup,
    tx?: PersistenceTx,
  ): Promise<
    Array<{
      type: 'LOCAL_RIDER_COD' | 'COURIER_COD';
      sellerOrderId: string;
      deliveryJobId?: string;
      carrierShipmentId?: string;
      expectedAmountMinor: string;
      status: string;
    }>
  > {
    const out: Array<{
      type: 'LOCAL_RIDER_COD' | 'COURIER_COD';
      sellerOrderId: string;
      deliveryJobId?: string;
      carrierShipmentId?: string;
      expectedAmountMinor: string;
      status: string;
    }> = [];

    for (const so of orderGroup.sellerOrders) {
      for (const dj of so.deliveryJobs) {
        const localCod = await this.codRepo.findLocalCodByJobId(dj.id, tx);
        if (localCod) {
          out.push({
            type: 'LOCAL_RIDER_COD',
            sellerOrderId: so.id,
            deliveryJobId: dj.id,
            expectedAmountMinor: localCod.expectedAmountMinor.toString(),
            status: localCod.status,
          });
        }
      }
      for (const cs of so.carrierShipments) {
        const courierCod = await this.codRepo.findCourierCodByShipmentId(cs.id, tx);
        if (courierCod) {
          out.push({
            type: 'COURIER_COD',
            sellerOrderId: so.id,
            carrierShipmentId: cs.id,
            expectedAmountMinor: courierCod.expectedCodMinor.toString(),
            status: courierCod.status,
          });
        }
      }
    }
    return out;
  }
}
