import {
  ConflictException,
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
import { FulfilmentMode, PermissionCode } from '@dc/shared-types';
import { branchCreateSchema, branchUpdateSchema } from '@dc/validation';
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
  PersistedBranchOperatingHour,
} from '../../persistence/repositories/phase3.interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';
import { SellerOnboardingModule } from '../seller-onboarding/seller-onboarding.module';

@Injectable()
export class BranchesService {
  constructor(
    @Inject(BRANCH_REPOSITORY) private readonly repo: IBranchRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async createBranch(
    principal: AuthenticatedPrincipal,
    body: {
      branchCode: string;
      name: string;
      contactName?: string;
      contactPhoneE164?: string;
      addressLine1: string;
      city: string;
      stateCode: string;
      pincode: string;
      countryCode: string;
      latitude: number;
      longitude: number;
      serviceRadiusMeters?: number;
      servicePincodes: string[];
      pickupInstructions?: string;
      supportedFulfilmentModes: FulfilmentMode[];
      operatingHours?: PersistedBranchOperatingHour[];
    },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'BRANCH_WRITE',
      requireApprovedSeller: true,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findBranchByCode(access.sellerId, body.branchCode, tx);
      if (existing) {
        throw new ConflictException({
          code: 'DUPLICATE_BRANCH_CODE',
          message: `Branch code ${body.branchCode} already exists for your business.`,
        });
      }

      const branch = await this.repo.createBranch(
        {
          sellerId: access.sellerId,
          branchCode: body.branchCode,
          name: body.name,
          contactName: body.contactName ?? null,
          contactPhoneE164: body.contactPhoneE164 ?? null,
          addressLine1: body.addressLine1,
          city: body.city,
          stateCode: body.stateCode,
          pincode: body.pincode,
          countryCode: body.countryCode,
          latitude: body.latitude,
          longitude: body.longitude,
          serviceRadiusMeters: body.serviceRadiusMeters ?? null,
          servicePincodes: body.servicePincodes,
          pickupInstructions: body.pickupInstructions ?? null,
          supportedFulfilmentModes: body.supportedFulfilmentModes,
          operatingHours: body.operatingHours ?? [],
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_BRANCH_CREATED',
          resourceType: 'SellerBranch',
          resourceId: branch.id,
          afterJson: { sellerId: access.sellerId, branchCode: branch.branchCode },
        },
        tx,
      );

      return { branch };
    });
  }

  async listBranches(principal: AuthenticatedPrincipal) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'BRANCH_READ',
    });
    const branches = await this.repo.listBranchesBySeller(access.sellerId, {
      allowedBranchIds: access.allowedBranchIds,
    });
    return { branches };
  }

  async getBranch(principal: AuthenticatedPrincipal, branchId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'BRANCH_READ',
      branchId,
    });
    const branch = await this.repo.findBranchById(access.sellerId, branchId);
    if (!branch) {
      throw new NotFoundException({ code: 'BRANCH_NOT_FOUND', message: 'Branch not found.' });
    }
    return { branch };
  }

  async updateBranch(
    principal: AuthenticatedPrincipal,
    branchId: string,
    body: Partial<{
      name: string;
      contactName: string;
      contactPhoneE164: string;
      addressLine1: string;
      city: string;
      stateCode: string;
      pincode: string;
      countryCode: string;
      latitude: number;
      longitude: number;
      serviceRadiusMeters: number;
      servicePincodes: string[];
      pickupInstructions: string;
      supportedFulfilmentModes: FulfilmentMode[];
      operatingHours: PersistedBranchOperatingHour[];
    }>,
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'BRANCH_WRITE',
      requireApprovedSeller: true,
      branchId,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findBranchById(access.sellerId, branchId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'BRANCH_NOT_FOUND', message: 'Branch not found.' });
      }

      const branch = await this.repo.updateBranch(access.sellerId, branchId, body, tx);
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: 'SELLER_BRANCH_UPDATED',
          resourceType: 'SellerBranch',
          resourceId: branch.id,
          beforeJson: { name: existing.name, pincode: existing.pincode },
          afterJson: { name: branch.name, pincode: branch.pincode },
        },
        tx,
      );
      return { branch };
    });
  }

  async setBranchActiveState(
    principal: AuthenticatedPrincipal,
    branchId: string,
    isActive: boolean,
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'BRANCH_WRITE',
      requireApprovedSeller: true,
      branchId,
    });

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findBranchById(access.sellerId, branchId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'BRANCH_NOT_FOUND', message: 'Branch not found.' });
      }
      const branch = await this.repo.updateBranch(
        access.sellerId,
        branchId,
        { isActive, isOpen: isActive ? existing.isOpen : false },
        tx,
      );
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: access.staffRole,
          action: isActive ? 'SELLER_BRANCH_ACTIVATED' : 'SELLER_BRANCH_DEACTIVATED',
          resourceType: 'SellerBranch',
          resourceId: branch.id,
          beforeJson: { isActive: existing.isActive },
          afterJson: { isActive: branch.isActive },
        },
        tx,
      );
      return { branch };
    });
  }

  async adminListSellerBranches(sellerId: string) {
    const branches = await this.repo.listBranchesBySeller(sellerId);
    return { sellerId, branches };
  }
}

