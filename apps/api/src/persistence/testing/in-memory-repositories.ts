/**
 * CONTROLLED TEST-ONLY IN-MEMORY REPOSITORY ADAPTERS
 *
 * STRICT SEPARATION RULE:
 * - This module is NEVER imported by production AppModule or PrismaModule.
 * - Production runtime ALWAYS uses Prisma*Repository implementations and honestly
 *   reports HTTP 503 DATABASE_UNAVAILABLE when PostgreSQL is unreachable.
 * - These adapters exist strictly for isolated unit tests and hermetic Fastify HTTP tests.
 */
import crypto from 'crypto';
import {
  AccountStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  RiskLimitEnvironment,
  RoleCode,
} from '@dc/shared-types';
import { hashPassword } from '../../common/password';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../common/pagination';
import { TransactionManager } from '../prisma/prisma.service';
import {
  CreateOrderGroupPersistenceInput,
  IAdminMfaRepository,
  IAuditRepository,
  IAuthSessionRepository,
  ICodAndSettlementRepository,
  IIdempotencyRepository,
  ILedgerRepository,
  IOrderPersistenceRepository,
  IOutboxRepository,
  IRiskLimitRepository,
  IUserRepository,
  PersistedAdminMfa,
  PersistedAuditEvent,
  PersistedAuthSession,
  PersistedCashHandoverBatch,
  PersistedCourierCodAccount,
  PersistedCourierRemittanceTx,
  PersistedIdempotencyRecord,
  PersistedLedgerAccount,
  PersistedLedgerEntry,
  PersistedLedgerTransaction,
  PersistedLocalCodCollection,
  PersistedOrderGroupAggregate,
  PersistedOutboxEvent,
  PersistedRiskLimit,
  PersistedSellerOrderSummary,
  PersistedSellerPayable,
  PersistedSellerSettlement,
  PersistedUser,
} from '../repositories/interfaces';

export class InMemoryTransactionManager implements TransactionManager {
  public transactionCount = 0;

  async runInTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    this.transactionCount += 1;
    return fn({ __inMemoryTxId: this.transactionCount });
  }
}

export class InMemoryUserRepository implements IUserRepository {
  private readonly users = new Map<string, PersistedUser>();
  private seeded = false;

