import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CourierCodStatus, LocalCodStatus, SellerSettlementStatus } from '@dc/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ICodAndSettlementRepository,
  PersistedCashHandoverBatch,
  PersistedCourierCodAccount,
  PersistedCourierRemittanceTx,
  PersistedLocalCodCollection,
  PersistedSellerPayable,
  PersistedSellerSettlement,
  PersistenceTx,
  SellerAllocationData,
} from '../interfaces';

interface SerializedAllocation {
  sellerOrderId: string;
  sellerId: string;
  itemSubtotalMinor: string;
  commissionMinor: string;
}

function serializeAllocations(allocations: SellerAllocationData[]): Prisma.InputJsonValue {
  return allocations.map((a) => ({
    sellerOrderId: a.sellerOrderId,
    sellerId: a.sellerId,
    itemSubtotalMinor: a.itemSubtotalMinor.toString(),
    commissionMinor: a.commissionMinor.toString(),
  }));
}

function deserializeAllocations(raw: Prisma.JsonValue): SellerAllocationData[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown as SerializedAllocation[]).map((a) => ({
    sellerOrderId: String(a.sellerOrderId),
    sellerId: String(a.sellerId),
    itemSubtotalMinor: BigInt(a.itemSubtotalMinor),
    commissionMinor: BigInt(a.commissionMinor),
  }));
}

function mapLocalCod(
  row: Prisma.CodCollectionGetPayload<Record<string, never>>,
): PersistedLocalCodCollection {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    fulfilmentGroupId: row.fulfilmentGroupId,
    deliveryJobId: row.deliveryJobId,
    riderId: row.riderId,
    expectedAmountMinor: row.expectedAmountMinor,
    deliveryFeeMinor: row.deliveryFeeMinor,
    collectedAmountMinor: row.collectedAmountMinor,
    verifiedAmountMinor: row.verifiedAmountMinor,
    shortageAmountMinor: row.shortageAmountMinor,
    status: row.status as LocalCodStatus,
    handoverBatchId: row.handoverBatchId,
    allocations: deserializeAllocations(row.allocationsJson),
    collectIdempotencyKey: row.idempotencyKey,
    cancelled: row.cancelled,
  };
}

function mapCourierRemit(
  row: Prisma.CourierRemittanceTransactionGetPayload<Record<string, never>>,
): PersistedCourierRemittanceTx {
  return {
    id: row.id,
    courierCodAccountId: row.courierCodAccountId,
    carrierShipmentId: row.carrierShipmentId,
    providerRemittanceRef: row.providerRemittanceRef,
    idempotencyKey: row.idempotencyKey,
    bankUtr: row.bankUtr ?? '',
    remittedGrossMinor: row.remittedGrossMinor,
    deductionsMinor: row.deductionsMinor,
    bankCreditMinor: row.bankCreditMinor,
    reconciledByAdminId: row.reconciledByAdminId ?? '',
    createdAt: row.createdAt.toISOString(),
  };
}

function mapCourierCod(
  row: Prisma.CourierCodAccountGetPayload<{ include: { remittanceTransactions: true } }>,
): PersistedCourierCodAccount {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    carrierShipmentId: row.carrierShipmentId,
    carrierCode: row.carrierCode,
    awbNumber: row.awbNumber,
    expectedCodMinor: row.expectedCodMinor,
    shippingFeeMinor: row.shippingFeeMinor,
    commissionMinor: row.commissionMinor,
    reportedCollectedMinor: row.reportedCollectedMinor,
    totalRemittedGrossMinor: row.totalRemittedGrossMinor,
    totalDeductionsMinor: row.totalDeductionsMinor,
    totalBankCreditMinor: row.totalBankCreditMinor,
    outstandingMinor: row.outstandingMinor,
    status: row.status as CourierCodStatus,
    remittanceDueAtMs: row.expectedRemittanceDueAt ? row.expectedRemittanceDueAt.getTime() : null,
    processedWebhookEventIds: [...row.processedWebhookEventIds],
    remittances: row.remittanceTransactions.map(mapCourierRemit),
  };
}

