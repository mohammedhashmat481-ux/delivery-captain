import crypto from 'crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CourierNormalizedStatus } from '@dc/shared-types';
import { verifyHmacSha256Signature } from '../../common/crypto';
import {
  CourierCreateShipmentInput,
  CourierCreateShipmentResult,
  CourierLabelResult,
  CourierPickupScheduleInput,
  CourierPickupScheduleResult,
  CourierRemittanceQueryResult,
  CourierServiceabilityInput,
  CourierServiceabilityResult,
  CourierTrackingPollResult,
  ICourierProviderAdapter,
} from './courier-adapter.interface';

export class CourierProviderTimeoutError extends Error {
  readonly code = 'COURIER_PROVIDER_TIMEOUT';
  constructor(
    readonly providerCode: string,
    message: string,
  ) {
    super(message);
    this.name = 'CourierProviderTimeoutError';
  }
}

const PROVIDER_STATUS_MAP: Record<string, CourierNormalizedStatus> = {
  DRAFT: CourierNormalizedStatus.SHIPMENT_DRAFT,
  BOOKED: CourierNormalizedStatus.SHIPMENT_BOOKED,
  MANIFESTED: CourierNormalizedStatus.SHIPMENT_BOOKED,
  PICKUP_PENDING: CourierNormalizedStatus.PICKUP_PENDING,
  PICKUP_SCHEDULED: CourierNormalizedStatus.PICKUP_SCHEDULED,
  PICKED_UP: CourierNormalizedStatus.PICKED_UP,
  DISPATCHED: CourierNormalizedStatus.PICKED_UP,
  IN_TRANSIT: CourierNormalizedStatus.IN_TRANSIT,
  ORIGIN_HUB: CourierNormalizedStatus.REACHED_ORIGIN_HUB,
  REACHED_ORIGIN_HUB: CourierNormalizedStatus.REACHED_ORIGIN_HUB,
  DEST_HUB: CourierNormalizedStatus.REACHED_DESTINATION_HUB,
  REACHED_DESTINATION_HUB: CourierNormalizedStatus.REACHED_DESTINATION_HUB,
  OFD: CourierNormalizedStatus.OUT_FOR_DELIVERY,
  OUT_FOR_DELIVERY: CourierNormalizedStatus.OUT_FOR_DELIVERY,
  DELIVERED: CourierNormalizedStatus.DELIVERED,
  NDR: CourierNormalizedStatus.DELIVERY_ATTEMPT_FAILED,
  DELIVERY_ATTEMPT_FAILED: CourierNormalizedStatus.DELIVERY_ATTEMPT_FAILED,
  DELIVERY_EXCEPTION: CourierNormalizedStatus.DELIVERY_EXCEPTION,
  RTO_INITIATED: CourierNormalizedStatus.RTO_INITIATED,
  RTO_IN_TRANSIT: CourierNormalizedStatus.RTO_IN_TRANSIT,
  RTO_DELIVERED: CourierNormalizedStatus.RETURNED_TO_SELLER,
  RETURNED_TO_SELLER: CourierNormalizedStatus.RETURNED_TO_SELLER,
  CANCELLED: CourierNormalizedStatus.CANCELLED,
  LOST: CourierNormalizedStatus.LOST,
  DAMAGED: CourierNormalizedStatus.DAMAGED,
};

const NON_SERVICEABLE_PIN_PREFIXES = new Set(['000', '999']);

abstract class BaseMockCourierAdapter implements ICourierProviderAdapter {
  abstract readonly adapterType: string;
  abstract readonly defaultProviderCode: string;
  abstract readonly baseRateMinor: bigint;
  abstract readonly perHalfKgMinor: bigint;
  abstract readonly maxCodMinor: bigint;
  abstract readonly maxWeightGrams: number;
  abstract readonly minDays: number;
  abstract readonly maxDays: number;
  abstract readonly awbPrefix: string;

  readonly isMock = true as const;

  protected readonly bookingsByIdem = new Map<
    string,
    {
      providerShipmentRef: string;
      awbNumber: string;
      trackingUrl: string;
      shippingChargeMinor: bigint;
      normalizedStatus: CourierNormalizedStatus;
    }
  >();
  protected readonly bookingsByAwb = new Map<
    string,
    {
      providerShipmentRef: string;
      awbNumber: string;
      trackingUrl: string;
      shippingChargeMinor: bigint;
      normalizedStatus: CourierNormalizedStatus;
    }
  >();