@ApiTags('Seller Branches')
@ApiBearerAuth()
@Controller('seller/branches')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerBranchesController {
  constructor(@Inject(BranchesService) private readonly service: BranchesService) {}

  @Post()
  @RequirePermissions(PermissionCode.SELLER_BRANCHES_MANAGE)
  create(
    @Body(new ZodValidationPipe(branchCreateSchema))
    body: Parameters<BranchesService['createBranch']>[1],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.createBranch(req.principal!, body);
  }

  @Get()
  @RequirePermissions(PermissionCode.SELLER_STORE_READ)
  list(@Req() req: AuthenticatedRequest) {
    return this.service.listBranches(req.principal!);
  }

  @Get(':branchId')
  @RequirePermissions(PermissionCode.SELLER_STORE_READ)
  getOne(@Param('branchId') branchId: string, @Req() req: AuthenticatedRequest) {
    return this.service.getBranch(req.principal!, branchId);
  }

  @Patch(':branchId')
  @RequirePermissions(PermissionCode.SELLER_BRANCHES_MANAGE)
  update(
    @Param('branchId') branchId: string,
    @Body(new ZodValidationPipe(branchUpdateSchema))
    body: Parameters<BranchesService['updateBranch']>[2],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.updateBranch(req.principal!, branchId, body);
  }

  @Post(':branchId/activate')
  @RequirePermissions(PermissionCode.SELLER_BRANCHES_MANAGE)
  @HttpCode(HttpStatus.OK)
  activate(@Param('branchId') branchId: string, @Req() req: AuthenticatedRequest) {
    return this.service.setBranchActiveState(req.principal!, branchId, true);
  }

  @Post(':branchId/deactivate')
  @RequirePermissions(PermissionCode.SELLER_BRANCHES_MANAGE)
  @HttpCode(HttpStatus.OK)
  deactivate(@Param('branchId') branchId: string, @Req() req: AuthenticatedRequest) {
    return this.service.setBranchActiveState(req.principal!, branchId, false);
  }
}

@ApiTags('Admin Seller Branches')
@ApiBearerAuth()
@Controller('admin/sellers/:sellerId/branches')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminSellerBranchesController {
  constructor(@Inject(BranchesService) private readonly service: BranchesService) {}

  @Get()
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  list(@Param('sellerId') sellerId: string) {
    return this.service.adminListSellerBranches(sellerId);
  }
}

@Module({
  imports: [SellerOnboardingModule, AuditModule],
  controllers: [SellerBranchesController, AdminSellerBranchesController],
  providers: [BranchesService],
  exports: [BranchesService],
})
export class BranchesModule {}
