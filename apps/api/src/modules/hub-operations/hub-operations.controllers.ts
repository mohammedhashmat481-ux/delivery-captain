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
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  BusinessCategory,
  HubExceptionType,
  HubInboundStatus,
  HubOutboundHandoverMethod,
  HubPackageStatus,
  HubStatus,
  PermissionCode,
  RoleCode,
} from '@dc/shared-types';
import {
  hubConsolidationCreateSchema,
  hubCreateSchema,
  hubEligibilityCheckSchema,
  hubExceptionCreateSchema,
  hubExceptionResolveSchema,
  hubInboundCreateSchema,
  hubInboundTransitionSchema,
  hubOutboundDispatchSchema,
  hubPackageStatusSchema,
  hubReceivingSubmitSchema,
  hubStaffAssignSchema,
  hubStatusUpdateSchema,
} from '@dc/validation';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequireAdminMfa,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { HubOperationsService } from './hub-operations.service';

@ApiTags('Hub Management & Warehouse Operations (Mode C)')
@ApiBearerAuth()
@Controller('hubs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class HubOperationsController {
  constructor(@Inject(HubOperationsService) private readonly service: HubOperationsService) {}

  @Get('dashboard')
  @RequirePermissions(PermissionCode.HUB_OPERATIONS_READ)
  getDashboard(@Req() req: AuthenticatedRequest, @Query('hubId') hubId?: string) {
    return this.service.getHubDashboard(req.principal!, hubId);
  }

  @Get()
  @RequirePermissions(PermissionCode.HUB_OPERATIONS_READ)
  listHubs(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.service.listHubs(req.principal!, query);
  }

  @Post()
  @RequirePermissions(PermissionCode.HUB_ADMIN_MANAGE)
  @RequireAdminMfa()
  createHub(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(hubCreateSchema))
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
    return this.service.createHub(req.principal!, body);
  }

  @Patch(':hubId/status')
  @RequirePermissions(PermissionCode.HUB_ADMIN_MANAGE)
  @RequireAdminMfa()
  updateHubStatus(
    @Req() req: AuthenticatedRequest,
    @Param('hubId') hubId: string,
    @Body(new ZodValidationPipe(hubStatusUpdateSchema)) body: { status: HubStatus; reason: string },
  ) {
    return this.service.updateHubStatus(req.principal!, hubId, body);
  }

  @Post(':hubId/staff')
  @RequirePermissions(PermissionCode.HUB_ADMIN_MANAGE)
  @RequireAdminMfa()
  assignStaff(
    @Req() req: AuthenticatedRequest,
    @Param('hubId') hubId: string,
    @Body(new ZodValidationPipe(hubStaffAssignSchema)) body: { userId: string; hubRole: RoleCode },
  ) {
    return this.service.assignHubStaff(req.principal!, hubId, body);
  }

  @Get(':hubId/staff')
  @RequirePermissions(PermissionCode.HUB_OPERATIONS_READ)
  listStaff(@Req() req: AuthenticatedRequest, @Param('hubId') hubId: string) {
    return this.service.listHubStaff(req.principal!, hubId);
  }

  @Post('eligibility/check')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.HUB_OPERATIONS_READ)
  checkEligibility(
    @Body(new ZodValidationPipe(hubEligibilityCheckSchema))
    body: {
      hubId: string;
      sellerId: string;
      category: BusinessCategory;
      dropPincode: string;
      isPerishable: boolean;
      sellerHubOptIn: boolean;
    },
  ) {
    return this.service.checkEligibility(body);
  }

  @Get('consignments')
  @RequirePermissions(PermissionCode.HUB_OPERATIONS_READ)
  listConsignments(@Req() req: AuthenticatedRequest, @Query('hubId') hubId?: string) {
    return this.service.listConsignmentsForHub(req.principal!, hubId);
  }

  @Post('consignments')
  @RequirePermissions(PermissionCode.HUB_ADMIN_MANAGE)
  createConsignment(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(hubInboundCreateSchema))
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
    return this.service.createInboundConsignment(req.principal!, body);
  }

  @Post('consignments/:consignmentId/transition')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.HUB_RECEIVE)
  transitionConsignment(
    @Req() req: AuthenticatedRequest,
    @Param('consignmentId') consignmentId: string,
    @Body(new ZodValidationPipe(hubInboundTransitionSchema))
    body: { toStatus: HubInboundStatus; note?: string; pickupRef?: string },
  ) {
    return this.service.transitionInboundConsignment(req.principal!, consignmentId, body, false);
  }

  @Post('consignments/:consignmentId/receive')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.HUB_RECEIVE)
  receiveConsignment(
    @Req() req: AuthenticatedRequest,
    @Param('consignmentId') consignmentId: string,
    @Body(new ZodValidationPipe(hubReceivingSubmitSchema))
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
    return this.service.submitReceivingQc(req.principal!, consignmentId, body);
  }

  @Get('packages')
  @RequirePermissions(PermissionCode.HUB_OPERATIONS_READ)
  listPackages(@Req() req: AuthenticatedRequest, @Query('hubId') hubId?: string) {
    return this.service.listPackagesForHub(req.principal!, hubId);
  }

  @Post('packages/consolidate')
  @RequirePermissions(PermissionCode.HUB_PACK)
  consolidatePackage(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(hubConsolidationCreateSchema))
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
    return this.service.createConsolidationPackage(req.principal!, body);
  }

  @Post('packages/:packageId/status')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.HUB_DISPATCH)
  updatePackageStatus(
    @Req() req: AuthenticatedRequest,
    @Param('packageId') packageId: string,
    @Body(new ZodValidationPipe(hubPackageStatusSchema))
    body: { toStatus: HubPackageStatus; note?: string },
  ) {
    return this.service.updatePackageStatus(req.principal!, packageId, body);
  }

  @Post('packages/:packageId/dispatch')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.HUB_DISPATCH)
  dispatchPackage(
    @Req() req: AuthenticatedRequest,
    @Param('packageId') packageId: string,
    @Body(new ZodValidationPipe(hubOutboundDispatchSchema))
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
    return this.service.dispatchPackage(req.principal!, packageId, body);
  }

  @Get('exceptions')
  @RequirePermissions(PermissionCode.HUB_OPERATIONS_READ)
  listExceptions(@Req() req: AuthenticatedRequest, @Query('hubId') hubId?: string) {
    return this.service.listExceptionsForHub(req.principal!, hubId);
  }

  @Post('exceptions')
  @RequirePermissions(PermissionCode.HUB_OPERATIONS_READ)
  createException(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(hubExceptionCreateSchema))
    body: {
      hubId: string;
      exceptionType: HubExceptionType;
      reason: string;
      consignmentId?: string;
      packageId?: string;
      evidenceRef?: string;
    },
  ) {
    return this.service.createException(req.principal!, body);
  }

  @Post('exceptions/:exceptionId/resolve')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.HUB_ADMIN_MANAGE)
  resolveException(
    @Req() req: AuthenticatedRequest,
    @Param('exceptionId') exceptionId: string,
    @Body(new ZodValidationPipe(hubExceptionResolveSchema)) body: { resolutionNote: string },
  ) {
    return this.service.resolveException(req.principal!, exceptionId, body.resolutionNote);
  }

  @Get('audit-logs')
  @RequirePermissions(PermissionCode.HUB_AUDIT_READ)
  listCustodyLogs(@Req() req: AuthenticatedRequest, @Query('hubId') hubId?: string) {
    return this.service.listCustodyAuditForHub(req.principal!, hubId);
  }
}

