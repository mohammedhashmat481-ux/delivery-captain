import crypto from 'crypto';
import {
  BusinessCategory,
  HubCustodyState,
  HubInboundStatus,
  HubOutboundHandoverMethod,
  HubPackageStatus,
  HubStatus,
  RoleCode,
} from '@dc/shared-types';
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
} from '../repositories/phase10.interfaces';

/**
 * TEST-ONLY In-Memory Phase 10 Hub Repository.
 * NEVER bound in production AppModule or PrismaModule.
 */
export class InMemoryPhase10HubRepository implements IPhase10HubRepository {
  private readonly hubs = new Map<string, PersistedHub>();
  private readonly staff = new Map<string, PersistedHubStaffAssignment>();
  private readonly consignments = new Map<string, PersistedHubInboundConsignment>();
  private readonly inboundItems = new Map<string, PersistedHubInboundItem>();
  private readonly receivingRecords = new Map<string, PersistedHubReceivingRecord>();
  private readonly packages = new Map<string, PersistedHubConsolidationPackage>();
  private readonly outbounds = new Map<string, PersistedHubOutboundShipment>();
  private readonly exceptions = new Map<string, PersistedHubException>();
  private readonly custodyLogs: PersistedHubCustodyAuditLog[] = [];

  async createHub(
    input: Omit<PersistedHub, 'id' | 'status' | 'createdAt' | 'updatedAt'>,
  ): Promise<PersistedHub> {
    const now = new Date().toISOString();
    const hub: PersistedHub = {
      id: crypto.randomUUID(),
      ...input,
      status: HubStatus.DRAFT,
      createdAt: now,
      updatedAt: now,
    };
    this.hubs.set(hub.id, hub);
    return { ...hub };
  }

  async findHubById(hubId: string): Promise<PersistedHub | null> {
    const h = this.hubs.get(hubId);
    return h ? { ...h } : null;
  }

  async findHubByCode(hubCode: string): Promise<PersistedHub | null> {
    for (const h of this.hubs.values()) {
      if (h.hubCode === hubCode) return { ...h };
    }
    return null;
  }

  async listHubs(filter: { status?: HubStatus; city?: string } = {}): Promise<PersistedHub[]> {
    return Array.from(this.hubs.values())
      .filter((h) => (!filter.status ? true : h.status === filter.status))
      .filter((h) => (!filter.city ? true : h.city.toLowerCase() === filter.city.toLowerCase()))
      .map((h) => ({ ...h }));
  }

  async updateHubStatus(hubId: string, status: HubStatus): Promise<PersistedHub> {
    const h = this.hubs.get(hubId);
    if (!h) throw new Error(`Hub ${hubId} not found`);
    const next = { ...h, status, updatedAt: new Date().toISOString() };
    this.hubs.set(hubId, next);
    return { ...next };
  }

