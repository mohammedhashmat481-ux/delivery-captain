import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BusinessCategory,
  HubCustodyState,
  HubExceptionType,
  HubInboundStatus,
  HubOutboundHandoverMethod,
  HubPackageStatus,
  HubStatus,
  RoleCode,
} from '@dc/shared-types';
import { PrismaService } from '../../prisma/prisma.service';
import { PersistenceTx } from '../interfaces';
import {
  IPhase10HubRepository,
  PersistedHub,
  PersistedHubConsolidationPackage,
  PersistedHubCustodyAuditLog,
  PersistedHubException,
  PersistedHubInboundConsignment,
  PersistedHubInboundItem,
  PersistedHubOutboundShipment,
  PersistedHubReceivingRecord,
  PersistedHubStaffAssignment,
} from '../phase10.interfaces';

@Injectable()
export class PrismaPhase10HubRepository implements IPhase10HubRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private mapHub(r: {
    id: string;
    hubCode: string;
    name: string;
    addressLine1: string;
    city: string;
    stateCode: string;
    pincode: string;
    contactName: string;
    contactPhoneE164: string;
    servicePincodes: string[];
    eligibleCategories: string[];
    allowPerishables: boolean;
    maxDailyConsignments: number;
    maxDailyPackages: number;
    operatingHoursText: string;
    receivingEnabled: boolean;
    dispatchEnabled: boolean;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  }): PersistedHub {
    return {
      ...r,
      eligibleCategories: r.eligibleCategories as BusinessCategory[],
      status: r.status as HubStatus,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private mapItem(i: {
    id: string;
    consignmentId: string;
    orderGroupId: string;
    sellerOrderId: string;
    sellerId: string;
    productId: string;
    variantId: string;
    productName: string;
    expectedQty: number;
    receivedQty: number;
    acceptedQty: number;
    damagedQty: number;
    missingQty: number;
    rejectedQty: number;
    allocatedQty: number;
    custodyState: string;
    issueNote: string | null;
  }): PersistedHubInboundItem {
    return { ...i, custodyState: i.custodyState as HubCustodyState };
  }

  private mapConsignment(c: {
    id: string;
    consignmentCode: string;
    hubId: string;
    orderGroupId: string;
    sellerOrderId: string;
    sellerId: string;
    sellerBranchId: string | null;
    category: string;
    isPerishable: boolean;
    status: string;
    custodyState: string;
    pickupInstructions: string | null;
    pickupRef: string | null;
    receivingCompleted: boolean;
    arrivedAt: Date | null;
    receivedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    items: Array<Parameters<PrismaPhase10HubRepository['mapItem']>[0]>;
  }): PersistedHubInboundConsignment {
    return {
      ...c,
      category: c.category as BusinessCategory,
      status: c.status as HubInboundStatus,
      custodyState: c.custodyState as HubCustodyState,
      arrivedAt: c.arrivedAt ? c.arrivedAt.toISOString() : null,
      receivedAt: c.receivedAt ? c.receivedAt.toISOString() : null,
      items: c.items.map((i) => this.mapItem(i)),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  }

  private mapOutbound(o: {
    id: string;
    packageId: string;
    hubId: string;
    orderGroupId: string;
    idempotencyKey: string;
    handoverMethod: string;
    handoverRef: string;
    carrierCode: string | null;
    riderProfileId: string | null;
    status: string;
    dispatchedById: string;
    isMockHandover: boolean;
    dispatchedAt: Date;
    deliveredAt: Date | null;
    returnedToHubAt: Date | null;
    note: string | null;
  }): PersistedHubOutboundShipment {
    return {
      ...o,
      handoverMethod: o.handoverMethod as HubOutboundHandoverMethod,
      status: o.status as HubPackageStatus,
      dispatchedAt: o.dispatchedAt.toISOString(),
      deliveredAt: o.deliveredAt ? o.deliveredAt.toISOString() : null,
      returnedToHubAt: o.returnedToHubAt ? o.returnedToHubAt.toISOString() : null,
    };
  }

  private mapPackage(p: {
    id: string;
    packageCode: string;
    hubId: string;
    orderGroupId: string;
    idempotencyKey: string;
    status: string;
    weightGrams: number | null;
    lengthCm: Prisma.Decimal | null;
    widthCm: Prisma.Decimal | null;
    heightCm: Prisma.Decimal | null;
    packedByUserId: string;
    createdAt: Date;
    updatedAt: Date;
    items: Array<{
      id: string;
      packageId: string;
      inboundItemId: string;
      sellerOrderId: string;
      sellerId: string;
      productName: string;
      quantity: number;
    }>;
    outbound: Parameters<PrismaPhase10HubRepository['mapOutbound']>[0] | null;
  }): PersistedHubConsolidationPackage {
    return {
      ...p,
      status: p.status as HubPackageStatus,
      lengthCm: p.lengthCm ? Number(p.lengthCm) : null,
      widthCm: p.widthCm ? Number(p.widthCm) : null,
      heightCm: p.heightCm ? Number(p.heightCm) : null,
      outbound: p.outbound ? this.mapOutbound(p.outbound) : null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  async createHub(
    input: Omit<PersistedHub, 'id' | 'status' | 'createdAt' | 'updatedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedHub> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hub.create({
      data: { ...input, status: HubStatus.DRAFT },
    });
    return this.mapHub(row);
  }

  async findHubById(hubId: string, tx?: PersistenceTx): Promise<PersistedHub | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hub.findUnique({ where: { id: hubId } });
    return row ? this.mapHub(row) : null;
  }

  async findHubByCode(hubCode: string, tx?: PersistenceTx): Promise<PersistedHub | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hub.findUnique({ where: { hubCode } });
    return row ? this.mapHub(row) : null;
  }

  async listHubs(filter: { status?: HubStatus; city?: string } = {}): Promise<PersistedHub[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.hub.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.city ? { city: { equals: filter.city, mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.mapHub(r));
  }

  async updateHubStatus(
    hubId: string,
    status: HubStatus,
    tx?: PersistenceTx,
  ): Promise<PersistedHub> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hub.update({ where: { id: hubId }, data: { status } });
    return this.mapHub(row);
  }

  async assignStaff(
    hubId: string,
    userId: string,
    hubRole: RoleCode,
    tx?: PersistenceTx,
  ): Promise<PersistedHubStaffAssignment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubStaffAssignment.upsert({
      where: { hubId_userId: { hubId, userId } },
      create: { hubId, userId, hubRole, isActive: true },
      update: { hubRole, isActive: true },
    });
    return {
      ...row,
      hubRole: row.hubRole as RoleCode,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listStaffByHub(hubId: string): Promise<PersistedHubStaffAssignment[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.hubStaffAssignment.findMany({
      where: { hubId, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({
      ...r,
      hubRole: r.hubRole as RoleCode,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async findActiveStaffAssignment(
    hubId: string,
    userId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubStaffAssignment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubStaffAssignment.findUnique({
      where: { hubId_userId: { hubId, userId } },
    });
    if (!row || !row.isActive) return null;
    return {
      ...row,
      hubRole: row.hubRole as RoleCode,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createConsignment(
    input: {
      consignmentCode: string;
      hubId: string;
      orderGroupId: string;
      sellerOrderId: string;
      sellerId: string;
      sellerBranchId: string | null;
      category: BusinessCategory;
      isPerishable: boolean;
      pickupInstructions: string | null;
      items: Array<{
        productId: string;
        variantId: string;
        productName: string;
        expectedQty: number;
      }>;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedHubInboundConsignment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubInboundConsignment.create({
      data: {
        consignmentCode: input.consignmentCode,
        hubId: input.hubId,
        orderGroupId: input.orderGroupId,
        sellerOrderId: input.sellerOrderId,
        sellerId: input.sellerId,
        sellerBranchId: input.sellerBranchId,
        category: input.category,
        isPerishable: input.isPerishable,
        pickupInstructions: input.pickupInstructions,
        status: HubInboundStatus.CREATED,
        custodyState: HubCustodyState.SELLER_OWNED_AT_SELLER,
        items: {
          create: input.items.map((i) => ({
            orderGroupId: input.orderGroupId,
            sellerOrderId: input.sellerOrderId,
            sellerId: input.sellerId,
            productId: i.productId,
            variantId: i.variantId,
            productName: i.productName,
            expectedQty: i.expectedQty,
          })),
        },
      },
      include: { items: true },
    });
    return this.mapConsignment(row);
  }

  async findConsignmentById(
    consignmentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubInboundConsignment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubInboundConsignment.findUnique({
      where: { id: consignmentId },
      include: { items: true },
    });
    return row ? this.mapConsignment(row) : null;
  }

  async findConsignmentBySellerOrderId(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubInboundConsignment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubInboundConsignment.findUnique({
      where: { sellerOrderId },
      include: { items: true },
    });
    return row ? this.mapConsignment(row) : null;
  }

  async listConsignments(
    filter: {
      hubId?: string;
      sellerId?: string;
      orderGroupId?: string;
      status?: HubInboundStatus;
    } = {},
  ): Promise<PersistedHubInboundConsignment[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.hubInboundConsignment.findMany({
      where: {
        ...(filter.hubId ? { hubId: filter.hubId } : {}),
        ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
        ...(filter.orderGroupId ? { orderGroupId: filter.orderGroupId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.mapConsignment(r));
  }

  async updateConsignment(
    consignmentId: string,
    patch: Partial<{
      status: HubInboundStatus;
      custodyState: HubCustodyState;
      pickupRef: string | null;
      receivingCompleted: boolean;
      arrivedAt: Date | null;
      receivedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubInboundConsignment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubInboundConsignment.update({
      where: { id: consignmentId },
      data: patch,
      include: { items: true },
    });
    return this.mapConsignment(row);
  }

  async findInboundItemById(
    itemId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubInboundItem | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubInboundItem.findUnique({ where: { id: itemId } });
    return row ? this.mapItem(row) : null;
  }

  async updateInboundItem(
    itemId: string,
    patch: Partial<{
      receivedQty: number;
      acceptedQty: number;
      damagedQty: number;
      missingQty: number;
      rejectedQty: number;
      allocatedQty: number;
      custodyState: HubCustodyState;
      issueNote: string | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubInboundItem> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubInboundItem.update({ where: { id: itemId }, data: patch });
    return this.mapItem(row);
  }

  async findReceivingByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubReceivingRecord | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubReceivingRecord.findUnique({ where: { idempotencyKey: key } });
    if (!row) return null;
    return {
      ...row,
      summaryJson:
        row.summaryJson && typeof row.summaryJson === 'object' && !Array.isArray(row.summaryJson)
          ? (row.summaryJson as Record<string, unknown>)
          : {},
      createdAt: row.createdAt.toISOString(),
    };
  }

  async createReceivingRecord(
    input: Omit<PersistedHubReceivingRecord, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubReceivingRecord> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubReceivingRecord.create({
      data: {
        ...input,
        summaryJson: input.summaryJson as Prisma.InputJsonValue,
      },
    });
    return {
      ...row,
      summaryJson: input.summaryJson,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async findPackageById(
    packageId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubConsolidationPackage | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubConsolidationPackage.findUnique({
      where: { id: packageId },
      include: { items: true, outbound: true },
    });
    return row ? this.mapPackage(row) : null;
  }

  async findPackageByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubConsolidationPackage | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubConsolidationPackage.findUnique({
      where: { idempotencyKey: key },
      include: { items: true, outbound: true },
    });
    return row ? this.mapPackage(row) : null;
  }

  async listPackages(
    filter: { hubId?: string; orderGroupId?: string; status?: HubPackageStatus } = {},
  ): Promise<PersistedHubConsolidationPackage[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.hubConsolidationPackage.findMany({
      where: {
        ...(filter.hubId ? { hubId: filter.hubId } : {}),
        ...(filter.orderGroupId ? { orderGroupId: filter.orderGroupId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      include: { items: true, outbound: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.mapPackage(r));
  }

  async createConsolidationPackage(
    input: {
      packageCode: string;
      hubId: string;
      orderGroupId: string;
      idempotencyKey: string;
      weightGrams: number | null;
      lengthCm: number | null;
      widthCm: number | null;
      heightCm: number | null;
      packedByUserId: string;
      items: Array<{
        inboundItemId: string;
        sellerOrderId: string;
        sellerId: string;
        productName: string;
        quantity: number;
      }>;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedHubConsolidationPackage> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubConsolidationPackage.create({
      data: {
        packageCode: input.packageCode,
        hubId: input.hubId,
        orderGroupId: input.orderGroupId,
        idempotencyKey: input.idempotencyKey,
        status: HubPackageStatus.CONSOLIDATED,
        weightGrams: input.weightGrams,
        lengthCm: input.lengthCm !== null ? new Prisma.Decimal(input.lengthCm) : null,
        widthCm: input.widthCm !== null ? new Prisma.Decimal(input.widthCm) : null,
        heightCm: input.heightCm !== null ? new Prisma.Decimal(input.heightCm) : null,
        packedByUserId: input.packedByUserId,
        items: { create: input.items },
      },
      include: { items: true, outbound: true },
    });
    return this.mapPackage(row);
  }

  async updatePackageStatus(
    packageId: string,
    status: HubPackageStatus,
    tx?: PersistenceTx,
  ): Promise<PersistedHubConsolidationPackage> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubConsolidationPackage.update({
      where: { id: packageId },
      data: { status },
      include: { items: true, outbound: true },
    });
    return this.mapPackage(row);
  }

  async findOutboundByPackageId(
    packageId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubOutboundShipment | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubOutboundShipment.findUnique({ where: { packageId } });
    return row ? this.mapOutbound(row) : null;
  }

  async createOutboundShipment(
    input: Omit<
      PersistedHubOutboundShipment,
      'id' | 'dispatchedAt' | 'deliveredAt' | 'returnedToHubAt'
    >,
    tx?: PersistenceTx,
  ): Promise<PersistedHubOutboundShipment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubOutboundShipment.create({ data: input });
    return this.mapOutbound(row);
  }

  async updateOutboundStatus(
    outboundId: string,
    status: HubPackageStatus,
    patch: Partial<{ deliveredAt: Date | null; returnedToHubAt: Date | null }> = {},
    tx?: PersistenceTx,
  ): Promise<PersistedHubOutboundShipment> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubOutboundShipment.update({
      where: { id: outboundId },
      data: { status, ...patch },
    });
    return this.mapOutbound(row);
  }

  async listOutboundShipments(
    filter: { hubId?: string; orderGroupId?: string; status?: HubPackageStatus } = {},
  ): Promise<PersistedHubOutboundShipment[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.hubOutboundShipment.findMany({
      where: {
        ...(filter.hubId ? { hubId: filter.hubId } : {}),
        ...(filter.orderGroupId ? { orderGroupId: filter.orderGroupId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      orderBy: { dispatchedAt: 'desc' },
    });
    return rows.map((r) => this.mapOutbound(r));
  }

  async createException(
    input: Omit<
      PersistedHubException,
      'id' | 'status' | 'resolutionNote' | 'resolvedById' | 'createdAt' | 'resolvedAt'
    >,
    tx?: PersistenceTx,
  ): Promise<PersistedHubException> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubException.create({ data: { ...input, status: 'OPEN' } });
    return {
      ...row,
      exceptionType: row.exceptionType as HubExceptionType,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    };
  }

  async findExceptionById(
    exceptionId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubException | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubException.findUnique({ where: { id: exceptionId } });
    if (!row) return null;
    return {
      ...row,
      exceptionType: row.exceptionType as HubExceptionType,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    };
  }

  async listExceptions(
    filter: { hubId?: string; status?: string } = {},
  ): Promise<PersistedHubException[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.hubException.findMany({
      where: {
        ...(filter.hubId ? { hubId: filter.hubId } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      ...row,
      exceptionType: row.exceptionType as HubExceptionType,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    }));
  }

  async resolveException(
    exceptionId: string,
    resolvedById: string,
    resolutionNote: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubException> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubException.update({
      where: { id: exceptionId },
      data: {
        status: 'RESOLVED',
        resolvedById,
        resolutionNote,
        resolvedAt: new Date(),
      },
    });
    return {
      ...row,
      exceptionType: row.exceptionType as HubExceptionType,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    };
  }

  async createCustodyAuditLog(
    input: Omit<PersistedHubCustodyAuditLog, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubCustodyAuditLog> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.hubCustodyAuditLog.create({ data: input });
    return { ...row, createdAt: row.createdAt.toISOString() };
  }

  async listCustodyAuditLogs(
    filter: { hubId?: string; entityType?: string; entityId?: string } = {},
  ): Promise<PersistedHubCustodyAuditLog[]> {
    const db = this.prisma.resolveClient();
    const rows = await db.hubCustodyAuditLog.findMany({
      where: {
        ...(filter.hubId ? { hubId: filter.hubId } : {}),
        ...(filter.entityType ? { entityType: filter.entityType } : {}),
        ...(filter.entityId ? { entityId: filter.entityId } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }
}
