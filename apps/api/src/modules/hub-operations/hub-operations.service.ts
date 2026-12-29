import crypto from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BusinessCategory,
  HubCustodyState,
  HubExceptionType,
  HubInboundStatus,
  HubOutboundHandoverMethod,
  HubPackageStatus,
  HubStatus,
  PermissionCode,
  RoleCode,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  CHECKOUT_ORDER_REPOSITORY,
  ICheckoutOrderRepository,
} from '../../persistence/repositories/phase4.interfaces';
import {
  IPhase10HubRepository,
  PHASE10_HUB_REPOSITORY,
} from '../../persistence/repositories/phase10.interfaces';
import { AuditService } from '../audit/audit.module';

const ALLOWED_INBOUND_TRANSITIONS: Record<HubInboundStatus, ReadonlySet<HubInboundStatus>> = {
  [HubInboundStatus.CREATED]: new Set([
    HubInboundStatus.AWAITING_SELLER_PREPARATION,
    HubInboundStatus.READY_FOR_PICKUP,
    HubInboundStatus.EXCEPTION,
  ]),
  [HubInboundStatus.AWAITING_SELLER_PREPARATION]: new Set([
    HubInboundStatus.READY_FOR_PICKUP,
    HubInboundStatus.EXCEPTION,
  ]),
  [HubInboundStatus.READY_FOR_PICKUP]: new Set([
    HubInboundStatus.PICKUP_ASSIGNED,
    HubInboundStatus.PICKED_UP,
    HubInboundStatus.EXCEPTION,
  ]),
  [HubInboundStatus.PICKUP_ASSIGNED]: new Set([
    HubInboundStatus.PICKED_UP,
    HubInboundStatus.EXCEPTION,
  ]),
  [HubInboundStatus.PICKED_UP]: new Set([
    HubInboundStatus.IN_TRANSIT_TO_HUB,
    HubInboundStatus.ARRIVED_AT_HUB,
    HubInboundStatus.EXCEPTION,
  ]),
  [HubInboundStatus.IN_TRANSIT_TO_HUB]: new Set([
    HubInboundStatus.ARRIVED_AT_HUB,
    HubInboundStatus.EXCEPTION,
  ]),
  [HubInboundStatus.ARRIVED_AT_HUB]: new Set([
    HubInboundStatus.RECEIVING_IN_PROGRESS,
    HubInboundStatus.EXCEPTION,
  ]),
  [HubInboundStatus.RECEIVING_IN_PROGRESS]: new Set([
    HubInboundStatus.RECEIVED,
    HubInboundStatus.PARTIALLY_RECEIVED,
    HubInboundStatus.REJECTED,
    HubInboundStatus.EXCEPTION,
  ]),
  [HubInboundStatus.RECEIVED]: new Set(),
  [HubInboundStatus.PARTIALLY_RECEIVED]: new Set([HubInboundStatus.EXCEPTION]),
  [HubInboundStatus.REJECTED]: new Set([HubInboundStatus.EXCEPTION]),
  [HubInboundStatus.EXCEPTION]: new Set([
    HubInboundStatus.READY_FOR_PICKUP,
    HubInboundStatus.ARRIVED_AT_HUB,
    HubInboundStatus.REJECTED,
  ]),
};

const ALLOWED_PACKAGE_TRANSITIONS: Record<HubPackageStatus, ReadonlySet<HubPackageStatus>> = {
  [HubPackageStatus.CONSOLIDATION_PENDING]: new Set([HubPackageStatus.CONSOLIDATED]),
  [HubPackageStatus.CONSOLIDATED]: new Set([
    HubPackageStatus.PACKED,
    HubPackageStatus.DISPATCH_READY,
  ]),
  [HubPackageStatus.PACKED]: new Set([
    HubPackageStatus.AWAITING_DISPATCH,
    HubPackageStatus.DISPATCH_READY,
  ]),
  [HubPackageStatus.AWAITING_DISPATCH]: new Set([HubPackageStatus.DISPATCH_READY]),
  [HubPackageStatus.DISPATCH_READY]: new Set([HubPackageStatus.DISPATCHED]),
  [HubPackageStatus.DISPATCHED]: new Set([
    HubPackageStatus.IN_TRANSIT,
    HubPackageStatus.OUT_FOR_DELIVERY,
    HubPackageStatus.DELIVERED,
    HubPackageStatus.DELIVERY_EXCEPTION,
    HubPackageStatus.RETURN_INITIATED,
  ]),
  [HubPackageStatus.IN_TRANSIT]: new Set([
    HubPackageStatus.OUT_FOR_DELIVERY,
    HubPackageStatus.DELIVERED,
    HubPackageStatus.DELIVERY_EXCEPTION,
    HubPackageStatus.RETURN_INITIATED,
  ]),
  [HubPackageStatus.OUT_FOR_DELIVERY]: new Set([
    HubPackageStatus.DELIVERED,
    HubPackageStatus.DELIVERY_EXCEPTION,
    HubPackageStatus.RETURN_INITIATED,
  ]),
  [HubPackageStatus.DELIVERY_EXCEPTION]: new Set([
    HubPackageStatus.OUT_FOR_DELIVERY,
    HubPackageStatus.RETURN_INITIATED,
    HubPackageStatus.RETURNED_TO_HUB,
  ]),
  [HubPackageStatus.RETURN_INITIATED]: new Set([HubPackageStatus.RETURNED_TO_HUB]),
  [HubPackageStatus.DELIVERED]: new Set(),
  [HubPackageStatus.RETURNED_TO_HUB]: new Set(),
};

