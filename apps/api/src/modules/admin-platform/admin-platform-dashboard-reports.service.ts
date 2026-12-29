import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import {
  AccountStatus,
  CourierNormalizedStatus,
  DeliveryJobStatus,
  OrderGroupStatus,
  PermissionCode,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RoleCode,
  SellerOnboardingStatus,
  SellerSettlementStatus,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { IUserRepository, USER_REPOSITORY } from '../../persistence/repositories/interfaces';
import {
  BRANCH_REPOSITORY,
  CATALOGUE_REPOSITORY,
  IBranchRepository,
  ICatalogueRepository,
  ISellerOnboardingRepository,
  SELLER_ONBOARDING_REPOSITORY,
} from '../../persistence/repositories/phase3.interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  ICheckoutOrderRepository,
} from '../../persistence/repositories/phase4.interfaces';
import {
  DELIVERY_DISPATCH_REPOSITORY,
  IDeliveryDispatchRepository,
  IRiderManagementRepository,
  RIDER_MANAGEMENT_REPOSITORY,
} from '../../persistence/repositories/phase5.interfaces';
import {
  IPhase6FinanceRepository,
  PHASE6_FINANCE_REPOSITORY,
} from '../../persistence/repositories/phase6.interfaces';
import {
  IPhase7CourierRepository,
  PHASE7_COURIER_REPOSITORY,
} from '../../persistence/repositories/phase7.interfaces';
import { AuditService } from '../audit/audit.module';

const MAX_CSV_EXPORT_ROWS = 1000;

function parseDateBounds(query: Record<string, unknown>): { fromMs: number | null; toMs: number | null } {
  const fromRaw = typeof query.from === 'string' && query.from.trim() ? Date.parse(query.from.trim()) : NaN;
  const toRaw = typeof query.to === 'string' && query.to.trim() ? Date.parse(query.to.trim()) : NaN;
  return {
    fromMs: Number.isFinite(fromRaw) ? fromRaw : null,
    toMs: Number.isFinite(toRaw) ? toRaw : null,
  };
}

function inDateRange(iso: string, bounds: { fromMs: number | null; toMs: number | null }): boolean {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return true;
  if (bounds.fromMs !== null && ts < bounds.fromMs) return false;
  if (bounds.toMs !== null && ts > bounds.toMs) return false;
  return true;
}

