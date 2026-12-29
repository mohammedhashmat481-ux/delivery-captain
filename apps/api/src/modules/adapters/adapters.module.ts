import crypto from 'crypto';
import { Injectable, Module } from '@nestjs/common';
import { verifyHmacSha256Signature } from '../../common/crypto';

/**
 * Pluggable External Provider Interfaces — Vendor-Agnostic Contracts.
 * Phase 1B provides ONLY deterministic local mock implementations.
 * NEVER connects to any real payment gateway, courier, SMS, FCM, or payout API.
 */

export interface IPaymentAdapter {
  readonly providerName: string;
  readonly isMock: true;
  createPaymentIntent(input: {
    orderGroupId: string;
    amountMinor: bigint;
    idempotencyKey: string;
  }): Promise<{
    gatewayOrderId: string;
    status: 'INITIATED';
    mockNotice: string;
  }>;
  createPartialRefund(input: {
    gatewayPaymentId: string;
    refundAmountMinor: bigint;
    idempotencyKey: string;
  }): Promise<{
    gatewayRefundId: string;
    status: 'SUCCEEDED' | 'FAILED';
    mockNotice: string;
  }>;
}

export interface ICarrierAdapter {
  readonly providerName: string;
  readonly isMock: true;
  checkServiceability(input: {
    pickupPin: string;
    dropPin: string;
    weightGrams: number;
    codAmountMinor: bigint;
  }): Promise<{
    serviceable: boolean;
    estimatedDaysMin: number;
    estimatedDaysMax: number;
    estimatedChargeMinor: bigint;
    codSupported: boolean;
    mockNotice: string;
  }>;
  createShipment(input: {
    shipmentId: string;
    codAmountMinor: bigint;
    idempotencyKey: string;
  }): Promise<{
    carrierOrderId: string;
    awbNumber: string;
    labelObjectKey: string;
    shippingChargeMinor: bigint;
    mockNotice: string;
  }>;
  cancelShipment(input: {
    awbNumber: string;
    reason: string;
  }): Promise<{
    awbNumber: string;
    cancelled: boolean;
    mockNotice: string;
  }>;
  verifyWebhook(rawBody: string, signatureHex: string, secret: string): boolean;
}

export interface ISmsAdapter {
  readonly providerName: string;
  readonly isMock: true;
  sendOtp(phoneE164: string, otpCode: string, templateKey: string): Promise<{
    messageId: string;
    delivered: boolean;
    mockNotice: string;
  }>;
}

export interface INotificationAdapter {
  readonly providerName: string;
  readonly isMock: true;
  sendPush(input: {
    targetDeviceToken: string;
    channel: string;
    title: string;
    body: string;
    eventId: string;
  }): Promise<{ notificationId: string; delivered: boolean; mockNotice: string }>;
}

export interface IPayoutAdapter {
  readonly providerName: string;
  readonly isMock: true;
  disburse(input: {
    settlementId: string;
    beneficiaryId: string;
    amountMinor: bigint;
    idempotencyKey: string;
    forceFail?: boolean;
  }): Promise<{
    providerRef: string;
    status: 'COMPLETED' | 'FAILED';
    failureReason?: string;
    mockNotice: string;
  }>;
}

@Injectable()
export class MockPaymentAdapter implements IPaymentAdapter {
  readonly providerName = 'MOCK_PAYMENT_ADAPTER_LOCAL_ONLY';
  readonly isMock = true as const;
  private readonly intents = new Map<string, string>();
  private readonly refunds = new Map<string, string>();

  async createPaymentIntent(input: {
    orderGroupId: string;
    amountMinor: bigint;
    idempotencyKey: string;
  }) {
    const existing = this.intents.get(input.idempotencyKey);
    const gatewayOrderId =
      existing ?? `MOCK_PAY_ORD_${crypto.createHash('sha1').update(input.idempotencyKey).digest('hex').slice(0, 12).toUpperCase()}`;
    this.intents.set(input.idempotencyKey, gatewayOrderId);
    return {
      gatewayOrderId,
      status: 'INITIATED' as const,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — PAYMENT_GATEWAY_STATUS = NOT_VERIFIED',
    };
  }

  async createPartialRefund(input: {
    gatewayPaymentId: string;
    refundAmountMinor: bigint;
    idempotencyKey: string;
  }) {
    const existing = this.refunds.get(input.idempotencyKey);
    const gatewayRefundId =
      existing ?? `MOCK_REF_${crypto.createHash('sha1').update(input.idempotencyKey).digest('hex').slice(0, 12).toUpperCase()}`;
    this.refunds.set(input.idempotencyKey, gatewayRefundId);
    return {
      gatewayRefundId,
      status: 'SUCCEEDED' as const,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — No real gateway called',
    };
  }
}

@Injectable()
export class MockCarrierAdapter implements ICarrierAdapter {
  readonly providerName = 'MOCK_CARRIER_ADAPTER_LOCAL_ONLY';
  readonly isMock = true as const;
  private readonly shipments = new Map<string, { carrierOrderId: string; awbNumber: string }>();