  async seedSyntheticTestUsers(): Promise<void> {
    if (this.seeded) return;
    this.seeded = true;
    const syntheticPass = await hashPassword('DevOnly!Pass2026');
    const now = new Date().toISOString();
    const seeds: Array<Omit<PersistedUser, 'passwordHash' | 'createdAt'>> = [
      {
        id: 'usr-super-admin-1',
        email: 'superadmin.dev@deliverycaptain.local',
        phoneE164: '+919000000001',
        fullName: 'Synthetic Super Admin',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.SUPER_ADMIN],
      },
      {
        id: 'usr-ops-admin-1',
        email: 'ops.dev@deliverycaptain.local',
        phoneE164: '+919000000002',
        fullName: 'Synthetic Ops Admin',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.OPERATIONS_ADMIN],
      },
      {
        id: 'usr-finance-maker-1',
        email: 'finance.maker@deliverycaptain.local',
        phoneE164: '+919000000003',
        fullName: 'Synthetic Finance Maker',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.FINANCE_ADMIN],
      },
      {
        id: 'usr-finance-checker-2',
        email: 'finance.checker@deliverycaptain.local',
        phoneE164: '+919000000004',
        fullName: 'Synthetic Finance Checker',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.FINANCE_ADMIN],
      },
      {
        id: 'usr-seller-a',
        email: 'seller.a@deliverycaptain.local',
        phoneE164: '+919000000010',
        fullName: 'Synthetic Restaurant A Owner',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.SELLER_OWNER],
        sellerId: 'seller-a',
      },
      {
        id: 'usr-seller-b',
        email: 'seller.b@deliverycaptain.local',
        phoneE164: '+919000000011',
        fullName: 'Synthetic Grocery B Owner',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.SELLER_OWNER],
        sellerId: 'seller-b',
      },
      {
        id: 'usr-rider-1',
        email: null,
        phoneE164: '+919000000020',
        fullName: 'Synthetic Rider One',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.RIDER],
      },
      {
        id: 'usr-rider-2',
        email: null,
        phoneE164: '+919000000021',
        fullName: 'Synthetic Rider Two',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.RIDER],
      },
      {
        id: 'usr-customer-1',
        email: 'customer.1@deliverycaptain.local',
        phoneE164: '+919000000030',
        fullName: 'Synthetic Customer One',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.CUSTOMER],
      },
      {
        id: 'usr-customer-2',
        email: 'customer.2@deliverycaptain.local',
        phoneE164: '+919000000031',
        fullName: 'Synthetic Customer Two',
        status: AccountStatus.ACTIVE,
        roles: [RoleCode.CUSTOMER],
      },
      {
        id: 'usr-suspended-1',
        email: 'suspended@deliverycaptain.local',
        phoneE164: '+919000000099',
        fullName: 'Synthetic Suspended User',
        status: AccountStatus.SUSPENDED,
        roles: [RoleCode.RIDER],
      },
    ];
    for (const s of seeds) {
      this.users.set(s.id, { ...s, passwordHash: syntheticPass, createdAt: now });
    }
  }

  async findById(id: string): Promise<PersistedUser | null> {
    await this.seedSyntheticTestUsers();
    return this.users.get(id) ?? null;
  }

  async findByIdentifier(identifier: string): Promise<PersistedUser | null> {
    await this.seedSyntheticTestUsers();
    const cleaned = identifier.trim().toLowerCase();
    for (const u of this.users.values()) {
      if (u.email && u.email.toLowerCase() === cleaned) return u;
      if (u.phoneE164 && u.phoneE164 === identifier.trim()) return u;
    }
    return null;
  }

  async create(input: {
    email: string | null;
    phoneE164: string | null;
    fullName: string;
    passwordHash: string;
    status: AccountStatus;
    roleCode: RoleCode;
    sellerId?: string;
  }): Promise<PersistedUser> {
    await this.seedSyntheticTestUsers();
    const user: PersistedUser = {
      id: crypto.randomUUID(),
      email: input.email,
      phoneE164: input.phoneE164,
      fullName: input.fullName,
      passwordHash: input.passwordHash,
      status: input.status,
      roles: [input.roleCode],
      sellerId: input.sellerId,
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    return user;
  }

  async listPaginated(
    filter: { status?: AccountStatus; sellerId?: string; search?: string; roleCodes?: RoleCode[] },
    pagination: PaginationParams<'createdAt' | 'fullName' | 'status'>,
  ): Promise<PaginatedResult<PersistedUser>> {
    await this.seedSyntheticTestUsers();
    const filtered = Array.from(this.users.values()).filter((u) => {
      if (filter.status && u.status !== filter.status) return false;
      if (filter.sellerId && u.sellerId !== filter.sellerId) return false;
      if (
        filter.roleCodes &&
        filter.roleCodes.length > 0 &&
        !u.roles.some((r) => filter.roleCodes!.includes(r))
      ) {
        return false;
      }
      if (filter.search) {
        const q = filter.search.toLowerCase();
        if (!u.fullName.toLowerCase().includes(q) && !(u.email?.toLowerCase().includes(q) ?? false)) {
          return false;
        }
      }
      return true;
    });

    filtered.sort((a, b) => {
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });

    const pageItems = filtered.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, filtered.length, pagination);
  }
}

export class InMemoryAuthSessionRepository implements IAuthSessionRepository {
  private readonly sessions = new Map<string, PersistedAuthSession>();

  async create(
    input: Omit<PersistedAuthSession, 'rotatedToId' | 'revokedAt' | 'revokedReason'>,
  ): Promise<PersistedAuthSession> {
    const rec: PersistedAuthSession = {
      ...input,
      rotatedToId: null,
      revokedAt: null,
      revokedReason: null,
    };
    this.sessions.set(rec.id, rec);
    return rec;
  }

  async findById(id: string): Promise<PersistedAuthSession | null> {
    return this.sessions.get(id) ?? null;
  }

  async findByRefreshTokenHash(hash: string): Promise<PersistedAuthSession | null> {
    for (const s of this.sessions.values()) {
      if (s.refreshTokenHash === hash) return s;
    }
    return null;
  }

