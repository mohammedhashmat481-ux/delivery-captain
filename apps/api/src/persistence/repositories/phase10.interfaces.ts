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
import { PersistenceTx } from './interfaces';

export interface PersistedHub {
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
  eligibleCategories: BusinessCategory[];
  allowPerishables: boolean;
  maxDailyConsignments: number;
  maxDailyPackages: number;
  operatingHoursText: string;
  receivingEnabled: boolean;
  dispatchEnabled: boolean;
  status: HubStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedHubStaffAssignment {
  id: string;
  hubId: string;
  userId: string;
  hubRole: RoleCode;
  isActive: boolean;
  createdAt: string;
}

export interface PersistedHubInboundItem {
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
  custodyState: HubCustodyState;
  issueNote: string | null;
}

export interface PersistedHubInboundConsignment {
  id: string;
  consignmentCode: string;
  hubId: string;
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  sellerBranchId: string | null;
  category: BusinessCategory;
  isPerishable: boolean;
  status: HubInboundStatus;
  custodyState: HubCustodyState;
  pickupInstructions: string | null;
  pickupRef: string | null;
  receivingCompleted: boolean;
  arrivedAt: string | null;
  receivedAt: string | null;
  items: PersistedHubInboundItem[];
  createdAt: string;
  updatedAt: string;
}

export interface PersistedHubReceivingRecord {
  id: string;
  consignmentId: string;
  hubId: string;
  idempotencyKey: string;
  receivedById: string;
  outcome: string;
  evidenceRef: string | null;
  packagingNote: string | null;
  summaryJson: Record<string, unknown>;
  createdAt: string;
}

export interface PersistedHubPackageItem {
  id: string;
  packageId: string;
  inboundItemId: string;
  sellerOrderId: string;
  sellerId: string;
  productName: string;
  quantity: number;
}

export interface PersistedHubConsolidationPackage {
  id: string;
  packageCode: string;
  hubId: string;
  orderGroupId: string;
  idempotencyKey: string;
  status: HubPackageStatus;
  weightGrams: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  packedByUserId: string;
  items: PersistedHubPackageItem[];
  outbound: PersistedHubOutboundShipment | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedHubOutboundShipment {
  id: string;
  packageId: string;
  hubId: string;
  orderGroupId: string;
  idempotencyKey: string;
  handoverMethod: HubOutboundHandoverMethod;
  handoverRef: string;
  carrierCode: string | null;
  riderProfileId: string | null;
  status: HubPackageStatus;
  dispatchedById: string;
  isMockHandover: boolean;
  dispatchedAt: string;
  deliveredAt: string | null;
  returnedToHubAt: string | null;
  note: string | null;
}

export interface PersistedHubException {
  id: string;
  exceptionCode: string;
  hubId: string;
  exceptionType: HubExceptionType;
  status: string;
  consignmentId: string | null;
  packageId: string | null;
  reason: string;
  evidenceRef: string | null;
  resolutionNote: string | null;
  reportedById: string;
  resolvedById: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface PersistedHubCustodyAuditLog {
  id: string;
  hubId: string;
  actorUserId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  previousState: string | null;
  newState: string | null;
  reason: string | null;
  evidenceRef: string | null;
  createdAt: string;
}

export interface IPhase10HubRepository {
  // Hubs & Staff
  createHub(
    input: Omit<PersistedHub, 'id' | 'status' | 'createdAt' | 'updatedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedHub>;
  findHubById(hubId: string, tx?: PersistenceTx): Promise<PersistedHub | null>;
  findHubByCode(hubCode: string, tx?: PersistenceTx): Promise<PersistedHub | null>;
  listHubs(filter?: { status?: HubStatus; city?: string }): Promise<PersistedHub[]>;
  updateHubStatus(hubId: string, status: HubStatus, tx?: PersistenceTx): Promise<PersistedHub>;

  assignStaff(
    hubId: string,
    userId: string,
    hubRole: RoleCode,
    tx?: PersistenceTx,
  ): Promise<PersistedHubStaffAssignment>;
  listStaffByHub(hubId: string): Promise<PersistedHubStaffAssignment[]>;
  findActiveStaffAssignment(
    hubId: string,
    userId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubStaffAssignment | null>;

  // Inbound Consignments & Receiving QC
  createConsignment(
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
  ): Promise<PersistedHubInboundConsignment>;
  findConsignmentById(
    consignmentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubInboundConsignment | null>;
  findConsignmentBySellerOrderId(
    sellerOrderId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubInboundConsignment | null>;
  listConsignments(filter?: {
    hubId?: string;
    sellerId?: string;
    orderGroupId?: string;
    status?: HubInboundStatus;
  }): Promise<PersistedHubInboundConsignment[]>;
  updateConsignment(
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
  ): Promise<PersistedHubInboundConsignment>;
  findInboundItemById(itemId: string, tx?: PersistenceTx): Promise<PersistedHubInboundItem | null>;
  updateInboundItem(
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
  ): Promise<PersistedHubInboundItem>;
  findReceivingByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubReceivingRecord | null>;
  createReceivingRecord(
    input: Omit<PersistedHubReceivingRecord, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubReceivingRecord>;

  // Consolidation Packages & Outbound Shipments
  findPackageById(
    packageId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubConsolidationPackage | null>;
  findPackageByIdempotencyKey(
    key: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubConsolidationPackage | null>;
  listPackages(filter?: {
    hubId?: string;
    orderGroupId?: string;
    status?: HubPackageStatus;
  }): Promise<PersistedHubConsolidationPackage[]>;
  createConsolidationPackage(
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
  ): Promise<PersistedHubConsolidationPackage>;
  updatePackageStatus(
    packageId: string,
    status: HubPackageStatus,
    tx?: PersistenceTx,
  ): Promise<PersistedHubConsolidationPackage>;
  findOutboundByPackageId(
    packageId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubOutboundShipment | null>;
  createOutboundShipment(
    input: Omit<PersistedHubOutboundShipment, 'id' | 'dispatchedAt' | 'deliveredAt' | 'returnedToHubAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubOutboundShipment>;
  updateOutboundStatus(
    outboundId: string,
    status: HubPackageStatus,
    patch?: Partial<{ deliveredAt: Date | null; returnedToHubAt: Date | null }>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubOutboundShipment>;
  listOutboundShipments(filter?: {
    hubId?: string;
    orderGroupId?: string;
    status?: HubPackageStatus;
  }): Promise<PersistedHubOutboundShipment[]>;

  // Exceptions & Custody Audit Logs
  createException(
    input: Omit<PersistedHubException, 'id' | 'status' | 'resolutionNote' | 'resolvedById' | 'createdAt' | 'resolvedAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubException>;
  findExceptionById(exceptionId: string, tx?: PersistenceTx): Promise<PersistedHubException | null>;
  listExceptions(filter?: { hubId?: string; status?: string }): Promise<PersistedHubException[]>;
  resolveException(
    exceptionId: string,
    resolvedById: string,
    resolutionNote: string,
    tx?: PersistenceTx,
  ): Promise<PersistedHubException>;

  createCustodyAuditLog(
    input: Omit<PersistedHubCustodyAuditLog, 'id' | 'createdAt'>,
    tx?: PersistenceTx,
  ): Promise<PersistedHubCustodyAuditLog>;
  listCustodyAuditLogs(filter?: {
    hubId?: string;
    entityType?: string;
    entityId?: string;
  }): Promise<PersistedHubCustodyAuditLog[]>;
}

export const PHASE10_HUB_REPOSITORY = Symbol('DC_PHASE10_HUB_REPOSITORY');