  async checkServiceability(input: {
    pickupPin: string;
    dropPin: string;
    weightGrams: number;
    codAmountMinor: bigint;
  }) {
    const validPins = /^\d{6}$/.test(input.pickupPin) && /^\d{6}$/.test(input.dropPin);
    return {
      serviceable: validPins,
      estimatedDaysMin: 2,
      estimatedDaysMax: 4,
      estimatedChargeMinor: input.weightGrams > 1000 ? 7500n : 4500n,
      codSupported: validPins && input.codAmountMinor <= 500000n,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — No 3PL carrier selected',
    };
  }

  async createShipment(input: {
    shipmentId: string;
    codAmountMinor: bigint;
    idempotencyKey: string;
  }) {
    const existing = this.shipments.get(input.idempotencyKey);
    const hash = crypto.createHash('sha1').update(input.idempotencyKey).digest('hex').slice(0, 10).toUpperCase();
    const record = existing ?? {
      carrierOrderId: `MOCK_CO_${hash}`,
      awbNumber: `MOCKAWB${hash}`,
    };
    this.shipments.set(input.idempotencyKey, record);
    return {
      ...record,
      labelObjectKey: `carrier_labels/${input.shipmentId}/${record.awbNumber}.pdf`,
      shippingChargeMinor: 4500n,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — Synthetic AWB only',
    };
  }

  async cancelShipment(input: { awbNumber: string; reason: string }) {
    return {
      awbNumber: input.awbNumber,
      cancelled: true,
      mockNotice: `LOCAL_DEV_MOCK_ONLY — Synthetic cancellation (${input.reason})`,
    };
  }

  verifyWebhook(rawBody: string, signatureHex: string, secret: string): boolean {
    return verifyHmacSha256Signature(rawBody, signatureHex, secret);
  }
}

@Injectable()
export class MockSmsAdapter implements ISmsAdapter {
  readonly providerName = 'MOCK_SMS_ADAPTER_LOCAL_ONLY';
  readonly isMock = true as const;
  readonly sentLog: Array<{ phoneE164: string; templateKey: string; messageId: string }> = [];

  async sendOtp(phoneE164: string, _otpCode: string, templateKey: string) {
    const messageId = `MOCK_SMS_${crypto.randomUUID().slice(0, 8)}`;
    // Never log plaintext OTP even in local mock audit log
    this.sentLog.push({ phoneE164, templateKey, messageId });
    return {
      messageId,
      delivered: true,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — No real SMS sent',
    };
  }
}

@Injectable()
export class MockNotificationAdapter implements INotificationAdapter {
  readonly providerName = 'MOCK_NOTIFICATION_ADAPTER_LOCAL_ONLY';
  readonly isMock = true as const;
  readonly sentEvents: Array<{ eventId: string; channel: string; title: string }> = [];

  async sendPush(input: {
    targetDeviceToken: string;
    channel: string;
    title: string;
    body: string;
    eventId: string;
  }) {
    this.sentEvents.push({ eventId: input.eventId, channel: input.channel, title: input.title });
    return {
      notificationId: `MOCK_PUSH_${input.eventId}`,
      delivered: true,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — No real FCM push sent',
    };
  }
}

@Injectable()
export class MockPayoutAdapter implements IPayoutAdapter {
  readonly providerName = 'MOCK_PAYOUT_ADAPTER_LOCAL_ONLY';
  readonly isMock = true as const;
  private readonly payouts = new Map<string, string>();

  async disburse(input: {
    settlementId: string;
    beneficiaryId: string;
    amountMinor: bigint;
    idempotencyKey: string;
    forceFail?: boolean;
  }) {
    if (input.forceFail) {
      return {
        providerRef: `MOCK_FAIL_${crypto.randomUUID().slice(0, 8)}`,
        status: 'FAILED' as const,
        failureReason: 'SIMULATED_BANK_BENEFICIARY_REJECTION',
        mockNotice: 'LOCAL_DEV_MOCK_ONLY — Simulated payout failure',
      };
    }
    const existing = this.payouts.get(input.idempotencyKey);
    const providerRef =
      existing ?? `MOCK_UTR_${crypto.createHash('sha1').update(input.idempotencyKey).digest('hex').slice(0, 12).toUpperCase()}`;
    this.payouts.set(input.idempotencyKey, providerRef);
    return {
      providerRef,
      status: 'COMPLETED' as const,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — Synthetic payout reference',
    };
  }
}

@Module({
  providers: [
    MockPaymentAdapter,
    MockCarrierAdapter,
    MockSmsAdapter,
    MockNotificationAdapter,
    MockPayoutAdapter,
  ],
  exports: [
    MockPaymentAdapter,
    MockCarrierAdapter,
    MockSmsAdapter,
    MockNotificationAdapter,
    MockPayoutAdapter,
  ],
})
export class AdaptersModule {}
