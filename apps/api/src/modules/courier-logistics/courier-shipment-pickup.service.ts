import crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CarrierShipmentStatus, Prisma } from '@prisma/client';
import {
  CourierCodStatus,
  CourierNormalizedStatus,
  CourierPickupStatus,
  FulfilmentMode,
  PermissionCode,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  COD_SETTLEMENT_REPOSITORY,
  ICodAndSettlementRepository,
} from '../../persistence/repositories/interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  ICheckoutOrderRepository,
} from '../../persistence/repositories/phase4.interfaces';
import {
  IPhase7CourierRepository,
  PersistedCourierParcel,
  PersistedCourierPickup,
  PersistedPhase7Shipment,
  PHASE7_COURIER_REPOSITORY,
} from '../../persistence/repositories/phase7.interfaces';
import { AuditService } from '../audit/audit.module';
import { OutboxService } from '../outbox/outbox.module';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';
import { IObjectStorageAdapter, OBJECT_STORAGE_ADAPTER } from '../storage/storage.module';
import { CourierAdapterRegistry, CourierProviderTimeoutError } from './mock-courier.adapters';

export function serializeParcel(p: PersistedCourierParcel) {
  return {
    id: p.id,
    parcelReference: p.parcelReference,
    sellerOrderId: p.sellerOrderId,
    carrierShipmentId: p.carrierShipmentId,
    sellerId: p.sellerId,
    branchId: p.branchId,
    weightGrams: p.weightGrams,
    lengthCm: p.lengthCm,
    widthCm: p.widthCm,
    heightCm: p.heightCm,
    packageCount: p.packageCount,
    declaredValueMinor: p.declaredValueMinor.toString(),
    itemDescription: p.itemDescription,
    shipmentCategory: p.shipmentCategory,
    handlingInstructions: p.handlingInstructions,
    isPackedConfirmed: p.isPackedConfirmed,
    packedAt: p.packedAt,
    packedByUserId: p.packedByUserId,
    version: p.version,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function serializeShipment(s: PersistedPhase7Shipment, opts?: { scrubAddresses?: boolean }) {
  return {
    id: s.id,
    orderGroupId: s.orderGroupId,
    fulfilmentGroupId: s.fulfilmentGroupId,
    sellerOrderId: s.sellerOrderId,
    sellerId: s.sellerId,
    branchId: s.branchId,
    providerId: s.providerId,
    carrierCode: s.carrierCode,
    serviceCode: s.serviceCode,
    quoteId: s.quoteId,
    carrierAdapterName: s.carrierAdapterName,
    isMockShipment: s.isMockShipment,
    mockNotice: s.isMockShipment
      ? 'LOCAL_DEV_MOCK_ONLY — Synthetic local mock courier booking.'
      : undefined,
    providerShipmentRef: s.providerShipmentRef,
    awbNumber: s.awbNumber,
    idempotencyKey: s.idempotencyKey,
    bookingState: s.bookingState,
    isCod: s.isCod,
    codAmountMinor: s.codAmountMinor.toString(),
    shippingChargeMinor: s.shippingChargeMinor.toString(),
    pickupAddressJson: opts?.scrubAddresses ? undefined : s.pickupAddressJson,
    dropAddressJson: opts?.scrubAddresses ? undefined : s.dropAddressJson,
    packageSummaryJson: s.packageSummaryJson,
    status: s.status,
    normalizedStatus: s.normalizedStatus,
    trackingUrl: s.trackingUrl,
    labelBucket: s.labelBucket,
    labelObjectKey: s.labelObjectKey,
    labelFormat: s.labelFormat,
    labelGeneratedAt: s.labelGeneratedAt,
    estimatedDeliveryAt: s.estimatedDeliveryAt,
    dispatchedAt: s.dispatchedAt,
    deliveredAt: s.deliveredAt,
    rtoInitiatedAt: s.rtoInitiatedAt,
    returnedToSellerAt: s.returnedToSellerAt,
    cancelledAt: s.cancelledAt,
    cancellationReason: s.cancellationReason,
    lastWebhookEventAt: s.lastWebhookEventAt,
    version: s.version,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

export function serializePickup(p: PersistedCourierPickup) {
  return {
    id: p.id,
    carrierShipmentId: p.carrierShipmentId,
    providerCode: p.providerCode,
    sellerId: p.sellerId,
    branchId: p.branchId,
    idempotencyKey: p.idempotencyKey,
    providerPickupRef: p.providerPickupRef,
    scheduledWindowStart: p.scheduledWindowStart,
    scheduledWindowEnd: p.scheduledWindowEnd,
    status: p.status,
    failureReason: p.failureReason,
    pickedUpAt: p.pickedUpAt,
    cancelledAt: p.cancelledAt,
    isMockPickup: p.isMockPickup,
    version: p.version,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

@Injectable()
export class CourierShipmentAndPickupService {
  constructor(
    @Inject(PHASE7_COURIER_REPOSITORY) private readonly repo: IPhase7CourierRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY) private readonly checkoutRepo: ICheckoutOrderRepository,
    @Inject(COD_SETTLEMENT_REPOSITORY) private readonly codRepo: ICodAndSettlementRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(CourierAdapterRegistry) private readonly registry: CourierAdapterRegistry,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(OBJECT_STORAGE_ADAPTER) private readonly storage: IObjectStorageAdapter,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  private isOpsCarrierAdmin(principal: AuthenticatedPrincipal): boolean {
    return (
      principal.permissions.includes(PermissionCode.OPS_CARRIERS_MANAGE) ||
      principal.permissions.includes(PermissionCode.OPS_ORDERS_OVERRIDE)
    );
  }

  private async resolveSellerScopeIfNotAdmin(
    principal: AuthenticatedPrincipal,
    targetSellerId?: string,
  ): Promise<{ isAdmin: boolean; sellerId: string | null }> {
    if (this.isOpsCarrierAdmin(principal)) {
      return { isAdmin: true, sellerId: targetSellerId ?? null };
    }
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'ORDERS_WRITE',
    });
    if (targetSellerId && targetSellerId !== access.sellerId) {
      throw new ForbiddenException({
        code: 'SELLER_TENANT_ISOLATION_VIOLATION',
        message: 'Access to another seller shipping resource is strictly forbidden.',
      });
    }
    return { isAdmin: false, sellerId: access.sellerId };
  }

  /* ============================================================================
   * 1. PARCEL PREPARATION & VALIDATION
   * ============================================================================ */

  async upsertParcel(
    principal: AuthenticatedPrincipal,
    input: {
      sellerOrderId: string;
      branchId?: string;
      weightGrams: number;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      packageCount: number;
      declaredValueMinor: bigint;
      itemDescription: string;
      shipmentCategory: string;
      handlingInstructions?: string;
      confirmPacked: boolean;
    },
  ) {
    const sellerOrder = await this.checkoutRepo.findSellerOrderById(input.sellerOrderId);
    if (!sellerOrder) {
      throw new NotFoundException({
        code: 'SELLER_ORDER_NOT_FOUND',
        message: `Seller order ${input.sellerOrderId} not found.`,
      });
    }

    await this.resolveSellerScopeIfNotAdmin(principal, sellerOrder.sellerId);

    const existingList = await this.repo.listParcelsBySellerOrder(sellerOrder.id);
    const activeShipment = await this.repo.findActiveShipmentBySellerOrderId(sellerOrder.id);

    if (existingList.length > 0) {
      const target = existingList[0]!;
      const updated = await this.repo.updateParcelOptimistic(target.id, target.version, {
        weightGrams: input.weightGrams,
        lengthCm: input.lengthCm,
        widthCm: input.widthCm,
        heightCm: input.heightCm,
        packageCount: input.packageCount,
        declaredValueMinor: input.declaredValueMinor,
        itemDescription: input.itemDescription,
        shipmentCategory: input.shipmentCategory,
        handlingInstructions: input.handlingInstructions ?? null,
        isPackedConfirmed: input.confirmPacked,
        packedAt: input.confirmPacked ? new Date() : null,
        packedByUserId: input.confirmPacked ? principal.sub : null,
        ...(activeShipment ? { carrierShipmentId: activeShipment.id } : {}),
      });
      return { parcel: serializeParcel(updated) };
    }

    const created = await this.repo.createParcel({
      parcelReference: `PCL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      sellerOrderId: sellerOrder.id,
      carrierShipmentId: activeShipment?.id ?? null,
      sellerId: sellerOrder.sellerId,
      branchId: input.branchId ?? sellerOrder.sellerBranchId,
      weightGrams: input.weightGrams,
      lengthCm: input.lengthCm,
      widthCm: input.widthCm,
      heightCm: input.heightCm,
      packageCount: input.packageCount,
      declaredValueMinor: input.declaredValueMinor,
      itemDescription: input.itemDescription,
      shipmentCategory: input.shipmentCategory,
      handlingInstructions: input.handlingInstructions ?? null,
      isPackedConfirmed: input.confirmPacked,
      packedAt: input.confirmPacked ? new Date().toISOString() : null,
      packedByUserId: input.confirmPacked ? principal.sub : null,
    });

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'SELLER_OWNER',
      action: 'COURIER_PARCEL_PREPARED',
      resourceType: 'CourierParcel',
      resourceId: created.id,
      afterJson: {
        sellerOrderId: created.sellerOrderId,
        weightGrams: created.weightGrams,
        isPackedConfirmed: created.isPackedConfirmed,
      },
    });

    return { parcel: serializeParcel(created) };
  }

  /* ============================================================================
   * 2. SHIPMENT BOOKING, TIMEOUT RECOVERY & CANCELLATION
   * ============================================================================ */

  async bookShipment(
    principal: AuthenticatedPrincipal,
    input: {
      sellerOrderId: string;
      providerCode: string;
      serviceCode: string;
      quoteId?: string;
      parcelId?: string;
      idempotencyKey: string;
      simulateProviderTimeoutAfterBooking: boolean;
    },
  ) {
    // 1. Idempotent replay check
    const replayed = await this.repo.findShipmentByIdempotencyKey(input.idempotencyKey);
    if (replayed) {
      await this.resolveSellerScopeIfNotAdmin(principal, replayed.sellerId);
      if (replayed.sellerOrderId !== input.sellerOrderId) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'Idempotency key already used for a different seller order.',
        });
      }
      return { shipment: serializeShipment(replayed), duplicatePrevented: true };
    }

    const sellerOrder = await this.checkoutRepo.findSellerOrderById(input.sellerOrderId);
    if (!sellerOrder) {
      throw new NotFoundException({
        code: 'SELLER_ORDER_NOT_FOUND',
        message: `Seller order ${input.sellerOrderId} not found.`,
      });
    }
    await this.resolveSellerScopeIfNotAdmin(principal, sellerOrder.sellerId);

    if (sellerOrder.fulfilmentMode !== FulfilmentMode.THIRD_PARTY_SHIPPING) {
      throw new BadRequestException({
        code: 'NOT_THIRD_PARTY_SHIPPING_ORDER',
        message: `Seller order ${sellerOrder.sellerOrderCode} uses ${sellerOrder.fulfilmentMode}, not THIRD_PARTY_SHIPPING.`,
      });
    }

    const existingActive = await this.repo.findActiveShipmentBySellerOrderId(sellerOrder.id);
    if (existingActive) {
      throw new ConflictException({
        code: 'DUPLICATE_SHIPMENT_FOR_SELLER_ORDER',
        message: `An active courier shipment (${existingActive.awbNumber}) already exists for seller order ${sellerOrder.sellerOrderCode}.`,
      });
    }

    const provider = await this.repo.findProviderByCode(input.providerCode);
    if (!provider || !provider.isActive) {
      throw new BadRequestException({
        code: 'COURIER_PROVIDER_INACTIVE',
        message: `Courier provider ${input.providerCode} is not active or not configured.`,
      });
    }
    if (provider.circuitState === 'OPEN') {
      throw new ServiceUnavailableException({
        code: 'COURIER_CIRCUIT_OPEN',
        message: `Courier provider ${provider.code} circuit breaker is currently OPEN. Run health check or select another provider.`,
      });
    }
    const adapter = this.registry.resolve(provider.adapterType);
    if (!adapter) {
      throw new BadRequestException({
        code: 'ADAPTER_NOT_REGISTERED',
        message: `Adapter ${provider.adapterType} is unavailable.`,
      });
    }

    // 2. Validate Quote (if supplied) & Revalidate Live Serviceability
    const orderGroup = await this.checkoutRepo.findOrderGroupById(sellerOrder.orderGroupId);
    if (!orderGroup) {
      throw new NotFoundException({ code: 'ORDER_GROUP_NOT_FOUND', message: 'Order group missing.' });
    }
    const fg = sellerOrder.fulfilmentGroups[0];
    if (!fg) {
      throw new BadRequestException({ code: 'FULFILMENT_GROUP_MISSING', message: 'No fulfilment group found.' });
    }

    let parcel: PersistedCourierParcel | null = null;
    if (input.parcelId) {
      parcel = await this.repo.findParcelById(input.parcelId);
      if (!parcel || parcel.sellerId !== sellerOrder.sellerId) {
        throw new ForbiddenException({
          code: 'PARCEL_OWNERSHIP_VIOLATION',
          message: 'Parcel does not belong to this seller order.',
        });
      }
    } else {
      const parcels = await this.repo.listParcelsBySellerOrder(sellerOrder.id);
      parcel = parcels[0] ?? null;
    }

    const weightGrams = parcel?.weightGrams ?? 500;
    const lengthCm = parcel?.lengthCm ?? 20;
    const widthCm = parcel?.widthCm ?? 15;
    const heightCm = parcel?.heightCm ?? 10;

    if (
      weightGrams > provider.maxWeightGrams ||
      lengthCm > provider.maxLengthCm ||
      widthCm > provider.maxWidthCm ||
      heightCm > provider.maxHeightCm
    ) {
      throw new BadRequestException({
        code: 'PARCEL_EXCEEDS_PROVIDER_LIMITS',
        message: `Parcel exceeds limits for ${provider.code}.`,
      });
    }

    if (input.quoteId) {
      const quote = await this.repo.findRateQuoteById(input.quoteId);
      if (!quote) {
        throw new NotFoundException({ code: 'QUOTE_NOT_FOUND', message: 'Rate quote not found.' });
      }
      if (new Date(quote.expiresAt).getTime() <= Date.now()) {
        throw new BadRequestException({
          code: 'QUOTE_EXPIRED',
          message: `Rate quote ${quote.quoteCode} has expired. Request a fresh serviceability quote.`,
        });
      }
      if (!quote.serviceable || quote.providerCode !== provider.code) {
        throw new BadRequestException({
          code: 'QUOTE_NOT_VALID_FOR_PROVIDER',
          message: `Quote ${quote.quoteCode} is not serviceable for provider ${provider.code}.`,
        });
      }
    }

    const pickupPincode = '583101';
    const dropPincode = orderGroup.deliveryPincode;
    const isCod = orderGroup.paymentMethod === 'COD';
    const codAmountMinor = isCod ? fg.codExpectedMinor : 0n;

    const svcCheck = await adapter.checkServiceability({
      pickupPincode,
      dropPincode,
      weightGrams,
      lengthCm,
      widthCm,
      heightCm,
      declaredValueMinor: sellerOrder.itemSubtotalMinor,
      isCod,
      codAmountMinor,
      serviceCode: input.serviceCode,
    });
    if (!svcCheck.serviceable) {
      throw new BadRequestException({
        code: 'PROVIDER_NOT_SERVICEABLE',
        message: svcCheck.failureReason ?? 'Route is not serviceable by selected courier.',
      });
    }

    // 3. Invoke Mock Adapter outside DB transaction to handle network timeouts cleanly!
    const shipmentId = crypto.randomUUID();
    const correlationId = `book-${crypto.randomUUID().slice(0, 12)}`;
    const startMs = Date.now();

    try {
      const booked = await adapter.createShipment({
        shipmentId,
        sellerOrderId: sellerOrder.id,
        serviceCode: input.serviceCode,
        pickupPincode,
        dropPincode,
        weightGrams,
        isCod,
        codAmountMinor,
        idempotencyKey: input.idempotencyKey,
        simulateProviderTimeoutAfterBooking: input.simulateProviderTimeoutAfterBooking,
      });

      await this.repo.createIntegrationLog({
        providerCode: provider.code,
        operation: 'CREATE_SHIPMENT',
        correlationId,
        carrierShipmentId: shipmentId,
        success: true,
        httpStatus: 201,
        latencyMs: Date.now() - startMs,
        errorCode: null,
        errorMessage: null,
        isMock: true,
      });

      return this.txManager.runInTransaction(
        async (tx) => {
          const created = await this.repo.createShipment(
            {
              id: shipmentId,
              orderGroupId: orderGroup.id,
              fulfilmentGroupId: fg.id,
              sellerOrderId: sellerOrder.id,
              sellerId: sellerOrder.sellerId,
              branchId: sellerOrder.sellerBranchId,
              providerId: provider.id,
              carrierCode: provider.code,
              serviceCode: input.serviceCode,
              quoteId: input.quoteId ?? null,
              carrierAdapterName: adapter.adapterType,
              isMockShipment: true,
              providerShipmentRef: booked.providerShipmentRef,
              awbNumber: booked.awbNumber,
              idempotencyKey: input.idempotencyKey,
              bookingState: 'BOOKED',
              isCod,
              codAmountMinor,
              shippingChargeMinor: booked.shippingChargeMinor,
              pickupAddressJson: { pincode: pickupPincode, branchId: sellerOrder.sellerBranchId },
              dropAddressJson: orderGroup.deliveryAddressJson,
              packageSummaryJson: { weightGrams, lengthCm, widthCm, heightCm },
              status: CarrierShipmentStatus.CREATED,
              normalizedStatus: CourierNormalizedStatus.SHIPMENT_BOOKED,
              trackingUrl: booked.trackingUrl,
              labelBucket: null,
              labelObjectKey: null,
              labelFormat: null,
              labelGeneratedAt: null,
              estimatedDeliveryAt: booked.estimatedDeliveryAt.toISOString(),
              dispatchedAt: null,
              deliveredAt: null,
              rtoInitiatedAt: null,
              returnedToSellerAt: null,
              cancelledAt: null,
              cancellationReason: null,
              lastWebhookEventAt: null,
            },
            tx,
          );

          if (input.quoteId) {
            await this.repo.markQuoteConsumed(input.quoteId, created.id, tx);
          }
          if (parcel) {
            await this.repo.updateParcelOptimistic(
              parcel.id,
              parcel.version,
              { carrierShipmentId: created.id },
              tx,
            );
          }

          if (isCod && !(await this.codRepo.findCourierCodByShipmentId(created.id, tx))) {
            await this.codRepo.createCourierCod(
              {
                orderGroupId: orderGroup.id,
                sellerOrderId: sellerOrder.id,
                sellerId: sellerOrder.sellerId,
                carrierShipmentId: created.id,
                carrierCode: provider.code,
                awbNumber: created.awbNumber,
                expectedCodMinor: codAmountMinor,
                shippingFeeMinor: fg.deliveryFeeMinor,
                commissionMinor: sellerOrder.commissionMinor,
                reportedCollectedMinor: 0n,
                totalRemittedGrossMinor: 0n,
                totalDeductionsMinor: 0n,
                totalBankCreditMinor: 0n,
                outstandingMinor: codAmountMinor,
                status: CourierCodStatus.COURIER_COD_EXPECTED,
                remittanceDueAtMs: null,
                processedWebhookEventIds: [],
              },
              tx,
            );
          }

          await this.audit.record(
            {
              actorId: principal.sub,
              actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
              action: 'COURIER_SHIPMENT_BOOKED',
              resourceType: 'CarrierShipment',
              resourceId: created.id,
              afterJson: {
                providerCode: provider.code,
                awbNumber: created.awbNumber,
                isMockShipment: true,
                isCod,
                codAmountMinor: codAmountMinor.toString(),
              },
            },
            tx,
          );

          await this.outbox.enqueue(
            {
              aggregateType: 'CarrierShipment',
              aggregateId: created.id,
              eventType: 'courier.shipment.booked',
              payloadJson: {
                shipmentId: created.id,
                awbNumber: created.awbNumber,
                providerCode: provider.code,
              },
            },
            tx,
          );

          return { shipment: serializeShipment(created), duplicatePrevented: false };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      if (err instanceof CourierProviderTimeoutError) {
        // Persist BOOKING_TIMEOUT_RECOVERY draft so operators recover via provider query instead of double-booking!
        const recoveryAwbPlaceholder = `PENDING-REC-${shipmentId.slice(0, 8).toUpperCase()}`;
        const draft = await this.repo.createShipment({
          id: shipmentId,
          orderGroupId: orderGroup.id,
          fulfilmentGroupId: fg.id,
          sellerOrderId: sellerOrder.id,
          sellerId: sellerOrder.sellerId,
          branchId: sellerOrder.sellerBranchId,
          providerId: provider.id,
          carrierCode: provider.code,
          serviceCode: input.serviceCode,
          quoteId: input.quoteId ?? null,
          carrierAdapterName: adapter.adapterType,
          isMockShipment: true,
          providerShipmentRef: null,
          awbNumber: recoveryAwbPlaceholder,
          idempotencyKey: input.idempotencyKey,
          bookingState: 'BOOKING_TIMEOUT_RECOVERY',
          isCod,
          codAmountMinor,
          shippingChargeMinor: svcCheck.estimatedChargeMinor,
          pickupAddressJson: { pincode: pickupPincode, branchId: sellerOrder.sellerBranchId },
          dropAddressJson: orderGroup.deliveryAddressJson,
          packageSummaryJson: { weightGrams, lengthCm, widthCm, heightCm },
          status: CarrierShipmentStatus.CREATED,
          normalizedStatus: CourierNormalizedStatus.SHIPMENT_DRAFT,
          trackingUrl: null,
          labelBucket: null,
          labelObjectKey: null,
          labelFormat: null,
          labelGeneratedAt: null,
          estimatedDeliveryAt: null,
          dispatchedAt: null,
          deliveredAt: null,
          rtoInitiatedAt: null,
          returnedToSellerAt: null,
          cancelledAt: null,
          cancellationReason: null,
          lastWebhookEventAt: null,
        });

        await this.repo.createIntegrationLog({
          providerCode: provider.code,
          operation: 'CREATE_SHIPMENT',
          correlationId,
          carrierShipmentId: draft.id,
          success: false,
          httpStatus: 504,
          latencyMs: Date.now() - startMs,
          errorCode: err.code,
          errorMessage: err.message,
          isMock: true,
        });

        await this.repo.updateProvider(provider.code, {
          consecutiveFailures: provider.consecutiveFailures + 1,
          lastErrorMessage: err.message,
          lastErrorAt: new Date().toISOString(),
        });

        return {
          shipment: serializeShipment(draft),
          duplicatePrevented: false,
          timeoutRecoveryRequired: true,
          message:
            'Courier booking timed out; saved in BOOKING_TIMEOUT_RECOVERY state. Run booking recovery instead of creating a duplicate shipment.',
        };
      }
      throw err;
    }
  }

  /**
   * Reconciles a shipment stuck in BOOKING_TIMEOUT_RECOVERY by querying the provider
   * with the original idempotencyKey — recovering the existing AWB with zero duplicate booking!
   */
  async recoverBookingTimeout(principal: AuthenticatedPrincipal, shipmentId: string) {
    const shipment = await this.repo.findShipmentById(shipmentId);
    if (!shipment) {
      throw new NotFoundException({ code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found.' });
    }
    if (shipment.bookingState !== 'BOOKING_TIMEOUT_RECOVERY') {
      throw new ConflictException({
        code: 'SHIPMENT_NOT_IN_RECOVERY',
        message: `Shipment is in state ${shipment.bookingState}, not BOOKING_TIMEOUT_RECOVERY.`,
      });
    }

    const provider = await this.repo.findProviderByCode(shipment.carrierCode);
    const adapter = this.registry.resolve(provider?.adapterType ?? shipment.carrierAdapterName);
    if (!adapter) {
      throw new BadRequestException({ code: 'ADAPTER_UNAVAILABLE', message: 'Adapter missing.' });
    }

    const probe = await adapter.getShipmentStatus({ idempotencyKey: shipment.idempotencyKey });
    if (!probe.found || !probe.awbNumber) {
      throw new ConflictException({
        code: 'PROVIDER_BOOKING_NOT_FOUND',
        message: 'Provider confirmed no shipment exists for this idempotency key; safe to cancel draft and rebook.',
      });
    }

    const recovered = await this.repo.updateShipmentOptimistic(shipment.id, shipment.version, {
      awbNumber: probe.awbNumber,
      providerShipmentRef: probe.providerShipmentRef ?? null,
      trackingUrl: probe.trackingUrl ?? null,
      bookingState: 'BOOKED',
      normalizedStatus: CourierNormalizedStatus.SHIPMENT_BOOKED,
    });

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'COURIER_SHIPMENT_BOOKING_RECOVERED',
      resourceType: 'CarrierShipment',
      resourceId: recovered.id,
      afterJson: { awbNumber: recovered.awbNumber, idempotencyKey: recovered.idempotencyKey },
    });

    return { shipment: serializeShipment(recovered), recoveredWithoutDuplicate: true };
  }

  async cancelShipment(
    principal: AuthenticatedPrincipal,
    shipmentId: string,
    reason: string,
  ) {
    const shipment = await this.repo.findShipmentById(shipmentId);
    if (!shipment) {
      throw new NotFoundException({ code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found.' });
    }
    await this.resolveSellerScopeIfNotAdmin(principal, shipment.sellerId);

    const nonCancellable = new Set<CourierNormalizedStatus>([
      CourierNormalizedStatus.PICKED_UP,
      CourierNormalizedStatus.IN_TRANSIT,
      CourierNormalizedStatus.REACHED_ORIGIN_HUB,
      CourierNormalizedStatus.REACHED_DESTINATION_HUB,
      CourierNormalizedStatus.OUT_FOR_DELIVERY,
      CourierNormalizedStatus.DELIVERED,
      CourierNormalizedStatus.RETURNED_TO_SELLER,
      CourierNormalizedStatus.CANCELLED,
    ]);
    if (nonCancellable.has(shipment.normalizedStatus)) {
      throw new ConflictException({
        code: 'SHIPMENT_CANNOT_BE_CANCELLED',
        message: `Shipment in status ${shipment.normalizedStatus} cannot be cancelled.`,
      });
    }

    const adapter = this.registry.resolve(shipment.carrierAdapterName) ?? this.registry.resolve(shipment.carrierCode);
    if (adapter) {
      await adapter.cancelShipment({ awbNumber: shipment.awbNumber, reason });
    }

    const cancelled = await this.repo.updateShipmentOptimistic(shipment.id, shipment.version, {
      bookingState: 'CANCELLED',
      status: CarrierShipmentStatus.CANCELLED,
      normalizedStatus: CourierNormalizedStatus.CANCELLED,
      cancelledAt: new Date(),
      cancellationReason: reason,
    });

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'COURIER_SHIPMENT_CANCELLED',
      resourceType: 'CarrierShipment',
      resourceId: cancelled.id,
      afterJson: { awbNumber: cancelled.awbNumber, reason },
    });

    return { shipment: serializeShipment(cancelled) };
  }

  /* ============================================================================
   * 3. PRIVATE SHIPPING LABEL GENERATION & AUTHORIZED DOWNLOAD
   * ============================================================================ */

  async getOrGeneratePrivateLabel(principal: AuthenticatedPrincipal, shipmentId: string) {
    const shipment = await this.repo.findShipmentById(shipmentId);
    if (!shipment) {
      throw new NotFoundException({ code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found.' });
    }
    await this.resolveSellerScopeIfNotAdmin(principal, shipment.sellerId);

    let updated = shipment;
    if (!shipment.labelObjectKey) {
      const adapter =
        this.registry.resolve(shipment.carrierAdapterName) ??
        this.registry.resolve(shipment.carrierCode);
      if (!adapter) {
        throw new BadRequestException({ code: 'ADAPTER_UNAVAILABLE', message: 'Adapter missing.' });
      }
      const label = await adapter.getLabel({
        awbNumber: shipment.awbNumber,
        sellerOrderId: shipment.sellerOrderId,
      });
      const prepared = await this.storage.createSignedUploadUrl({
        purpose: 'CARRIER_LABEL',
        ownerId: shipment.sellerId,
        mimeType: 'application/pdf',
        fileSizeBytes: label.byteLength,
      });
      updated = await this.repo.updateShipmentOptimistic(shipment.id, shipment.version, {
        labelBucket: prepared.bucket, // Strictly `dc-private-kyc` — NEVER public!
        labelObjectKey: prepared.objectKey,
        labelFormat: label.format,
        labelGeneratedAt: label.generatedAt,
      });
    }

    const signedRead = await this.storage.createSignedPrivateReadUrl({
      bucket: updated.labelBucket ?? 'dc-private-kyc',
      objectKey: updated.labelObjectKey!,
      actorId: principal.sub,
    });

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'SELLER_OWNER',
      action: 'COURIER_LABEL_ACCESSED',
      resourceType: 'CarrierShipment',
      resourceId: updated.id,
      afterJson: { bucket: signedRead.bucket, objectKey: signedRead.objectKey },
    });

    return {
      shipmentId: updated.id,
      awbNumber: updated.awbNumber,
      format: updated.labelFormat ?? 'PDF',
      bucket: signedRead.bucket,
      objectKey: signedRead.objectKey,
      signedReadUrl: signedRead.signedReadUrl,
      expiresInSeconds: signedRead.expiresInSeconds,
      isPublic: false,
      isMock: true,
    };
  }

  /* ============================================================================
   * 4. COURIER PICKUP SCHEDULING, RESCHEDULING & CANCELLATION
   * ============================================================================ */

  async schedulePickup(
    principal: AuthenticatedPrincipal,
    shipmentId: string,
    input: {
      scheduledWindowStart: string;
      scheduledWindowEnd: string;
      idempotencyKey: string;
      simulateFailure: boolean;
    },
  ) {
    const replayed = await this.repo.findPickupByIdempotencyKey(input.idempotencyKey);
    if (replayed) {
      await this.resolveSellerScopeIfNotAdmin(principal, replayed.sellerId);
      return { pickup: serializePickup(replayed), duplicatePrevented: true };
    }

    const shipment = await this.repo.findShipmentById(shipmentId);
    if (!shipment) {
      throw new NotFoundException({ code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found.' });
    }
    await this.resolveSellerScopeIfNotAdmin(principal, shipment.sellerId);

    if (
      shipment.normalizedStatus === CourierNormalizedStatus.CANCELLED ||
      shipment.normalizedStatus === CourierNormalizedStatus.DELIVERED
    ) {
      throw new ConflictException({
        code: 'INVALID_SHIPMENT_STATE_FOR_PICKUP',
        message: `Cannot schedule pickup for shipment in status ${shipment.normalizedStatus}.`,
      });
    }

    const start = new Date(input.scheduledWindowStart);
    const end = new Date(input.scheduledWindowEnd);
    if (end.getTime() <= start.getTime()) {
      throw new BadRequestException({
        code: 'INVALID_PICKUP_WINDOW',
        message: 'Pickup window end must be strictly after window start.',
      });
    }

    const adapter =
      this.registry.resolve(shipment.carrierAdapterName) ??
      this.registry.resolve(shipment.carrierCode);
    if (!adapter) {
      throw new BadRequestException({ code: 'ADAPTER_UNAVAILABLE', message: 'Adapter missing.' });
    }

    const res = await adapter.schedulePickup({
      awbNumber: shipment.awbNumber,
      pickupPincode: String(shipment.pickupAddressJson?.pincode ?? '583101'),
      scheduledWindowStart: start,
      scheduledWindowEnd: end,
      idempotencyKey: input.idempotencyKey,
      simulateFailure: input.simulateFailure,
    });

    const pickup = await this.repo.createPickup({
      carrierShipmentId: shipment.id,
      providerCode: shipment.carrierCode,
      sellerId: shipment.sellerId,
      branchId: shipment.branchId,
      idempotencyKey: input.idempotencyKey,
      providerPickupRef: res.scheduled ? res.providerPickupRef : null,
      scheduledWindowStart: start.toISOString(),
      scheduledWindowEnd: end.toISOString(),
      status: res.scheduled
        ? CourierPickupStatus.PICKUP_SCHEDULED
        : CourierPickupStatus.PICKUP_FAILED,
      failureReason: res.failureReason,
      pickedUpAt: null,
      cancelledAt: null,
      providerResponseJson: res.rawSummary,
      isMockPickup: true,
    });

    if (res.scheduled && shipment.normalizedStatus === CourierNormalizedStatus.SHIPMENT_BOOKED) {
      await this.repo.updateShipmentOptimistic(shipment.id, shipment.version, {
        normalizedStatus: CourierNormalizedStatus.PICKUP_SCHEDULED,
      });
    }

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'SELLER_OWNER',
      action: res.scheduled ? 'COURIER_PICKUP_SCHEDULED' : 'COURIER_PICKUP_FAILED',
      resourceType: 'CourierPickup',
      resourceId: pickup.id,
      afterJson: {
        carrierShipmentId: shipment.id,
        providerPickupRef: pickup.providerPickupRef,
        status: pickup.status,
      },
    });

    return { pickup: serializePickup(pickup), duplicatePrevented: false };
  }

  async cancelPickup(principal: AuthenticatedPrincipal, pickupId: string, reason: string) {
    const pickup = await this.repo.findPickupById(pickupId);
    if (!pickup) {
      throw new NotFoundException({ code: 'PICKUP_NOT_FOUND', message: 'Pickup not found.' });
    }
    await this.resolveSellerScopeIfNotAdmin(principal, pickup.sellerId);

    if (
      pickup.status === CourierPickupStatus.PICKUP_CONFIRMED ||
      pickup.status === CourierPickupStatus.PICKUP_CANCELLED
    ) {
      throw new ConflictException({
        code: 'PICKUP_CANNOT_BE_CANCELLED',
        message: `Pickup in status ${pickup.status} cannot be cancelled.`,
      });
    }

    const adapter = this.registry.resolve(pickup.providerCode);
    if (adapter && pickup.providerPickupRef) {
      await adapter.cancelPickup({ providerPickupRef: pickup.providerPickupRef, reason });
    }

    const updated = await this.repo.updatePickupOptimistic(pickup.id, pickup.version, {
      status: CourierPickupStatus.PICKUP_CANCELLED,
      failureReason: reason,
      cancelledAt: new Date(),
    });

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'SELLER_OWNER',
      action: 'COURIER_PICKUP_CANCELLED',
      resourceType: 'CourierPickup',
      resourceId: updated.id,
      afterJson: { reason },
    });

    return { pickup: serializePickup(updated) };
  }

  /* ============================================================================
   * 5. SHIPMENT QUERIES & CUSTOMER TRACKING FOUNDATION (PHASE 8 HANDOFF)
   * ============================================================================ */

  async listShipments(
    principal: AuthenticatedPrincipal,
    query: {
      sellerId?: string;
      orderGroupId?: string;
      carrierCode?: string;
      normalizedStatus?: CourierNormalizedStatus;
      rtoOnly?: string;
      search?: string;
      page?: unknown;
      limit?: unknown;
    },
  ) {
    const scope = await this.resolveSellerScopeIfNotAdmin(principal, query.sellerId);
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'normalizedStatus', 'codAmountMinor'],
      'createdAt',
    );
    const page = await this.repo.listShipments(
      {
        sellerId: scope.isAdmin ? query.sellerId : (scope.sellerId ?? undefined),
        orderGroupId: query.orderGroupId,
        carrierCode: query.carrierCode,
        normalizedStatus: query.normalizedStatus,
        rtoOnly: query.rtoOnly === 'true',
        search: query.search,
      },
      pagination,
    );
    return {
      ...page,
      items: page.items.map((s) => serializeShipment(s)),
    };
  }

  async getShipmentDetail(principal: AuthenticatedPrincipal, shipmentId: string) {
    const shipment = await this.repo.findShipmentById(shipmentId);
    if (!shipment) {
      throw new NotFoundException({ code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found.' });
    }
    await this.resolveSellerScopeIfNotAdmin(principal, shipment.sellerId);

    const [parcels, pickupsPage, trackingEvents, exceptionsPage, codAccount] = await Promise.all([
      this.repo.listParcelsBySellerOrder(shipment.sellerOrderId),
      this.repo.listPickups(
        { carrierShipmentId: shipment.id },
        parsePaginationQuery({ page: 1, limit: 20 }, ['createdAt', 'status'], 'createdAt'),
      ),
      this.repo.listTrackingEvents(shipment.id),
      this.repo.listExceptions(
        { carrierShipmentId: shipment.id },
        parsePaginationQuery({ page: 1, limit: 20 }, ['occurredAt', 'resolutionStatus'], 'occurredAt'),
      ),
      this.repo.findCourierCodByShipmentId(shipment.id),
    ]);

    return {
      shipment: serializeShipment(shipment),
      parcels: parcels.map(serializeParcel),
      pickups: pickupsPage.items.map(serializePickup),
      trackingEvents,
      exceptions: exceptionsPage.items,
      codSummary: codAccount
        ? {
            expectedCodMinor: codAccount.expectedCodMinor.toString(),
            reportedCollectedMinor: codAccount.reportedCollectedMinor.toString(),
            totalRemittedGrossMinor: codAccount.totalRemittedGrossMinor.toString(),
            outstandingMinor: codAccount.outstandingMinor.toString(),
            status: codAccount.status,
            remittanceCount: codAccount.remittances.length,
          }
        : null,
    };
  }

  async listPickups(
    principal: AuthenticatedPrincipal,
    query: { carrierShipmentId?: string; status?: CourierPickupStatus; page?: unknown; limit?: unknown },
  ) {
    const scope = await this.resolveSellerScopeIfNotAdmin(principal);
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'status'],
      'createdAt',
    );
    const page = await this.repo.listPickups(
      {
        sellerId: scope.isAdmin ? undefined : (scope.sellerId ?? undefined),
        carrierShipmentId: query.carrierShipmentId,
        status: query.status,
      },
      pagination,
    );
    return { ...page, items: page.items.map(serializePickup) };
  }

  /**
   * Clean Customer Tracking Data Foundation for Phase 8.
   * Strictly verifies customer ownership of CustomerOrderGroup and scrubs internal secrets/PII.
   */
  async getCustomerOrderShipments(principal: AuthenticatedPrincipal, orderGroupId: string) {
    const og = await this.checkoutRepo.findOrderGroupById(orderGroupId);
    if (!og) {
      throw new NotFoundException({ code: 'ORDER_GROUP_NOT_FOUND', message: 'Order not found.' });
    }
    if (og.customerRefId !== principal.sub && !this.isOpsCarrierAdmin(principal)) {
      throw new ForbiddenException({
        code: 'CUSTOMER_ORDER_ISOLATION_VIOLATION',
        message: 'You may only track shipments belonging to your own orders.',
      });
    }

    const shipmentsPage = await this.repo.listShipments(
      { orderGroupId },
      parsePaginationQuery(
        { page: 1, limit: 50 },
        ['createdAt', 'normalizedStatus', 'codAmountMinor'],
        'createdAt',
      ),
    );

    const results = [];
    for (const s of shipmentsPage.items) {
      const [events, exceptionsPage] = await Promise.all([
        this.repo.listTrackingEvents(s.id),
        this.repo.listExceptions(
          { carrierShipmentId: s.id },
          parsePaginationQuery({ page: 1, limit: 20 }, ['occurredAt', 'resolutionStatus'], 'occurredAt'),
        ),
      ]);
      results.push({
        shipmentId: s.id,
        sellerOrderId: s.sellerOrderId,
        courierCode: s.carrierCode,
        trackingNumber: s.awbNumber,
        trackingUrl: s.trackingUrl,
        normalizedStatus: s.normalizedStatus,
        estimatedDeliveryAt: s.estimatedDeliveryAt,
        isMockShipment: s.isMockShipment,
        timeline: events.map((e) => ({
          status: e.normalizedStatus,
          providerStatus: e.originalProviderStatus,
          timestamp: e.eventTimestamp,
          location: e.locationText,
          description: e.eventDescription,
        })),
        exceptions: exceptionsPage.items.map((ex) => ({
          type: ex.exceptionType,
          reason: ex.reason,
          resolutionStatus: ex.resolutionStatus,
          occurredAt: ex.occurredAt,
        })),
      });
    }

    return { orderGroupId, orderGroupCode: og.orderGroupCode, shipments: results };
  }
}