  async assignStaff(
    hubId: string,
    userId: string,
    hubRole: RoleCode,
  ): Promise<PersistedHubStaffAssignment> {
    const key = `${hubId}::${userId}`;
    const existing = this.staff.get(key);
    const next: PersistedHubStaffAssignment = {
      id: existing?.id ?? crypto.randomUUID(),
      hubId,
      userId,
      hubRole,
      isActive: true,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    this.staff.set(key, next);
    return { ...next };
  }

  async listStaffByHub(hubId: string): Promise<PersistedHubStaffAssignment[]> {
    return Array.from(this.staff.values())
      .filter((s) => s.hubId === hubId && s.isActive)
      .map((s) => ({ ...s }));
  }

  async findActiveStaffAssignment(
    hubId: string,
    userId: string,
  ): Promise<PersistedHubStaffAssignment | null> {
    const s = this.staff.get(`${hubId}::${userId}`);
    return s && s.isActive ? { ...s } : null;
  }

  private hydrateConsignment(c: PersistedHubInboundConsignment): PersistedHubInboundConsignment {
    const items = Array.from(this.inboundItems.values())
      .filter((i) => i.consignmentId === c.id)
      .map((i) => ({ ...i }));
    return { ...c, items };
  }

  async createConsignment(input: {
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
  }): Promise<PersistedHubInboundConsignment> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const c: PersistedHubInboundConsignment = {
      id,
      consignmentCode: input.consignmentCode,
      hubId: input.hubId,
      orderGroupId: input.orderGroupId,
      sellerOrderId: input.sellerOrderId,
      sellerId: input.sellerId,
      sellerBranchId: input.sellerBranchId,
      category: input.category,
      isPerishable: input.isPerishable,
      status: HubInboundStatus.CREATED,
      custodyState: HubCustodyState.SELLER_OWNED_AT_SELLER,
      pickupInstructions: input.pickupInstructions,
      pickupRef: null,
      receivingCompleted: false,
      arrivedAt: null,
      receivedAt: null,
      items: [],
      createdAt: now,
      updatedAt: now,
    };
    this.consignments.set(id, c);
    for (const item of input.items) {
      const iid = crypto.randomUUID();
      this.inboundItems.set(iid, {
        id: iid,
        consignmentId: id,
        orderGroupId: input.orderGroupId,
        sellerOrderId: input.sellerOrderId,
        sellerId: input.sellerId,
        productId: item.productId,
        variantId: item.variantId,
        productName: item.productName,
        expectedQty: item.expectedQty,
        receivedQty: 0,
        acceptedQty: 0,
        damagedQty: 0,
        missingQty: 0,
        rejectedQty: 0,
        allocatedQty: 0,
        custodyState: HubCustodyState.SELLER_OWNED_AT_SELLER,
        issueNote: null,
      });
    }
    return this.hydrateConsignment(c);
  }

  async findConsignmentById(
    consignmentId: string,
  ): Promise<PersistedHubInboundConsignment | null> {
    const c = this.consignments.get(consignmentId);
    return c ? this.hydrateConsignment(c) : null;
  }

  async findConsignmentBySellerOrderId(
    sellerOrderId: string,
  ): Promise<PersistedHubInboundConsignment | null> {
    for (const c of this.consignments.values()) {
      if (c.sellerOrderId === sellerOrderId) return this.hydrateConsignment(c);
    }
    return null;
  }

