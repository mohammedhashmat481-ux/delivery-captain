import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import {
  AccountStatus,
  PermissionCode,
  RoleCode,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
} from '@dc/shared-types';
import {
  adminAccountStatusUpdateSchema,
  adminRoleAssignSchema,
  supportCaseCreateSchema,
  supportCaseNoteCreateSchema,
  supportCaseUpdateSchema,
} from '@dc/validation';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequireAdminMfa,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { AdminPlatformDashboardReportsService } from './admin-platform-dashboard-reports.service';
import { AdminPlatformGovernanceService } from './admin-platform-governance.service';

@ApiTags('Super Admin Platform Management, Reporting & Governance')
@ApiBearerAuth()
@Controller('admin/platform')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminPlatformController {
  constructor(
    @Inject(AdminPlatformDashboardReportsService)
    private readonly dashboardReports: AdminPlatformDashboardReportsService,
    @Inject(AdminPlatformGovernanceService)
    private readonly governance: AdminPlatformGovernanceService,
  ) {}

  /* --- Central Super Admin Dashboard --- */

  @Get('dashboard')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  getDashboard(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.dashboardReports.getDashboardOverview(req.principal!, query);
  }

  /* --- Customer Management --- */

  @Get('customers')
  @RequirePermissions(PermissionCode.ADMIN_USERS_READ)
  listCustomers(@Query() query: Record<string, unknown>) {
    return this.governance.listCustomers(query);
  }

  @Get('customers/:customerUserId')
  @RequirePermissions(PermissionCode.ADMIN_USERS_READ)
  getCustomerDetail(
    @Req() req: AuthenticatedRequest,
    @Param('customerUserId') customerUserId: string,
  ) {
    return this.governance.getCustomerDetail(req.principal!, customerUserId);
  }

  @Post('customers/:customerUserId/status')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.ADMIN_USERS_WRITE)
  @RequireAdminMfa()
  updateCustomerStatus(
    @Req() req: AuthenticatedRequest,
    @Param('customerUserId') customerUserId: string,
    @Body(new ZodValidationPipe(adminAccountStatusUpdateSchema))
    body: { status: AccountStatus; reason: string },
  ) {
    return this.governance.updateCustomerAccountStatus(req.principal!, customerUserId, body);
  }

  /* --- Admin User & Role Management --- */

  @Get('roles')
  @RequirePermissions(PermissionCode.ADMIN_USERS_READ)
  listRoles() {
    return this.governance.listRolesMatrix();
  }

  @Get('admin-users')
  @RequirePermissions(PermissionCode.ADMIN_USERS_READ)
  listAdminUsers(@Query() query: Record<string, unknown>) {
    return this.governance.listAdminUsers(query);
  }

  @Post('admin-users/:userId/roles')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.ADMIN_ROLES_MANAGE)
  @RequireAdminMfa()
  assignRole(
    @Req() req: AuthenticatedRequest,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(adminRoleAssignSchema))
    body: { roleCode: RoleCode; reason: string },
  ) {
    return this.governance.assignAdminRole(req.principal!, userId, body);
  }

  @Post('admin-users/:userId/status')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.ADMIN_USERS_WRITE)
  @RequireAdminMfa()
  updateAdminStatus(
    @Req() req: AuthenticatedRequest,
    @Param('userId') userId: string,
    @Body(new ZodValidationPipe(adminAccountStatusUpdateSchema))
    body: { status: AccountStatus; reason: string },
  ) {
    return this.governance.updateAdminUserStatus(req.principal!, userId, body);
  }

  /* --- Support & Dispute Cases --- */

  @Get('support-cases')
  @RequirePermissions(PermissionCode.SUPPORT_TICKETS_READ)
  listSupportCases(@Query() query: Record<string, unknown>) {
    return this.governance.listSupportCases(query);
  }

  @Post('support-cases')
  @RequirePermissions(PermissionCode.SUPPORT_TICKETS_RESOLVE)
  createSupportCase(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(supportCaseCreateSchema))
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
    return this.governance.createSupportCase(req.principal!, body);
  }

  @Get('support-cases/:caseId')
  @RequirePermissions(PermissionCode.SUPPORT_TICKETS_READ)
  getSupportCase(@Param('caseId') caseId: string) {
    return this.governance.getSupportCase(caseId);
  }

  @Patch('support-cases/:caseId')
  @RequirePermissions(PermissionCode.SUPPORT_TICKETS_RESOLVE)
  updateSupportCase(
    @Req() req: AuthenticatedRequest,
    @Param('caseId') caseId: string,
    @Body(new ZodValidationPipe(supportCaseUpdateSchema))
    body: {
      status?: SupportCaseStatus;
      priority?: SupportCasePriority;
      assignedAdminId?: string | null;
      resolutionSummary?: string | null;
    },
  ) {
    return this.governance.updateSupportCase(req.principal!, caseId, body);
  }

  @Post('support-cases/:caseId/notes')
  @RequirePermissions(PermissionCode.SUPPORT_TICKETS_RESOLVE)
  addSupportCaseNote(
    @Req() req: AuthenticatedRequest,
    @Param('caseId') caseId: string,
    @Body(new ZodValidationPipe(supportCaseNoteCreateSchema)) body: { note: string },
  ) {
    return this.governance.addSupportCaseNote(req.principal!, caseId, body.note);
  }

  /* --- Central Notification Oversight --- */

  @Get('notifications')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listNotifications(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.governance.listPlatformNotifications(req.principal!, query);
  }

  /* --- Reporting, Analytics & Authorized CSV Exports --- */

  @Get('reports/business')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  getBusinessReport(@Query() query: Record<string, unknown>) {
    return this.dashboardReports.getBusinessReport(query);
  }

  @Get('reports/delivery')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  getDeliveryReport(@Query() query: Record<string, unknown>) {
    return this.dashboardReports.getDeliveryReport(query);
  }

  @Get('reports/financial')
  @RequirePermissions(PermissionCode.FINANCE_LEDGER_READ)
  getFinancialReport(@Query() query: Record<string, unknown>) {
    return this.dashboardReports.getFinancialReport(query);
  }

  @Get('reports/export.csv')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  async exportReportCsv(
    @Req() req: AuthenticatedRequest,
    @Query('type') typeRaw: string | undefined,
    @Query() query: Record<string, unknown>,
    @Res() reply: FastifyReply,
  ) {
    const type =
      typeRaw === 'delivery' || typeRaw === 'financial' ? typeRaw : 'business';
    const result = await this.dashboardReports.generateAuthorizedCsvExport(
      req.principal!,
      type,
      query,
    );
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${result.filename}"`)
      .send(result.csv);
  }
}