@Injectable()
export class HubOperationsService {
  constructor(
    @Inject(PHASE10_HUB_REPOSITORY) private readonly repo: IPhase10HubRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY) private readonly orderRepo: ICheckoutOrderRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async assertHubAccess(principal: AuthenticatedPrincipal, hubId?: string): Promise<void> {
    if (
      principal.roles.includes(RoleCode.SUPER_ADMIN) ||
      principal.permissions.includes(PermissionCode.HUB_ADMIN_MANAGE)
    ) {
      return;
    }
    if (!hubId) {
      throw new ForbiddenException({
        code: 'HUB_SCOPE_REQUIRED',
        message: 'Non-admin hub staff must specify an assigned hubId.',
      });
    }
    const assignment = await this.repo.findActiveStaffAssignment(hubId, principal.sub);
    if (!assignment) {
      throw new ForbiddenException({
        code: 'CROSS_HUB_ACCESS_DENIED',
        message: 'You are not assigned to operate on this hub.',
      });
    }
  }

  /* ============================================================================
   * 1. HUB MANAGEMENT & STAFF ASSIGNMENTS
   * ============================================================================ */

  async createHub(
    principal: AuthenticatedPrincipal,
    body: {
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
    },
  ) {
    if (await this.repo.findHubByCode(body.hubCode)) {
      throw new ConflictException({
        code: 'DUPLICATE_HUB_CODE',
        message: `Hub code '${body.hubCode}' already exists.`,
      });
    }
    return this.txManager.runInTransaction(async (tx) => {
      const hub = await this.repo.createHub(body, tx);
      await this.repo.createCustodyAuditLog(
        {
          hubId: hub.id,
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'ADMIN',
          action: 'HUB_CREATED',
          entityType: 'Hub',
          entityId: hub.id,
          previousState: null,
          newState: HubStatus.DRAFT,
          reason: `Created hub ${hub.hubCode}`,
          evidenceRef: null,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'HUB_CREATED',
          resourceType: 'Hub',
          resourceId: hub.id,
          afterJson: { hubCode: hub.hubCode, city: hub.city, status: hub.status },
        },
        tx,
      );
      return { hub };
    });
  }

  async listHubs(principal: AuthenticatedPrincipal, query: Record<string, unknown> = {}) {
    const status =
      typeof query.status === 'string' &&
      Object.values(HubStatus).includes(query.status as HubStatus)
        ? (query.status as HubStatus)
        : undefined;
    const city = typeof query.city === 'string' && query.city.trim() ? query.city.trim() : undefined;
    const hubs = await this.repo.listHubs({ status, city });
    // OPEN-011 fix: scope non-admin hub staff strictly to hubs with active staff assignment
    const isGlobalHubAdmin =
      principal.roles.includes(RoleCode.SUPER_ADMIN) ||
      principal.permissions.includes(PermissionCode.HUB_ADMIN_MANAGE);
    if (isGlobalHubAdmin) {
      return { hubs };
    }
    const assignments = await Promise.all(
      hubs.map((hub) => this.repo.findActiveStaffAssignment(hub.id, principal.sub)),
    );
    return { hubs: hubs.filter((_hub, idx) => Boolean(assignments[idx])) };
  }

  async updateHubStatus(
    principal: AuthenticatedPrincipal,
    hubId: string,
    body: { status: HubStatus; reason: string },
  ) {
    const existing = await this.repo.findHubById(hubId);
    if (!existing) throw new NotFoundException({ code: 'HUB_NOT_FOUND', message: 'Hub not found.' });
    return this.txManager.runInTransaction(async (tx) => {
      const hub = await this.repo.updateHubStatus(hubId, body.status, tx);
      await this.repo.createCustodyAuditLog(
        {
          hubId,
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'ADMIN',
          action: 'HUB_STATUS_UPDATED',
          entityType: 'Hub',
          entityId: hubId,
          previousState: existing.status,
          newState: body.status,
          reason: body.reason,
          evidenceRef: null,
        },
        tx,
      );
      return { hub };
    });
  }