function mapPayable(
  row: Prisma.SellerPayableGetPayload<Record<string, never>>,
): PersistedSellerPayable {
  return {
    id: row.id,
    orderGroupId: row.orderGroupId,
    sellerOrderId: row.sellerOrderId,
    sellerId: row.sellerId,
    grossMinor: row.grossAmountMinor,
    commissionMinor: row.commissionMinor,
    refundsDeductedMinor: row.refundsDeductedMinor,
    netPayableMinor: row.netPayableMinor,
    status: row.status,
    reserveCleared: row.reserveCleared,
    settlementId: row.settlementId,
  };
}

function mapSettlement(
  row: Prisma.SellerSettlementGetPayload<{ include: { payables: { select: { id: true } } } }>,
): PersistedSellerSettlement {
  return {
    id: row.id,
    batchCode: row.batchCode,
    sellerId: row.sellerId,
    idempotencyKey: row.idempotencyKey,
    payableIds: row.payables.map((p) => p.id),
    totalNetMinor: row.totalNetMinor,
    status: row.status as SellerSettlementStatus,
    createdByAdminId: row.createdByAdminId,
    approvedByAdminId: row.approvedByAdminId,
    payoutProviderRef: row.payoutProviderRef,
    ledgerTransactionId: row.ledgerTransactionId,
    failureReason: row.failureReason,
  };
}