  async checkServiceability(
    input: CourierServiceabilityInput,
  ): Promise<CourierServiceabilityResult> {
    return this.calculateShippingRate(input);
  }

  async calculateShippingRate(
    input: CourierServiceabilityInput,
  ): Promise<CourierServiceabilityResult> {
    const validPins = /^\d{6}$/.test(input.pickupPincode) && /^\d{6}$/.test(input.dropPincode);
    const blockedRegion =
      NON_SERVICEABLE_PIN_PREFIXES.has(input.dropPincode.slice(0, 3)) ||
      NON_SERVICEABLE_PIN_PREFIXES.has(input.pickupPincode.slice(0, 3));
    const withinWeight = input.weightGrams > 0 && input.weightGrams <= this.maxWeightGrams;
    const codOk = !input.isCod || input.codAmountMinor <= this.maxCodMinor;
    const serviceable = validPins && !blockedRegion && withinWeight && codOk;

    let failureReason: string | null = null;
    if (!validPins) failureReason = 'Invalid 6-digit pickup or destination postal code.';
    else if (blockedRegion) failureReason = `Postal zone ${input.dropPincode} is not serviceable by ${this.defaultProviderCode}.`;
    else if (!withinWeight) failureReason = `Weight ${input.weightGrams}g exceeds provider limit ${this.maxWeightGrams}g.`;
    else if (!codOk) failureReason = `COD amount exceeds mock provider ceiling (${this.maxCodMinor.toString()} paise).`;

    const halfKgSlabs = BigInt(Math.max(1, Math.ceil(input.weightGrams / 500)));
    const codSurcharge = input.isCod ? 2500n : 0n;
    const estimatedChargeMinor = serviceable
      ? this.baseRateMinor + (halfKgSlabs - 1n) * this.perHalfKgMinor + codSurcharge
      : 0n;

    const quoteHash = crypto
      .createHash('sha1')
      .update(
        `${this.defaultProviderCode}:${input.pickupPincode}:${input.dropPincode}:${input.weightGrams}:${input.isCod}`,
      )
      .digest('hex')
      .slice(0, 10)
      .toUpperCase();

    return {
      providerCode: this.defaultProviderCode,
      serviceCode: input.serviceCode ?? 'STANDARD',
      serviceable,
      codAvailable: serviceable && codOk,
      estimatedChargeMinor,
      estimatedDaysMin: serviceable ? this.minDays : null,
      estimatedDaysMax: serviceable ? this.maxDays : null,
      providerQuoteRef: `MOCKQ-${this.awbPrefix}-${quoteHash}`,
      failureReason,
      isMock: true,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — Deterministic mock courier quote, NOT live courier pricing.',
    };
  }

  async createShipment(input: CourierCreateShipmentInput): Promise<CourierCreateShipmentResult> {
    const existing = this.bookingsByIdem.get(input.idempotencyKey);
    const hash = crypto
      .createHash('sha1')
      .update(`${this.defaultProviderCode}:${input.idempotencyKey}`)
      .digest('hex')
      .slice(0, 10)
      .toUpperCase();

    const record = existing ?? {
      providerShipmentRef: `MOCKREF-${this.awbPrefix}-${hash}`,
      awbNumber: `${this.awbPrefix}${hash}`,
      trackingUrl: `https://mock-courier.deliverycaptain.local/${this.defaultProviderCode.toLowerCase()}/track/${this.awbPrefix}${hash}`,
      shippingChargeMinor: this.baseRateMinor + (input.isCod ? 2500n : 0n),
      normalizedStatus: CourierNormalizedStatus.SHIPMENT_BOOKED,
    };

    // Persist on mock provider BEFORE optional simulated network timeout so recovery tests prove zero duplicate booking!
    this.bookingsByIdem.set(input.idempotencyKey, record);
    this.bookingsByAwb.set(record.awbNumber, record);

    if (input.simulateProviderTimeoutAfterBooking) {
      throw new CourierProviderTimeoutError(
        this.defaultProviderCode,
        `Simulated network timeout AFTER mock booking persisted at ${this.defaultProviderCode} (use booking recovery — do NOT blindly rebook).`,
      );
    }

    return {
      providerShipmentRef: record.providerShipmentRef,
      awbNumber: record.awbNumber,
      trackingUrl: record.trackingUrl,
      shippingChargeMinor: record.shippingChargeMinor,
      estimatedDeliveryAt: new Date(Date.now() + this.maxDays * 86_400_000),
      isMock: true,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — Synthetic AWB created locally; no real courier booked.',
    };
  }

