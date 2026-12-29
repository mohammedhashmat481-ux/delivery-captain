import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccountStatus, PermissionCode, RoleCode, SellerStaffRole } from '@dc/shared-types';
import { sellerStaffCreateSchema, sellerStaffUpdateSchema } from '@dc/validation';
import {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  BRANCH_REPOSITORY,
  IBranchRepository,
  ISellerStaffRepository,
  SELLER_STAFF_REPOSITORY,
} from '../../persistence/repositories/phase3.interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';
import { SellerOnboardingModule } from '../seller-onboarding/seller-onboarding.module';
import { UsersModule, UsersService } from '../users/users.module';

@Injectable()
export class SellerStaffService {
  constructor(
    @Inject(SELLER_STAFF_REPOSITORY) private readonly staffRepo: ISellerStaffRepository,
    @Inject(BRANCH_REPOSITORY) private readonly branchRepo: IBranchRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listStaff(principal: AuthenticatedPrincipal) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'STAFF_READ',
    });
    const staff = await this.staffRepo.listBySeller(access.sellerId);
    return { staff };
  }

  async createStaff(
    principal: AuthenticatedPrincipal,
    body: {
      email?: string;
      phoneE164?: string;
      fullName: string;
      password: string;
      staffRole: SellerStaffRole;
      branchIds: string[];
    },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'STAFF_WRITE',
      requireApprovedSeller: true,
    });

    if (body.staffRole === SellerStaffRole.BRANCH_MANAGER && body.branchIds.length === 0) {
      throw new BadRequestException({
        code: 'BRANCH_ASSIGNMENT_REQUIRED',
        message: 'A BRANCH_MANAGER must be explicitly assigned to at least one branch.',
      });
    }

    return this.txManager.runInTransaction(async (tx) => {
      // Validate EVERY assigned branch belongs strictly to the authenticated seller tenant!
      for (const bId of body.branchIds) {
        const branch = await this.branchRepo.findBranchById(access.sellerId, bId, tx);
        if (!branch) {
          throw new BadRequestException({
            code: 'INVALID_BRANCH_ASSIGNMENT',
            message: `Branch ${bId} does not belong to your seller account.`,
          });
        }
      }

      const user = await this.usersService.createUser(
        {
          email: body.email,
          phoneE164: body.phoneE164,
          fullName: body.fullName,
          password: body.password,
          roleCode:
            body.staffRole === SellerStaffRole.SELLER_OWNER
              ? RoleCode.SELLER_OWNER
              : RoleCode.SELLER_STAFF,
          sellerId: access.sellerId,
          status: AccountStatus.ACTIVE,
        },
        tx,
      );

      const allBranchesAccess =
        body.staffRole === SellerStaffRole.SELLER_OWNER ||
        body.staffRole === SellerStaffRole.SELLER_MANAGER ||
        (body.branchIds.length === 0 && body.staffRole !== SellerStaffRole.BRANCH_MANAGER);

      const staff = await this.staffRepo.createMembership(
        {
          sellerId: access.sellerId,
          userId: user.id,
          fullName: user.fullName,
          email: user.email,
          phoneE164: user.phoneE164,
          staffRole: body.staffRole,
          allBranchesAccess,
          branchIds: body.branchIds,
          invitedByUserId: principal.sub,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_STAFF_CREATED',
          resourceType: 'SellerStaffMembership',
          resourceId: staff.id,
          afterJson: {
            sellerId: access.sellerId,
            staffRole: staff.staffRole,
            branchCount: staff.branchIds.length,
          },
        },
        tx,
      );

      return { staff };
    });
  }

  async updateStaff(
    principal: AuthenticatedPrincipal,
    staffId: string,
    body: { staffRole?: SellerStaffRole; branchIds?: string[]; isActive?: boolean },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'STAFF_WRITE',
      requireApprovedSeller: true,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.staffRepo.findMembershipById(access.sellerId, staffId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff member not found.' });
      }

      if (body.branchIds) {
        for (const bId of body.branchIds) {
          const branch = await this.branchRepo.findBranchById(access.sellerId, bId, tx);
          if (!branch) {
            throw new BadRequestException({
              code: 'INVALID_BRANCH_ASSIGNMENT',
              message: `Branch ${bId} does not belong to your seller account.`,
            });
          }
        }
      }

      const nextRole = body.staffRole ?? existing.staffRole;
      const nextAllBranches =
        nextRole === SellerStaffRole.SELLER_OWNER || nextRole === SellerStaffRole.SELLER_MANAGER
          ? true
          : nextRole === SellerStaffRole.BRANCH_MANAGER
            ? false
            : existing.allBranchesAccess;

      const updated = await this.staffRepo.updateMembership(
        access.sellerId,
        staffId,
        {
          ...(body.staffRole !== undefined ? { staffRole: body.staffRole } : {}),
          ...(body.branchIds !== undefined ? { branchIds: body.branchIds } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          allBranchesAccess: nextAllBranches,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_STAFF_UPDATED',
          resourceType: 'SellerStaffMembership',
          resourceId: updated.id,
          beforeJson: { staffRole: existing.staffRole, isActive: existing.isActive },
          afterJson: { staffRole: updated.staffRole, isActive: updated.isActive },
        },
        tx,
      );

      return { staff: updated };
    });
  }

  async deactivateStaff(principal: AuthenticatedPrincipal, staffId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'STAFF_WRITE',
      requireApprovedSeller: true,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.staffRepo.findMembershipById(access.sellerId, staffId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff member not found.' });
      }
      if (existing.userId === principal.sub) {
        throw new BadRequestException({
          code: 'CANNOT_DEACTIVATE_SELF',
          message: 'You cannot deactivate your own seller owner account.',
        });
      }

      const updated = await this.staffRepo.updateMembership(
        access.sellerId,
        staffId,
        { isActive: false, deactivatedAt: new Date() },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_STAFF_DEACTIVATED',
          resourceType: 'SellerStaffMembership',
          resourceId: updated.id,
        },
        tx,
      );

      return { staff: updated };
    });
  }
}

