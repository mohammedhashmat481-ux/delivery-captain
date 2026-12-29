import crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import {
  IPhase7CourierRepository,
  PersistedCourierProvider,
  PersistedCourierRateQuote,
  PHASE7_COURIER_REPOSITORY,
} from '../../persistence/repositories/phase7.interfaces';
import { AuditService } from '../audit/audit.module';
import { CourierAdapterRegistry } from './mock-courier.adapters';

export function serializeProvider(p: PersistedCourierProvider) {
  // NEVER return plaintext secrets — only secret reference names!
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    adapterType: p.adapterType,
    isActive: p.isActive,
    isMockProvider: p.isMockProvider,
    supportedServices: p.supportedServices,
    supportedRegions: p.supportedRegions,
    supportsCod: p.supportsCod,
    supportsPrepaid: p.supportsPrepaid,
    supportsReversePickup: p.supportsReversePickup,
    supportsTracking: p.supportsTracking,
    maxWeightGrams: p.maxWeightGrams,
    maxLengthCm: p.maxLengthCm,
    maxWidthCm: p.maxWidthCm,
    maxHeightCm: p.maxHeightCm,
    configVersion: p.configVersion,
    credentialRef: p.credentialRef,
    webhookSecretRef: p.webhookSecretRef,
    timeoutMs: p.timeoutMs,
    maxRetries: p.maxRetries,
    rateLimitPerMinute: p.rateLimitPerMinute,
    circuitState: p.circuitState,
    consecutiveFailures: p.consecutiveFailures,
    lastHealthCheckAt: p.lastHealthCheckAt,
    lastHealthStatus: p.lastHealthStatus,
    lastErrorMessage: p.lastErrorMessage,
    lastErrorAt: p.lastErrorAt,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function serializeRateQuote(q: PersistedCourierRateQuote) {
  return {
    id: q.id,
    quoteCode: q.quoteCode,
    providerCode: q.providerCode,
    serviceCode: q.serviceCode,
    sellerId: q.sellerId,
    branchId: q.branchId,
    pickupPincode: q.pickupPincode,
    dropPincode: q.dropPincode,
    weightGrams: q.weightGrams,
    lengthCm: q.lengthCm,
    widthCm: q.widthCm,
    heightCm: q.heightCm,
    declaredValueMinor: q.declaredValueMinor.toString(),
    isCod: q.isCod,
    codAmountMinor: q.codAmountMinor.toString(),
    serviceable: q.serviceable,
    codAvailable: q.codAvailable,
    estimatedChargeMinor: q.estimatedChargeMinor.toString(),
    estimatedDaysMin: q.estimatedDaysMin,
    estimatedDaysMax: q.estimatedDaysMax,
    failureReason: q.failureReason,
    isMockQuote: q.isMockQuote,
    mockNotice: 'LOCAL_DEV_MOCK_ONLY — Deterministic mock courier quote, NOT live tariff.',
    providerQuoteRef: q.providerQuoteRef,
    expiresAt: q.expiresAt,
    consumedByShipmentId: q.consumedByShipmentId,
    createdAt: q.createdAt,
  };
}

@Injectable()
export class CourierProviderAndQuoteService {
  constructor(
    @Inject(PHASE7_COURIER_REPOSITORY) private readonly repo: IPhase7CourierRepository,
    @Inject(CourierAdapterRegistry) private readonly registry: CourierAdapterRegistry,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listProviders(filter?: { isActive?: boolean }) {
    const providers = await this.repo.listProviders(filter);
    return { items: providers.map(serializeProvider) };
  }

  async createProvider(
    principal: AuthenticatedPrincipal,
    input: {
      code: string;
      name: string;
      adapterType: 'MOCK_EXPRESS_AIR' | 'MOCK_SURFACE_LOGISTICS';
      isActive: boolean;
      supportedServices: string[];
      supportedRegions: string[];
      supportsCod: boolean;
      supportsPrepaid: boolean;
      supportsReversePickup: boolean;
      supportsTracking: boolean;
      maxWeightGrams: number;
      maxLengthCm: number;
      maxWidthCm: number;
      maxHeightCm: number;
      credentialRef: string;
      webhookSecretRef: string;
      timeoutMs: number;
      maxRetries: number;
      rateLimitPerMinute: number;
    },
  ) {
    if (!this.registry.resolve(input.adapterType)) {
      throw new BadRequestException({
        code: 'UNKNOWN_ADAPTER_TYPE',
        message: `Unsupported courier adapter type ${input.adapterType}.`,
      });
    }
    const existing = await this.repo.findProviderByCode(input.code);
    if (existing) {
      throw new ConflictException({
        code: 'DUPLICATE_PROVIDER_CODE',
        message: `Courier provider ${input.code} already registered.`,
      });
    }

    const created = await this.repo.createProvider({
      ...input,
      isMockProvider: true,
    });

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'COURIER_PROVIDER_CREATED',
      resourceType: 'CourierProvider',
      resourceId: created.id,
      afterJson: {
        code: created.code,
        adapterType: created.adapterType,
        isActive: created.isActive,
        supportsCod: created.supportsCod,
      },
    });

    return { provider: serializeProvider(created) };
  }

  async updateProvider(
    principal: AuthenticatedPrincipal,
    code: string,
    patch: Partial<{
      name: string;
      adapterType: 'MOCK_EXPRESS_AIR' | 'MOCK_SURFACE_LOGISTICS';
      isActive: boolean;
      supportedServices: string[];
      supportedRegions: string[];
      supportsCod: boolean;
      supportsPrepaid: boolean;
      supportsReversePickup: boolean;
      supportsTracking: boolean;
      maxWeightGrams: number;
      maxLengthCm: number;
      maxWidthCm: number;
      maxHeightCm: number;
      credentialRef: string;
      webhookSecretRef: string;
      timeoutMs: number;
      maxRetries: number;
      rateLimitPerMinute: number;
    }>,
  ) {
    const existing = await this.repo.findProviderByCode(code);
    if (!existing) {
      throw new NotFoundException({
        code: 'COURIER_PROVIDER_NOT_FOUND',
        message: `Courier provider ${code} not found.`,
      });
    }

    const updated = await this.repo.updateProvider(code, {
      ...patch,
      incrementConfigVersion: true,
    });

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'COURIER_PROVIDER_UPDATED',
      resourceType: 'CourierProvider',
      resourceId: updated.id,
      afterJson: {
        code: updated.code,
        configVersion: updated.configVersion,
        isActive: updated.isActive,
      },
    });

    return { provider: serializeProvider(updated) };
  }

  async runProviderHealthCheck(principal: AuthenticatedPrincipal, code: string) {
    const provider = await this.repo.findProviderByCode(code);
    if (!provider) {
      throw new NotFoundException({
        code: 'COURIER_PROVIDER_NOT_FOUND',
        message: `Courier provider ${code} not found.`,
      });
    }
    const adapter = this.registry.resolve(provider.adapterType);
    const correlationId = `hc-${crypto.randomUUID().slice(0, 12)}`;
    const start = Date.now();
    const now = new Date().toISOString();

    if (!adapter) {
      await this.repo.createIntegrationLog({
        providerCode: code,
        operation: 'HEALTH_CHECK',
        correlationId,
        carrierShipmentId: null,
        success: false,
        httpStatus: 503,
        latencyMs: Date.now() - start,
        errorCode: 'ADAPTER_NOT_REGISTERED',
        errorMessage: `Adapter ${provider.adapterType} unavailable`,
        isMock: true,
      });
      const updated = await this.repo.updateProvider(code, {
        lastHealthCheckAt: now,
        lastHealthStatus: 'UNHEALTHY',
        lastErrorMessage: `Adapter ${provider.adapterType} unavailable`,
        lastErrorAt: now,
        consecutiveFailures: provider.consecutiveFailures + 1,
        circuitState: provider.consecutiveFailures + 1 >= 3 ? 'OPEN' : 'CLOSED',
      });
      return { provider: serializeProvider(updated), healthy: false };
    }

    await adapter.checkServiceability({
      pickupPincode: '583101',
      dropPincode: '560001',
      weightGrams: 500,
      lengthCm: 10,
      widthCm: 10,
      heightCm: 10,
      declaredValueMinor: 50000n,
      isCod: false,
      codAmountMinor: 0n,
    });

    await this.repo.createIntegrationLog({
      providerCode: code,
      operation: 'HEALTH_CHECK',
      correlationId,
      carrierShipmentId: null,
      success: true,
      httpStatus: 200,
      latencyMs: Date.now() - start,
      errorCode: null,
      errorMessage: null,
      isMock: true,
    });

    const updated = await this.repo.updateProvider(code, {
      lastHealthCheckAt: now,
      lastHealthStatus: 'HEALTHY_MOCK',
      consecutiveFailures: 0,
      circuitState: 'CLOSED',
    });

    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles[0] ?? 'OPERATIONS_ADMIN',
      action: 'COURIER_PROVIDER_HEALTH_CHECK',
      resourceType: 'CourierProvider',
      resourceId: updated.id,
      afterJson: { code, status: updated.lastHealthStatus, correlationId },
    });

    return { provider: serializeProvider(updated), healthy: true, isMock: true };
  }

  /**
   * Computes serviceability and shipping rate quotes across active courier providers.
   * All local quotes are explicitly flagged isMockQuote: true and carry a 30-minute expiry.
   */
  async estimateServiceabilityAndRates(input: {
    sellerId?: string;
    branchId?: string;
    pickupPincode: string;
    dropPincode: string;
    weightGrams: number;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    declaredValueMinor: bigint;
    isCod: boolean;
    codAmountMinor: bigint;
    serviceType?: string;
    providerCode?: string;
    quoteTtlMs?: number;
  }) {
    const activeProviders = await this.repo.listProviders({ isActive: true });
    const candidates = input.providerCode
      ? activeProviders.filter((p) => p.code === input.providerCode)
      : activeProviders;

    if (candidates.length === 0) {
      throw new BadRequestException({
        code: 'NO_ACTIVE_COURIER_PROVIDERS',
        message: input.providerCode
          ? `Courier provider ${input.providerCode} is inactive or not found.`
          : 'No active courier providers configured.',
      });
    }

    const quotes: PersistedCourierRateQuote[] = [];
    const correlationId = `qt-${crypto.randomUUID().slice(0, 12)}`;
    const expiresAt = new Date(Date.now() + (input.quoteTtlMs ?? 30 * 60_000)).toISOString();

    for (const provider of candidates) {
      const adapter = this.registry.resolve(provider.adapterType);
      if (!adapter) continue;

      const exceedsConfigDims =
        input.weightGrams > provider.maxWeightGrams ||
        input.lengthCm > provider.maxLengthCm ||
        input.widthCm > provider.maxWidthCm ||
        input.heightCm > provider.maxHeightCm;

      const start = Date.now();
      let result = await adapter.calculateShippingRate({
        pickupPincode: input.pickupPincode,
        dropPincode: input.dropPincode,
        weightGrams: input.weightGrams,
        lengthCm: input.lengthCm,
        widthCm: input.widthCm,
        heightCm: input.heightCm,
        declaredValueMinor: input.declaredValueMinor,
        isCod: input.isCod,
        codAmountMinor: input.codAmountMinor,
        serviceCode: input.serviceType ?? provider.supportedServices[0] ?? 'STANDARD',
      });

      if (exceedsConfigDims) {
        result = {
          ...result,
          serviceable: false,
          codAvailable: false,
          estimatedChargeMinor: 0n,
          failureReason: `Parcel exceeds configured limits for ${provider.code} (max ${provider.maxWeightGrams}g, ${provider.maxLengthCm}x${provider.maxWidthCm}x${provider.maxHeightCm}cm).`,
        };
      } else if (input.isCod && !provider.supportsCod) {
        result = {
          ...result,
          serviceable: false,
          codAvailable: false,
          estimatedChargeMinor: 0n,
          failureReason: `Provider ${provider.code} does not support COD.`,
        };
      } else if (!input.isCod && !provider.supportsPrepaid) {
        result = {
          ...result,
          serviceable: false,
          estimatedChargeMinor: 0n,
          failureReason: `Provider ${provider.code} does not support prepaid shipments.`,
        };
      }

      await this.repo.createIntegrationLog({
        providerCode: provider.code,
        operation: 'CALCULATE_RATE',
        correlationId,
        carrierShipmentId: null,
        success: result.serviceable,
        httpStatus: result.serviceable ? 200 : 422,
        latencyMs: Date.now() - start,
        errorCode: result.serviceable ? null : 'NOT_SERVICEABLE',
        errorMessage: result.failureReason,
        isMock: true,
      });

      const saved = await this.repo.createRateQuote({
        quoteCode: `QT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        providerCode: provider.code,
        serviceCode: result.serviceCode,
        sellerId: input.sellerId ?? null,
        branchId: input.branchId ?? null,
        pickupPincode: input.pickupPincode,
        dropPincode: input.dropPincode,
        weightGrams: input.weightGrams,
        lengthCm: input.lengthCm,
        widthCm: input.widthCm,
        heightCm: input.heightCm,
        declaredValueMinor: input.declaredValueMinor,
        isCod: input.isCod,
        codAmountMinor: input.codAmountMinor,
        serviceable: result.serviceable,
        codAvailable: result.codAvailable,
        estimatedChargeMinor: result.estimatedChargeMinor,
        estimatedDaysMin: result.estimatedDaysMin,
        estimatedDaysMax: result.estimatedDaysMax,
        failureReason: result.failureReason,
        isMockQuote: true,
        providerQuoteRef: result.providerQuoteRef,
        expiresAt,
        consumedByShipmentId: null,
      });
      quotes.push(saved);
    }

    return {
      isMockQuotes: true,
      mockNotice: 'LOCAL_DEV_MOCK_ONLY — Quotes are generated by deterministic local mock adapters.',
      serviceableCount: quotes.filter((q) => q.serviceable).length,
      quotes: quotes.map(serializeRateQuote),
    };
  }

  async listRateQuotes(query: { sellerId?: string; providerCode?: string; page?: unknown; limit?: unknown }) {
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt', 'estimatedChargeMinor'],
      'createdAt',
    );
    const page = await this.repo.listRateQuotes(
      { sellerId: query.sellerId, providerCode: query.providerCode },
      pagination,
    );
    return { ...page, items: page.items.map(serializeRateQuote) };
  }

  async listIntegrationLogs(query: {
    providerCode?: string;
    failedOnly?: string;
    page?: unknown;
    limit?: unknown;
  }) {
    const pagination = parsePaginationQuery(
      { page: query.page, limit: query.limit },
      ['createdAt'],
      'createdAt',
    );
    return this.repo.listIntegrationLogs(
      { providerCode: query.providerCode, failedOnly: query.failedOnly === 'true' },
      pagination,
    );
  }
}
