import crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { CarrierShipmentStatus, Prisma } from '@prisma/client';
import {
  assertNonNegativePaise,
  assertPositivePaise,
  CourierCodStatus,
  CourierExceptionResolutionStatus,
  CourierExceptionType,
  CourierNormalizedStatus,
  CourierRemittanceVerificationStatus,
  CourierWebhookStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  PermissionCode,
} from '@dc/shared-types';
import { courierWebhookPayloadSchema } from '@dc/validation';
import { sha256Hex } from '../../common/crypto';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { AppEnvConfig } from '../../config/env';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  COD_SETTLEMENT_REPOSITORY,
  ICodAndSettlementRepository,
  PersistenceTx,
} from '../../persistence/repositories/interfaces';
import {
  IPhase6FinanceRepository,
  PHASE6_FINANCE_REPOSITORY,
} from '../../persistence/repositories/phase6.interfaces';
import {
  IPhase7CourierRepository,
  PersistedPhase7CourierCodAccount,
  PersistedPhase7CourierRemittance,
  PersistedPhase7Shipment,
  PHASE7_COURIER_REPOSITORY,
} from '../../persistence/repositories/phase7.interfaces';
import { AuditService } from '../audit/audit.module';
import { FinancialLedgerService } from '../financial-foundation/ledger.service';
import { OutboxService } from '../outbox/outbox.module';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';
import { CourierAdapterRegistry } from './mock-courier.adapters';
import { serializeShipment } from './courier-shipment-pickup.service';

const FORWARD_RANK: Record<CourierNormalizedStatus, number> = {
  [CourierNormalizedStatus.SHIPMENT_DRAFT]: 0,
  [CourierNormalizedStatus.SHIPMENT_BOOKED]: 10,
  [CourierNormalizedStatus.PICKUP_PENDING]: 20,
  [CourierNormalizedStatus.PICKUP_SCHEDULED]: 25,
  [CourierNormalizedStatus.PICKED_UP]: 30,
  [CourierNormalizedStatus.REACHED_ORIGIN_HUB]: 40,
  [CourierNormalizedStatus.IN_TRANSIT]: 50,
  [CourierNormalizedStatus.REACHED_DESTINATION_HUB]: 60,
  [CourierNormalizedStatus.OUT_FOR_DELIVERY]: 70,
  [CourierNormalizedStatus.DELIVERY_ATTEMPT_FAILED]: 75,
  [CourierNormalizedStatus.DELIVERY_EXCEPTION]: 76,
  [CourierNormalizedStatus.DELIVERED]: 100,
  [CourierNormalizedStatus.RTO_INITIATED]: 85,
  [CourierNormalizedStatus.RTO_IN_TRANSIT]: 90,
  [CourierNormalizedStatus.RETURNED_TO_SELLER]: 100,
  [CourierNormalizedStatus.CANCELLED]: 100,
  [CourierNormalizedStatus.LOST]: 100,
  [CourierNormalizedStatus.DAMAGED]: 95,
};

const TERMINAL_STATUSES = new Set<CourierNormalizedStatus>([
  CourierNormalizedStatus.DELIVERED,
  CourierNormalizedStatus.RETURNED_TO_SELLER,
  CourierNormalizedStatus.CANCELLED,
  CourierNormalizedStatus.LOST,
]);

function mapNormalizedToLegacyCarrierStatus(
  status: CourierNormalizedStatus,
): CarrierShipmentStatus {
  switch (status) {
    case CourierNormalizedStatus.SHIPMENT_DRAFT:
    case CourierNormalizedStatus.SHIPMENT_BOOKED:
    case CourierNormalizedStatus.PICKUP_PENDING:
    case CourierNormalizedStatus.PICKUP_SCHEDULED:
      return CarrierShipmentStatus.CREATED;
    case CourierNormalizedStatus.PICKED_UP:
      return CarrierShipmentStatus.PICKED_UP;
    case CourierNormalizedStatus.REACHED_ORIGIN_HUB:
    case CourierNormalizedStatus.IN_TRANSIT:
    case CourierNormalizedStatus.REACHED_DESTINATION_HUB:
      return CarrierShipmentStatus.IN_TRANSIT;
    case CourierNormalizedStatus.OUT_FOR_DELIVERY:
      return CarrierShipmentStatus.OUT_FOR_DELIVERY;
    case CourierNormalizedStatus.DELIVERED:
      return CarrierShipmentStatus.DELIVERED;
    case CourierNormalizedStatus.DELIVERY_ATTEMPT_FAILED:
    case CourierNormalizedStatus.DELIVERY_EXCEPTION:
    case CourierNormalizedStatus.LOST:
    case CourierNormalizedStatus.DAMAGED:
      return CarrierShipmentStatus.FAILED_ATTEMPT;
    case CourierNormalizedStatus.RTO_INITIATED:
    case CourierNormalizedStatus.RTO_IN_TRANSIT:
      return CarrierShipmentStatus.RTO_IN_TRANSIT;
    case CourierNormalizedStatus.RETURNED_TO_SELLER:
      return CarrierShipmentStatus.RTO_DELIVERED;
    case CourierNormalizedStatus.CANCELLED:
      return CarrierShipmentStatus.CANCELLED;
  }
}

export function serializeCourierRemittance(r: PersistedPhase7CourierRemittance) {
  return {
    id: r.id,
    courierCodAccountId: r.courierCodAccountId,
    carrierShipmentId: r.carrierShipmentId,
    providerRemittanceRef: r.providerRemittanceRef,
    idempotencyKey: r.idempotencyKey,
    bankUtr: r.bankUtr,
    remittedGrossMinor: r.remittedGrossMinor.toString(),
    deductionsMinor: r.deductionsMinor.toString(),
    bankCreditMinor: r.bankCreditMinor.toString(),
    remittanceStatus: r.remittanceStatus,
    evidenceRef: r.evidenceRef,
    ledgerTransactionId: r.ledgerTransactionId,
    reversesRemittanceId: r.reversesRemittanceId,
    isReversal: r.isReversal,
    disputeNote: r.disputeNote,
    reconciledByAdminId: r.reconciledByAdminId,
    verifiedByAdminId: r.verifiedByAdminId,
    remittedAt: r.remittedAt,
    reconciledAt: r.reconciledAt,
    verifiedAt: r.verifiedAt,
    version: r.version,
    createdAt: r.createdAt,
  };
}