  async assignHubStaff(
    principal: AuthenticatedPrincipal,
    hubId: string,
    body: { userId: string; hubRole: RoleCode },
  ) {
    const hub = await this.repo.findHubById(hubId);
    if (!hub) throw new NotFoundException({ code: 'HUB_NOT_FOUND', message: 'Hub not found.' });
    const assignment = await this.repo.assignStaff(hubId, body.userId, body.hubRole);
    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles.join(','),
      action: 'HUB_STAFF_ASSIGNED',
      resourceType: 'HubStaffAssignment',
      resourceId: assignment.id,
      afterJson: { hubId, userId: body.userId, hubRole: body.hubRole },
    });
    return { assignment };
  }

  async listHubStaff(principal: AuthenticatedPrincipal, hubId: string) {
    await this.assertHubAccess(principal, hubId);
    const staff = await this.repo.listStaffByHub(hubId);
    return { staff };
  }

  async getHubDashboard(principal: AuthenticatedPrincipal, hubId?: string) {
    await this.assertHubAccess(principal, hubId);
    const [hubs, consignments, packages, exceptions, outbounds] = await Promise.all([
      this.repo.listHubs(),
      this.repo.listConsignments(hubId ? { hubId } : {}),
      this.repo.listPackages(hubId ? { hubId } : {}),
      this.repo.listExceptions(hubId ? { hubId } : {}),
      this.repo.listOutboundShipments(hubId ? { hubId } : {}),
    ]);
    return {
      activeHubs: hubs.filter((h) => h.status === HubStatus.ACTIVE).length,
      totalHubs: hubs.length,
      inboundConsignments: consignments.length,
      awaitingReceiving: consignments.filter(
        (c) =>
          c.status === HubInboundStatus.ARRIVED_AT_HUB ||
          c.status === HubInboundStatus.RECEIVING_IN_PROGRESS,
      ).length,
      receivingExceptions: exceptions.filter((e) => e.status === 'OPEN').length,
      itemsAwaitingSorting: consignments.reduce(
        (sum, c) =>
          sum +
          c.items.reduce(
            (isum, i) =>
              i.custodyState === HubCustodyState.ACCEPTED_IN_HUB_CUSTODY
                ? isum + Math.max(0, i.acceptedQty - i.allocatedQty)
                : isum,
            0,
          ),
        0,
      ),
      consolidationPending: packages.filter(
        (p) => p.status === HubPackageStatus.CONSOLIDATION_PENDING,
      ).length,
      packagesReadyForDispatch: packages.filter(
        (p) =>
          p.status === HubPackageStatus.CONSOLIDATED ||
          p.status === HubPackageStatus.PACKED ||
          p.status === HubPackageStatus.DISPATCH_READY,
      ).length,
      outboundShipments: outbounds.length,
    };
  }

  /* ============================================================================
   * 2. HUB FULFILMENT ELIGIBILITY POLICY
   * ============================================================================ */

  async checkEligibility(input: {
    hubId: string;
    sellerId: string;
    category: BusinessCategory;
    dropPincode: string;
    isPerishable: boolean;
    sellerHubOptIn: boolean;
  }) {
    const reasons: string[] = [];
    const hub = await this.repo.findHubById(input.hubId);
    if (!hub) {
      return { eligible: false, reasons: ['HUB_NOT_FOUND'] };
    }
    if (hub.status !== HubStatus.ACTIVE) {
      reasons.push(`HUB_NOT_ACTIVE:${hub.status}`);
    }
    if (!input.sellerHubOptIn) {
      reasons.push('SELLER_NOT_OPTED_IN_FOR_HUB');
    }
    if (input.category === BusinessCategory.FOOD) {
      reasons.push('FOOD_MUST_USE_INSTANT_DELIVERY');
    }
    if (input.isPerishable && !hub.allowPerishables) {
      reasons.push('PERISHABLES_NOT_SUPPORTED_BY_HUB');
    }
    if (!hub.eligibleCategories.includes(input.category)) {
      reasons.push(`CATEGORY_NOT_ENABLED_AT_HUB:${input.category}`);
    }
    if (!hub.servicePincodes.includes(input.dropPincode)) {
      reasons.push(`DROP_PINCODE_OUTSIDE_HUB_SERVICE_AREA:${input.dropPincode}`);
    }
    const todaysConsignments = (await this.repo.listConsignments({ hubId: hub.id })).length;
    if (todaysConsignments >= hub.maxDailyConsignments) {
      reasons.push('HUB_DAILY_CAPACITY_REACHED');
    }
    return {
      eligible: reasons.length === 0,
      hubId: hub.id,
      hubCode: hub.hubCode,
      reasons,
      routingNote:
        'Mode C hub fulfilment is opt-in only. Modes A, B, and D continue operating normally.',
    };
  }

  /* ============================================================================
   * 3. INBOUND CONSIGNMENTS & RECEIVING QUALITY CHECKS
   * ============================================================================ */

  async createInboundConsignment(
    principal: AuthenticatedPrincipal,
    body: {
      hubId: string;
      orderGroupId: string;
      sellerOrderId: string;
      sellerId: string;
      sellerBranchId?: string;
      category: BusinessCategory;
      isPerishable: boolean;
      pickupInstructions?: string;
      items: Array<{
        productId: string;
        variantId: string;
        productName: string;
        expectedQty: number;
      }>;
    },
  ) {
    const orderGroup = await this.orderRepo.findOrderGroupById(body.orderGroupId);
    if (!orderGroup) {
      throw new NotFoundException({
        code: 'ORDER_GROUP_NOT_FOUND',
        message: `Order group ${body.orderGroupId} not found.`,
      });
    }
    const matchingSellerOrder = orderGroup.sellerOrders.find(
      (so) => so.id === body.sellerOrderId && so.sellerId === body.sellerId,
    );
    if (!matchingSellerOrder) {
      throw new BadRequestException({
        code: 'ORDER_SELLER_MISMATCH',
        message: `Seller order ${body.sellerOrderId} for seller ${body.sellerId} does not belong to order group ${body.orderGroupId}.`,
      });
    }
    const elig = await this.checkEligibility({
      hubId: body.hubId,
      sellerId: body.sellerId,
      category: body.category,
      dropPincode: orderGroup.deliveryPincode,
      isPerishable: body.isPerishable,
      sellerHubOptIn: true,
    });
    if (!elig.eligible) {
      throw new BadRequestException({
        code: 'INELIGIBLE_FOR_HUB_FULFILMENT',
        message: `Order cannot be routed to hub: ${elig.reasons.join(', ')}`,
      });
    }
    if (await this.repo.findConsignmentBySellerOrderId(body.sellerOrderId)) {
      throw new ConflictException({
        code: 'CONSIGNMENT_ALREADY_EXISTS',
        message: `Inbound consignment already exists for seller order ${body.sellerOrderId}.`,
      });
    }

    const code = `HUB-IN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    return this.txManager.runInTransaction(async (tx) => {
      const consignment = await this.repo.createConsignment(
        {
          consignmentCode: code,
          hubId: body.hubId,
          orderGroupId: body.orderGroupId,
          sellerOrderId: body.sellerOrderId,
          sellerId: body.sellerId,
          sellerBranchId: body.sellerBranchId ?? null,
          category: body.category,
          isPerishable: body.isPerishable,
          pickupInstructions: body.pickupInstructions ?? null,
          items: body.items,
        },
        tx,
      );
      await this.repo.createCustodyAuditLog(
        {
          hubId: body.hubId,
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'ADMIN',
          action: 'INBOUND_CONSIGNMENT_CREATED',
          entityType: 'HubInboundConsignment',
          entityId: consignment.id,
          previousState: null,
          newState: HubCustodyState.SELLER_OWNED_AT_SELLER,
          reason: `Consignment ${code} created (ownership remains with seller)`,
          evidenceRef: null,
        },
        tx,
      );
      return { consignment };
    });
  }

  async transitionInboundConsignment(
    principal: AuthenticatedPrincipal,
    consignmentId: string,
    body: { toStatus: HubInboundStatus; note?: string; pickupRef?: string },
    sellerScoped = false,
  ) {
    const c = await this.repo.findConsignmentById(consignmentId);
    if (!c) {
      throw new NotFoundException({ code: 'CONSIGNMENT_NOT_FOUND', message: 'Consignment not found.' });
    }
    if (sellerScoped) {
      if (!principal.sellerId || principal.sellerId !== c.sellerId) {
        throw new ForbiddenException({
          code: 'SELLER_TENANT_MISMATCH',
          message: 'You are not authorized to update another seller consignment.',
        });
      }
      if (
        body.toStatus !== HubInboundStatus.AWAITING_SELLER_PREPARATION &&
        body.toStatus !== HubInboundStatus.READY_FOR_PICKUP
      ) {
        throw new ForbiddenException({
          code: 'SELLER_STATUS_TRANSITION_FORBIDDEN',
          message: 'Sellers may only update preparation / ready-for-pickup inbound statuses.',
        });
      }
    } else {
      await this.assertHubAccess(principal, c.hubId);
    }

    if (
      body.toStatus === HubInboundStatus.RECEIVED ||
      body.toStatus === HubInboundStatus.PARTIALLY_RECEIVED
    ) {
      throw new BadRequestException({
        code: 'USE_RECEIVING_QC_ENDPOINT',
        message: 'Consignments can only be marked RECEIVED via explicit receiving QC confirmation.',
      });
    }

    const allowed = ALLOWED_INBOUND_TRANSITIONS[c.status];
    if (!allowed.has(body.toStatus)) {
      throw new ConflictException({
        code: 'INVALID_INBOUND_TRANSITION',
        message: `Cannot transition consignment from ${c.status} to ${body.toStatus}.`,
      });
    }

    let custodyState = c.custodyState;
    if (
      body.toStatus === HubInboundStatus.PICKED_UP ||
      body.toStatus === HubInboundStatus.IN_TRANSIT_TO_HUB
    ) {
      custodyState = HubCustodyState.IN_TRANSIT_TO_HUB;
    }

    return this.txManager.runInTransaction(async (tx) => {
      const updated = await this.repo.updateConsignment(
        c.id,
        {
          status: body.toStatus,
          custodyState,
          ...(body.pickupRef ? { pickupRef: body.pickupRef } : {}),
          ...(body.toStatus === HubInboundStatus.ARRIVED_AT_HUB ? { arrivedAt: new Date() } : {}),
        },
        tx,
      );
      await this.repo.createCustodyAuditLog(
        {
          hubId: c.hubId,
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'STAFF',
          action: 'INBOUND_STATUS_CHANGED',
          entityType: 'HubInboundConsignment',
          entityId: c.id,
          previousState: c.status,
          newState: body.toStatus,
          reason: body.note ?? null,
          evidenceRef: body.pickupRef ?? null,
        },
        tx,
      );
      return { consignment: updated };
    });
  }

  async submitReceivingQc(
    principal: AuthenticatedPrincipal,
    consignmentId: string,
    body: {
      idempotencyKey: string;
      evidenceRef?: string;
      packagingNote?: string;
      items: Array<{
        inboundItemId: string;
        receivedQty: number;
        acceptedQty: number;
        damagedQty: number;
        missingQty: number;
        rejectedQty: number;
        incorrectItem: boolean;
        issueNote?: string;
      }>;
    },
  ) {
    const existingRecord = await this.repo.findReceivingByIdempotencyKey(body.idempotencyKey);
    if (existingRecord) {
      const c = await this.repo.findConsignmentById(consignmentId);
      return { duplicatePrevented: true, receivingRecord: existingRecord, consignment: c };
    }

    const c = await this.repo.findConsignmentById(consignmentId);
    if (!c) throw new NotFoundException({ code: 'CONSIGNMENT_NOT_FOUND', message: 'Consignment not found.' });
    await this.assertHubAccess(principal, c.hubId);

    const hub = await this.repo.findHubById(c.hubId);
    if (!hub || !hub.receivingEnabled || hub.status !== HubStatus.ACTIVE) {
      throw new ConflictException({
        code: 'HUB_RECEIVING_DISABLED',
        message: 'Hub is not active or receiving is disabled.',
      });
    }
    if (c.receivingCompleted) {
      throw new ConflictException({
        code: 'CONSIGNMENT_ALREADY_RECEIVED',
        message: 'Receiving QC has already been completed for this consignment.',
      });
    }
    if (
      c.status !== HubInboundStatus.ARRIVED_AT_HUB &&
      c.status !== HubInboundStatus.RECEIVING_IN_PROGRESS
    ) {
      throw new ConflictException({
        code: 'CONSIGNMENT_NOT_ARRIVED',
        message: `Consignment must arrive at hub before receiving QC (current status: ${c.status}).`,
      });
    }

    let anyAccepted = false;
    let anyDiscrepancy = false;

    for (const qc of body.items) {
      const item = c.items.find((i) => i.id === qc.inboundItemId);
      if (!item) {
        throw new BadRequestException({
          code: 'INVALID_INBOUND_ITEM',
          message: `Inbound item ${qc.inboundItemId} does not belong to consignment ${c.consignmentCode}.`,
        });
      }
      if (qc.receivedQty > item.expectedQty) {
        throw new BadRequestException({
          code: 'QUANTITY_EXCEEDS_EXPECTED',
          message: `Received quantity (${qc.receivedQty}) exceeds expected quantity (${item.expectedQty}) for ${item.productName}.`,
        });
      }
      if (qc.acceptedQty + qc.damagedQty + qc.rejectedQty > qc.receivedQty) {
        throw new BadRequestException({
          code: 'INVALID_QC_BREAKDOWN',
          message: `Accepted + damaged + rejected exceeds received quantity for ${item.productName}.`,
        });
      }
      if (qc.acceptedQty > 0) anyAccepted = true;
      if (
        qc.damagedQty > 0 ||
        qc.missingQty > 0 ||
        qc.rejectedQty > 0 ||
        qc.incorrectItem ||
        qc.acceptedQty < item.expectedQty
      ) {
        anyDiscrepancy = true;
      }
    }

    const finalStatus = !anyAccepted
      ? HubInboundStatus.REJECTED
      : anyDiscrepancy
        ? HubInboundStatus.PARTIALLY_RECEIVED
        : HubInboundStatus.RECEIVED;

    const finalCustody = !anyAccepted
      ? HubCustodyState.REJECTED_AT_RECEIVING
      : HubCustodyState.ACCEPTED_IN_HUB_CUSTODY;

    return this.txManager.runInTransaction(async (tx) => {
      for (const qc of body.items) {
        const itemCustody =
          qc.acceptedQty > 0
            ? HubCustodyState.ACCEPTED_IN_HUB_CUSTODY
            : HubCustodyState.REJECTED_AT_RECEIVING;
        await this.repo.updateInboundItem(
          qc.inboundItemId,
          {
            receivedQty: qc.receivedQty,
            acceptedQty: qc.acceptedQty,
            damagedQty: qc.damagedQty,
            missingQty: qc.missingQty,
            rejectedQty: qc.rejectedQty,
            custodyState: itemCustody,
            issueNote: qc.issueNote ?? null,
          },
          tx,
        );

        if (qc.damagedQty > 0 || qc.missingQty > 0 || qc.incorrectItem || qc.rejectedQty > 0) {
          const exType = qc.damagedQty > 0
            ? HubExceptionType.ITEM_DAMAGED
            : qc.missingQty > 0
              ? HubExceptionType.ITEM_MISSING
              : qc.incorrectItem
                ? HubExceptionType.INCORRECT_ITEM
                : HubExceptionType.RECEIVING_REJECTED;
          await this.repo.createException(
            {
              exceptionCode: `HUB-EX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
              hubId: c.hubId,
              exceptionType: exType,
              consignmentId: c.id,
              packageId: null,
              reason: qc.issueNote ?? `Receiving discrepancy (${exType})`,
              evidenceRef: body.evidenceRef ?? null,
              reportedById: principal.sub,
            },
            tx,
          );
        }
      }

      const rec = await this.repo.createReceivingRecord(
        {
          consignmentId: c.id,
          hubId: c.hubId,
          idempotencyKey: body.idempotencyKey,
          receivedById: principal.sub,
          outcome: finalStatus,
          evidenceRef: body.evidenceRef ?? null,
          packagingNote: body.packagingNote ?? null,
          summaryJson: { itemCount: body.items.length, anyDiscrepancy },
        },
        tx,
      );

      const updated = await this.repo.updateConsignment(
        c.id,
        {
          status: finalStatus,
          custodyState: finalCustody,
          receivingCompleted: true,
          receivedAt: new Date(),
        },
        tx,
      );

      await this.repo.createCustodyAuditLog(
        {
          hubId: c.hubId,
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'HUB_RECEIVING_STAFF',
          action: 'INBOUND_RECEIVING_COMPLETED',
          entityType: 'HubInboundConsignment',
          entityId: c.id,
          previousState: c.status,
          newState: finalStatus,
          reason: body.packagingNote ?? 'Receiving QC recorded (seller ownership retained)',
          evidenceRef: body.evidenceRef ?? null,
        },
        tx,
      );

      return { duplicatePrevented: false, receivingRecord: rec, consignment: updated };
    });
  }

  /* ============================================================================
   * 4. SORTING & MULTI-SELLER CONSOLIDATION (Same CustomerOrderGroup Only)
   * ============================================================================ */

  async createConsolidationPackage(
    principal: AuthenticatedPrincipal,
    body: {
      hubId: string;
      orderGroupId: string;
      idempotencyKey: string;
      weightGrams?: number;
      lengthCm?: number;
      widthCm?: number;
      heightCm?: number;
      items: Array<{ inboundItemId: string; quantity: number }>;
    },
  ) {
    const existing = await this.repo.findPackageByIdempotencyKey(body.idempotencyKey);
    if (existing) {
      return { duplicatePrevented: true, package: existing };
    }
    await this.assertHubAccess(principal, body.hubId);

    const validatedItems: Array<{
      inboundItemId: string;
      sellerOrderId: string;
      sellerId: string;
      productName: string;
      quantity: number;
      nextAllocated: number;
    }> = [];

    for (const reqItem of body.items) {
      const item = await this.repo.findInboundItemById(reqItem.inboundItemId);
      if (!item) {
        throw new NotFoundException({
          code: 'INBOUND_ITEM_NOT_FOUND',
          message: `Inbound item ${reqItem.inboundItemId} not found.`,
        });
      }
      const consignment = await this.repo.findConsignmentById(item.consignmentId);
      if (!consignment || consignment.hubId !== body.hubId) {
        throw new ForbiddenException({
          code: 'CROSS_HUB_ITEM_BLOCKED',
          message: 'Cannot consolidate items belonging to a different hub.',
        });
      }
      if (item.orderGroupId !== body.orderGroupId) {
        throw new BadRequestException({
          code: 'CROSS_ORDER_CONSOLIDATION_BLOCKED',
          message: 'Items from different customer order groups can NEVER be consolidated together.',
        });
      }
      if (
        consignment.category === BusinessCategory.FOOD ||
        (consignment.isPerishable && !(await this.repo.findHubById(body.hubId))?.allowPerishables)
      ) {
        throw new BadRequestException({
          code: 'INELIGIBLE_ITEM_FOR_CONSOLIDATION',
          message: 'Food or unsupported perishable items cannot be consolidated.',
        });
      }
      if (
        item.custodyState !== HubCustodyState.ACCEPTED_IN_HUB_CUSTODY &&
        item.custodyState !== HubCustodyState.ALLOCATED_TO_CONSOLIDATION
      ) {
        throw new ConflictException({
          code: 'ITEM_NOT_ACCEPTED_IN_CUSTODY',
          message: `Item ${item.productName} is not accepted into hub custody (${item.custodyState}).`,
        });
      }
      const remaining = item.acceptedQty - item.allocatedQty;
      if (reqItem.quantity > remaining) {
        throw new BadRequestException({
          code: 'CONSOLIDATION_QTY_EXCEEDS_AVAILABLE',
          message: `Requested ${reqItem.quantity} exceeds remaining accepted qty (${remaining}) for ${item.productName}.`,
        });
      }
      validatedItems.push({
        inboundItemId: item.id,
        sellerOrderId: item.sellerOrderId,
        sellerId: item.sellerId,
        productName: item.productName,
        quantity: reqItem.quantity,
        nextAllocated: item.allocatedQty + reqItem.quantity,
      });
    }

    const pkgCode = `HUB-PKG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    return this.txManager.runInTransaction(async (tx) => {
      for (const vi of validatedItems) {
        await this.repo.updateInboundItem(
          vi.inboundItemId,
          {
            allocatedQty: vi.nextAllocated,
            custodyState: HubCustodyState.ALLOCATED_TO_CONSOLIDATION,
          },
          tx,
        );
      }
      const pkg = await this.repo.createConsolidationPackage(
        {
          packageCode: pkgCode,
          hubId: body.hubId,
          orderGroupId: body.orderGroupId,
          idempotencyKey: body.idempotencyKey,
          weightGrams: body.weightGrams ?? null,
          lengthCm: body.lengthCm ?? null,
          widthCm: body.widthCm ?? null,
          heightCm: body.heightCm ?? null,
          packedByUserId: principal.sub,
          items: validatedItems.map(({ nextAllocated: _unused, ...rest }) => rest),
        },
        tx,
      );
      await this.repo.createCustodyAuditLog(
        {
          hubId: body.hubId,
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'HUB_PACKING_STAFF',
          action: 'CONSOLIDATION_PACKAGE_CREATED',
          entityType: 'HubConsolidationPackage',
          entityId: pkg.id,
          previousState: null,
          newState: HubPackageStatus.CONSOLIDATED,
          reason: `Consolidated ${validatedItems.length} item line(s) for order ${body.orderGroupId}`,
          evidenceRef: null,
        },
        tx,
      );
      return { duplicatePrevented: false, package: pkg };
    });
  }

  async updatePackageStatus(
    principal: AuthenticatedPrincipal,
    packageId: string,
    body: { toStatus: HubPackageStatus; note?: string },
  ) {
    const pkg = await this.repo.findPackageById(packageId);
    if (!pkg) throw new NotFoundException({ code: 'PACKAGE_NOT_FOUND', message: 'Package not found.' });
    await this.assertHubAccess(principal, pkg.hubId);

    if (body.toStatus === HubPackageStatus.DISPATCHED) {
      throw new BadRequestException({
        code: 'USE_DISPATCH_HANDOVER_ENDPOINT',
        message: 'Packages can only transition to DISPATCHED upon explicit handover confirmation.',
      });
    }
    const allowed = ALLOWED_PACKAGE_TRANSITIONS[pkg.status];
    if (!allowed.has(body.toStatus)) {
      throw new ConflictException({
        code: 'INVALID_PACKAGE_TRANSITION',
        message: `Cannot transition package from ${pkg.status} to ${body.toStatus}.`,
      });
    }

    return this.txManager.runInTransaction(async (tx) => {
      const updated = await this.repo.updatePackageStatus(pkg.id, body.toStatus, tx);
      if (pkg.outbound) {
        await this.repo.updateOutboundStatus(
          pkg.outbound.id,
          body.toStatus,
          {
            ...(body.toStatus === HubPackageStatus.DELIVERED ? { deliveredAt: new Date() } : {}),
            ...(body.toStatus === HubPackageStatus.RETURNED_TO_HUB
              ? { returnedToHubAt: new Date() }
              : {}),
          },
          tx,
        );
      }
      await this.repo.createCustodyAuditLog(
        {
          hubId: pkg.hubId,
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'HUB_STAFF',
          action: 'PACKAGE_STATUS_UPDATED',
          entityType: 'HubConsolidationPackage',
          entityId: pkg.id,
          previousState: pkg.status,
          newState: body.toStatus,
          reason: body.note ?? null,
          evidenceRef: null,
        },
        tx,
      );
      return { package: updated };
    });
  }

  /* ============================================================================
   * 5. OUTBOUND DISPATCH HANDOVER (Reuses Existing Rider or Courier Handover)
   * ============================================================================ */

  async dispatchPackage(
    principal: AuthenticatedPrincipal,
    packageId: string,
    body: {
      idempotencyKey: string;
      handoverMethod: HubOutboundHandoverMethod;
      handoverRef: string;
      confirmHandover: boolean;
      carrierCode?: string;
      riderProfileId?: string;
      note?: string;
    },
  ) {
    if (!body.confirmHandover) {
      throw new BadRequestException({
        code: 'HANDOVER_CONFIRMATION_REQUIRED',
        message: 'Outbound handover must be explicitly confirmed before marking DISPATCHED.',
      });
    }
    const pkg = await this.repo.findPackageById(packageId);
    if (!pkg) throw new NotFoundException({ code: 'PACKAGE_NOT_FOUND', message: 'Package not found.' });
    await this.assertHubAccess(principal, pkg.hubId);

    const existingOutbound = await this.repo.findOutboundByPackageId(packageId);
    if (existingOutbound) {
      if (existingOutbound.idempotencyKey === body.idempotencyKey) {
        return { duplicatePrevented: true, outbound: existingOutbound, package: pkg };
      }
      throw new ConflictException({
        code: 'PACKAGE_ALREADY_DISPATCHED',
        message: 'This package has already been dispatched.',
      });
    }

    if (
      pkg.status !== HubPackageStatus.CONSOLIDATED &&
      pkg.status !== HubPackageStatus.PACKED &&
      pkg.status !== HubPackageStatus.DISPATCH_READY
    ) {
      throw new ConflictException({
        code: 'PACKAGE_NOT_DISPATCH_READY',
        message: `Package status ${pkg.status} is not eligible for dispatch handover.`,
      });
    }

    return this.txManager.runInTransaction(async (tx) => {
      const outbound = await this.repo.createOutboundShipment(
        {
          packageId: pkg.id,
          hubId: pkg.hubId,
          orderGroupId: pkg.orderGroupId,
          idempotencyKey: body.idempotencyKey,
          handoverMethod: body.handoverMethod,
          handoverRef: body.handoverRef,
          carrierCode: body.carrierCode ?? null,
          riderProfileId: body.riderProfileId ?? null,
          status: HubPackageStatus.DISPATCHED,
          dispatchedById: principal.sub,
          isMockHandover: true,
          note: body.note ?? null,
        },
        tx,
      );
      const updatedPkg = await this.repo.updatePackageStatus(pkg.id, HubPackageStatus.DISPATCHED, tx);
      await this.repo.createCustodyAuditLog(
        {
          hubId: pkg.hubId,
          actorUserId: principal.sub,
          actorRole: principal.roles[0] ?? 'HUB_DISPATCH_STAFF',
          action: 'OUTBOUND_DISPATCH_HANDOVER_CONFIRMED',
          entityType: 'HubOutboundShipment',
          entityId: outbound.id,
          previousState: pkg.status,
          newState: HubPackageStatus.DISPATCHED,
          reason: body.note ?? `Handed over via ${body.handoverMethod}`,
          evidenceRef: body.handoverRef,
        },
        tx,
      );
      return { duplicatePrevented: false, outbound, package: updatedPkg };
    });
  }

  /* ============================================================================
   * 6. EXCEPTIONS, AUDIT, SELLER VIEW & CUSTOMER SANITIZED HUB TRACKING
   * ============================================================================ */

  async createException(
    principal: AuthenticatedPrincipal,
    body: {
      hubId: string;
      exceptionType: HubExceptionType;
      reason: string;
      consignmentId?: string;
      packageId?: string;
      evidenceRef?: string;
    },
  ) {
    await this.assertHubAccess(principal, body.hubId);
    const exception = await this.repo.createException({
      exceptionCode: `HUB-EX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      hubId: body.hubId,
      exceptionType: body.exceptionType,
      consignmentId: body.consignmentId ?? null,
      packageId: body.packageId ?? null,
      reason: body.reason,
      evidenceRef: body.evidenceRef ?? null,
      reportedById: principal.sub,
    });
    return { exception };
  }

  async resolveException(
    principal: AuthenticatedPrincipal,
    exceptionId: string,
    resolutionNote: string,
  ) {
    const ex = await this.repo.findExceptionById(exceptionId);
    if (!ex) throw new NotFoundException({ code: 'HUB_EXCEPTION_NOT_FOUND', message: 'Exception not found.' });
    await this.assertHubAccess(principal, ex.hubId);
    const resolved = await this.repo.resolveException(exceptionId, principal.sub, resolutionNote);
    return { exception: resolved };
  }

  async listConsignmentsForHub(principal: AuthenticatedPrincipal, hubId?: string) {
    await this.assertHubAccess(principal, hubId);
    return { consignments: await this.repo.listConsignments(hubId ? { hubId } : {}) };
  }

  async listPackagesForHub(principal: AuthenticatedPrincipal, hubId?: string) {
    await this.assertHubAccess(principal, hubId);
    return { packages: await this.repo.listPackages(hubId ? { hubId } : {}) };
  }

  async listExceptionsForHub(principal: AuthenticatedPrincipal, hubId?: string) {
    await this.assertHubAccess(principal, hubId);
    return { exceptions: await this.repo.listExceptions(hubId ? { hubId } : {}) };
  }

  async listCustodyAuditForHub(principal: AuthenticatedPrincipal, hubId?: string) {
    await this.assertHubAccess(principal, hubId);
    return { logs: await this.repo.listCustodyAuditLogs(hubId ? { hubId } : {}) };
  }

  async listSellerHubConsignments(principal: AuthenticatedPrincipal) {
    if (!principal.sellerId) {
      throw new ForbiddenException({ code: 'SELLER_CONTEXT_REQUIRED', message: 'Seller context required.' });
    }
    const list = await this.repo.listConsignments({ sellerId: principal.sellerId });
    return { consignments: list };
  }

  async getCustomerHubTracking(principal: AuthenticatedPrincipal, orderGroupId: string) {
    const orderGroup = await this.orderRepo.findOrderGroupById(orderGroupId);
    if (!orderGroup) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    }
    if (orderGroup.customerRefId !== principal.sub) {
      throw new ForbiddenException({
        code: 'ORDER_OWNERSHIP_DENIED',
        message: 'You are not authorized to view hub tracking for this order.',
      });
    }
    const [consignments, packages] = await Promise.all([
      this.repo.listConsignments({ orderGroupId }),
      this.repo.listPackages({ orderGroupId }),
    ]);
    // Strictly sanitize — never leak internal hub staff IDs or operational notes!
    return {
      orderGroupId,
      hasHubFulfilment: consignments.length > 0 || packages.length > 0,
      inboundProgress: consignments.map((c) => ({
        consignmentCode: c.consignmentCode,
        category: c.category,
        status: c.status,
        arrivedAt: c.arrivedAt,
        receivedAt: c.receivedAt,
      })),
      consolidatedPackages: packages.map((p) => ({
        packageCode: p.packageCode,
        status: p.status,
        itemCount: p.items.reduce((sum, i) => sum + i.quantity, 0),
        outboundStatus: p.outbound?.status ?? null,
        dispatchedAt: p.outbound?.dispatchedAt ?? null,
        deliveredAt: p.outbound?.deliveredAt ?? null,
      })),
    };
  }
}