  async cancelShipment(input: { awbNumber: string; reason: string }) {
    const rec = this.bookingsByAwb.get(input.awbNumber);
    if (rec) {
      rec.normalizedStatus = CourierNormalizedStatus.CANCELLED;
    }
    return {
      cancelled: true,
      providerRef: `CANCEL-${input.awbNumber}`,
      isMock: true as const,
      mockNotice: `LOCAL_DEV_MOCK_ONLY — Synthetic shipment cancellation (${input.reason}).`,
    };
  }

  async schedulePickup(input: CourierPickupScheduleInput): Promise<CourierPickupScheduleResult> {
    if (input.simulateFailure) {
      return {
        providerPickupRef: '',
        scheduled: false,
        failureReason: 'MOCK_PICKUP_SLOT_UNAVAILABLE',
        rawSummary: { mockFailure: true, awbNumber: input.awbNumber },
        isMock: true,
        mockNotice: 'LOCAL_DEV_MOCK_ONLY — Simulated pickup failure.',
      };
    }
    const hash = crypto
      .createHash('sha1')
      .update(`${input.awbNumber}:${input.idempotencyKey}`)
      .digest('hex')
      .slice(0, 8)
      .toUpperCase();
    return {
      providerPickupRef: `MOCKPKP-${this.awbPrefix}-${hash}`,
      scheduled: true,
      failureReason: null,
      rawSummary: {
        awbNumber: input.awbNumber,
        windowStart: input.scheduledWindowStart.toISOString(),
        windowEnd: input.scheduledWindowEnd.toISOString(),
      },
      isMock: true,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — Synthetic pickup scheduled.',
    };
  }

  async cancelPickup(input: { providerPickupRef: string; reason: string }) {
    return {
      cancelled: true,
      isMock: true as const,
      mockNotice: `LOCAL_DEV_MOCK_ONLY — Pickup ${input.providerPickupRef} cancelled (${input.reason}).`,
    };
  }

  async getTracking(awbNumber: string): Promise<CourierTrackingPollResult> {
    const rec = this.bookingsByAwb.get(awbNumber);
    const status = rec?.normalizedStatus ?? CourierNormalizedStatus.SHIPMENT_BOOKED;
    return {
      awbNumber,
      providerStatus: status,
      normalizedStatus: status,
      events: [
        {
          providerEventRef: `POLL-${awbNumber}-${status}`,
          providerStatus: status,
          normalizedStatus: status,
          eventTimestamp: new Date(),
          locationText: 'Mock Origin Facility',
          description: `Deterministic mock poll status: ${status}`,
        },
      ],
      isMock: true,
    };
  }

  async getLabel(input: { awbNumber: string; sellerOrderId: string }): Promise<CourierLabelResult> {
    const pdfStub = `%PDF-1.4\n% DeliveryCaptain LOCAL_DEV_MOCK_LABEL\n% AWB: ${input.awbNumber}\n% Order: ${input.sellerOrderId}\n%%EOF\n`;
    const buf = Buffer.from(pdfStub, 'utf8');
    return {
      format: 'PDF',
      mockContentBase64: buf.toString('base64'),
      byteLength: buf.byteLength,
      generatedAt: new Date(),
      isMock: true,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — Deterministic mock shipping label fixture.',
    };
  }