@ApiTags('Seller Hub Consignments (Mode C)')
@ApiBearerAuth()
@Controller('seller/hub-consignments')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerHubConsignmentsController {
  constructor(@Inject(HubOperationsService) private readonly service: HubOperationsService) {}

  @Get()
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  listOwnConsignments(@Req() req: AuthenticatedRequest) {
    return this.service.listSellerHubConsignments(req.principal!);
  }

  @Post(':consignmentId/ready')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  markReady(
    @Req() req: AuthenticatedRequest,
    @Param('consignmentId') consignmentId: string,
    @Body(new ZodValidationPipe(hubInboundTransitionSchema))
    body: { toStatus: HubInboundStatus; note?: string; pickupRef?: string },
  ) {
    return this.service.transitionInboundConsignment(req.principal!, consignmentId, body, true);
  }
}

@ApiTags('Customer Hub Tracking (Sanitized)')
@ApiBearerAuth()
@Controller('customer/orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CustomerHubTrackingController {
  constructor(@Inject(HubOperationsService) private readonly service: HubOperationsService) {}

  @Get(':orderGroupId/hub-tracking')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  getHubTracking(@Req() req: AuthenticatedRequest, @Param('orderGroupId') orderGroupId: string) {
    return this.service.getCustomerHubTracking(req.principal!, orderGroupId);
  }
}