  async rotateSession(params: {
    oldSessionId: string;
    nextSession: Omit<PersistedAuthSession, 'rotatedToId' | 'revokedAt' | 'revokedReason'>;
    revokedAt: Date;
  }): Promise<PersistedAuthSession> {
    const old = this.sessions.get(params.oldSessionId);
    if (old) {
      old.rotatedToId = params.nextSession.id;
      old.revokedAt = params.revokedAt;
      old.revokedReason = 'ROTATED';
    }
    return this.create(params.nextSession);
  }

  async revokeTokenFamily(tokenFamilyId: string, reason: string, revokedAt: Date): Promise<number> {
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.tokenFamilyId === tokenFamilyId && s.revokedAt === null) {
        s.revokedAt = revokedAt;
        s.revokedReason = reason;
        count += 1;
      }
    }
    return count;
  }

  async markSessionExpired(sessionId: string, revokedAt: Date): Promise<void> {
    const s = this.sessions.get(sessionId);
    if (s) {
      s.revokedAt = revokedAt;
      s.revokedReason = 'EXPIRED';
    }
  }

  inspectHashes(): string[] {
    return Array.from(this.sessions.values()).map((s) => s.refreshTokenHash);
  }
}

export class InMemoryAdminMfaRepository implements IAdminMfaRepository {
  private readonly records = new Map<string, PersistedAdminMfa>();

  async findByUserId(userId: string): Promise<PersistedAdminMfa | null> {
    return this.records.get(userId) ?? null;
  }

  async upsertSetup(input: {
    userId: string;
    totpSecretEnc: string;
    recoveryCodeHashes: string[];
  }): Promise<PersistedAdminMfa> {
    const existing = this.records.get(input.userId);
    const rec: PersistedAdminMfa = {
      id: existing?.id ?? crypto.randomUUID(),
      userId: input.userId,
      totpSecretEnc: input.totpSecretEnc,
      isEnabled: false,
      recoveryCodeHashes: [...input.recoveryCodeHashes],
      lastVerifiedAt: null,
    };
    this.records.set(input.userId, rec);
    return rec;
  }

  async markEnabled(userId: string, verifiedAt: Date): Promise<PersistedAdminMfa> {
    const rec = this.records.get(userId);
    if (!rec) throw new Error('AdminMfa not initialized');
    rec.isEnabled = true;
    rec.lastVerifiedAt = verifiedAt;
    return rec;
  }

  async updateRecoveryCodeHashes(
    userId: string,
    recoveryCodeHashes: string[],
  ): Promise<PersistedAdminMfa> {
    const rec = this.records.get(userId);
    if (!rec) throw new Error('AdminMfa not initialized');
    rec.recoveryCodeHashes = [...recoveryCodeHashes];
    return rec;
  }
}

export class InMemoryAuditRepository implements IAuditRepository {
  private readonly records: PersistedAuditEvent[] = [];

  async create(input: Omit<PersistedAuditEvent, 'id' | 'createdAt'>): Promise<PersistedAuditEvent> {
    const entry: PersistedAuditEvent = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.records.push(entry);
    return entry;
  }

  async list(filter?: {
    action?: string;
    resourceType?: string;
    actorId?: string;
  }): Promise<PersistedAuditEvent[]> {
    return this.records.filter((r) => {
      if (filter?.action && r.action !== filter.action) return false;
      if (filter?.resourceType && r.resourceType !== filter.resourceType) return false;
      if (filter?.actorId && r.actorId !== filter.actorId) return false;
      return true;
    });
  }

  async listPaginated(
    filter: { action?: string; resourceType?: string; actorId?: string },
    pagination: PaginationParams<'createdAt' | 'action' | 'resourceType'>,
  ): Promise<PaginatedResult<PersistedAuditEvent>> {
    const filtered = await this.list(filter);
    filtered.sort((a, b) => {
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const pageItems = filtered.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, filtered.length, pagination);
  }

  clear(): void {
    this.records.length = 0;
  }
}

export class InMemoryIdempotencyRepository implements IIdempotencyRepository {
  private readonly store = new Map<string, PersistedIdempotencyRecord>();

  async findByKey(key: string): Promise<PersistedIdempotencyRecord | null> {
    return this.store.get(key) ?? null;
  }

  async upsert(record: PersistedIdempotencyRecord): Promise<PersistedIdempotencyRecord> {
    this.store.set(record.key, record);
    return record;
  }