@ApiTags('Seller Staff & Permissions')
@ApiBearerAuth()
@Controller('seller/staff')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerStaffController {
  constructor(@Inject(SellerStaffService) private readonly service: SellerStaffService) {}

  @Get()
  @RequirePermissions(PermissionCode.SELLER_STORE_READ)
  list(@Req() req: AuthenticatedRequest) {
    return this.service.listStaff(req.principal!);
  }

  @Post()
  @RequirePermissions(PermissionCode.SELLER_STAFF_MANAGE)
  create(
    @Body(new ZodValidationPipe(sellerStaffCreateSchema))
    body: Parameters<SellerStaffService['createStaff']>[1],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.createStaff(req.principal!, body);
  }

  @Patch(':staffId')
  @RequirePermissions(PermissionCode.SELLER_STAFF_MANAGE)
  update(
    @Param('staffId') staffId: string,
    @Body(new ZodValidationPipe(sellerStaffUpdateSchema))
    body: Parameters<SellerStaffService['updateStaff']>[2],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.updateStaff(req.principal!, staffId, body);
  }

  @Post(':staffId/deactivate')
  @RequirePermissions(PermissionCode.SELLER_STAFF_MANAGE)
  @HttpCode(HttpStatus.OK)
  deactivate(@Param('staffId') staffId: string, @Req() req: AuthenticatedRequest) {
    return this.service.deactivateStaff(req.principal!, staffId);
  }
}

@Module({
  imports: [SellerOnboardingModule, UsersModule, AuditModule],
  controllers: [SellerStaffController],
  providers: [SellerStaffService],
  exports: [SellerStaffService],
})
export class SellerStaffModule {}