  async listConsignments(
    filter: {
      hubId?: string;
      sellerId?: string;
      orderGroupId?: string;
      status?: HubInboundStatus;
    } = {},
  ): Promise<PersistedHubInboundConsignment[]> {
    return Array.from(this.consignments.values())
      .filter((c) => (!filter.hubId ? true : c.hubId === filter.hubId))
      .filter((c) => (!filter.sellerId ? true : c.sellerId === filter.sellerId))
      .filter((c) => (!filter.orderGroupId ? true : c.orderGroupId === filter.orderGroupId))
      .filter((c) => (!filter.status ? true : c.status === filter.status))
      .map((c) => this.hydrateConsignment(c));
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
  ): Promise<PersistedHubInboundConsignment> {
    const c = this.consignments.get(consignmentId);
    if (!c) throw new Error(`Consignment ${consignmentId} not found`);
    const next: PersistedHubInboundConsignment = {
      ...c,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.custodyState !== undefined ? { custodyState: patch.custodyState } : {}),
      ...(patch.pickupRef !== undefined ? { pickupRef: patch.pickupRef } : {}),
      ...(patch.receivingCompleted !== undefined
        ? { receivingCompleted: patch.receivingCompleted }
        : {}),
      ...(patch.arrivedAt !== undefined
        ? { arrivedAt: patch.arrivedAt ? patch.arrivedAt.toISOString() : null }
        : {}),
      ...(patch.receivedAt !== undefined
        ? { receivedAt: patch.receivedAt ? patch.receivedAt.toISOString() : null }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.consignments.set(consignmentId, next);
    return this.hydrateConsignment(next);
  }

  async findInboundItemById(itemId: string): Promise<PersistedHubInboundItem | null> {
    const i = this.inboundItems.get(itemId);
    return i ? { ...i } : null;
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
  ): Promise<PersistedHubInboundItem> {
    const i = this.inboundItems.get(itemId);
    if (!i) throw new Error(`Inbound item ${itemId} not found`);
    const next = { ...i, ...patch };
    this.inboundItems.set(itemId, next);
    return { ...next };
  }

  async findReceivingByIdempotencyKey(key: string): Promise<PersistedHubReceivingRecord | null> {
    for (const r of this.receivingRecords.values()) {
      if (r.idempotencyKey === key) return { ...r };
    }
    return null;
  }

  async createReceivingRecord(
    input: Omit<PersistedHubReceivingRecord, 'id' | 'createdAt'>,
  ): Promise<PersistedHubReceivingRecord> {
    const r: PersistedHubReceivingRecord = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.receivingRecords.set(r.id, r);
    return { ...r };
  }

  private hydratePackage(p: PersistedHubConsolidationPackage): PersistedHubConsolidationPackage {
    let outbound: PersistedHubOutboundShipment | null = null;
    for (const o of this.outbounds.values()) {
      if (o.packageId === p.id) {
        outbound = { ...o };
        break;
      }
    }
    return { ...p, items: p.items.map((i) => ({ ...i })), outbound };
  }

  async findPackageById(packageId: string): Promise<PersistedHubConsolidationPackage | null> {
    const p = this.packages.get(packageId);
    return p ? this.hydratePackage(p) : null;
  }

  async findPackageByIdempotencyKey(
    key: string,
  ): Promise<PersistedHubConsolidationPackage | null> {
    for (const p of this.packages.values()) {
      if (p.idempotencyKey === key) return this.hydratePackage(p);
    }
    return null;
  }

  async listPackages(
    filter: { hubId?: string; orderGroupId?: string; status?: HubPackageStatus } = {},
  ): Promise<PersistedHubConsolidationPackage[]> {
    return Array.from(this.packages.values())
      .filter((p) => (!filter.hubId ? true : p.hubId === filter.hubId))
      .filter((p) => (!filter.orderGroupId ? true : p.orderGroupId === filter.orderGroupId))
      .filter((p) => (!filter.status ? true : p.status === filter.status))
      .map((p) => this.hydratePackage(p));
  }

  async createConsolidationPackage(input: {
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
  }): Promise<PersistedHubConsolidationPackage> {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const pkg: PersistedHubConsolidationPackage = {
      id,
      packageCode: input.packageCode,
      hubId: input.hubId,
      orderGroupId: input.orderGroupId,
      idempotencyKey: input.idempotencyKey,
      status: HubPackageStatus.CONSOLIDATED,
      weightGrams: input.weightGrams,
      lengthCm: input.lengthCm,
      widthCm: input.widthCm,
      heightCm: input.heightCm,
      packedByUserId: input.packedByUserId,
      items: input.items.map((item) => ({
        id: crypto.randomUUID(),
        packageId: id,
        ...item,
      })),
      outbound: null,
      createdAt: now,
      updatedAt: now,
    };
    this.packages.set(id, pkg);
    return this.hydratePackage(pkg);
  }

  async updatePackageStatus(
    packageId: string,
    status: HubPackageStatus,
  ): Promise<PersistedHubConsolidationPackage> {
    const p = this.packages.get(packageId);
    if (!p) throw new Error(`Package ${packageId} not found`);
    const next = { ...p, status, updatedAt: new Date().toISOString() };
    this.packages.set(packageId, next);
    return this.hydratePackage(next);
  }

  async findOutboundByPackageId(
    packageId: string,
  ): Promise<PersistedHubOutboundShipment | null> {
    for (const o of this.outbounds.values()) {
      if (o.packageId === packageId) return { ...o };
    }
    return null;
  }

  async createOutboundShipment(
    input: Omit<
      PersistedHubOutboundShipment,
      'id' | 'dispatchedAt' | 'deliveredAt' | 'returnedToHubAt'
    >,
  ): Promise<PersistedHubOutboundShipment> {
    const o: PersistedHubOutboundShipment = {
      id: crypto.randomUUID(),
      ...input,
      handoverMethod: input.handoverMethod as HubOutboundHandoverMethod,
      dispatchedAt: new Date().toISOString(),
      deliveredAt: null,
      returnedToHubAt: null,
    };
    this.outbounds.set(o.id, o);
    return { ...o };
  }

  async updateOutboundStatus(
    outboundId: string,
    status: HubPackageStatus,
    patch: Partial<{ deliveredAt: Date | null; returnedToHubAt: Date | null }> = {},
  ): Promise<PersistedHubOutboundShipment> {
    const o = this.outbounds.get(outboundId);
    if (!o) throw new Error(`Outbound ${outboundId} not found`);
    const next: PersistedHubOutboundShipment = {
      ...o,
      status,
      ...(patch.deliveredAt !== undefined
        ? { deliveredAt: patch.deliveredAt ? patch.deliveredAt.toISOString() : null }
        : {}),
      ...(patch.returnedToHubAt !== undefined
        ? { returnedToHubAt: patch.returnedToHubAt ? patch.returnedToHubAt.toISOString() : null }
        : {}),
    };
    this.outbounds.set(outboundId, next);
    return { ...next };
  }

  async listOutboundShipments(
    filter: { hubId?: string; orderGroupId?: string; status?: HubPackageStatus } = {},
  ): Promise<PersistedHubOutboundShipment[]> {
    return Array.from(this.outbounds.values())
      .filter((o) => (!filter.hubId ? true : o.hubId === filter.hubId))
      .filter((o) => (!filter.orderGroupId ? true : o.orderGroupId === filter.orderGroupId))
      .filter((o) => (!filter.status ? true : o.status === filter.status))
      .map((o) => ({ ...o }));
  }

  async createException(
    input: Omit<
      PersistedHubException,
      'id' | 'status' | 'resolutionNote' | 'resolvedById' | 'createdAt' | 'resolvedAt'
    >,
  ): Promise<PersistedHubException> {
    const e: PersistedHubException = {
      id: crypto.randomUUID(),
      ...input,
      status: 'OPEN',
      resolutionNote: null,
      resolvedById: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.exceptions.set(e.id, e);
    return { ...e };
  }

  async findExceptionById(exceptionId: string): Promise<PersistedHubException | null> {
    const e = this.exceptions.get(exceptionId);
    return e ? { ...e } : null;
  }

  async listExceptions(
    filter: { hubId?: string; status?: string } = {},
  ): Promise<PersistedHubException[]> {
    return Array.from(this.exceptions.values())
      .filter((e) => (!filter.hubId ? true : e.hubId === filter.hubId))
      .filter((e) => (!filter.status ? true : e.status === filter.status))
      .map((e) => ({ ...e }));
  }

  async resolveException(
    exceptionId: string,
    resolvedById: string,
    resolutionNote: string,
  ): Promise<PersistedHubException> {
    const e = this.exceptions.get(exceptionId);
    if (!e) throw new Error(`Exception ${exceptionId} not found`);
    const next: PersistedHubException = {
      ...e,
      status: 'RESOLVED',
      resolvedById,
      resolutionNote,
      resolvedAt: new Date().toISOString(),
    };
    this.exceptions.set(exceptionId, next);
    return { ...next };
  }

  async createCustodyAuditLog(
    input: Omit<PersistedHubCustodyAuditLog, 'id' | 'createdAt'>,
  ): Promise<PersistedHubCustodyAuditLog> {
    const log: PersistedHubCustodyAuditLog = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.custodyLogs.unshift(log);
    return { ...log };
  }

  async listCustodyAuditLogs(
    filter: { hubId?: string; entityType?: string; entityId?: string } = {},
  ): Promise<PersistedHubCustodyAuditLog[]> {
    return this.custodyLogs
      .filter((l) => (!filter.hubId ? true : l.hubId === filter.hubId))
      .filter((l) => (!filter.entityType ? true : l.entityType === filter.entityType))
      .filter((l) => (!filter.entityId ? true : l.entityId === filter.entityId))
      .map((l) => ({ ...l }));
  }
}