  async getShipmentStatus(input: { idempotencyKey?: string; awbNumber?: string }) {
    const rec =
      (input.idempotencyKey ? this.bookingsByIdem.get(input.idempotencyKey) : undefined) ??
      (input.awbNumber ? this.bookingsByAwb.get(input.awbNumber) : undefined);
    if (!rec) {
      return { found: false, isMock: true as const };
    }
    return {
      found: true,
      providerShipmentRef: rec.providerShipmentRef,
      awbNumber: rec.awbNumber,
      trackingUrl: rec.trackingUrl,
      shippingChargeMinor: rec.shippingChargeMinor,
      normalizedStatus: rec.normalizedStatus,
      isMock: true as const,
    };
  }

  async getCODRemittance(awbNumber: string): Promise<CourierRemittanceQueryResult> {
    return { awbNumber, remittances: [], isMock: true };
  }

  verifyWebhook(input: {
    rawBody: string;
    signatureHex: string;
    timestampHeader: string | undefined;
    secret: string;
    maxSkewSeconds?: number;
  }): { signatureValid: boolean; timestampValid: boolean } {
    const maxSkew = input.maxSkewSeconds ?? 300;
    let timestampValid = false;
    if (input.timestampHeader && /^\d{10,13}$/.test(input.timestampHeader.trim())) {
      const parsed = Number(input.timestampHeader.trim());
      const tsMs = parsed > 1e12 ? parsed : parsed * 1000;
      const skewSec = Math.abs(Date.now() - tsMs) / 1000;
      timestampValid = skewSec <= maxSkew;
    }
    const payloadToSign = input.timestampHeader
      ? `${input.timestampHeader}.${input.rawBody}`
      : input.rawBody;
    const signatureValid = verifyHmacSha256Signature(payloadToSign, input.signatureHex, input.secret);
    return { signatureValid, timestampValid };
  }

  normalizeProviderStatus(providerStatus: string): CourierNormalizedStatus {
    const normalizedKey = providerStatus.trim().toUpperCase().replace(/[\s-]+/g, '_');
    return PROVIDER_STATUS_MAP[normalizedKey] ?? CourierNormalizedStatus.DELIVERY_EXCEPTION;
  }
}

@Injectable()
export class MockExpressAirAdapter extends BaseMockCourierAdapter {
  readonly adapterType = 'MOCK_EXPRESS_AIR';
  readonly defaultProviderCode = 'MOCK_EXPRESS_AIR';
  readonly baseRateMinor = 6500n; // ₹65.00 mock air base
  readonly perHalfKgMinor = 2500n;
  readonly maxCodMinor = 500000n; // ₹5,000 mock ceiling
  readonly maxWeightGrams = 15_000;
  readonly minDays = 2;
  readonly maxDays = 3;
  readonly awbPrefix = 'MXAIR';
}

@Injectable()
export class MockSurfaceLogisticsAdapter extends BaseMockCourierAdapter {
  readonly adapterType = 'MOCK_SURFACE_LOGISTICS';
  readonly defaultProviderCode = 'MOCK_SURFACE_LOGISTICS';
  readonly baseRateMinor = 4500n; // ₹45.00 mock surface base
  readonly perHalfKgMinor = 1500n;
  readonly maxCodMinor = 1000000n; // ₹10,000 mock ceiling
  readonly maxWeightGrams = 30_000;
  readonly minDays = 4;
  readonly maxDays = 6;
  readonly awbPrefix = 'MXSRF';
}

@Injectable()
export class CourierAdapterRegistry {
  private readonly adapters = new Map<string, ICourierProviderAdapter>();

  constructor(
    @Inject(MockExpressAirAdapter) expressAir: MockExpressAirAdapter,
    @Inject(MockSurfaceLogisticsAdapter) surfaceLogistics: MockSurfaceLogisticsAdapter,
  ) {
    this.register(expressAir);
    this.register(surfaceLogistics);
    // Backward-compatible alias for Phase 4 default carrierCode
    this.adapters.set('MOCK_3PL_EXPRESS', expressAir);
  }

  register(adapter: ICourierProviderAdapter): void {
    this.adapters.set(adapter.adapterType, adapter);
    this.adapters.set(adapter.defaultProviderCode, adapter);
  }

  resolve(adapterTypeOrCode: string): ICourierProviderAdapter | null {
    return this.adapters.get(adapterTypeOrCode) ?? null;
  }

  listAdapterTypes(): string[] {
    return ['MOCK_EXPRESS_AIR', 'MOCK_SURFACE_LOGISTICS'];
  }
}
