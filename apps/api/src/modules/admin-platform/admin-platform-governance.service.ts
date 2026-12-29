import crypto from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountStatus,
  CustomerNotificationCategory,
  OrderGroupStatus,
  PermissionCode,
  RoleCode,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
} from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import { IUserRepository, USER_REPOSITORY } from '../../persistence/repositories/interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  ICheckoutOrderRepository,
} from '../../persistence/repositories/phase4.interfaces';
import {
  IPhase8CustomerRepository,
  PHASE8_CUSTOMER_REPOSITORY,
} from '../../persistence/repositories/phase8.interfaces';
import {
  IPhase9AdminPlatformRepository,
  PHASE9_ADMIN_PLATFORM_REPOSITORY,
} from '../../persistence/repositories/phase9.interfaces';
import { AuditService } from '../audit/audit.module';
import { RedisSecurityService } from '../redis-security/redis-security.module';
import { RolesService } from '../roles/roles.module';

@Injectable()
export class AdminPlatformGovernanceService {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepo: IUserRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY) private readonly orderRepo: ICheckoutOrderRepository,
    @Inject(PHASE8_CUSTOMER_REPOSITORY) private readonly phase8Repo: IPhase8CustomerRepository,
    @Inject(PHASE9_ADMIN_PLATFORM_REPOSITORY)
    private readonly phase9Repo: IPhase9AdminPlatformRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(RolesService) private readonly rolesService: RolesService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(RedisSecurityService) private readonly redisSecurity: RedisSecurityService,
  ) {}

  /* ============================================================================
   * 1. CUSTOMER MANAGEMENT (Safe PII Controls + Audited Status Governance)
   * ============================================================================ */

  async listCustomers(query: Record<string, unknown> = {}) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'fullName', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' &&
      Object.values(AccountStatus).includes(query.status as AccountStatus)
        ? (query.status as AccountStatus)
        : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;

    // OPEN-005: push role filter & pagination down to the database query
    const pageResult = await this.userRepo.listPaginated(
      { status, search, roleCodes: [RoleCode.CUSTOMER] },
      pagination,
    );
    const items = pageResult.items.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      phoneE164: u.phoneE164,
      status: u.status,
      createdAt: u.createdAt,
    }));

    return { customers: items, pagination: pageResult.pagination };
  }

  async getCustomerDetail(principal: AuthenticatedPrincipal, customerUserId: string) {
    const user = await this.userRepo.findById(customerUserId);
    if (!user || !user.roles.includes(RoleCode.CUSTOMER)) {
      throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found.' });
    }

    const canViewAddresses =
      principal.permissions.includes(PermissionCode.ADMIN_USERS_WRITE) ||
      principal.permissions.includes(PermissionCode.SUPPORT_TICKETS_READ);

    const [profile, addresses, ordersPage, casesPage] = await Promise.all([
      this.phase8Repo.findProfileByUserId(customerUserId),
      canViewAddresses ? this.phase8Repo.listAddresses(customerUserId) : Promise.resolve([]),
      this.orderRepo.listCustomerOrderGroupsPaginated(
        customerUserId,
        {},
        { page: 1, limit: 50, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
      ),
      this.phase9Repo.listSupportCasesPaginated(
        { customerUserId },
        { page: 1, limit: 25, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
      ),
    ]);

    return {
      customer: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phoneE164: user.phoneE164,
        status: user.status,
        defaultCity: profile?.defaultCity ?? null,
        defaultPincode: profile?.defaultPincode ?? null,
        createdAt: user.createdAt,
      },
      addressesAuthorized: canViewAddresses,
      addresses,
      orderSummary: {
        totalOrders: ordersPage.pagination.total,
        cancelledOrders: ordersPage.items.filter(
          (o) =>
            o.status === OrderGroupStatus.CANCELLED ||
            o.status === OrderGroupStatus.PARTIALLY_CANCELLED,
        ).length,
      },
      orders: ordersPage.items.map((o) => ({
        id: o.id,
        orderGroupCode: o.orderGroupCode,
        status: o.status,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.payments[0]?.status ?? 'PENDING',
        grandTotalMinor: o.grandTotalMinor.toString(),
        deliveryCity: o.deliveryCity,
        createdAt: o.createdAt,
      })),
      supportCases: casesPage.items,
    };
  }

  async updateCustomerAccountStatus(
    principal: AuthenticatedPrincipal,
    customerUserId: string,
    body: { status: AccountStatus; reason: string },
  ) {
    const user = await this.userRepo.findById(customerUserId);
    if (!user || !user.roles.includes(RoleCode.CUSTOMER)) {
      throw new NotFoundException({ code: 'CUSTOMER_NOT_FOUND', message: 'Customer not found.' });
    }

    const previousStatus = user.status;
    await this.txManager.runInTransaction(async (tx) => {
      await this.phase9Repo.updateUserAccountStatus(customerUserId, body.status, tx);
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'ADMIN_CUSTOMER_STATUS_UPDATED',
          resourceType: 'User',
          resourceId: customerUserId,
          beforeJson: { status: previousStatus },
          afterJson: { status: body.status, reason: body.reason },
        },
        tx,
      );
    });

    // OPEN-004: immediately revoke active access JWTs when suspending/deactivating a customer
    if (body.status !== AccountStatus.ACTIVE) {
      await this.redisSecurity.revokeUserTokens(customerUserId);
    }

    return { customerUserId, previousStatus, status: body.status };
  }

  /* ============================================================================
   * 2. ADMIN USER & RBAC GOVERNANCE (Anti-Privilege-Escalation + MFA)
   * ============================================================================ */

  listRolesMatrix() {
    return { roles: this.rolesService.listRoles() };
  }

  async listAdminUsers(query: Record<string, unknown> = {}) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'fullName', 'status'] as const,
      'createdAt',
    );
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;
    const adminRoleCodes = this.rolesService
      .listRoles()
      .map((r) => r.code)
      .filter((code) => this.rolesService.isAdminRole([code]));
    const pageResult = await this.userRepo.listPaginated(
      { search, roleCodes: adminRoleCodes },
      pagination,
    );
    const items = pageResult.items.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      phoneE164: u.phoneE164,
      status: u.status,
      roles: u.roles,
      createdAt: u.createdAt,
    }));
    return { adminUsers: items, pagination: pageResult.pagination };
  }

  async assignAdminRole(
    principal: AuthenticatedPrincipal,
    targetUserId: string,
    body: { roleCode: RoleCode; reason: string },
  ) {
    if (targetUserId === principal.sub) {
      throw new ForbiddenException({
        code: 'SELF_ROLE_MUTATION_FORBIDDEN',
        message: 'Administrators cannot modify their own role assignments.',
      });
    }
    const isSuperAdmin = principal.roles.includes(RoleCode.SUPER_ADMIN);
    if (body.roleCode === RoleCode.SUPER_ADMIN && !isSuperAdmin) {
      throw new ForbiddenException({
        code: 'SUPER_ADMIN_ESCALATION_FORBIDDEN',
        message: 'Only SUPER_ADMIN may grant SUPER_ADMIN privileges.',
      });
    }

    const target = await this.userRepo.findById(targetUserId);
    if (!target) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Target user not found.' });
    }
    if (target.roles.includes(RoleCode.SUPER_ADMIN) && !isSuperAdmin) {
      throw new ForbiddenException({
        code: 'SUPER_ADMIN_PROTECTED',
        message: 'Only SUPER_ADMIN may alter a SUPER_ADMIN account.',
      });
    }

    const previousRoles = [...target.roles];
    await this.txManager.runInTransaction(async (tx) => {
      await this.phase9Repo.replaceUserPrimaryRole(targetUserId, body.roleCode, tx);
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'ADMIN_USER_ROLE_UPDATED',
          resourceType: 'User',
          resourceId: targetUserId,
          beforeJson: { roles: previousRoles },
          afterJson: { roles: [body.roleCode], reason: body.reason },
        },
        tx,
      );
    });

    return { userId: targetUserId, previousRoles, roles: [body.roleCode] };
  }

  async updateAdminUserStatus(
    principal: AuthenticatedPrincipal,
    targetUserId: string,
    body: { status: AccountStatus; reason: string },
  ) {
    if (targetUserId === principal.sub) {
      throw new BadRequestException({
        code: 'SELF_STATUS_MUTATION_FORBIDDEN',
        message: 'Administrators cannot suspend or deactivate their own account.',
      });
    }
    const target = await this.userRepo.findById(targetUserId);
    if (!target || !this.rolesService.isAdminRole(target.roles)) {
      throw new NotFoundException({ code: 'ADMIN_USER_NOT_FOUND', message: 'Admin user not found.' });
    }
    if (
      target.roles.includes(RoleCode.SUPER_ADMIN) &&
      !principal.roles.includes(RoleCode.SUPER_ADMIN)
    ) {
      throw new ForbiddenException({
        code: 'SUPER_ADMIN_PROTECTED',
        message: 'Only SUPER_ADMIN may suspend or reactivate another SUPER_ADMIN.',
      });
    }

    const previousStatus = target.status;
    await this.txManager.runInTransaction(async (tx) => {
      await this.phase9Repo.updateUserAccountStatus(targetUserId, body.status, tx);
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'ADMIN_USER_STATUS_UPDATED',
          resourceType: 'User',
          resourceId: targetUserId,
          beforeJson: { status: previousStatus },
          afterJson: { status: body.status, reason: body.reason },
        },
        tx,
      );
    });
    if (body.status !== AccountStatus.ACTIVE) {
      await this.redisSecurity.revokeUserTokens(targetUserId);
    }
    return { userId: targetUserId, previousStatus, status: body.status };
  }

  /* ============================================================================
   * 3. SUPPORT & DISPUTE CASE MANAGEMENT
   * ============================================================================ */

  async createSupportCase(
    principal: AuthenticatedPrincipal,
    body: {
      category: SupportCaseCategory;
      priority: SupportCasePriority;
      subject: string;
      description: string;
      customerUserId?: string;
      sellerId?: string;
      riderProfileId?: string;
      orderGroupId?: string;
      sellerOrderId?: string;
      carrierShipmentId?: string;
    },
  ) {
    const caseCode = `DC-CASE-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    return this.txManager.runInTransaction(async (tx) => {
      const created = await this.phase9Repo.createSupportCase(
        {
          caseCode,
          category: body.category,
          priority: body.priority,
          subject: body.subject,
          description: body.description,
          customerUserId: body.customerUserId ?? null,
          sellerId: body.sellerId ?? null,
          riderProfileId: body.riderProfileId ?? null,
          orderGroupId: body.orderGroupId ?? null,
          sellerOrderId: body.sellerOrderId ?? null,
          carrierShipmentId: body.carrierShipmentId ?? null,
          createdByAdminId: principal.sub,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'SUPPORT_CASE_CREATED',
          resourceType: 'SupportCase',
          resourceId: created.id,
          afterJson: { caseCode, category: created.category, priority: created.priority },
        },
        tx,
      );
      return { supportCase: created };
    });
  }

  async listSupportCases(query: Record<string, unknown> = {}) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'priority', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' &&
      Object.values(SupportCaseStatus).includes(query.status as SupportCaseStatus)
        ? (query.status as SupportCaseStatus)
        : undefined;
    const category =
      typeof query.category === 'string' &&
      Object.values(SupportCaseCategory).includes(query.category as SupportCaseCategory)
        ? (query.category as SupportCaseCategory)
        : undefined;
    const priority =
      typeof query.priority === 'string' &&
      Object.values(SupportCasePriority).includes(query.priority as SupportCasePriority)
        ? (query.priority as SupportCasePriority)
        : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;

    const page = await this.phase9Repo.listSupportCasesPaginated(
      { status, category, priority, search },
      pagination,
    );
    return { cases: page.items, pagination: page.pagination };
  }

  async getSupportCase(caseId: string) {
    const found = await this.phase9Repo.findSupportCaseById(caseId);
    if (!found) {
      throw new NotFoundException({ code: 'SUPPORT_CASE_NOT_FOUND', message: 'Case not found.' });
    }
    return { supportCase: found };
  }

  async updateSupportCase(
    principal: AuthenticatedPrincipal,
    caseId: string,
    body: {
      status?: SupportCaseStatus;
      priority?: SupportCasePriority;
      assignedAdminId?: string | null;
      resolutionSummary?: string | null;
    },
  ) {
    const existing = await this.phase9Repo.findSupportCaseById(caseId);
    if (!existing) {
      throw new NotFoundException({ code: 'SUPPORT_CASE_NOT_FOUND', message: 'Case not found.' });
    }
    const isResolved =
      body.status === SupportCaseStatus.RESOLVED || body.status === SupportCaseStatus.CLOSED;

    return this.txManager.runInTransaction(async (tx) => {
      const updated = await this.phase9Repo.updateSupportCase(
        caseId,
        {
          ...body,
          ...(isResolved ? { resolvedAt: new Date() } : {}),
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'SUPPORT_CASE_UPDATED',
          resourceType: 'SupportCase',
          resourceId: caseId,
          beforeJson: { status: existing.status, priority: existing.priority },
          afterJson: { status: updated.status, priority: updated.priority },
        },
        tx,
      );
      return { supportCase: updated };
    });
  }

  async addSupportCaseNote(
    principal: AuthenticatedPrincipal,
    caseId: string,
    noteText: string,
  ) {
    const existing = await this.phase9Repo.findSupportCaseById(caseId);
    if (!existing) {
      throw new NotFoundException({ code: 'SUPPORT_CASE_NOT_FOUND', message: 'Case not found.' });
    }
    const note = await this.phase9Repo.addSupportCaseNote({
      supportCaseId: caseId,
      authorAdminId: principal.sub,
      authorRole: principal.roles[0] ?? 'ADMIN',
      note: noteText,
    });
    return { note };
  }

  /* ============================================================================
   * 4. CENTRAL NOTIFICATION OVERSIGHT (Read-Only, Content Scrubbed by Role)
   * ============================================================================ */

  async listPlatformNotifications(
    principal: AuthenticatedPrincipal,
    query: Record<string, unknown> = {},
  ) {
    const pagination = parsePaginationQuery(query, ['createdAt'] as const, 'createdAt');
    const category =
      typeof query.category === 'string' &&
      Object.values(CustomerNotificationCategory).includes(
        query.category as CustomerNotificationCategory,
      )
        ? (query.category as CustomerNotificationCategory)
        : undefined;
    const customerUserId =
      typeof query.customerUserId === 'string' && query.customerUserId.trim()
        ? query.customerUserId.trim()
        : undefined;

    const canViewBody =
      principal.roles.includes(RoleCode.SUPER_ADMIN) ||
      principal.permissions.includes(PermissionCode.SUPPORT_TICKETS_READ);

    const page = await this.phase9Repo.listAllCustomerNotificationsPaginated(
      { category, customerUserId },
      pagination,
    );

    return {
      notifications: page.items.map((n) => ({
        id: n.id,
        category: n.category,
        recipientUserId: n.customerUserId,
        channel: n.pushDispatched ? 'IN_APP+MOCK_PUSH' : 'IN_APP',
        status: n.isRead ? 'READ' : 'DELIVERED_IN_APP',
        title: n.title,
        bodyPreview: canViewBody ? n.body : '[REDACTED_FOR_ROLE]',
        orderGroupId: n.orderGroupId,
        isMockPush: n.isMockPush,
        createdAt: n.createdAt,
      })),
      pagination: page.pagination,
      liveResendDisabledNotice:
        'Read-only notification monitor. Real SMS, email, WhatsApp, and FCM resends are disabled in local development.',
    };
  }
}