export function serializeCourierCodAccount(a: PersistedPhase7CourierCodAccount) {
  return {
    id: a.id,
    orderGroupId: a.orderGroupId,
    sellerOrderId: a.sellerOrderId,
    sellerId: a.sellerId,
    carrierShipmentId: a.carrierShipmentId,
    carrierCode: a.carrierCode,
    awbNumber: a.awbNumber,
    expectedCodMinor: a.expectedCodMinor.toString(),
    shippingFeeMinor: a.shippingFeeMinor.toString(),
    commissionMinor: a.commissionMinor.toString(),
    reportedCollectedMinor: a.reportedCollectedMinor.toString(),
    totalRemittedGrossMinor: a.totalRemittedGrossMinor.toString(),
    totalDeductionsMinor: a.totalDeductionsMinor.toString(),
    totalBankCreditMinor: a.totalBankCreditMinor.toString(),
    outstandingMinor: a.outstandingMinor.toString(),
    status: a.status,
    remittances: a.remittances.map(serializeCourierRemittance),
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

@Injectable()
export class CourierTrackingWebhookCodService {
  constructor(
    @Inject(PHASE7_COURIER_REPOSITORY) private readonly repo: IPhase7CourierRepository,
    @Inject(COD_SETTLEMENT_REPOSITORY) private readonly codRepo: ICodAndSettlementRepository,
    @Inject(PHASE6_FINANCE_REPOSITORY) private readonly phase6Repo: IPhase6FinanceRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(CourierAdapterRegistry) private readonly registry: CourierAdapterRegistry,
    @Inject(FinancialLedgerService) private readonly ledger: FinancialLedgerService,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(AppEnvConfig) private readonly config: AppEnvConfig,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
  ) {}

  /* ============================================================================
   * 1. HARDENED WEBHOOK INGESTION (HMAC-SHA256 + TIMESTAMP REPLAY + DEDUP + RETRY)
   * ============================================================================ */

  async ingestProviderWebhook(params: {
    providerCode: string;
    rawBody: string;
    signatureHeader: string | undefined;
    timestampHeader: string | undefined;
    rawPayload: unknown;
  }) {
    const provider = await this.repo.findProviderByCode(params.providerCode);
    if (!provider) {
      throw new NotFoundException({
        code: 'COURIER_PROVIDER_NOT_FOUND',
        message: `Unknown courier provider ${params.providerCode}.`,
      });
    }
    const adapter = this.registry.resolve(provider.adapterType);
    if (!adapter) {
      throw new BadRequestException({ code: 'ADAPTER_UNAVAILABLE', message: 'Adapter missing.' });
    }

    // Strictly verify HMAC-SHA256 signature & replay timestamp window FIRST — NEVER disabled!
    const verification = adapter.verifyWebhook({
      rawBody: params.rawBody,
      signatureHex: params.signatureHeader ?? '',
      timestampHeader: params.timestampHeader,
      secret: this.config.DC_WEBHOOK_HMAC_SECRET,
      maxSkewSeconds: 300,
    });

    if (!verification.timestampValid) {
      throw new UnauthorizedException({
        code: 'WEBHOOK_TIMESTAMP_EXPIRED',
        message: 'Webhook timestamp is missing or outside the allowed replay window (300s).',
      });
    }
    if (!verification.signatureValid) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Webhook cryptographic HMAC signature verification failed.',
      });
    }

    const parsed = courierWebhookPayloadSchema.safeParse(params.rawPayload);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Invalid courier webhook payload schema.',
        details: parsed.error.flatten(),
      });
    }
    const payload = parsed.data;

    // Deduplicate by (providerCode, providerEventId)
    const duplicate = await this.repo.findWebhookEventByProviderRef(
      provider.code,
      payload.eventId,
    );
    if (duplicate) {
      return {
        webhookEventId: duplicate.id,
        status: CourierWebhookStatus.DUPLICATE,
        duplicateIgnored: true,
      };
    }

    const correlationId = `wh-${crypto.randomUUID().slice(0, 12)}`;
    const shipment = await this.repo.findShipmentByAwb(payload.awbNumber);

    // Store PII-scrubbed event summary durably BEFORE processing
    const stored = await this.repo.createWebhookEvent({
      providerCode: provider.code,
      providerEventId: payload.eventId,
      carrierShipmentId: shipment?.id ?? null,
      awbNumber: payload.awbNumber,
      eventType: payload.eventType,
      signatureVerified: true,
      timestampValid: true,
      payloadHash: sha256Hex(params.rawBody),
      payloadSummaryJson: {
        eventType: payload.eventType,
        awbNumber: payload.awbNumber,
        providerStatus: payload.providerStatus,
        eventTimestamp: payload.eventTimestamp,
        locationText: payload.locationText ?? null,
        description: payload.description ?? null,
        codCollectedMinor: payload.codCollectedMinor?.toString() ?? null,
        remittanceRef: payload.remittanceRef ?? null,
        remittedGrossMinor: payload.remittedGrossMinor?.toString() ?? null,
        deductionsMinor: payload.deductionsMinor?.toString() ?? null,
        bankUtr: payload.bankUtr ?? null,
      },
      status: CourierWebhookStatus.RECEIVED,
      attempts: 0,
      maxAttempts: 3,
      lastError: null,
      correlationId,
      processedAt: null,
    });

    return this.processStoredWebhookEvent(stored.id, payload.forceProcessingFailure);
  }

  async retryWebhookEvent(principal: AuthenticatedPrincipal, webhookEventId: string) {
    const ev = await this.repo.findWebhookEventById(webhookEventId);
    if (!ev) {
      throw new NotFoundException({
        code: 'WEBHOOK_EVENT_NOT_FOUND',
        message: 'Webhook event not found.',
      });
    }
    if (
      ev.status !== CourierWebhookStatus.FAILED &&
      ev.status !== CourierWebhookStatus.DEAD_LETTERED
    ) {
      throw new ConflictException({
        code: 'WEBHOOK_NOT_RETRYABLE',
        message: `Webhook event is in status ${ev.status} and does not require retry.`,
      });
    }

    const result = await this.processStoredWebhookEvent(ev.id, false);
    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'COURIER_WEBHOOK_RETRIED',
      resourceType: 'CourierWebhookEvent',
      resourceId: ev.id,
      afterJson: { resultStatus: result.status },
    });
    return result;
  }

  private async processStoredWebhookEvent(webhookEventId: string, forceFailure: boolean) {
    const ev = await this.repo.findWebhookEventById(webhookEventId);
    if (!ev) throw new NotFoundException({ code: 'WEBHOOK_EVENT_NOT_FOUND', message: 'Not found.' });

    const nextAttempts = ev.attempts + 1;
    try {
      if (forceFailure) {
        throw new Error('SIMULATED_TRANSIENT_WEBHOOK_PROCESSING_FAILURE');
      }

      const shipment = ev.awbNumber ? await this.repo.findShipmentByAwb(ev.awbNumber) : null;
      if (!shipment) {
        throw new Error(`Shipment not found for AWB ${ev.awbNumber ?? 'UNKNOWN'}`);
      }
      if (shipment.carrierCode !== ev.providerCode) {
        throw new Error(
          `Provider mismatch: webhook from ${ev.providerCode} cannot mutate shipment owned by ${shipment.carrierCode}.`,
        );
      }

      const summary = ev.payloadSummaryJson;

      if (ev.eventType === 'COD_REMITTANCE_REPORT') {
        // Webhook remittance report creates REPORTED (unverified!) remittance ONLY — NEVER auto-verified!
        const remRef = String(summary.remittanceRef ?? `WH-REM-${ev.providerEventId}`);
        const gross = BigInt(String(summary.remittedGrossMinor ?? '0'));
        const ded = BigInt(String(summary.deductionsMinor ?? '0'));
        if (gross <= 0n) throw new Error('Webhook COD remittance report missing positive remittedGrossMinor.');

        await this.reportCourierRemittanceInternal({
          carrierShipmentId: shipment.id,
          providerRemittanceRef: remRef,
          idempotencyKey: `wh_remit:${ev.providerCode}:${ev.providerEventId}`,
          bankUtr: summary.bankUtr ? String(summary.bankUtr) : null,
          remittedGrossMinor: gross,
          deductionsMinor: ded,
          evidenceRef: `webhook:${ev.id}`,
          remittedAt: new Date(String(summary.eventTimestamp)),
          actorId: 'WEBHOOK_SYSTEM',
          actorRole: 'WEBHOOK',
        });
      } else {
        const provider = await this.repo.findProviderByCode(ev.providerCode);
        const adapter = this.registry.resolve(provider?.adapterType ?? shipment.carrierAdapterName);
        const providerStatus = String(summary.providerStatus ?? 'IN_TRANSIT');
        const normalized = adapter
          ? adapter.normalizeProviderStatus(providerStatus)
          : CourierNormalizedStatus.IN_TRANSIT;

        await this.applyTrackingTransition({
          shipment,
          providerCode: ev.providerCode,
          providerEventRef: ev.providerEventId,
          originalProviderStatus: providerStatus,
          normalizedStatus: normalized,
          eventTimestamp: new Date(String(summary.eventTimestamp)),
          locationText: summary.locationText ? String(summary.locationText) : null,
          description: summary.description ? String(summary.description) : null,
          source: 'WEBHOOK',
          codCollectedMinor: summary.codCollectedMinor
            ? BigInt(String(summary.codCollectedMinor))
            : undefined,
          actorId: null,
        });
      }

      const done = await this.repo.updateWebhookEvent(ev.id, {
        carrierShipmentId: shipment.id,
        status: CourierWebhookStatus.PROCESSED,
        attempts: nextAttempts,
        lastError: null,
        processedAt: new Date(),
      });

      return {
        webhookEventId: done.id,
        status: done.status,
        duplicateIgnored: false,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Webhook processing failed';
      const nextStatus =
        nextAttempts >= ev.maxAttempts
          ? CourierWebhookStatus.DEAD_LETTERED
          : CourierWebhookStatus.FAILED;
      const failed = await this.repo.updateWebhookEvent(ev.id, {
        status: nextStatus,
        attempts: nextAttempts,
        lastError: msg.slice(0, 390),
      });
      return {
        webhookEventId: failed.id,
        status: failed.status,
        error: failed.lastError,
        duplicateIgnored: false,
      };
    }
  }

  async listWebhookEvents(query: {
    providerCode?: string;
    status?: CourierWebhookStatus;
    failedOnly?: string;
    page?: unknown;
    limit?: unknown;
  }) {
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['receivedAt', 'status'],
      'receivedAt',
    );
    return this.repo.listWebhookEvents(
      {
        providerCode: query.providerCode,
        status: query.status,
        failedOnly: query.failedOnly === 'true',
      },
      pagination,
    );
  }

  /* ============================================================================
   * 2. TRACKING NORMALIZATION, OUT-OF-ORDER PROTECTION & RTO (NO AUTO-REFUND!)
   * ============================================================================ */

  async recordManualOrSimulatedTrackingEvent(
    principal: AuthenticatedPrincipal,
    shipmentId: string,
    input: {
      providerEventRef: string;
      providerStatus: string;
      normalizedStatus?: CourierNormalizedStatus;
      eventTimestamp?: string;
      locationText?: string;
      description?: string;
      codCollectedMinor?: bigint;
    },
  ) {
    const shipment = await this.repo.findShipmentById(shipmentId);
    if (!shipment) {
      throw new NotFoundException({ code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found.' });
    }
    const adapter =
      this.registry.resolve(shipment.carrierAdapterName) ??
      this.registry.resolve(shipment.carrierCode);
    const normalized =
      input.normalizedStatus ??
      (adapter ? adapter.normalizeProviderStatus(input.providerStatus) : CourierNormalizedStatus.IN_TRANSIT);

    return this.applyTrackingTransition({
      shipment,
      providerCode: shipment.carrierCode,
      providerEventRef: input.providerEventRef,
      originalProviderStatus: input.providerStatus,
      normalizedStatus: normalized,
      eventTimestamp: input.eventTimestamp ? new Date(input.eventTimestamp) : new Date(),
      locationText: input.locationText ?? null,
      description: input.description ?? null,
      source: 'MANUAL_ADMIN',
      codCollectedMinor: input.codCollectedMinor,
      actorId: principal.sub,
    });
  }

  private async applyTrackingTransition(params: {
    shipment: PersistedPhase7Shipment;
    providerCode: string;
    providerEventRef: string;
    originalProviderStatus: string;
    normalizedStatus: CourierNormalizedStatus;
    eventTimestamp: Date;
    locationText: string | null;
    description: string | null;
    source: string;
    codCollectedMinor?: bigint;
    actorId: string | null;
  }) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const current = await this.repo.findShipmentById(params.shipment.id, tx);
        if (!current) {
          throw new NotFoundException({ code: 'SHIPMENT_NOT_FOUND', message: 'Shipment missing.' });
        }

        // 1. Exact duplicate tracking event deduplication
        const dup = await this.repo.findTrackingEventByRef(current.id, params.providerEventRef, tx);
        if (dup) {
          return {
            shipment: serializeShipment(current),
            trackingEvent: dup,
            outcome: 'DUPLICATE_IGNORED',
          };
        }

        // 2. Never allow an old/out-of-order event to roll back DELIVERED or other terminal states!
        let outcome = 'APPLIED';
        const isTerminal = TERMINAL_STATUSES.has(current.normalizedStatus);
        const currentRank = FORWARD_RANK[current.normalizedStatus] ?? 0;
        const nextRank = FORWARD_RANK[params.normalizedStatus] ?? 0;
        const isOlderTimestamp =
          current.lastWebhookEventAt !== null &&
          params.eventTimestamp.getTime() < new Date(current.lastWebhookEventAt).getTime();

        if (isTerminal) {
          outcome = 'INVALID_TRANSITION_IGNORED';
        } else if (isOlderTimestamp && nextRank <= currentRank) {
          outcome = 'OUT_OF_ORDER_IGNORED';
        } else if (nextRank < currentRank && params.normalizedStatus !== CourierNormalizedStatus.DELIVERY_ATTEMPT_FAILED && params.normalizedStatus !== CourierNormalizedStatus.DELIVERY_EXCEPTION) {
          outcome = 'OUT_OF_ORDER_IGNORED';
        }

        const eventRec = await this.repo.createTrackingEvent(
          {
            carrierShipmentId: current.id,
            providerCode: params.providerCode,
            providerEventRef: params.providerEventRef,
            originalProviderStatus: params.originalProviderStatus,
            normalizedStatus: params.normalizedStatus,
            eventTimestamp: params.eventTimestamp.toISOString(),
            locationText: params.locationText,
            eventDescription: params.description,
            source: params.source,
            processingOutcome: outcome,
          },
          tx,
        );

        if (outcome !== 'APPLIED') {
          return { shipment: serializeShipment(current), trackingEvent: eventRec, outcome };
        }

        const now = new Date();
        const updated = await this.repo.updateShipmentOptimistic(
          current.id,
          current.version,
          {
            normalizedStatus: params.normalizedStatus,
            status: mapNormalizedToLegacyCarrierStatus(params.normalizedStatus),
            lastWebhookEventAt: params.eventTimestamp,
            ...(params.normalizedStatus === CourierNormalizedStatus.PICKED_UP
              ? { dispatchedAt: params.eventTimestamp }
              : {}),
            ...(params.normalizedStatus === CourierNormalizedStatus.DELIVERED
              ? { deliveredAt: params.eventTimestamp }
              : {}),
            ...(params.normalizedStatus === CourierNormalizedStatus.RTO_INITIATED
              ? { rtoInitiatedAt: params.eventTimestamp }
              : {}),
            ...(params.normalizedStatus === CourierNormalizedStatus.RETURNED_TO_SELLER
              ? { returnedToSellerAt: params.eventTimestamp }
              : {}),
            ...(params.normalizedStatus === CourierNormalizedStatus.CANCELLED
              ? { cancelledAt: now }
              : {}),
          },
          tx,
        );

        // 3. Auto-log exceptions for Failed Delivery / RTO / Lost / Damaged (NEVER auto-refund!)
        const exceptionMap: Partial<Record<CourierNormalizedStatus, CourierExceptionType>> = {
          [CourierNormalizedStatus.DELIVERY_ATTEMPT_FAILED]:
            CourierExceptionType.DELIVERY_ATTEMPT_FAILED,
          [CourierNormalizedStatus.DELIVERY_EXCEPTION]: CourierExceptionType.SHIPMENT_DELAYED,
          [CourierNormalizedStatus.DAMAGED]: CourierExceptionType.PARCEL_DAMAGED,
          [CourierNormalizedStatus.LOST]: CourierExceptionType.PARCEL_LOST,
          [CourierNormalizedStatus.RTO_INITIATED]: CourierExceptionType.RTO_EXCEPTION,
        };
        const exType = exceptionMap[params.normalizedStatus];
        if (exType) {
          await this.repo.createException(
            {
              carrierShipmentId: updated.id,
              sellerOrderId: updated.sellerOrderId,
              sellerId: updated.sellerId,
              providerCode: updated.carrierCode,
              exceptionType: exType,
              reason:
                params.description ??
                `Courier reported ${params.normalizedStatus} (${params.originalProviderStatus}).`,
              providerReference: params.providerEventRef,
              resolutionStatus: CourierExceptionResolutionStatus.OPEN,
              resolutionNote: null,
              sellerNotified: true,
              resolvedByAdminId: null,
            },
            tx,
          );
        }

        // 4. On COD Delivery: mark CourierCodAccount as COURIER_REMITTANCE_PENDING (UNVERIFIED!)
        // NEVER marks cash received or seller payable eligible!
        if (
          params.normalizedStatus === CourierNormalizedStatus.DELIVERED &&
          updated.isCod &&
          updated.codAmountMinor > 0n
        ) {
          const codAcc = await this.codRepo.findCourierCodByShipmentId(updated.id, tx);
          if (codAcc && codAcc.status === CourierCodStatus.COURIER_COD_EXPECTED) {
            const reportedMinor = params.codCollectedMinor ?? codAcc.expectedCodMinor;
            await this.codRepo.updateCourierCod(
              codAcc.id,
              {
                reportedCollectedMinor: reportedMinor,
                status: CourierCodStatus.COURIER_REMITTANCE_PENDING,
                remittanceDueAtMs: Date.now() + 5 * 86_400_000,
              },
              tx,
            );

            const courierReceivable = await this.ledger.getOrCreateAccount(
              LedgerAccountType.COURIER_COD_RECEIVABLE,
              codAcc.carrierShipmentId,
              tx,
            );
            const unverified = await this.ledger.getOrCreateAccount(
              LedgerAccountType.COD_UNVERIFIED_CLEARING,
              null,
              tx,
            );
            await this.ledger.postTransaction(
              {
                idempotencyKey: `courier_deliv:${codAcc.carrierShipmentId}`,
                txType: 'COURIER_COD_REPORTED_COLLECTED',
                referenceType: 'CourierCodAccount',
                referenceId: codAcc.id,
                description: `Courier ${updated.carrierCode} reported COD collected for ${updated.awbNumber} (awaiting verified remittance)`,
                createdByActorId: params.actorId,
                entries: [
                  {
                    accountId: courierReceivable.id,
                    direction: LedgerEntryDirection.DEBIT,
                    amountMinor: reportedMinor,
                  },
                  {
                    accountId: unverified.id,
                    direction: LedgerEntryDirection.CREDIT,
                    amountMinor: reportedMinor,
                  },
                ],
              },
              tx,
            );
          }
        }

        await this.audit.record(
          {
            actorId: params.actorId,
            actorRole: params.actorId ? 'OPERATIONS_ADMIN' : 'WEBHOOK',
            action: 'COURIER_TRACKING_APPLIED',
            resourceType: 'CarrierShipment',
            resourceId: updated.id,
            afterJson: {
              fromStatus: current.normalizedStatus,
              toStatus: updated.normalizedStatus,
              providerEventRef: params.providerEventRef,
              rtoAutoRefundTriggered: false,
            },
          },
          tx,
        );

        return { shipment: serializeShipment(updated), trackingEvent: eventRec, outcome };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /* ============================================================================
   * 3. EXCEPTIONS & RTO MANAGEMENT
   * ============================================================================ */

  async createException(
    principal: AuthenticatedPrincipal,
    shipmentId: string,
    input: { exceptionType: CourierExceptionType; reason: string; providerReference?: string },
  ) {
    const shipment = await this.repo.findShipmentById(shipmentId);
    if (!shipment) {
      throw new NotFoundException({ code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found.' });
    }
    const created = await this.repo.createException({
      carrierShipmentId: shipment.id,
      sellerOrderId: shipment.sellerOrderId,
      sellerId: shipment.sellerId,
      providerCode: shipment.carrierCode,
      exceptionType: input.exceptionType,
      reason: input.reason,
      providerReference: input.providerReference ?? null,
      resolutionStatus: CourierExceptionResolutionStatus.OPEN,
      resolutionNote: null,
      sellerNotified: true,
      resolvedByAdminId: null,
    });
    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'COURIER_EXCEPTION_CREATED',
      resourceType: 'CourierShipmentException',
      resourceId: created.id,
      afterJson: { exceptionType: created.exceptionType, carrierShipmentId: shipment.id },
    });
    return { exception: created };
  }

  async resolveException(
    principal: AuthenticatedPrincipal,
    exceptionId: string,
    input: { resolutionStatus: CourierExceptionResolutionStatus; resolutionNote: string },
  ) {
    const ex = await this.repo.findExceptionById(exceptionId);
    if (!ex) {
      throw new NotFoundException({ code: 'EXCEPTION_NOT_FOUND', message: 'Exception not found.' });
    }
    const updated = await this.repo.updateException(ex.id, {
      resolutionStatus: input.resolutionStatus,
      resolutionNote: input.resolutionNote,
      resolvedByAdminId: principal.sub,
      resolvedAt:
        input.resolutionStatus === CourierExceptionResolutionStatus.RESOLVED ? new Date() : null,
    });
    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'COURIER_EXCEPTION_UPDATED',
      resourceType: 'CourierShipmentException',
      resourceId: updated.id,
      afterJson: { resolutionStatus: updated.resolutionStatus },
    });
    return { exception: updated };
  }

  async listExceptions(
    principal: AuthenticatedPrincipal,
    query: {
      sellerId?: string;
      carrierShipmentId?: string;
      resolutionStatus?: CourierExceptionResolutionStatus;
      page?: unknown;
      limit?: unknown;
    },
  ) {
    const isAdmin =
      principal.permissions.includes(PermissionCode.OPS_CARRIERS_MANAGE) ||
      principal.permissions.includes(PermissionCode.FINANCE_COURIER_RECONCILE);
    let scopedSellerId = query.sellerId;
    if (!isAdmin) {
      const access = await this.sellerAccess.resolveAccess(principal, {
        capability: 'ORDERS_READ',
        allowSuspendedForRead: true,
      });
      scopedSellerId = access.sellerId;
    }
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['occurredAt', 'resolutionStatus'],
      'occurredAt',
    );
    return this.repo.listExceptions(
      {
        sellerId: scopedSellerId,
        carrierShipmentId: query.carrierShipmentId,
        resolutionStatus: query.resolutionStatus,
      },
      pagination,
    );
  }

  /* ============================================================================
   * 4. TWO-STAGE COURIER COD REMITTANCE & RECONCILIATION (1:N PARTIAL REMITTANCES!)
   * ============================================================================ */

  async reportCourierRemittance(
    principal: AuthenticatedPrincipal,
    input: {
      carrierShipmentId: string;
      providerRemittanceRef: string;
      idempotencyKey: string;
      bankUtr?: string;
      remittedGrossMinor: bigint;
      deductionsMinor: bigint;
      evidenceRef?: string;
      remittedAt?: string;
    },
  ) {
    return this.reportCourierRemittanceInternal({
      carrierShipmentId: input.carrierShipmentId,
      providerRemittanceRef: input.providerRemittanceRef,
      idempotencyKey: input.idempotencyKey,
      bankUtr: input.bankUtr ?? null,
      remittedGrossMinor: input.remittedGrossMinor,
      deductionsMinor: input.deductionsMinor,
      evidenceRef: input.evidenceRef ?? null,
      remittedAt: input.remittedAt ? new Date(input.remittedAt) : new Date(),
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
    });
  }

  private async reportCourierRemittanceInternal(input: {
    carrierShipmentId: string;
    providerRemittanceRef: string;
    idempotencyKey: string;
    bankUtr: string | null;
    remittedGrossMinor: bigint;
    deductionsMinor: bigint;
    evidenceRef: string | null;
    remittedAt: Date;
    actorId: string;
    actorRole: string;
  }) {
    assertPositivePaise(input.remittedGrossMinor, 'remittedGrossMinor');
    assertNonNegativePaise(input.deductionsMinor, 'deductionsMinor');
    if (input.deductionsMinor > input.remittedGrossMinor) {
      throw new BadRequestException({
        code: 'INVALID_DEDUCTIONS',
        message: 'Courier deductions cannot exceed remitted gross amount.',
      });
    }

    return this.txManager.runInTransaction(
      async (tx) => {
        const replayed = await this.repo.findRemittanceByIdempotencyKey(input.idempotencyKey, tx);
        if (replayed) {
          return { remittance: serializeCourierRemittance(replayed), duplicatePrevented: true };
        }

        if (await this.repo.findRemittanceByProviderRef(input.providerRemittanceRef, tx)) {
          throw new ConflictException({
            code: 'DUPLICATE_PROVIDER_REMITTANCE_REF',
            message: `Provider remittance ref ${input.providerRemittanceRef} already recorded.`,
          });
        }

        const codAcc = await this.repo.findCourierCodByShipmentId(input.carrierShipmentId, tx);
        if (!codAcc) {
          throw new NotFoundException({
            code: 'COURIER_COD_NOT_FOUND',
            message: `No courier COD account exists for shipment ${input.carrierShipmentId}.`,
          });
        }

        // Check cumulative REPORTED + VERIFIED does not exceed expectedCodMinor!
        const committedMinor = codAcc.remittances
          .filter(
            (r) =>
              r.remittanceStatus === CourierRemittanceVerificationStatus.REPORTED ||
              r.remittanceStatus === CourierRemittanceVerificationStatus.VERIFIED,
          )
          .reduce((s, r) => s + r.remittedGrossMinor, 0n);

        if (committedMinor + input.remittedGrossMinor > codAcc.expectedCodMinor) {
          throw new BadRequestException({
            code: 'EXCESS_REMITTANCE_BLOCKED',
            message: `Remittance (${input.remittedGrossMinor.toString()}) plus committed remittances (${committedMinor.toString()}) exceeds expected shipment COD (${codAcc.expectedCodMinor.toString()}).`,
          });
        }

        const bankCreditMinor = input.remittedGrossMinor - input.deductionsMinor;
        const created = await this.repo.createCourierRemittanceRecord(
          {
            courierCodAccountId: codAcc.id,
            carrierShipmentId: codAcc.carrierShipmentId,
            providerRemittanceRef: input.providerRemittanceRef,
            idempotencyKey: input.idempotencyKey,
            bankUtr: input.bankUtr,
            remittedGrossMinor: input.remittedGrossMinor,
            deductionsMinor: input.deductionsMinor,
            bankCreditMinor,
            remittanceStatus: CourierRemittanceVerificationStatus.REPORTED,
            evidenceRef: input.evidenceRef,
            ledgerTransactionId: null,
            reversesRemittanceId: null,
            isReversal: false,
            disputeNote: null,
            reconciledByAdminId: null,
            verifiedByAdminId: null,
            remittedAt: input.remittedAt.toISOString(),
            reconciledAt: null,
            verifiedAt: null,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: input.actorId,
            actorRole: input.actorRole,
            action: 'COURIER_REMITTANCE_REPORTED',
            resourceType: 'CourierRemittanceTransaction',
            resourceId: created.id,
            afterJson: {
              carrierShipmentId: codAcc.carrierShipmentId,
              providerRemittanceRef: created.providerRemittanceRef,
              remittedGrossMinor: created.remittedGrossMinor.toString(),
              remittanceStatus: created.remittanceStatus,
            },
          },
          tx,
        );

        return { remittance: serializeCourierRemittance(created), duplicatePrevented: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  /**
   * Stage 2 — Finance Verification & Reconciliation (MFA + FINANCE_COURIER_RECONCILE).
   * Posts balanced Phase 6 double-entry ledger entries and updates SellerPayable ONLY when fully reconciled!
   */
  async verifyCourierRemittance(
    principal: AuthenticatedPrincipal,
    remittanceId: string,
    input: { bankUtr: string; releaseReserveOnFullReconcile: boolean; verificationNote?: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const remit = await this.repo.findRemittanceById(remittanceId, tx);
        if (!remit) {
          throw new NotFoundException({ code: 'REMITTANCE_NOT_FOUND', message: 'Remittance not found.' });
        }
        if (remit.remittanceStatus !== CourierRemittanceVerificationStatus.REPORTED) {
          throw new ConflictException({
            code: 'REMITTANCE_NOT_REPORTED',
            message: `Remittance is already in status ${remit.remittanceStatus}.`,
          });
        }

        const codAcc = await this.codRepo.findCourierCodByShipmentId(remit.carrierShipmentId, tx);
        if (!codAcc) {
          throw new NotFoundException({ code: 'COURIER_COD_NOT_FOUND', message: 'COD account missing.' });
        }
        if (remit.remittedGrossMinor > codAcc.outstandingMinor) {
          throw new BadRequestException({
            code: 'EXCESS_REMITTANCE_BLOCKED',
            message: 'Remittance exceeds remaining outstanding shipment COD balance.',
          });
        }

        // Ensure Stage 1 courier receivable exists even if manual remittance verification occurs prior to webhook
        if (codAcc.status === CourierCodStatus.COURIER_COD_EXPECTED) {
          const courierReceivable = await this.ledger.getOrCreateAccount(
            LedgerAccountType.COURIER_COD_RECEIVABLE,
            codAcc.carrierShipmentId,
            tx,
          );
          const unverified = await this.ledger.getOrCreateAccount(
            LedgerAccountType.COD_UNVERIFIED_CLEARING,
            null,
            tx,
          );
          await this.ledger.postTransaction(
            {
              idempotencyKey: `courier_deliv:${codAcc.carrierShipmentId}`,
              txType: 'COURIER_COD_REPORTED_COLLECTED',
              referenceType: 'CourierCodAccount',
              referenceId: codAcc.id,
              description: `Courier COD receivable established for ${codAcc.awbNumber}`,
              createdByActorId: principal.sub,
              entries: [
                {
                  accountId: courierReceivable.id,
                  direction: LedgerEntryDirection.DEBIT,
                  amountMinor: codAcc.expectedCodMinor,
                },
                {
                  accountId: unverified.id,
                  direction: LedgerEntryDirection.CREDIT,
                  amountMinor: codAcc.expectedCodMinor,
                },
              ],
            },
            tx,
          );
        }

        const companyBank = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COMPANY_CASH_OR_BANK,
          null,
          tx,
        );
        const carrierExpense = await this.ledger.getOrCreateAccount(
          LedgerAccountType.PLATFORM_CARRIER_EXPENSE,
          null,
          tx,
        );
        const unverified = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COD_UNVERIFIED_CLEARING,
          null,
          tx,
        );
        const courierReceivable = await this.ledger.getOrCreateAccount(
          LedgerAccountType.COURIER_COD_RECEIVABLE,
          codAcc.carrierShipmentId,
          tx,
        );
        const collectionClearing = await this.ledger.getOrCreateAccount(
          LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
          null,
          tx,
        );

        const entries: Array<{ accountId: string; direction: LedgerEntryDirection; amountMinor: bigint }> =
          [];
        if (remit.bankCreditMinor > 0n) {
          entries.push({
            accountId: companyBank.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: remit.bankCreditMinor,
          });
        }
        if (remit.deductionsMinor > 0n) {
          entries.push({
            accountId: carrierExpense.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: remit.deductionsMinor,
          });
        }
        entries.push(
          {
            accountId: unverified.id,
            direction: LedgerEntryDirection.DEBIT,
            amountMinor: remit.remittedGrossMinor,
          },
          {
            accountId: courierReceivable.id,
            direction: LedgerEntryDirection.CREDIT,
            amountMinor: remit.remittedGrossMinor,
          },
          {
            accountId: collectionClearing.id,
            direction: LedgerEntryDirection.CREDIT,
            amountMinor: remit.remittedGrossMinor,
          },
        );

        const { transaction } = await this.ledger.postTransaction(
          {
            idempotencyKey: `courier_remit_verify:${remit.id}`,
            txType: 'COURIER_COD_REMITTANCE_VERIFIED',
            referenceType: 'CourierRemittanceTransaction',
            referenceId: remit.id,
            description: `Verified courier remittance ${remit.providerRemittanceRef} (UTR ${input.bankUtr})`,
            createdByActorId: principal.sub,
            entries,
          },
          tx,
        );

        const now = new Date();
        const verifiedRemit = await this.repo.updateRemittanceOptimistic(remit.id, remit.version, {
          bankUtr: input.bankUtr,
          remittanceStatus: CourierRemittanceVerificationStatus.VERIFIED,
          ledgerTransactionId: transaction.id,
          reconciledByAdminId: principal.sub,
          verifiedByAdminId: principal.sub,
          reconciledAt: now,
          verifiedAt: now,
        }, tx);

        const nextGross = codAcc.totalRemittedGrossMinor + remit.remittedGrossMinor;
        const nextDeductions = codAcc.totalDeductionsMinor + remit.deductionsMinor;
        const nextBankCredit = codAcc.totalBankCreditMinor + remit.bankCreditMinor;
        const nextOutstanding = codAcc.expectedCodMinor - nextGross;
        const nextCodStatus =
          nextOutstanding > 0n
            ? CourierCodStatus.COURIER_PARTIALLY_REMITTED
            : CourierCodStatus.COURIER_REMITTANCE_RECONCILED;

        await this.codRepo.updateCourierCod(
          codAcc.id,
          {
            totalRemittedGrossMinor: nextGross,
            totalDeductionsMinor: nextDeductions,
            totalBankCreditMinor: nextBankCredit,
            outstandingMinor: nextOutstanding,
            status: nextCodStatus,
          },
          tx,
        );

        // Allocate to SellerPayable ONLY once cumulative verified remittances fully reconcile the shipment COD!
        if (nextOutstanding === 0n) {
          await this.allocateReconciledCourierCodToSeller(
            codAcc,
            principal.sub,
            input.releaseReserveOnFullReconcile,
            tx,
          );
        }

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'COURIER_REMITTANCE_VERIFIED',
            resourceType: 'CourierRemittanceTransaction',
            resourceId: verifiedRemit.id,
            afterJson: {
              bankUtr: input.bankUtr,
              remittedGrossMinor: verifiedRemit.remittedGrossMinor.toString(),
              outstandingMinor: nextOutstanding.toString(),
              accountStatus: nextCodStatus,
              ledgerTransactionId: transaction.id,
            },
          },
          tx,
        );

        const updatedAccount = await this.repo.findCourierCodByShipmentId(
          remit.carrierShipmentId,
          tx,
        );

        return {
          remittance: serializeCourierRemittance(verifiedRemit),
          account: updatedAccount ? serializeCourierCodAccount(updatedAccount) : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async disputeCourierRemittance(
    principal: AuthenticatedPrincipal,
    remittanceId: string,
    disputeNote: string,
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const remit = await this.repo.findRemittanceById(remittanceId, tx);
      if (!remit) {
        throw new NotFoundException({ code: 'REMITTANCE_NOT_FOUND', message: 'Remittance not found.' });
      }
      if (remit.remittanceStatus !== CourierRemittanceVerificationStatus.REPORTED) {
        throw new ConflictException({
          code: 'REMITTANCE_NOT_DISPUTABLE',
          message: `Only REPORTED remittances can be disputed directly (current: ${remit.remittanceStatus}).`,
        });
      }

      const disputed = await this.repo.updateRemittanceOptimistic(
        remit.id,
        remit.version,
        {
          remittanceStatus: CourierRemittanceVerificationStatus.DISPUTED,
          disputeNote,
          reconciledByAdminId: principal.sub,
          reconciledAt: new Date(),
        },
        tx,
      );

      const codAcc = await this.codRepo.findCourierCodByShipmentId(remit.carrierShipmentId, tx);
      if (codAcc) {
        await this.codRepo.updateCourierCod(
          codAcc.id,
          { status: CourierCodStatus.COURIER_REMITTANCE_DISPUTED },
          tx,
        );
      }

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
          action: 'COURIER_REMITTANCE_DISPUTED',
          resourceType: 'CourierRemittanceTransaction',
          resourceId: disputed.id,
          afterJson: { disputeNote },
        },
        tx,
      );

      return { remittance: serializeCourierRemittance(disputed) };
    });
  }

  /**
   * Controlled Reversal of a VERIFIED courier remittance.
   * NEVER edits or deletes posted Phase 6 ledger entries; posts an immutable reversal transaction!
   */
  async reverseCourierRemittance(
    principal: AuthenticatedPrincipal,
    remittanceId: string,
    input: { reason: string; idempotencyKey: string },
  ) {
    return this.txManager.runInTransaction(
      async (tx) => {
        const remit = await this.repo.findRemittanceById(remittanceId, tx);
        if (!remit) {
          throw new NotFoundException({ code: 'REMITTANCE_NOT_FOUND', message: 'Remittance not found.' });
        }
        if (
          remit.remittanceStatus !== CourierRemittanceVerificationStatus.VERIFIED ||
          !remit.ledgerTransactionId
        ) {
          throw new ConflictException({
            code: 'REMITTANCE_NOT_REVERSIBLE',
            message: 'Only VERIFIED remittances with a posted ledger transaction can be reversed.',
          });
        }

        const reversalTx = await this.ledger.reverseTransaction(
          {
            originalTransactionId: remit.ledgerTransactionId,
            reason: `Courier remittance ${remit.providerRemittanceRef} reversed: ${input.reason}`,
            actorId: principal.sub,
            idempotencyKey: `courier_remit_rev:${input.idempotencyKey}`,
          },
          tx,
        );

        const reversed = await this.repo.updateRemittanceOptimistic(
          remit.id,
          remit.version,
          {
            remittanceStatus: CourierRemittanceVerificationStatus.REVERSED,
            disputeNote: input.reason,
          },
          tx,
        );

        const codAcc = await this.codRepo.findCourierCodByShipmentId(remit.carrierShipmentId, tx);
        if (codAcc) {
          const nextGross = codAcc.totalRemittedGrossMinor - remit.remittedGrossMinor;
          const nextDeductions = codAcc.totalDeductionsMinor - remit.deductionsMinor;
          const nextBank = codAcc.totalBankCreditMinor - remit.bankCreditMinor;
          const nextOutstanding = codAcc.expectedCodMinor - nextGross;
          await this.codRepo.updateCourierCod(
            codAcc.id,
            {
              totalRemittedGrossMinor: nextGross < 0n ? 0n : nextGross,
              totalDeductionsMinor: nextDeductions < 0n ? 0n : nextDeductions,
              totalBankCreditMinor: nextBank < 0n ? 0n : nextBank,
              outstandingMinor: nextOutstanding,
              status:
                nextGross > 0n
                  ? CourierCodStatus.COURIER_PARTIALLY_REMITTED
                  : CourierCodStatus.COURIER_REMITTANCE_DISPUTED,
            },
            tx,
          );

          // OPEN-001 fix: downgrade any previously eligible/on-hold SellerPayable so
          // a reversed courier remittance cannot silently remain payout-eligible.
          const payable = await this.phase6Repo.findPayableBySellerOrderId(
            codAcc.sellerOrderId,
            tx,
          );
          if (payable && payable.status !== 'SETTLED' && payable.status !== 'REVERSED') {
            await this.phase6Repo.updatePayableAmounts(
              payable.id,
              {
                status: 'ON_HOLD_RESERVE',
                reserveCleared: false,
                eligibleAt: null,
              },
              tx,
            );
          }
        }

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: principal.roles[0] ?? 'FINANCE_ADMIN',
            action: 'COURIER_REMITTANCE_REVERSED',
            resourceType: 'CourierRemittanceTransaction',
            resourceId: reversed.id,
            afterJson: {
              reason: input.reason,
              reversalLedgerTransactionId: reversalTx.id,
            },
          },
          tx,
        );

        return {
          remittance: serializeCourierRemittance(reversed),
          reversalLedgerTransactionId: reversalTx.id,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  private async allocateReconciledCourierCodToSeller(
    acc: {
      id: string;
      sellerOrderId: string;
      sellerId: string;
      awbNumber: string;
      expectedCodMinor: bigint;
      shippingFeeMinor: bigint;
      commissionMinor: bigint;
    },
    adminId: string,
    releaseReserveImmediately: boolean,
    tx: PersistenceTx,
  ) {
    const payable = await this.phase6Repo.findPayableBySellerOrderId(acc.sellerOrderId, tx);
    if (!payable) return;

    const clearing = await this.ledger.getOrCreateAccount(
      LedgerAccountType.PLATFORM_COLLECTION_CLEARING,
      null,
      tx,
    );
    const sellerAcc = await this.ledger.getOrCreateAccount(
      LedgerAccountType.SELLER_PAYABLE,
      acc.sellerId,
      tx,
    );
    const commissionRev = await this.ledger.getOrCreateAccount(
      LedgerAccountType.PLATFORM_COMMISSION_REV,
      null,
      tx,
    );
    const deliveryFeeRev = await this.ledger.getOrCreateAccount(
      LedgerAccountType.PLATFORM_DELIVERY_FEE_REV,
      null,
      tx,
    );

    const sellerNet = acc.expectedCodMinor - acc.shippingFeeMinor - acc.commissionMinor;
    const entries: Array<{ accountId: string; direction: LedgerEntryDirection; amountMinor: bigint }> = [
      {
        accountId: clearing.id,
        direction: LedgerEntryDirection.DEBIT,
        amountMinor: acc.expectedCodMinor,
      },
      {
        accountId: sellerAcc.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: sellerNet,
      },
    ];
    if (acc.commissionMinor > 0n) {
      entries.push({
        accountId: commissionRev.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: acc.commissionMinor,
      });
    }
    if (acc.shippingFeeMinor > 0n) {
      entries.push({
        accountId: deliveryFeeRev.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: acc.shippingFeeMinor,
      });
    }

    await this.ledger.postTransaction(
      {
        idempotencyKey: `courier_alloc:${acc.id}`,
        txType: 'COURIER_COD_SELLER_ALLOCATION',
        referenceType: 'CourierCodAccount',
        referenceId: acc.id,
        description: `Allocated reconciled courier COD ${acc.awbNumber} to seller ${acc.sellerId}`,
        createdByActorId: adminId,
        entries,
      },
      tx,
    );

    await this.phase6Repo.updatePayableAmounts(
      payable.id,
      {
        status: releaseReserveImmediately ? 'ELIGIBLE' : 'ON_HOLD_RESERVE',
        reserveCleared: releaseReserveImmediately,
        eligibleAt: releaseReserveImmediately ? new Date() : null,
      },
      tx,
    );
  }

  /* ============================================================================
   * 5. COURIER COD & RECONCILIATION READ APIs (ADMIN + TENANT-SCOPED SELLER)
   * ============================================================================ */

  async listCourierCodAccounts(
    principal: AuthenticatedPrincipal,
    query: { sellerId?: string; carrierCode?: string; status?: CourierCodStatus; page?: unknown; limit?: unknown },
  ) {
    const isAdmin =
      principal.permissions.includes(PermissionCode.FINANCE_COURIER_RECONCILE) ||
      principal.permissions.includes(PermissionCode.OPS_CARRIERS_MANAGE);
    let scopedSellerId = query.sellerId;
    if (!isAdmin) {
      const access = await this.sellerAccess.resolveAccess(principal, {
        capability: 'ORDERS_READ',
        allowSuspendedForRead: true,
      });
      if (query.sellerId && query.sellerId !== access.sellerId) {
        throw new ForbiddenException({
          code: 'SELLER_TENANT_ISOLATION_VIOLATION',
          message: 'Cross-seller courier COD access is strictly forbidden.',
        });
      }
      scopedSellerId = access.sellerId;
    }

    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'outstandingMinor', 'status'],
      'createdAt',
    );
    const page = await this.repo.listCourierCodAccounts(
      { sellerId: scopedSellerId, carrierCode: query.carrierCode, status: query.status },
      pagination,
    );
    return { ...page, items: page.items.map(serializeCourierCodAccount) };
  }

  async listCourierRemittancesAdmin(query: {
    carrierShipmentId?: string;
    sellerId?: string;
    remittanceStatus?: CourierRemittanceVerificationStatus;
    page?: unknown;
    limit?: unknown;
  }) {
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'remittedGrossMinor', 'remittanceStatus'],
      'createdAt',
    );
    const page = await this.repo.listCourierRemittances(
      {
        carrierShipmentId: query.carrierShipmentId,
        sellerId: query.sellerId,
        remittanceStatus: query.remittanceStatus,
      },
      pagination,
    );
    return { ...page, items: page.items.map(serializeCourierRemittance) };
  }

  async getCourierCodReconciliationSummary() {
    const [accountsPage, ledgerHealth] = await Promise.all([
      this.repo.listCourierCodAccounts(
        {},
        parsePaginationQuery(
          { page: 1, limit: 100 },
          ['createdAt', 'outstandingMinor', 'status'],
          'createdAt',
        ),
      ),
      this.ledger.verifyGlobalBalanceInvariant(),
    ]);

    let expectedTotalMinor = 0n;
    let courierReportedCollectedMinor = 0n;
    let remittanceReportedPendingMinor = 0n;
    let remittanceVerifiedMinor = 0n;
    let remittanceDisputedMinor = 0n;
    let outstandingTotalMinor = 0n;

    for (const acc of accountsPage.items) {
      expectedTotalMinor += acc.expectedCodMinor;
      courierReportedCollectedMinor += acc.reportedCollectedMinor;
      remittanceVerifiedMinor += acc.totalRemittedGrossMinor;
      outstandingTotalMinor += acc.outstandingMinor;

      for (const r of acc.remittances) {
        if (r.remittanceStatus === CourierRemittanceVerificationStatus.REPORTED) {
          remittanceReportedPendingMinor += r.remittedGrossMinor;
        } else if (r.remittanceStatus === CourierRemittanceVerificationStatus.DISPUTED) {
          remittanceDisputedMinor += r.remittedGrossMinor;
        }
      }
    }

    return {
      totalCourierCodShipments: accountsPage.pagination.total,
      expectedTotalMinor: expectedTotalMinor.toString(),
      courierReportedCollectedMinor: courierReportedCollectedMinor.toString(),
      remittanceReportedPendingMinor: remittanceReportedPendingMinor.toString(),
      remittanceVerifiedMinor: remittanceVerifiedMinor.toString(),
      remittanceDisputedMinor: remittanceDisputedMinor.toString(),
      outstandingTotalMinor: outstandingTotalMinor.toString(),
      ledgerBalanced: ledgerHealth.balanced,
      ledgerNetDriftMinor: ledgerHealth.netDriftMinor.toString(),
      ledgerTransactionCount: ledgerHealth.transactionCount,
      policyNote:
        'Courier COD is tracked strictly separately from Local Rider COD. Courier-reported delivery and reported remittances are NEVER treated as verified bank funds until Finance Admin verifies with MFA.',
    };
  }
}