@Injectable()
export class PrismaCodAndSettlementRepository implements ICodAndSettlementRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findLocalCodByJobId(
    deliveryJobId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedLocalCodCollection | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.codCollection.findUnique({ where: { deliveryJobId } });
    return row ? mapLocalCod(row) : null;
  }

  async findLocalCodById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedLocalCodCollection | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.codCollection.findUnique({ where: { id } });
    return row ? mapLocalCod(row) : null;
  }

  async findLocalCodByCollectKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedLocalCodCollection | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.codCollection.findUnique({ where: { idempotencyKey: key } });
    return row ? mapLocalCod(row) : null;
  }

  async createLocalCod(
    record: Omit<PersistedLocalCodCollection, 'id'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedLocalCodCollection> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.codCollection.create({
      data: {
        ...(record.id ? { id: record.id } : {}),
        orderGroupId: record.orderGroupId,
        fulfilmentGroupId: record.fulfilmentGroupId,
        deliveryJobId: record.deliveryJobId,
        riderId: record.riderId,
        idempotencyKey: record.collectIdempotencyKey,
        expectedAmountMinor: record.expectedAmountMinor,
        deliveryFeeMinor: record.deliveryFeeMinor,
        collectedAmountMinor: record.collectedAmountMinor,
        verifiedAmountMinor: record.verifiedAmountMinor,
        shortageAmountMinor: record.shortageAmountMinor,
        allocationsJson: serializeAllocations(record.allocations),
        cancelled: record.cancelled,
        status: record.status,
        handoverBatchId: record.handoverBatchId,
      },
    });
    return mapLocalCod(row);
  }

  async updateLocalCod(
    id: string,
    patch: Partial<Omit<PersistedLocalCodCollection, 'id'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedLocalCodCollection> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.codCollection.update({
      where: { id },
      data: {
        ...(patch.riderId !== undefined ? { riderId: patch.riderId } : {}),
        ...(patch.expectedAmountMinor !== undefined
          ? { expectedAmountMinor: patch.expectedAmountMinor }
          : {}),
        ...(patch.deliveryFeeMinor !== undefined ? { deliveryFeeMinor: patch.deliveryFeeMinor } : {}),
        ...(patch.collectedAmountMinor !== undefined
          ? { collectedAmountMinor: patch.collectedAmountMinor }
          : {}),
        ...(patch.verifiedAmountMinor !== undefined
          ? { verifiedAmountMinor: patch.verifiedAmountMinor }
          : {}),
        ...(patch.shortageAmountMinor !== undefined
          ? { shortageAmountMinor: patch.shortageAmountMinor }
          : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.handoverBatchId !== undefined ? { handoverBatchId: patch.handoverBatchId } : {}),
        ...(patch.allocations !== undefined
          ? { allocationsJson: serializeAllocations(patch.allocations) }
          : {}),
        ...(patch.collectIdempotencyKey !== undefined
          ? { idempotencyKey: patch.collectIdempotencyKey }
          : {}),
        ...(patch.cancelled !== undefined ? { cancelled: patch.cancelled } : {}),
      },
    });
    return mapLocalCod(row);
  }

  async createHandoverBatch(
    batch: Omit<PersistedCashHandoverBatch, 'id'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedCashHandoverBatch> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.cashHandoverBatch.create({
      data: {
        ...(batch.id ? { id: batch.id } : {}),
        batchCode: batch.batchCode,
        riderId: batch.riderId,
        declaredTotalMinor: batch.declaredTotalMinor,
        verifiedTotalMinor: batch.verifiedTotalMinor,
        shortageTotalMinor: batch.shortageTotalMinor,
        status: batch.status,
        rejectionReason: batch.rejectionReason,
        verifiedByAdminId: batch.verifiedByAdminId,
      },
    });
    return {
      id: row.id,
      batchCode: row.batchCode,
      riderId: row.riderId,
      collectionIds: [...batch.collectionIds],
      declaredTotalMinor: row.declaredTotalMinor,
      verifiedTotalMinor: row.verifiedTotalMinor,
      shortageTotalMinor: row.shortageTotalMinor,
      status: row.status,
      rejectionReason: row.rejectionReason,
      verifiedByAdminId: row.verifiedByAdminId,
    };
  }

  async findHandoverBatchById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCashHandoverBatch | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.cashHandoverBatch.findUnique({
      where: { id },
      include: { collections: { select: { id: true } } },
    });
    if (!row) return null;
    return {
      id: row.id,
      batchCode: row.batchCode,
      riderId: row.riderId,
      collectionIds: row.collections.map((c) => c.id),
      declaredTotalMinor: row.declaredTotalMinor,
      verifiedTotalMinor: row.verifiedTotalMinor,
      shortageTotalMinor: row.shortageTotalMinor,
      status: row.status,
      rejectionReason: row.rejectionReason,
      verifiedByAdminId: row.verifiedByAdminId,
    };
  }

  async updateHandoverBatch(
    id: string,
    patch: Partial<Omit<PersistedCashHandoverBatch, 'id'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedCashHandoverBatch> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.cashHandoverBatch.update({
      where: { id },
      data: {
        ...(patch.verifiedTotalMinor !== undefined
          ? { verifiedTotalMinor: patch.verifiedTotalMinor }
          : {}),
        ...(patch.shortageTotalMinor !== undefined
          ? { shortageTotalMinor: patch.shortageTotalMinor }
          : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.rejectionReason !== undefined ? { rejectionReason: patch.rejectionReason } : {}),
        ...(patch.verifiedByAdminId !== undefined
          ? { verifiedByAdminId: patch.verifiedByAdminId, verifiedAt: new Date() }
          : {}),
      },
      include: { collections: { select: { id: true } } },
    });
    return {
      id: row.id,
      batchCode: row.batchCode,
      riderId: row.riderId,
      collectionIds: row.collections.map((c) => c.id),
      declaredTotalMinor: row.declaredTotalMinor,
      verifiedTotalMinor: row.verifiedTotalMinor,
      shortageTotalMinor: row.shortageTotalMinor,
      status: row.status,
      rejectionReason: row.rejectionReason,
      verifiedByAdminId: row.verifiedByAdminId,
    };
  }

  async findCourierCodByShipmentId(
    carrierShipmentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierCodAccount | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierCodAccount.findUnique({
      where: { carrierShipmentId },
      include: { remittanceTransactions: { orderBy: { createdAt: 'asc' } } },
    });
    return row ? mapCourierCod(row) : null;
  }

  async createCourierCod(
    account: Omit<PersistedCourierCodAccount, 'id' | 'remittances'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedCourierCodAccount> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierCodAccount.create({
      data: {
        ...(account.id ? { id: account.id } : {}),
        orderGroupId: account.orderGroupId,
        sellerOrderId: account.sellerOrderId,
        sellerId: account.sellerId,
        carrierShipmentId: account.carrierShipmentId,
        carrierCode: account.carrierCode,
        awbNumber: account.awbNumber,
        expectedCodMinor: account.expectedCodMinor,
        shippingFeeMinor: account.shippingFeeMinor,
        commissionMinor: account.commissionMinor,
        reportedCollectedMinor: account.reportedCollectedMinor,
        totalRemittedGrossMinor: account.totalRemittedGrossMinor,
        totalDeductionsMinor: account.totalDeductionsMinor,
        totalBankCreditMinor: account.totalBankCreditMinor,
        outstandingMinor: account.outstandingMinor,
        status: account.status,
        processedWebhookEventIds: account.processedWebhookEventIds,
        expectedRemittanceDueAt: account.remittanceDueAtMs
          ? new Date(account.remittanceDueAtMs)
          : null,
      },
      include: { remittanceTransactions: true },
    });
    return mapCourierCod(row);
  }

  async updateCourierCod(
    id: string,
    patch: Partial<Omit<PersistedCourierCodAccount, 'id' | 'remittances'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierCodAccount> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierCodAccount.update({
      where: { id },
      data: {
        ...(patch.reportedCollectedMinor !== undefined
          ? { reportedCollectedMinor: patch.reportedCollectedMinor }
          : {}),
        ...(patch.totalRemittedGrossMinor !== undefined
          ? { totalRemittedGrossMinor: patch.totalRemittedGrossMinor }
          : {}),
        ...(patch.totalDeductionsMinor !== undefined
          ? { totalDeductionsMinor: patch.totalDeductionsMinor }
          : {}),
        ...(patch.totalBankCreditMinor !== undefined
          ? { totalBankCreditMinor: patch.totalBankCreditMinor }
          : {}),
        ...(patch.outstandingMinor !== undefined ? { outstandingMinor: patch.outstandingMinor } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.processedWebhookEventIds !== undefined
          ? { processedWebhookEventIds: patch.processedWebhookEventIds }
          : {}),
        ...(patch.remittanceDueAtMs !== undefined
          ? {
              expectedRemittanceDueAt: patch.remittanceDueAtMs
                ? new Date(patch.remittanceDueAtMs)
                : null,
            }
          : {}),
        ...(patch.status === CourierCodStatus.COURIER_REMITTANCE_RECONCILED
          ? { reconciledAt: new Date() }
          : {}),
      },
      include: { remittanceTransactions: { orderBy: { createdAt: 'asc' } } },
    });
    return mapCourierCod(row);
  }

  async findCourierRemittanceByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedCourierRemittanceTx | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRemittanceTransaction.findUnique({ where: { idempotencyKey: key } });
    return row ? mapCourierRemit(row) : null;
  }

  async existsCourierRemittanceByProviderRef(
    providerRemittanceRef: string,
    tx?: PersistenceTx,
  ): Promise<boolean> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRemittanceTransaction.findUnique({
      where: { providerRemittanceRef },
      select: { id: true },
    });
    return row !== null;
  }

  async createCourierRemittance(
    txRecord: Omit<PersistedCourierRemittanceTx, 'id' | 'createdAt'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedCourierRemittanceTx> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.courierRemittanceTransaction.create({
      data: {
        ...(txRecord.id ? { id: txRecord.id } : {}),
        courierCodAccountId: txRecord.courierCodAccountId,
        carrierShipmentId: txRecord.carrierShipmentId,
        providerRemittanceRef: txRecord.providerRemittanceRef,
        idempotencyKey: txRecord.idempotencyKey,
        bankUtr: txRecord.bankUtr,
        remittedGrossMinor: txRecord.remittedGrossMinor,
        deductionsMinor: txRecord.deductionsMinor,
        bankCreditMinor: txRecord.bankCreditMinor,
        reconciledByAdminId: txRecord.reconciledByAdminId,
        reconciledAt: new Date(),
      },
    });
    return mapCourierRemit(row);
  }

  async findPayableBySellerOrderId(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerPayable | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerPayable.findUnique({ where: { sellerOrderId } });
    return row ? mapPayable(row) : null;
  }

  async findPayablesBySettlementId(
    settlementId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerPayable[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.sellerPayable.findMany({ where: { settlementId } });
    return rows.map(mapPayable);
  }

  async createPayable(
    payable: Omit<PersistedSellerPayable, 'id'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerPayable> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerPayable.create({
      data: {
        ...(payable.id ? { id: payable.id } : {}),
        orderGroupId: payable.orderGroupId,
        sellerOrderId: payable.sellerOrderId,
        sellerId: payable.sellerId,
        grossAmountMinor: payable.grossMinor,
        commissionMinor: payable.commissionMinor,
        refundsDeductedMinor: payable.refundsDeductedMinor,
        netPayableMinor: payable.netPayableMinor,
        status: payable.status,
        reserveCleared: payable.reserveCleared,
        settlementId: payable.settlementId,
      },
    });
    return mapPayable(row);
  }

  async updatePayable(
    id: string,
    patch: Partial<Omit<PersistedSellerPayable, 'id'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerPayable> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerPayable.update({
      where: { id },
      data: {
        ...(patch.refundsDeductedMinor !== undefined
          ? { refundsDeductedMinor: patch.refundsDeductedMinor }
          : {}),
        ...(patch.netPayableMinor !== undefined ? { netPayableMinor: patch.netPayableMinor } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.reserveCleared !== undefined ? { reserveCleared: patch.reserveCleared } : {}),
        ...(patch.settlementId !== undefined ? { settlementId: patch.settlementId } : {}),
        ...(patch.status === 'ELIGIBLE' ? { eligibleAt: new Date() } : {}),
      },
    });
    return mapPayable(row);
  }

  async findSettlementById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerSettlement | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerSettlement.findUnique({
      where: { id },
      include: { payables: { select: { id: true } } },
    });
    return row ? mapSettlement(row) : null;
  }

  async findSettlementByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerSettlement | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerSettlement.findUnique({
      where: { idempotencyKey: key },
      include: { payables: { select: { id: true } } },
    });
    return row ? mapSettlement(row) : null;
  }

  async createSettlement(
    settlement: Omit<PersistedSellerSettlement, 'id'> & { id?: string },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerSettlement> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerSettlement.create({
      data: {
        ...(settlement.id ? { id: settlement.id } : {}),
        batchCode: settlement.batchCode,
        sellerId: settlement.sellerId,
        idempotencyKey: settlement.idempotencyKey,
        totalNetMinor: settlement.totalNetMinor,
        status: settlement.status,
        createdByAdminId: settlement.createdByAdminId,
        approvedByAdminId: settlement.approvedByAdminId,
        payoutProviderRef: settlement.payoutProviderRef,
        ledgerTransactionId: settlement.ledgerTransactionId,
        failureReason: settlement.failureReason,
      },
      include: { payables: { select: { id: true } } },
    });
    return {
      ...mapSettlement(row),
      payableIds: [...settlement.payableIds],
    };
  }

  async updateSettlement(
    id: string,
    patch: Partial<Omit<PersistedSellerSettlement, 'id'>>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerSettlement> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerSettlement.update({
      where: { id },
      data: {
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.approvedByAdminId !== undefined
          ? { approvedByAdminId: patch.approvedByAdminId, approvedAt: new Date() }
          : {}),
        ...(patch.payoutProviderRef !== undefined
          ? { payoutProviderRef: patch.payoutProviderRef }
          : {}),
        ...(patch.ledgerTransactionId !== undefined
          ? { ledgerTransactionId: patch.ledgerTransactionId }
          : {}),
        ...(patch.failureReason !== undefined ? { failureReason: patch.failureReason } : {}),
      },
      include: { payables: { select: { id: true } } },
    });
    return mapSettlement(row);
  }
}