  clear(): void {
    this.store.clear();
  }
}

export class InMemoryOutboxRepository implements IOutboxRepository {
  private readonly events: PersistedOutboxEvent[] = [];

  async enqueue(input: {
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    payloadJson: Record<string, unknown>;
  }): Promise<PersistedOutboxEvent> {
    const rec: PersistedOutboxEvent = {
      id: crypto.randomUUID(),
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      payloadJson: input.payloadJson,
      status: 'PENDING',
      attempts: 0,
      createdAt: new Date().toISOString(),
    };
    this.events.push(rec);
    return rec;
  }

  async listPending(limit = 100): Promise<PersistedOutboxEvent[]> {
    return this.events.filter((e) => e.status === 'PENDING').slice(0, limit);
  }

  async markPublished(id: string, publishedAt: Date): Promise<void> {
    const ev = this.events.find((e) => e.id === id);
    if (ev) {
      ev.status = 'PUBLISHED';
      ev.attempts += 1;
      ev.publishedAt = publishedAt.toISOString();
    }
  }

  async markFailed(id: string, errorMessage: string): Promise<void> {
    const ev = this.events.find((e) => e.id === id);
    if (ev) {
      ev.status = 'FAILED';
      ev.attempts += 1;
      ev.lastError = errorMessage;
    }
  }

  async listAll(): Promise<PersistedOutboxEvent[]> {
    return [...this.events];
  }

  clear(): void {
    this.events.length = 0;
  }
}

export class InMemoryRiskLimitRepository implements IRiskLimitRepository {
  private readonly limits = new Map<string, PersistedRiskLimit>();

  constructor() {
    const now = new Date().toISOString();
    const defaults: Array<
      Omit<
        PersistedRiskLimit,
        'environment' | 'approvedForProduction' | 'updatedByAdminId' | 'updatedAt'
      >
    > = [
      {
        key: 'max_cod_per_delivery_minor',
        valueMinorOrInt: 500000n,
        unit: 'PAISE',
        description: 'LOCAL_DEV_TEST_ONLY max COD per delivery (owner approval required for prod)',
      },
      {
        key: 'max_outstanding_cod_per_rider_minor',
        valueMinorOrInt: 300000n,
        unit: 'PAISE',
        description: 'LOCAL_DEV_TEST_ONLY max unverified COD per rider',
      },
      {
        key: 'max_cod_handover_delay_hours',
        valueMinorOrInt: 24n,
        unit: 'HOURS',
        description: 'LOCAL_DEV_TEST_ONLY max handover delay before escalation',
      },
      {
        key: 'max_courier_cod_outstanding_minor',
        valueMinorOrInt: 5000000n,
        unit: 'PAISE',
        description: 'LOCAL_DEV_TEST_ONLY max outstanding courier COD',
      },
      {
        key: 'seller_payout_hold_days_default',
        valueMinorOrInt: 2n,
        unit: 'DAYS',
        description: 'LOCAL_DEV_TEST_ONLY seller payout return/dispute hold window',
      },
      {
        key: 'max_unfunded_refund_exposure_minor',
        valueMinorOrInt: 200000n,
        unit: 'PAISE',
        description: 'LOCAL_DEV_TEST_ONLY max unfunded refund exposure per seller',
      },
    ];

    for (const item of defaults) {
      this.limits.set(item.key, {
        ...item,
        environment: RiskLimitEnvironment.LOCAL_DEV_TEST_ONLY,
        approvedForProduction: false,
        updatedByAdminId: null,
        updatedAt: now,
      });
    }
  }

  async findAll(): Promise<PersistedRiskLimit[]> {
    return Array.from(this.limits.values());
  }

  async findByKey(key: string): Promise<PersistedRiskLimit | null> {
    return this.limits.get(key) ?? null;
  }

  async updateValue(
    key: string,
    nextValue: bigint,
    updatedByAdminId: string,
  ): Promise<PersistedRiskLimit> {
    const existing = this.limits.get(key);
    if (!existing) throw new Error(`Unknown limit: ${key}`);
    const updated: PersistedRiskLimit = {
      ...existing,
      valueMinorOrInt: nextValue,
      updatedByAdminId,
      updatedAt: new Date().toISOString(),
    };
    this.limits.set(key, updated);
    return updated;
  }
}

export class InMemoryLedgerRepository implements ILedgerRepository {
  private readonly accountsByCode = new Map<string, PersistedLedgerAccount>();
  private readonly accountsById = new Map<string, PersistedLedgerAccount>();
  private readonly transactionsById = new Map<string, PersistedLedgerTransaction>();
  private readonly txByIdempotencyKey = new Map<string, PersistedLedgerTransaction>();
  private readonly reversedTxIds = new Set<string>();