function escapeCsvCell(val: unknown): string {
  const raw = String(val ?? '');
  const s = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

@Injectable()
export class AdminPlatformDashboardReportsService {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepo: IUserRepository,
    @Inject(SELLER_ONBOARDING_REPOSITORY) private readonly sellerRepo: ISellerOnboardingRepository,
    @Inject(BRANCH_REPOSITORY) private readonly branchRepo: IBranchRepository,
    @Inject(CATALOGUE_REPOSITORY) private readonly catalogueRepo: ICatalogueRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY) private readonly orderRepo: ICheckoutOrderRepository,
    @Inject(RIDER_MANAGEMENT_REPOSITORY) private readonly riderRepo: IRiderManagementRepository,
    @Inject(DELIVERY_DISPATCH_REPOSITORY) private readonly dispatchRepo: IDeliveryDispatchRepository,
    @Inject(PHASE6_FINANCE_REPOSITORY) private readonly phase6Repo: IPhase6FinanceRepository,
    @Inject(PHASE7_COURIER_REPOSITORY) private readonly phase7Repo: IPhase7CourierRepository,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async getDashboardOverview(
    principal: AuthenticatedPrincipal,
    query: Record<string, unknown> = {},
  ) {
    const bounds = parseDateBounds(query);
    const canViewFinance =
      principal.permissions.includes(PermissionCode.FINANCE_LEDGER_READ) ||
      principal.permissions.includes(PermissionCode.OPS_COD_VERIFY);

    const [usersPage, sellersPage, productsPage, ordersPage, ridersPage, jobsPage, shipmentsPage, exceptionsPage] =
      await Promise.all([
        this.userRepo.listPaginated({}, { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' }),
        this.sellerRepo.listSellersPaginated({}, { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' }),
        this.catalogueRepo.listProductsAdminPaginated({}, { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' }),
        this.orderRepo.listAdminOrderGroupsPaginated({}, { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' }),
        this.riderRepo.listRidersPaginated({}, { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' }),
        this.dispatchRepo.listJobsPaginated({}, { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' }),
        this.phase7Repo.listShipments({}, { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' }),
        this.phase7Repo.listExceptions({}, { page: 1, limit: 500, skip: 0, sortBy: 'occurredAt', sortOrder: 'desc' }),
      ]);

    const customers = usersPage.items.filter((u) => u.roles.includes(RoleCode.CUSTOMER));
    const activeCustomers = customers.filter((u) => u.status === AccountStatus.ACTIVE);

    const branchLists = await Promise.all(
      sellersPage.items.map((s) => this.branchRepo.listBranchesBySeller(s.id)),
    );
    const totalBranches = branchLists.reduce((sum, branches) => sum + branches.length, 0);

    const filteredOrders = ordersPage.items.filter((o) => inDateRange(o.createdAt, bounds));
    const filteredJobs = jobsPage.items.filter((j) => inDateRange(j.createdAt, bounds));
    const filteredShipments = shipmentsPage.items.filter((s) => inDateRange(s.createdAt, bounds));

    const activeLocalDeliveryStatuses = new Set<DeliveryJobStatus>([
      DeliveryJobStatus.ASSIGNED,
      DeliveryJobStatus.ACCEPTED,
      DeliveryJobStatus.ARRIVED_AT_PICKUP,
      DeliveryJobStatus.PICKUP_CONFIRMED,
      DeliveryJobStatus.PICKED_UP,
      DeliveryJobStatus.IN_TRANSIT,
      DeliveryJobStatus.ARRIVED_AT_CUSTOMER,
      DeliveryJobStatus.ARRIVED_AT_DROP,
    ]);

    const unassignedStatuses = new Set<DeliveryJobStatus>([
      DeliveryJobStatus.CREATED,
      DeliveryJobStatus.WAITING_FOR_ASSIGNMENT,
      DeliveryJobStatus.PENDING_ASSIGNMENT,
    ]);

    const activeCourierStatuses = new Set<CourierNormalizedStatus>([
      CourierNormalizedStatus.SHIPMENT_BOOKED,
      CourierNormalizedStatus.PICKUP_PENDING,
      CourierNormalizedStatus.PICKUP_SCHEDULED,
      CourierNormalizedStatus.PICKED_UP,
      CourierNormalizedStatus.REACHED_ORIGIN_HUB,
      CourierNormalizedStatus.IN_TRANSIT,
      CourierNormalizedStatus.REACHED_DESTINATION_HUB,
      CourierNormalizedStatus.OUT_FOR_DELIVERY,
    ]);

    const rtoStatuses = new Set<CourierNormalizedStatus>([
      CourierNormalizedStatus.RTO_INITIATED,
      CourierNormalizedStatus.RTO_IN_TRANSIT,
      CourierNormalizedStatus.RETURNED_TO_SELLER,
    ]);

    const ridersOnDeliveryIds = new Set(
      filteredJobs
        .filter((j) => activeLocalDeliveryStatuses.has(j.status) && j.riderProfileId)
        .map((j) => j.riderProfileId!),
    );

    let financialOverview: Record<string, unknown> | null = null;
    if (canViewFinance) {
      const [agg, settlementsPage, refundsPage] = await Promise.all([
        this.phase6Repo.getReconciliationAggregates(),
        this.phase6Repo.listSellerSettlements(
          {},
          { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        ),
        this.phase6Repo.listRefunds(
          {},
          { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        ),
      ]);

      const pendingSettlements = settlementsPage.items.filter(
        (s) =>
          s.status === SellerSettlementStatus.DRAFT ||
          s.status === SellerSettlementStatus.PENDING_APPROVAL ||
          s.status === SellerSettlementStatus.APPROVED ||
          s.status === SellerSettlementStatus.DISBURSING,
      );
      const pendingRefunds = refundsPage.items.filter(
        (r) =>
          r.status === 'REQUESTED' ||
          r.status === 'APPROVED' ||
          r.status === 'PROCESSING',
      );

      financialOverview = {
        codAwaitingHandoverMinor: agg.totalRiderHeldUnverifiedMinor.toString(),
        codAwaitingVerificationMinor: agg.totalHandoverSubmittedMinor.toString(),
        verifiedCodMinor: agg.totalOpsVerifiedMinor.toString(),
        sellerPayableBalanceMinor: (agg.eligiblePayablesMinor + agg.pendingPayablesMinor).toString(),
        eligibleSellerPayableMinor: agg.eligiblePayablesMinor.toString(),
        settlementsPendingCount: pendingSettlements.length,
        settlementsPendingMinor: pendingSettlements
          .reduce((acc, s) => acc + s.totalNetMinor, 0n)
          .toString(),
        refundsPendingCount: pendingRefunds.length,
        refundsPendingMinor: pendingRefunds
          .reduce((acc, r) => acc + r.amountMinor, 0n)
          .toString(),
        reconciliationExceptionsCount: agg.unresolvedDisputesCount,
      };
    }

    const truncatedSources: string[] = [];
    if (usersPage.pagination.total > usersPage.items.length) truncatedSources.push('users');
    if (sellersPage.pagination.total > sellersPage.items.length) truncatedSources.push('sellers');
    if (ordersPage.pagination.total > ordersPage.items.length) truncatedSources.push('orders');
    if (ridersPage.pagination.total > ridersPage.items.length) truncatedSources.push('riders');
    if (jobsPage.pagination.total > jobsPage.items.length) truncatedSources.push('deliveryJobs');
    if (shipmentsPage.pagination.total > shipmentsPage.items.length) truncatedSources.push('shipments');
    if (exceptionsPage.pagination.total > exceptionsPage.items.length) truncatedSources.push('exceptions');

    return {
      dateFilter: {
        from: typeof query.from === 'string' ? query.from : null,
        to: typeof query.to === 'string' ? query.to : null,
      },
      dataSourceNotice: 'All metrics computed live from DeliveryCaptain backend repositories.',
      aggregationTruncated: truncatedSources.length > 0,
      truncatedSources,
      platformOverview: {
        totalCustomers: customers.length,
        activeCustomers: activeCustomers.length,
        totalSellers: sellersPage.pagination.total,
        activeSellers: sellersPage.items.filter(
          (s) => s.onboardingStatus === SellerOnboardingStatus.APPROVED && s.isActive,
        ).length,
        pendingSellerApprovals: sellersPage.items.filter(
          (s) =>
            s.onboardingStatus === SellerOnboardingStatus.SUBMITTED ||
            s.onboardingStatus === SellerOnboardingStatus.UNDER_REVIEW,
        ).length,
        totalBranches,
        totalProducts: productsPage.pagination.total,
        activeRiders: ridersPage.items.filter(
          (r) => r.onboardingStatus === RiderOnboardingStatus.APPROVED,
        ).length,
        availableRiders: ridersPage.items.filter(
          (r) =>
            r.onboardingStatus === RiderOnboardingStatus.APPROVED &&
            r.dutyStatus === RiderDutyStatus.ONLINE,
        ).length,
        totalOrders: filteredOrders.length,
        ordersAwaitingProcessing: filteredOrders.filter(
          (o) =>
            o.status === OrderGroupStatus.CONFIRMED ||
            o.status === OrderGroupStatus.CREATED ||
            o.status === OrderGroupStatus.PAYMENT_PENDING,
        ).length,
        ordersBeingFulfilled: filteredOrders.filter(
          (o) =>
            o.status === OrderGroupStatus.IN_PROGRESS ||
            o.status === OrderGroupStatus.PARTIALLY_DELIVERED,
        ).length,
        completedOrders: filteredOrders.filter((o) => o.status === OrderGroupStatus.DELIVERED)
          .length,
        cancelledOrders: filteredOrders.filter(
          (o) =>
            o.status === OrderGroupStatus.CANCELLED ||
            o.status === OrderGroupStatus.PARTIALLY_CANCELLED,
        ).length,
      },
      deliveryOverview: {
        activeLocalDeliveries: filteredJobs.filter((j) => activeLocalDeliveryStatuses.has(j.status))
          .length,
        ridersOnDelivery: ridersOnDeliveryIds.size,
        unassignedDeliveryJobs: filteredJobs.filter((j) => unassignedStatuses.has(j.status)).length,
        failedDeliveryAttempts: filteredJobs.filter(
          (j) =>
            j.status === DeliveryJobStatus.DELIVERY_FAILED ||
            j.status === DeliveryJobStatus.FAILED,
        ).length,
        activeCourierShipments: filteredShipments.filter((s) =>
          activeCourierStatuses.has(s.normalizedStatus),
        ).length,
        courierExceptions: exceptionsPage.items.filter((e) => e.resolutionStatus !== 'RESOLVED')
          .length,
        rtoShipments: filteredShipments.filter((s) => rtoStatuses.has(s.normalizedStatus)).length,
      },
      financialOverview,
    };
  }

  async getBusinessReport(query: Record<string, unknown> = {}) {
    const bounds = parseDateBounds(query);
    const sellerFilter =
      typeof query.sellerId === 'string' && query.sellerId.trim() ? query.sellerId.trim() : undefined;

    const ordersPage = await this.orderRepo.listAdminOrderGroupsPaginated(
      { sellerId: sellerFilter },
      { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
    );
    const filtered = ordersPage.items.filter((o) => inDateRange(o.createdAt, bounds));

    const byDate = new Map<string, { date: string; orderCount: number; grossValueMinor: bigint }>();
    const bySeller = new Map<
      string,
      { sellerId: string; sellerOrdersCount: number; grossValueMinor: bigint }
    >();
    const byCategory = new Map<string, { category: string; sellerOrdersCount: number }>();
    const byMode = new Map<string, { fulfilmentMode: string; sellerOrdersCount: number }>();

    for (const og of filtered) {
      const dateKey = og.createdAt.slice(0, 10);
      const d = byDate.get(dateKey) ?? { date: dateKey, orderCount: 0, grossValueMinor: 0n };
      d.orderCount += 1;
      d.grossValueMinor += og.grandTotalMinor;
      byDate.set(dateKey, d);

      for (const so of og.sellerOrders) {
        const s = bySeller.get(so.sellerId) ?? {
          sellerId: so.sellerId,
          sellerOrdersCount: 0,
          grossValueMinor: 0n,
        };
        s.sellerOrdersCount += 1;
        s.grossValueMinor += so.itemSubtotalMinor;
        bySeller.set(so.sellerId, s);

        const c = byCategory.get(so.businessCategory) ?? {
          category: so.businessCategory,
          sellerOrdersCount: 0,
        };
        c.sellerOrdersCount += 1;
        byCategory.set(so.businessCategory, c);

        const modeKey = so.fulfilmentMode ?? 'UNSPECIFIED';
        const m = byMode.get(modeKey) ?? { fulfilmentMode: modeKey, sellerOrdersCount: 0 };
        m.sellerOrdersCount += 1;
        byMode.set(modeKey, m);
      }
    }

    return {
      totalOrders: filtered.length,
      completedOrders: filtered.filter((o) => o.status === OrderGroupStatus.DELIVERED).length,
      cancelledOrders: filtered.filter(
        (o) =>
          o.status === OrderGroupStatus.CANCELLED ||
          o.status === OrderGroupStatus.PARTIALLY_CANCELLED,
      ).length,
      ordersByDate: Array.from(byDate.values()).map((r) => ({
        ...r,
        grossValueMinor: r.grossValueMinor.toString(),
      })),
      ordersBySeller: Array.from(bySeller.values()).map((r) => ({
        ...r,
        grossValueMinor: r.grossValueMinor.toString(),
      })),
      ordersByCategory: Array.from(byCategory.values()),
      ordersByFulfilmentMode: Array.from(byMode.values()),
    };
  }

  async getDeliveryReport(query: Record<string, unknown> = {}) {
    const bounds = parseDateBounds(query);
    const [jobsPage, shipmentsPage] = await Promise.all([
      this.dispatchRepo.listJobsPaginated(
        {},
        { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
      ),
      this.phase7Repo.listShipments(
        {},
        { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
      ),
    ]);

    const jobs = jobsPage.items.filter((j) => inDateRange(j.createdAt, bounds));
    const shipments = shipmentsPage.items.filter((s) => inDateRange(s.createdAt, bounds));

    const deliveredLocal = jobs.filter((j) => j.status === DeliveryJobStatus.DELIVERED).length;
    const failedLocal = jobs.filter(
      (j) =>
        j.status === DeliveryJobStatus.DELIVERY_FAILED || j.status === DeliveryJobStatus.FAILED,
    ).length;

    const failureReasons = new Map<string, number>();
    const riderPerf = new Map<string, { riderProfileId: string; delivered: number; failed: number }>();

    for (const j of jobs) {
      if (j.failureReason) {
        failureReasons.set(j.failureReason, (failureReasons.get(j.failureReason) ?? 0) + 1);
      }
      if (j.riderProfileId) {
        const rp = riderPerf.get(j.riderProfileId) ?? {
          riderProfileId: j.riderProfileId,
          delivered: 0,
          failed: 0,
        };
        if (j.status === DeliveryJobStatus.DELIVERED) rp.delivered += 1;
        if (
          j.status === DeliveryJobStatus.DELIVERY_FAILED ||
          j.status === DeliveryJobStatus.FAILED
        ) {
          rp.failed += 1;
        }
        riderPerf.set(j.riderProfileId, rp);
      }
    }

    const rtoCount = shipments.filter(
      (s) =>
        s.normalizedStatus === CourierNormalizedStatus.RTO_INITIATED ||
        s.normalizedStatus === CourierNormalizedStatus.RTO_IN_TRANSIT ||
        s.normalizedStatus === CourierNormalizedStatus.RETURNED_TO_SELLER,
    ).length;

    return {
      localDelivery: {
        totalJobs: jobs.length,
        deliveredJobs: deliveredLocal,
        failedJobs: failedLocal,
        successRatePercent:
          deliveredLocal + failedLocal > 0
            ? Number(((deliveredLocal / (deliveredLocal + failedLocal)) * 100).toFixed(2))
            : null,
        failedDeliveryReasons: Array.from(failureReasons.entries()).map(([reason, count]) => ({
          reason,
          count,
        })),
        riderPerformance: Array.from(riderPerf.values()),
      },
      thirdPartyCourier: {
        totalShipments: shipments.length,
        deliveredShipments: shipments.filter(
          (s) => s.normalizedStatus === CourierNormalizedStatus.DELIVERED,
        ).length,
        rtoShipments: rtoCount,
      },
    };
  }

  async getFinancialReport(query: Record<string, unknown> = {}) {
    const bounds = parseDateBounds(query);
    const [agg, codPage, handoversPage, payablesPage, settlementsPage, courierCodPage, refundsPage] =
      await Promise.all([
        this.phase6Repo.getReconciliationAggregates(),
        this.phase6Repo.listCodCollections(
          {},
          { page: 1, limit: 1000, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        ),
        this.phase6Repo.listHandoverBatches(
          {},
          { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        ),
        this.phase6Repo.listSellerPayables(
          {},
          { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        ),
        this.phase6Repo.listSellerSettlements(
          {},
          { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        ),
        this.phase7Repo.listCourierCodAccounts(
          {},
          { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        ),
        this.phase6Repo.listRefunds(
          {},
          { page: 1, limit: 500, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
        ),
      ]);

    const codRows = codPage.items.filter((c) => inDateRange(c.createdAt, bounds));
    const courierRows = courierCodPage.items.filter((c) => inDateRange(c.createdAt, bounds));

    return {
      reconciliationSummary: {
        totalCodOrdersCount: agg.totalCodOrdersCount,
        totalExpectedCodMinor: agg.totalExpectedCodMinor.toString(),
        totalRiderCollectedMinor: agg.totalRiderCollectedMinor.toString(),
        totalHandoverSubmittedMinor: agg.totalHandoverSubmittedMinor.toString(),
        totalOpsVerifiedMinor: agg.totalOpsVerifiedMinor.toString(),
        totalShortageDisputedMinor: agg.totalShortageDisputedMinor.toString(),
        eligiblePayablesMinor: agg.eligiblePayablesMinor.toString(),
        settledPayablesMinor: agg.settledPayablesMinor.toString(),
        totalRefundsCompletedMinor: agg.totalRefundsCompletedMinor.toString(),
      },
      counts: {
        codCollections: codRows.length,
        handoverBatches: handoversPage.items.length,
        sellerPayables: payablesPage.items.length,
        sellerSettlements: settlementsPage.items.length,
        courierCodAccounts: courierRows.length,
        refunds: refundsPage.items.length,
      },
      courierCodSummary: {
        expectedTotalMinor: courierRows
          .reduce((acc, c) => acc + c.expectedCodMinor, 0n)
          .toString(),
        remittedGrossTotalMinor: courierRows
          .reduce((acc, c) => acc + c.totalRemittedGrossMinor, 0n)
          .toString(),
        outstandingTotalMinor: courierRows
          .reduce((acc, c) => acc + c.outstandingMinor, 0n)
          .toString(),
      },
    };
  }

  async generateAuthorizedCsvExport(
    principal: AuthenticatedPrincipal,
    type: 'business' | 'delivery' | 'financial',
    query: Record<string, unknown> = {},
  ): Promise<{ filename: string; csv: string; rowCount: number }> {
    if (
      type === 'financial' &&
      !principal.permissions.includes(PermissionCode.FINANCE_LEDGER_READ)
    ) {
      throw new ForbiddenException({
        code: 'FINANCIAL_EXPORT_FORBIDDEN',
        message: 'FINANCE_LEDGER_READ permission is required to export financial reports.',
      });
    }

    const lines: string[] = [];
    if (type === 'business') {
      lines.push('orderGroupCode,status,paymentMethod,deliveryCity,grandTotalMinor,createdAt');
      const page = await this.orderRepo.listAdminOrderGroupsPaginated(
        {},
        { page: 1, limit: MAX_CSV_EXPORT_ROWS, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
      );
      for (const og of page.items.slice(0, MAX_CSV_EXPORT_ROWS)) {
        lines.push(
          [
            og.orderGroupCode,
            og.status,
            og.paymentMethod,
            og.deliveryCity,
            og.grandTotalMinor.toString(),
            og.createdAt,
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      }
    } else if (type === 'delivery') {
      lines.push('deliveryJobId,orderGroupId,jobType,status,failureReason,createdAt');
      const page = await this.dispatchRepo.listJobsPaginated(
        {},
        { page: 1, limit: MAX_CSV_EXPORT_ROWS, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
      );
      for (const j of page.items.slice(0, MAX_CSV_EXPORT_ROWS)) {
        lines.push(
          [j.id, j.orderGroupId, j.jobType, j.status, j.failureReason ?? '', j.createdAt]
            .map(escapeCsvCell)
            .join(','),
        );
      }
    } else {
      lines.push('settlementBatchCode,sellerId,status,totalNetMinor,paymentMethod,createdAt');
      const page = await this.phase6Repo.listSellerSettlements(
        {},
        { page: 1, limit: MAX_CSV_EXPORT_ROWS, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
      );
      for (const s of page.items.slice(0, MAX_CSV_EXPORT_ROWS)) {
        lines.push(
          [
            s.batchCode,
            s.sellerId,
            s.status,
            s.totalNetMinor.toString(),
            s.paymentMethod,
            s.createdAt,
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      }
    }

    const rowCount = Math.max(0, lines.length - 1);
    await this.audit.record({
      actorId: principal.sub,
      actorRole: principal.roles.join(','),
      action: 'ADMIN_REPORT_CSV_EXPORTED',
      resourceType: 'PlatformReport',
      resourceId: type,
      afterJson: { type, rowCount, filterFrom: query.from ?? null, filterTo: query.to ?? null },
    });

    return {
      filename: `deliverycaptain-${type}-report.csv`,
      csv: `${lines.join('\n')}\n`,
      rowCount,
    };
  }
}
