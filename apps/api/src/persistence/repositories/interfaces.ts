import {
  AccountStatus,
  BusinessCategory,
  CourierCodStatus,
  FulfilmentMode,
  LedgerAccountType,
  LedgerEntryDirection,
  LocalCodStatus,
  RiskLimitEnvironment,
  RoleCode,
  SellerSettlementStatus,
} from '@dc/shared-types';
import { PaginatedResult, PaginationParams } from '../../common/pagination';

export type PersistenceTx = unknown;

/* ============================================================================
 * 1. User, Auth Session & Admin MFA Repositories
 * ============================================================================ */

export interface PersistedUser {
  id: string;
  email: string | null;
  phoneE164: string | null;
  fullName: string;
  passwordHash: string;
  status: AccountStatus;
  roles: RoleCode[];
  sellerId?: string;
  createdAt: string;
}

export interface IUserRepository {
  findById(id: string, tx?: PersistenceTx): Promise<PersistedUser | null>;
  findByIdentifier(identifier: string, tx?: PersistenceTx): Promise<PersistedUser | null>;
  create(
    input: {
      email: string | null;
      phoneE164: string | null;
      fullName: string;
      passwordHash: string;
      status: AccountStatus;
      roleCode: RoleCode;
      sellerId?: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedUser>;
  listPaginated(
    filter: { status?: AccountStatus; sellerId?: string; search?: string; roleCodes?: RoleCode[] },
    pagination: PaginationParams<'createdAt' | 'fullName' | 'status'>,
  ): Promise<PaginatedResult<PersistedUser>>;
}

export const USER_REPOSITORY = Symbol('DC_USER_REPOSITORY');

export interface PersistedAuthSession {
  id: string;
  userId: string;
  deviceId: string | null;
  tokenFamilyId: string;
  refreshTokenHash: string;
  rotatedToId: string | null;
  revokedAt: Date | null;
  revokedReason: string | null;
  mfaVerified: boolean;
  expiresAt: Date;
  createdIp: string | null;
}

export interface IAuthSessionRepository {
  create(
    input: Omit<PersistedAuthSession, 'rotatedToId' | 'revokedAt' | 'revokedReason'>,
    tx?: PersistenceTx,
  ): Promise<PersistedAuthSession>;
  findById(id: string, tx?: PersistenceTx): Promise<PersistedAuthSession | null>;
  findByRefreshTokenHash(hash: string, tx?: PersistenceTx): Promise<PersistedAuthSession | null>;
  rotateSession(
    params: {
      oldSessionId: string;
      nextSession: Omit<PersistedAuthSession, 'rotatedToId' | 'revokedAt' | 'revokedReason'>;
      revokedAt: Date;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedAuthSession>;
  revokeTokenFamily(
    tokenFamilyId: string,
    reason: string,
    revokedAt: Date,
    tx?: PersistenceTx,
  ): Promise<number>;
  markSessionExpired(sessionId: string, revokedAt: Date, tx?: PersistenceTx): Promise<void>;
}

export const AUTH_SESSION_REPOSITORY = Symbol('DC_AUTH_SESSION_REPOSITORY');

export interface PersistedAdminMfa {
  id: string;
  userId: string;
  totpSecretEnc: string;
  isEnabled: boolean;
  recoveryCodeHashes: string[];
  lastVerifiedAt: Date | null;
}

export interface IAdminMfaRepository {
  findByUserId(userId: string, tx?: PersistenceTx): Promise<PersistedAdminMfa | null>;
  upsertSetup(
    input: { userId: string; totpSecretEnc: string; recoveryCodeHashes: string[] },
    tx?: PersistenceTx,
  ): Promise<PersistedAdminMfa>;
  markEnabled(userId: string, verifiedAt: Date, tx?: PersistenceTx): Promise<PersistedAdminMfa>;
  updateRecoveryCodeHashes(
    userId: string,
    recoveryCodeHashes: string[],
    tx?: PersistenceTx,
  ): Promise<PersistedAdminMfa>;
}

export const ADMIN_MFA_REPOSITORY = Symbol('DC_ADMIN_MFA_REPOSITORY');

/* ============================================================================
 * 2. Audit, Idempotency, Outbox & Risk Limits Repositories
 * ============================================================================ */

export interface PersistedAuditEvent {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId?: string;
  ipAddress?: string;
  beforeJson?: Record<string, unknown>;
  afterJson?: Record<string, unknown>;
  createdAt: string;
}

export interface IAuditRepository {
  create(
    input: Omit<PersistedAuditEvent, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedAuditEvent>;
  list(filter?: {
    action?: string;
    resourceType?: string;
    actorId?: string;
  }): Promise<PersistedAuditEvent[]>;
  listPaginated(
    filter: { action?: string; resourceType?: string; actorId?: string },
    pagination: PaginationParams<'createdAt' | 'action' | 'resourceType'>,
  ): Promise<PaginatedResult<PersistedAuditEvent>>;
}

export const AUDIT_REPOSITORY = Symbol('DC_AUDIT_REPOSITORY');

export interface PersistedIdempotencyRecord {
  key: string;
  actorId: string;
  endpoint: string;
  requestHash: string;
  statusCode: number;
  responseJson: unknown;
  expiresAt: Date;
}

export interface IIdempotencyRepository {
  findByKey(key: string, tx?: PersistenceTx): Promise<PersistedIdempotencyRecord | null>;
  upsert(record: PersistedIdempotencyRecord, tx?: PersistenceTx): Promise<PersistedIdempotencyRecord>;
}

export const IDEMPOTENCY_REPOSITORY = Symbol('DC_IDEMPOTENCY_REPOSITORY');

export type OutboxEventStatus = 'PENDING' | 'PUBLISHED' | 'FAILED';

export interface PersistedOutboxEvent {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payloadJson: Record<string, unknown>;
  status: OutboxEventStatus;
  attempts: number;
  lastError?: string;
  publishedAt?: string;
  createdAt: string;
}

export interface IOutboxRepository {
  enqueue(
    input: {
      aggregateType: string;
      aggregateId: string;
      eventType: string;
      payloadJson: Record<string, unknown>;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedOutboxEvent>;
  listPending(limit?: number): Promise<PersistedOutboxEvent[]>;
  markPublished(id: string, publishedAt: Date, tx?: PersistenceTx): Promise<void>;
  markFailed(id: string, errorMessage: string, tx?: PersistenceTx): Promise<void>;
  listAll(): Promise<PersistedOutboxEvent[]>;
}

export const OUTBOX_REPOSITORY = Symbol('DC_OUTBOX_REPOSITORY');

export interface PersistedRiskLimit {
  key: string;
  valueMinorOrInt: bigint;
  unit: 'PAISE' | 'HOURS' | 'DAYS';
  description: string;
  environment: RiskLimitEnvironment;
  approvedForProduction: boolean;
  updatedByAdminId: string | null;
  updatedAt: string;
}

export interface IRiskLimitRepository {
  findAll(): Promise<PersistedRiskLimit[]>;
  findByKey(key: string, tx?: PersistenceTx): Promise<PersistedRiskLimit | null>;
  updateValue(
    key: string,
    nextValue: bigint,
    updatedByAdminId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedRiskLimit>;
}

export const RISK_LIMIT_REPOSITORY = Symbol('DC_RISK_LIMIT_REPOSITORY');

/* ============================================================================
 * 3. Financial Ledger Repository
 * ============================================================================ */

export interface PersistedLedgerAccount {
  id: string;
  code: string;
  accountType: LedgerAccountType;
  ownerId: string | null;
  currencyCode: 'INR';
  balanceMinor: bigint;
  version: number;
}

export interface PersistedLedgerEntry {
  id: string;
  transactionId: string;
  accountId: string;
  direction: LedgerEntryDirection;
  amountMinor: bigint;
}

export interface PersistedLedgerTransaction {
  id: string;
  idempotencyKey: string;
  txType: string;
  referenceType: string;
  referenceId: string;
  description: string;
  reversesTransactionId: string | null;
  createdByActorId: string | null;
  createdAt: string;
  entries: ReadonlyArray<PersistedLedgerEntry>;
}

export interface ILedgerRepository {
  getOrCreateAccount(
    accountType: LedgerAccountType,
    ownerId: string | null,
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerAccount>;
  findAccountByCode(code: string, tx?: PersistenceTx): Promise<PersistedLedgerAccount | null>;
  findAccountById(id: string, tx?: PersistenceTx): Promise<PersistedLedgerAccount | null>;
  findTransactionByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerTransaction | null>;
  findTransactionById(id: string, tx?: PersistenceTx): Promise<PersistedLedgerTransaction | null>;
  hasReversalForTransaction(originalTxId: string, tx?: PersistenceTx): Promise<boolean>;
  createTransactionWithEntries(
    input: {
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
    },
    tx?: PersistenceTx,
  ): Promise<PersistedLedgerTransaction>;
  getGlobalBalanceSummary(
    tx?: PersistenceTx,
  ): Promise<{ netDriftMinor: bigint; transactionCount: number }>;
}

export const LEDGER_REPOSITORY = Symbol('DC_LEDGER_REPOSITORY');

/* ============================================================================
 * 4. COD, Courier Partial Remittance & Seller Settlement Repository
 * ============================================================================ */

export interface SellerAllocationData {
  sellerOrderId: string;
  sellerId: string;
  itemSubtotalMinor: bigint;
  commissionMinor: bigint;
}

export interface PersistedLocalCodCollection {
  id: string;
  orderGroupId: string;
  fulfilmentGroupId: string;
  deliveryJobId: string;
  riderId: string | null;
  expectedAmountMinor: bigint;
  deliveryFeeMinor: bigint;
  collectedAmountMinor: bigint;
  verifiedAmountMinor: bigint;
  shortageAmountMinor: bigint;
  status: LocalCodStatus;
  handoverBatchId: string | null;
  allocations: SellerAllocationData[];
  collectIdempotencyKey: string | null;
  cancelled: boolean;
}

export interface PersistedCashHandoverBatch {
  id: string;
  batchCode: string;
  riderId: string;
  collectionIds: string[];
  declaredTotalMinor: bigint;
  verifiedTotalMinor: bigint | null;
  shortageTotalMinor: bigint;
  status: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED';
  rejectionReason: string | null;
  verifiedByAdminId: string | null;
}

export interface PersistedCourierRemittanceTx {
  id: string;
  courierCodAccountId: string;
  carrierShipmentId: string;
  providerRemittanceRef: string;
  idempotencyKey: string;
  bankUtr: string;
  remittedGrossMinor: bigint;
  deductionsMinor: bigint;
  bankCreditMinor: bigint;
  reconciledByAdminId: string;
  createdAt: string;
}

export interface PersistedCourierCodAccount {
  id: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  carrierShipmentId: string;
  carrierCode: string;
  awbNumber: string;
  expectedCodMinor: bigint;
  shippingFeeMinor: bigint;
  commissionMinor: bigint;
  reportedCollectedMinor: bigint;
  totalRemittedGrossMinor: bigint;
  totalDeductionsMinor: bigint;
  totalBankCreditMinor: bigint;
  outstandingMinor: bigint;
  status: CourierCodStatus;
  remittanceDueAtMs: number | null;
  processedWebhookEventIds: string[];
  remittances: PersistedCourierRemittanceTx[];
}

export interface PersistedSellerPayable {
  id: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  grossMinor: bigint;
  commissionMinor: bigint;
  refundsDeductedMinor: bigint;
  netPayableMinor: bigint;
  status: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED';
  reserveCleared: boolean;
  settlementId: string | null;
}

export interface PersistedSellerSettlement {
  id: string;
  batchCode: string;
  sellerId: string;
  idempotencyKey: string;
  payableIds: string[];
  totalNetMinor: bigint;
  status: SellerSettlementStatus;
  createdByAdminId: string;
  approvedByAdminId: string | null;
  payoutProviderRef: string | null;
  ledgerTransactionId: string | null;
  failureReason: string | null;
}

export interface ICodAndSettlementRepository {
  // Local COD
  findLocalCodByJobId(deliveryJobId: string, tx?: PersistenceTx): Promise<PersistedLocalCodCollection | null>;
  findLocalCodById(id: string, tx?: PersistenceTx): Promise<PersistedLocalCodCollection | null>;
  findLocalCodByCollectKey(key: string, tx?: PersistenceTx): Promise<PersistedLocalCodCollection | null>;
  createLocalCod(
    record: Omit<PersistedLocalCodCollection, 'id'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedLocalCodCollection>;
  updateLocalCod(
    id: string,
    patch: Partial<Omit<PersistedLocalCodCollection, 'id'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedLocalCodCollection>;

  // Cash Handover Batches
  createHandoverBatch(
    batch: Omit<PersistedCashHandoverBatch, 'id'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedCashHandoverBatch>;
  findHandoverBatchById(id: string, tx?: PersistenceTx): Promise<PersistedCashHandoverBatch | null>;
  updateHandoverBatch(
    id: string,
    patch: Partial<Omit<PersistedCashHandoverBatch, 'id'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedCashHandoverBatch>;

  // Courier COD (1:N partial remittances per carrierShipmentId)
  findCourierCodByShipmentId(
    carrierShipmentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierCodAccount | null>;
  createCourierCod(
    account: Omit<PersistedCourierCodAccount, 'id' | 'remittances'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedCourierCodAccount>;
  updateCourierCod(
    id: string,
    patch: Partial<Omit<PersistedCourierCodAccount, 'id' | 'remittances'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierCodAccount>;
  findCourierRemittanceByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierRemittanceTx | null>;
  existsCourierRemittanceByProviderRef(
    providerRemittanceRef: string,
    tx?: PersistenceTx,
  ): Promise<boolean>;
  createCourierRemittance(
    txRecord: Omit<PersistedCourierRemittanceTx, 'id' | 'createdAt'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedCourierRemittanceTx>;

  // Seller Payables & Settlements
  findPayableBySellerOrderId(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerPayable | null>;
  findPayablesBySettlementId(
    settlementId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerPayable[]>;
  createPayable(
    payable: Omit<PersistedSellerPayable, 'id'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerPayable>;
  updatePayable(
    id: string,
    patch: Partial<Omit<PersistedSellerPayable, 'id'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerPayable>;
  findSettlementById(id: string, tx?: PersistenceTx): Promise<PersistedSellerSettlement | null>;
  findSettlementByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerSettlement | null>;
  createSettlement(
    settlement: Omit<PersistedSellerSettlement, 'id'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerSettlement>;
  updateSettlement(
    id: string,
    patch: Partial<Omit<PersistedSellerSettlement, 'id'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerSettlement>;
}

export const COD_SETTLEMENT_REPOSITORY = Symbol('DC_COD_SETTLEMENT_REPOSITORY');

/* ============================================================================
 * 5. Multi-Seller Parent Order & Seller-Order Persistence Repository
 * ============================================================================ */

export interface PersistedSellerOrderSummary {
  id: string;
  orderGroupId: string;
  sellerId: string;
  sellerBranchId: string | null;
  sellerOrderCode: string;
  businessCategory: BusinessCategory;
  itemSubtotalMinor: bigint;
  commissionMinor: bigint;
  taxMinor: bigint;
  sellerNetExpectedMinor: bigint;
  status: string;
  createdAt: string;
}

export interface PersistedOrderGroupAggregate {
  id: string;
  orderGroupCode: string;
  externalSource: 'BELLARY_ONLINE' | 'WOOCOMMERCE' | 'DIRECT_API' | 'EXTERNAL_OMS';
  externalOrderRef: string | null;
  customerRefId: string;
  idempotencyKey: string;
  itemsSubtotalMinor: bigint;
  deliveryFeeTotalMinor: bigint;
  taxTotalMinor: bigint;
  grandTotalMinor: bigint;
  paymentMethod: 'COD' | 'ONLINE' | 'MIXED';
  status: string;
  deliveryCity: string;
  deliveryPincode: string;
  createdAt: string;
  sellerOrders: PersistedSellerOrderSummary[];
  fulfilmentGroups: Array<{
    id: string;
    sellerOrderId: string | null;
    sellerId: string;
    fulfilmentMode: FulfilmentMode;
    deliveryFeeMinor: bigint;
    codExpectedMinor: bigint;
    status: string;
  }>;
}

export interface CreateOrderGroupPersistenceInput {
  orderGroupCode: string;
  externalSource: 'BELLARY_ONLINE' | 'WOOCOMMERCE' | 'DIRECT_API' | 'EXTERNAL_OMS';
  externalOrderRef?: string | null;
  customerRefId: string;
  idempotencyKey: string;
  paymentMethod: 'COD' | 'ONLINE' | 'MIXED';
  deliveryCity: string;
  deliveryPincode: string;
  itemsSubtotalMinor: bigint;
  deliveryFeeTotalMinor: bigint;
  taxTotalMinor: bigint;
  grandTotalMinor: bigint;
  sellerOrders: Array<{
    sellerId: string;
    sellerBranchId?: string | null;
    sellerOrderCode: string;
    businessCategory: BusinessCategory;
    fulfilmentMode: FulfilmentMode;
    itemSubtotalMinor: bigint;
    commissionMinor: bigint;
    taxMinor: bigint;
    sellerNetExpectedMinor: bigint;
    deliveryFeeMinor: bigint;
    codExpectedMinor: bigint;
  }>;
}

export interface IOrderPersistenceRepository {
  findOrderGroupByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedOrderGroupAggregate | null>;
  findOrderGroupById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedOrderGroupAggregate | null>;
  createOrderGroupWithSellerOrders(
    input: CreateOrderGroupPersistenceInput,
    tx?: PersistenceTx,
  ): Promise<PersistedOrderGroupAggregate>;
  listSellerOrdersPaginated(
    sellerId: string,
    filter: { status?: string },
    pagination: PaginationParams<'createdAt' | 'itemSubtotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedSellerOrderSummary>>;
}

export const ORDER_PERSISTENCE_REPOSITORY = Symbol('DC_ORDER_PERSISTENCE_REPOSITORY');