  async getOrCreateAccount(
    accountType: LedgerAccountType,
    ownerId: string | null,
  ): Promise<PersistedLedgerAccount> {
    const code = ownerId ? `${accountType}:${ownerId}` : `${accountType}:PLATFORM`;
    const existing = this.accountsByCode.get(code);
    if (existing) return existing;

    const created: PersistedLedgerAccount = {
      id: crypto.randomUUID(),
      code,
      accountType,
      ownerId,
      currencyCode: 'INR',
      balanceMinor: 0n,
      version: 1,
    };
    this.accountsByCode.set(code, created);
    this.accountsById.set(created.id, created);
    return created;
  }

  async findAccountByCode(code: string): Promise<PersistedLedgerAccount | null> {
    return this.accountsByCode.get(code) ?? null;
  }

  async findAccountById(id: string): Promise<PersistedLedgerAccount | null> {
    return this.accountsById.get(id) ?? null;
  }

  async findTransactionByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<PersistedLedgerTransaction | null> {
    return this.txByIdempotencyKey.get(idempotencyKey) ?? null;
  }

  async findTransactionById(id: string): Promise<PersistedLedgerTransaction | null> {
    return this.transactionsById.get(id) ?? null;
  }

  async hasReversalForTransaction(originalTxId: string): Promise<boolean> {
    return this.reversedTxIds.has(originalTxId);
  }

  async createTransactionWithEntries(input: {
    idempotencyKey: string;
    txType: string;
    referenceType: string;
    referenceId: string;
    description: string;
    reversesTransactionId: string | null;
    createdByActorId: string | null;
    entries: Array<{
      accountId: string;
      direction: LedgerEntryDirection;
      amountMinor: bigint;
    }>;
  }): Promise<PersistedLedgerTransaction> {
    const txId = crypto.randomUUID();
    const frozenEntries: PersistedLedgerEntry[] = input.entries.map((e) =>
      Object.freeze({
        id: crypto.randomUUID(),
        transactionId: txId,
        accountId: e.accountId,
        direction: e.direction,
        amountMinor: e.amountMinor,
      }),
    );

    for (const e of frozenEntries) {
      const acc = this.accountsById.get(e.accountId)!;
      acc.balanceMinor += e.direction === LedgerEntryDirection.DEBIT ? e.amountMinor : -e.amountMinor;
      acc.version += 1;
    }

    const tx: PersistedLedgerTransaction = Object.freeze({
      id: txId,
      idempotencyKey: input.idempotencyKey,
      txType: input.txType,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      description: input.description,
      reversesTransactionId: input.reversesTransactionId,
      createdByActorId: input.createdByActorId,
      createdAt: new Date().toISOString(),
      entries: Object.freeze(frozenEntries),
    });

    this.transactionsById.set(tx.id, tx);
    this.txByIdempotencyKey.set(tx.idempotencyKey, tx);
    if (input.reversesTransactionId) {
      this.reversedTxIds.add(input.reversesTransactionId);
    }
    return tx;
  }

  async getGlobalBalanceSummary(): Promise<{ netDriftMinor: bigint; transactionCount: number }> {
    let sum = 0n;
    for (const acc of this.accountsById.values()) {
      sum += acc.balanceMinor;
    }
    return { netDriftMinor: sum, transactionCount: this.transactionsById.size };
  }

  inspectAccounts(): PersistedLedgerAccount[] {
    return Array.from(this.accountsById.values());
  }

  inspectTransactions(): PersistedLedgerTransaction[] {
    return Array.from(this.transactionsById.values());
  }

  clear(): void {
    this.accountsByCode.clear();
    this.accountsById.clear();
    this.transactionsById.clear();
    this.txByIdempotencyKey.clear();
    this.reversedTxIds.clear();
  }
}

export class InMemoryCodAndSettlementRepository implements ICodAndSettlementRepository {
  private readonly localCodByJobId = new Map<string, PersistedLocalCodCollection>();
  private readonly localCodById = new Map<string, PersistedLocalCodCollection>();
  private readonly localCollectKeys = new Map<string, PersistedLocalCodCollection>();
  private readonly handoverBatches = new Map<string, PersistedCashHandoverBatch>();

  private readonly courierCodByShipmentId = new Map<string, PersistedCourierCodAccount>();
  private readonly courierCodById = new Map<string, PersistedCourierCodAccount>();
  private readonly courierRemitRefSeen = new Set<string>();
  private readonly courierRemitIdemSeen = new Map<string, PersistedCourierRemittanceTx>();

  private readonly payablesBySellerOrderId = new Map<string, PersistedSellerPayable>();
  private readonly payablesById = new Map<string, PersistedSellerPayable>();
  private readonly settlementsById = new Map<string, PersistedSellerSettlement>();
  private readonly settlementsByIdemKey = new Map<string, PersistedSellerSettlement>();

  async findLocalCodByJobId(deliveryJobId: string): Promise<PersistedLocalCodCollection | null> {
    return this.localCodByJobId.get(deliveryJobId) ?? null;
  }

  async findLocalCodById(id: string): Promise<PersistedLocalCodCollection | null> {
    return this.localCodById.get(id) ?? null;
  }

  async findLocalCodByCollectKey(key: string): Promise<PersistedLocalCodCollection | null> {
    return this.localCollectKeys.get(key) ?? null;
  }

  async createLocalCod(
    record: Omit<PersistedLocalCodCollection, 'id'> & { id?: string },
  ): Promise<PersistedLocalCodCollection> {
    const created: PersistedLocalCodCollection = {
      ...record,
      id: record.id ?? crypto.randomUUID(),
      allocations: [...record.allocations],
    };
    this.localCodById.set(created.id, created);
    this.localCodByJobId.set(created.deliveryJobId, created);
    if (created.collectIdempotencyKey) {
      this.localCollectKeys.set(created.collectIdempotencyKey, created);
    }
    return created;
  }

  async updateLocalCod(
    id: string,
    patch: Partial<Omit<PersistedLocalCodCollection, 'id'>>,
  ): Promise<PersistedLocalCodCollection> {
    const existing = this.localCodById.get(id)!;
    const updated: PersistedLocalCodCollection = { ...existing, ...patch };
    this.localCodById.set(id, updated);
    this.localCodByJobId.set(updated.deliveryJobId, updated);
    if (updated.collectIdempotencyKey) {
      this.localCollectKeys.set(updated.collectIdempotencyKey, updated);
    }
    return updated;
  }

  async createHandoverBatch(
    batch: Omit<PersistedCashHandoverBatch, 'id'> & { id?: string },
  ): Promise<PersistedCashHandoverBatch> {
    const created: PersistedCashHandoverBatch = {
      ...batch,
      id: batch.id ?? crypto.randomUUID(),
      collectionIds: [...batch.collectionIds],
    };
    this.handoverBatches.set(created.id, created);
    return created;
  }

  async findHandoverBatchById(id: string): Promise<PersistedCashHandoverBatch | null> {
    return this.handoverBatches.get(id) ?? null;
  }

  async updateHandoverBatch(
    id: string,
    patch: Partial<Omit<PersistedCashHandoverBatch, 'id'>>,
  ): Promise<PersistedCashHandoverBatch> {
    const existing = this.handoverBatches.get(id)!;
    const updated = { ...existing, ...patch };
    this.handoverBatches.set(id, updated);
    return updated;
  }

  async findCourierCodByShipmentId(
    carrierShipmentId: string,
  ): Promise<PersistedCourierCodAccount | null> {
    return this.courierCodByShipmentId.get(carrierShipmentId) ?? null;
  }

  async createCourierCod(
    account: Omit<PersistedCourierCodAccount, 'id' | 'remittances'> & { id?: string },
  ): Promise<PersistedCourierCodAccount> {
    const created: PersistedCourierCodAccount = {
      ...account,
      id: account.id ?? crypto.randomUUID(),
      processedWebhookEventIds: [...account.processedWebhookEventIds],
      remittances: [],
    };
    this.courierCodById.set(created.id, created);
    this.courierCodByShipmentId.set(created.carrierShipmentId, created);
    return created;
  }

  async updateCourierCod(
    id: string,
    patch: Partial<Omit<PersistedCourierCodAccount, 'id' | 'remittances'>>,
  ): Promise<PersistedCourierCodAccount> {
    const existing = this.courierCodById.get(id)!;
    const updated: PersistedCourierCodAccount = { ...existing, ...patch };
    this.courierCodById.set(id, updated);
    this.courierCodByShipmentId.set(updated.carrierShipmentId, updated);
    return updated;
  }

  async findCourierRemittanceByIdempotencyKey(
    key: string,
  ): Promise<PersistedCourierRemittanceTx | null> {
    return this.courierRemitIdemSeen.get(key) ?? null;
  }

  async existsCourierRemittanceByProviderRef(providerRemittanceRef: string): Promise<boolean> {
    return this.courierRemitRefSeen.has(providerRemittanceRef);
  }

  async createCourierRemittance(
    txRecord: Omit<PersistedCourierRemittanceTx, 'id' | 'createdAt'> & { id?: string },
  ): Promise<PersistedCourierRemittanceTx> {
    const created: PersistedCourierRemittanceTx = {
      ...txRecord,
      id: txRecord.id ?? crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.courierRemitRefSeen.add(created.providerRemittanceRef);
    this.courierRemitIdemSeen.set(created.idempotencyKey, created);
    const acc = this.courierCodById.get(created.courierCodAccountId);
    if (acc) acc.remittances.push(created);
    return created;
  }

  async findPayableBySellerOrderId(sellerOrderId: string): Promise<PersistedSellerPayable | null> {
    return this.payablesBySellerOrderId.get(sellerOrderId) ?? null;
  }

  async findPayablesBySettlementId(settlementId: string): Promise<PersistedSellerPayable[]> {
    return Array.from(this.payablesById.values()).filter((p) => p.settlementId === settlementId);
  }

  async createPayable(
    payable: Omit<PersistedSellerPayable, 'id'> & { id?: string },
  ): Promise<PersistedSellerPayable> {
    const created: PersistedSellerPayable = { ...payable, id: payable.id ?? crypto.randomUUID() };
    this.payablesById.set(created.id, created);
    this.payablesBySellerOrderId.set(created.sellerOrderId, created);
    return created;
  }

  async updatePayable(
    id: string,
    patch: Partial<Omit<PersistedSellerPayable, 'id'>>,
  ): Promise<PersistedSellerPayable> {
    const existing = this.payablesById.get(id)!;
    const updated = { ...existing, ...patch };
    this.payablesById.set(id, updated);
    this.payablesBySellerOrderId.set(updated.sellerOrderId, updated);
    return updated;
  }

  async findSettlementById(id: string): Promise<PersistedSellerSettlement | null> {
    return this.settlementsById.get(id) ?? null;
  }

  async findSettlementByIdempotencyKey(key: string): Promise<PersistedSellerSettlement | null> {
    return this.settlementsByIdemKey.get(key) ?? null;
  }

  async createSettlement(
    settlement: Omit<PersistedSellerSettlement, 'id'> & { id?: string },
  ): Promise<PersistedSellerSettlement> {
    const created: PersistedSellerSettlement = {
      ...settlement,
      id: settlement.id ?? crypto.randomUUID(),
      payableIds: [...settlement.payableIds],
    };
    this.settlementsById.set(created.id, created);
    this.settlementsByIdemKey.set(created.idempotencyKey, created);
    return created;
  }

  async updateSettlement(
    id: string,
    patch: Partial<Omit<PersistedSellerSettlement, 'id'>>,
  ): Promise<PersistedSellerSettlement> {
    const existing = this.settlementsById.get(id)!;
    const updated = { ...existing, ...patch };
    this.settlementsById.set(id, updated);
    this.settlementsByIdemKey.set(updated.idempotencyKey, updated);
    return updated;
  }

  inspectLocalCods(): PersistedLocalCodCollection[] {
    return Array.from(this.localCodById.values());
  }

  inspectHandoverBatches(): PersistedCashHandoverBatch[] {
    return Array.from(this.handoverBatches.values());
  }

  inspectPayables(): PersistedSellerPayable[] {
    return Array.from(this.payablesById.values());
  }

  inspectSettlements(): PersistedSellerSettlement[] {
    return Array.from(this.settlementsById.values());
  }

  inspectCourierCodAccounts(): PersistedCourierCodAccount[] {
    return Array.from(this.courierCodById.values());
  }
}

export class InMemoryOrderPersistenceRepository implements IOrderPersistenceRepository {
  private readonly orderGroupsById = new Map<string, PersistedOrderGroupAggregate>();
  private readonly orderGroupsByIdem = new Map<string, PersistedOrderGroupAggregate>();
  private readonly sellerOrders: PersistedSellerOrderSummary[] = [];

  async findOrderGroupByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<PersistedOrderGroupAggregate | null> {
    return this.orderGroupsByIdem.get(idempotencyKey) ?? null;
  }

  async findOrderGroupById(id: string): Promise<PersistedOrderGroupAggregate | null> {
    return this.orderGroupsById.get(id) ?? null;
  }

  async createOrderGroupWithSellerOrders(
    input: CreateOrderGroupPersistenceInput,
  ): Promise<PersistedOrderGroupAggregate> {
    const now = new Date().toISOString();
    const orderGroupId = crypto.randomUUID();
    const sellerOrders: PersistedSellerOrderSummary[] = [];
    const fulfilmentGroups: PersistedOrderGroupAggregate['fulfilmentGroups'] = [];

    for (const so of input.sellerOrders) {
      const soId = crypto.randomUUID();
      const summary: PersistedSellerOrderSummary = {
        id: soId,
        orderGroupId,
        sellerId: so.sellerId,
        sellerBranchId: so.sellerBranchId ?? null,
        sellerOrderCode: so.sellerOrderCode,
        businessCategory: so.businessCategory,
        itemSubtotalMinor: so.itemSubtotalMinor,
        commissionMinor: so.commissionMinor,
        taxMinor: so.taxMinor,
        sellerNetExpectedMinor: so.sellerNetExpectedMinor,
        status: 'PENDING_ACCEPTANCE',
        createdAt: now,
      };
      sellerOrders.push(summary);
      this.sellerOrders.push(summary);

      fulfilmentGroups.push({
        id: crypto.randomUUID(),
        sellerOrderId: soId,
        sellerId: so.sellerId,
        fulfilmentMode: so.fulfilmentMode,
        deliveryFeeMinor: so.deliveryFeeMinor,
        codExpectedMinor: so.codExpectedMinor,
        status: 'PLANNED',
      });
    }

    const aggregate: PersistedOrderGroupAggregate = {
      id: orderGroupId,
      orderGroupCode: input.orderGroupCode,
      externalSource: input.externalSource,
      externalOrderRef: input.externalOrderRef ?? null,
      customerRefId: input.customerRefId,
      idempotencyKey: input.idempotencyKey,
      itemsSubtotalMinor: input.itemsSubtotalMinor,
      deliveryFeeTotalMinor: input.deliveryFeeTotalMinor,
      taxTotalMinor: input.taxTotalMinor,
      grandTotalMinor: input.grandTotalMinor,
      paymentMethod: input.paymentMethod,
      status: 'CREATED',
      deliveryCity: input.deliveryCity,
      deliveryPincode: input.deliveryPincode,
      createdAt: now,
      sellerOrders,
      fulfilmentGroups,
    };

    this.orderGroupsById.set(aggregate.id, aggregate);
    this.orderGroupsByIdem.set(aggregate.idempotencyKey, aggregate);
    return aggregate;
  }

  async listSellerOrdersPaginated(
    sellerId: string,
    filter: { status?: string },
    pagination: PaginationParams<'createdAt' | 'itemSubtotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedSellerOrderSummary>> {
    const filtered = this.sellerOrders.filter((so) => {
      if (so.sellerId !== sellerId) return false;
      if (filter.status && so.status !== filter.status) return false;
      return true;
    });
    filtered.sort((a, b) => {
      if (pagination.sortBy === 'itemSubtotalMinor') {
        const diff = a.itemSubtotalMinor - b.itemSubtotalMinor;
        return pagination.sortOrder === 'asc' ? Number(diff) : Number(-diff);
      }
      const av = String(a[pagination.sortBy]);
      const bv = String(b[pagination.sortBy]);
      return pagination.sortOrder === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const pageItems = filtered.slice(pagination.skip, pagination.skip + pagination.limit);
    return buildPaginatedResult(pageItems, filtered.length, pagination);
  }
}
