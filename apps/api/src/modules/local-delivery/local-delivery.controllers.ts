import jwt from 'jsonwebtoken';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  DeliveryFailureReason,
  DeliveryJobStatus,
  DeliveryProofMethod,
  FulfilmentMode,
  PermissionCode,
  RiderDocumentType,
  RiderDutyStatus,
  RiderVehicleType,
} from '@dc/shared-types';
import {
  adminRiderDecisionSchema,
  adminRiderServiceAreaSchema,
  deliveryFailSchema,
  deliveryOtpVerifySchema,
  deliveryProofSubmitSchema,
  deliveryReturnSchema,
  dispatchAssignSchema,
  dispatchReassignSchema,
  riderApplicationCreateSchema,
  riderAvailabilityUpdateSchema,
  riderDocumentSubmitSchema,
  riderJobRejectSchema,
  riderProfileUpdateSchema,
  riderVerifyPhoneOtpSchema,
} from '@dc/validation';
import {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequireAdminMfa,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { AppEnvConfig } from '../../config/env';
import { DeliveryExecutionService } from './delivery-execution.service';
import { DispatchEngineService, serializeJobForAdmin } from './dispatch-engine.service';
import { RiderManagementService } from './rider-management.service';

/* ============================================================================
 * 1. Rider Self-Service Onboarding, Availability & Delivery Execution (/api/dc/v1/rider)
 * ============================================================================ */

@ApiTags('Rider Application (Public / Self-Registration)')
@Controller('rider/applications')
export class RiderPublicApplicationController {
  constructor(
    @Inject(RiderManagementService) private readonly riderMgmt: RiderManagementService,
    @Inject(AppEnvConfig) private readonly config: AppEnvConfig,
  ) {}

  @Post()
  apply(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(riderApplicationCreateSchema))
    body: {
      fullName: string;
      phoneE164: string;
      email?: string;
      password?: string;
      addressLine1: string;
      serviceCity: string;
      stateCode: string;
      pincode: string;
      emergencyContactName: string;
      emergencyContactPhoneE164: string;
      vehicleType: RiderVehicleType;
      vehicleRegistration?: string;
      drivingLicenceNumberMasked?: string;
      servicePincodes: string[];
      supportedFulfilmentModes: FulfilmentMode[];
      maxConcurrentJobs: number;
      submitImmediately: boolean;
    },
  ) {
    let principal = req.principal;
    const authHeader = req.headers.authorization;
    if (!principal && authHeader?.startsWith('Bearer ')) {
      try {
        principal = jwt.verify(authHeader.slice(7).trim(), this.config.DC_JWT_ACCESS_SECRET, {
          issuer: 'deliverycaptain-api',
        }) as AuthenticatedPrincipal;
      } catch {
        // Ignore malformed optional token on public self-registration endpoint
      }
    }
    return this.riderMgmt.createRiderApplication(principal, body);
  }
}

@ApiTags('Rider Profile, Availability & Local Deliveries')
@ApiBearerAuth()
@Controller('rider')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RiderOperationsController {
  constructor(
    @Inject(RiderManagementService) private readonly riderMgmt: RiderManagementService,
    @Inject(DeliveryExecutionService) private readonly execution: DeliveryExecutionService,
  ) {}

  @Post('phone-otp/request')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_PROFILE_READ)
  requestPhoneOtp(@Req() req: AuthenticatedRequest) {
    return this.riderMgmt.requestPhoneVerificationOtp(req.principal!);
  }

  @Post('phone-otp/verify')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_PROFILE_READ)
  verifyPhoneOtp(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(riderVerifyPhoneOtpSchema)) body: { otpCode: string },
  ) {
    return this.riderMgmt.verifyPhoneOtp(req.principal!, body.otpCode);
  }

  @Get('profile')
  @RequirePermissions(PermissionCode.RIDER_PROFILE_READ)
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.riderMgmt.getOwnProfile(req.principal!);
  }

  @Patch('profile')
  @RequirePermissions(PermissionCode.RIDER_PROFILE_READ)
  updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(riderProfileUpdateSchema))
    body: {
      fullName?: string;
      addressLine1?: string;
      emergencyContactName?: string;
      emergencyContactPhoneE164?: string;
      vehicleType?: RiderVehicleType;
      vehicleRegistration?: string;
      drivingLicenceNumberMasked?: string;
      serviceCity?: string;
      servicePincodes?: string[];
    },
  ) {
    return this.riderMgmt.updateOwnProfile(req.principal!, body);
  }

  @Get('application/status')
  @RequirePermissions(PermissionCode.RIDER_PROFILE_READ)
  getApplicationStatus(@Req() req: AuthenticatedRequest) {
    return this.riderMgmt.getApplicationStatus(req.principal!);
  }

  @Post('application/submit')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_PROFILE_READ)
  submitApplication(@Req() req: AuthenticatedRequest) {
    return this.riderMgmt.submitApplication(req.principal!);
  }

  @Post('documents')
  @RequirePermissions(PermissionCode.RIDER_PROFILE_READ)
  submitDocument(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(riderDocumentSubmitSchema))
    body: {
      documentType: RiderDocumentType;
      documentNumberMasked?: string;
      mimeType: string;
      fileSizeBytes: number;
    },
  ) {
    return this.riderMgmt.submitRiderDocument(req.principal!, body);
  }

  @Patch('availability')
  @RequirePermissions(PermissionCode.RIDER_DUTY_MANAGE)
  updateAvailability(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(riderAvailabilityUpdateSchema))
    body: {
      dutyStatus: RiderDutyStatus.OFFLINE | RiderDutyStatus.ONLINE | RiderDutyStatus.PAUSED;
      latitude?: number;
      longitude?: number;
    },
  ) {
    return this.riderMgmt.updateAvailability(req.principal!, body);
  }

  @Get('notifications')
  @RequirePermissions(PermissionCode.RIDER_PROFILE_READ)
  listNotifications(@Req() req: AuthenticatedRequest) {
    return this.riderMgmt.listOwnNotifications(req.principal!);
  }

  @Get('delivery-jobs')
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  listJobs(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.execution.listRiderJobs(req.principal!, query);
  }

  @Get('delivery-jobs/:jobId')
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  getJobDetail(@Req() req: AuthenticatedRequest, @Param('jobId') jobId: string) {
    return this.execution.getRiderJobDetail(req.principal!, jobId);
  }

  @Post('delivery-jobs/:jobId/accept')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  acceptJob(@Req() req: AuthenticatedRequest, @Param('jobId') jobId: string) {
    return this.execution.acceptJob(req.principal!, jobId);
  }

  @Post('delivery-jobs/:jobId/reject')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  rejectJob(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(riderJobRejectSchema)) body: { reason: string },
  ) {
    return this.execution.rejectJob(req.principal!, jobId, body);
  }

  @Post('delivery-jobs/:jobId/pickup')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  confirmPickup(@Req() req: AuthenticatedRequest, @Param('jobId') jobId: string) {
    return this.execution.confirmPickup(req.principal!, jobId);
  }

  @Post('delivery-jobs/:jobId/arrived')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  markArrived(@Req() req: AuthenticatedRequest, @Param('jobId') jobId: string) {
    return this.execution.markArrivedAtCustomer(req.principal!, jobId);
  }

  @Post('delivery-jobs/:jobId/verify-otp')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  verifyOtp(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(deliveryOtpVerifySchema)) body: { otpCode: string },
  ) {
    return this.execution.verifyDeliveryOtp(req.principal!, jobId, body);
  }

  @Post('delivery-jobs/:jobId/proof')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  submitProof(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(deliveryProofSubmitSchema))
    body: {
      proofMethod: DeliveryProofMethod;
      recipientName: string;
      otpCode?: string;
      photoMimeType?: string;
      photoFileSizeBytes?: number;
      deliveryNotes?: string;
      latitude?: number;
      longitude?: number;
    },
  ) {
    return this.execution.submitDeliveryProof(req.principal!, jobId, body);
  }

  @Post('delivery-jobs/:jobId/fail')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  failDelivery(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(deliveryFailSchema))
    body: { reason: DeliveryFailureReason; note: string; reattemptEligible: boolean },
  ) {
    return this.execution.reportFailedDelivery(req.principal!, jobId, body);
  }

  @Post('delivery-jobs/:jobId/return')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_JOBS_EXECUTE)
  progressReturn(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(deliveryReturnSchema))
    body: {
      action: 'INITIATE_RETURN' | 'START_RETURN' | 'CONFIRM_RETURNED_TO_SELLER';
      note?: string;
    },
  ) {
    return this.execution.progressReturnWorkflow(req.principal!, jobId, body);
  }
}

@ApiTags('Private Delivery Proof Access')
@ApiBearerAuth()
@Controller('deliveries/:jobId/proof-photo')
@UseGuards(JwtAuthGuard)
export class PrivateProofPhotoController {
  constructor(
    @Inject(DeliveryExecutionService) private readonly execution: DeliveryExecutionService,
  ) {}

  @Get()
  getPrivateAccess(@Req() req: AuthenticatedRequest, @Param('jobId') jobId: string) {
    return this.execution.getPrivateProofPhotoAccess(req.principal!, jobId);
  }
}

/* ============================================================================
 * 2. Operations Admin Rider Management & Dispatch Board (/api/dc/v1/admin/*)
 * ============================================================================ */

@ApiTags('Operations Admin — Riders Management')
@ApiBearerAuth()
@Controller('admin/riders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminRidersController {
  constructor(
    @Inject(RiderManagementService) private readonly riderMgmt: RiderManagementService,
  ) {}

  @Get()
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  listRiders(@Query() query: Record<string, unknown>) {
    return this.riderMgmt.listRidersAdmin(query);
  }

  @Get(':riderId')
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  getRiderDetail(@Param('riderId') riderId: string) {
    return this.riderMgmt.getRiderDetailAdmin(riderId);
  }

  @Get(':riderId/documents/:docId/private-access')
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  @RequireAdminMfa()
  getPrivateDocAccess(
    @Req() req: AuthenticatedRequest,
    @Param('riderId') riderId: string,
    @Param('docId') docId: string,
  ) {
    return this.riderMgmt.getPrivateDocumentReadUrlAdmin(req.principal!, riderId, docId);
  }

  @Post(':riderId/approve')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  @RequireAdminMfa()
  approveRider(
    @Req() req: AuthenticatedRequest,
    @Param('riderId') riderId: string,
    @Body(new ZodValidationPipe(adminRiderDecisionSchema))
    body: { reason?: string; internalNote?: string; maxConcurrentJobs?: number },
  ) {
    return this.riderMgmt.adminDecideRider(req.principal!, riderId, 'APPROVE', body);
  }

  @Post(':riderId/reject')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  @RequireAdminMfa()
  rejectRider(
    @Req() req: AuthenticatedRequest,
    @Param('riderId') riderId: string,
    @Body(new ZodValidationPipe(adminRiderDecisionSchema))
    body: { reason?: string; internalNote?: string },
  ) {
    return this.riderMgmt.adminDecideRider(req.principal!, riderId, 'REJECT', body);
  }

  @Post(':riderId/request-information')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  @RequireAdminMfa()
  requestInfo(
    @Req() req: AuthenticatedRequest,
    @Param('riderId') riderId: string,
    @Body(new ZodValidationPipe(adminRiderDecisionSchema))
    body: { reason?: string; internalNote?: string },
  ) {
    return this.riderMgmt.adminDecideRider(req.principal!, riderId, 'REQUEST_INFO', body);
  }

  @Post(':riderId/suspend')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  @RequireAdminMfa()
  suspendRider(
    @Req() req: AuthenticatedRequest,
    @Param('riderId') riderId: string,
    @Body(new ZodValidationPipe(adminRiderDecisionSchema))
    body: { reason?: string; internalNote?: string },
  ) {
    return this.riderMgmt.adminDecideRider(req.principal!, riderId, 'SUSPEND', body);
  }

  @Post(':riderId/reactivate')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  @RequireAdminMfa()
  reactivateRider(
    @Req() req: AuthenticatedRequest,
    @Param('riderId') riderId: string,
    @Body(new ZodValidationPipe(adminRiderDecisionSchema))
    body: { reason?: string; internalNote?: string },
  ) {
    return this.riderMgmt.adminDecideRider(req.principal!, riderId, 'REACTIVATE', body);
  }

  @Put(':riderId/service-areas')
  @RequirePermissions(PermissionCode.OPS_RIDERS_MANAGE)
  configureServiceArea(
    @Req() req: AuthenticatedRequest,
    @Param('riderId') riderId: string,
    @Body(new ZodValidationPipe(adminRiderServiceAreaSchema))
    body: {
      city: string;
      pincodes: string[];
      branchIds: string[];
      serviceRadiusMeters: number;
      isActive: boolean;
    },
  ) {
    return this.riderMgmt.configureServiceAreaAdmin(req.principal!, riderId, body);
  }
}

@ApiTags('Operations Admin — Dispatch Engine & Delivery Monitoring')
@ApiBearerAuth()
@Controller('admin')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminDispatchController {
  constructor(
    @Inject(DispatchEngineService) private readonly dispatch: DispatchEngineService,
  ) {}

  @Post('dispatch/generate-job')
  @RequirePermissions(PermissionCode.OPS_ORDERS_OVERRIDE)
  async generateJob(
    @Req() req: AuthenticatedRequest,
    @Body() body: { orderGroupId?: string; fulfilmentGroupId?: string; priority?: number },
  ) {
    if (!body?.orderGroupId || !body?.fulfilmentGroupId) {
      throw new BadRequestException({
        code: 'INVALID_JOB_GENERATION_REQUEST',
        message: 'orderGroupId and fulfilmentGroupId are required.',
      });
    }
    const res = await this.dispatch.generateDeliveryJobFromFulfilmentGroup(req.principal!, {
      orderGroupId: body.orderGroupId,
      fulfilmentGroupId: body.fulfilmentGroupId,
      priority: body.priority,
    });
    return { duplicatePrevented: res.duplicatePrevented, job: serializeJobForAdmin(res.job) };
  }

  @Get('dispatch/unassigned')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listUnassigned(@Query() query: Record<string, unknown>) {
    return this.dispatch.listUnassignedJobs(query);
  }

  @Get('dispatch/eligible-riders')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  async listEligibleRiders(@Query('jobId') jobId?: string) {
    if (!jobId) {
      throw new BadRequestException({
        code: 'JOB_ID_REQUIRED',
        message: 'jobId query parameter is required.',
      });
    }
    const eligibleRiders = await this.dispatch.findEligibleRidersForJob(jobId);
    return { jobId, eligibleRiders };
  }

  @Post('dispatch/:jobId/assign')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_ORDERS_OVERRIDE)
  assignJob(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(dispatchAssignSchema))
    body: {
      riderProfileId?: string;
      mode: 'MANUAL' | 'AUTO';
      offerTimeoutSeconds: number;
      idempotencyKey?: string;
      reason?: string;
    },
  ) {
    return this.dispatch.assignJob(req.principal!, jobId, body);
  }

  @Post('dispatch/:jobId/reassign')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_ORDERS_OVERRIDE)
  @RequireAdminMfa()
  reassignJob(
    @Req() req: AuthenticatedRequest,
    @Param('jobId') jobId: string,
    @Body(new ZodValidationPipe(dispatchReassignSchema))
    body: {
      riderProfileId?: string;
      mode: 'MANUAL' | 'AUTO';
      reason: string;
      offerTimeoutSeconds: number;
      idempotencyKey?: string;
    },
  ) {
    return this.dispatch.reassignJob(req.principal!, jobId, body);
  }

  @Post('dispatch/expire-timeouts')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_ORDERS_OVERRIDE)
  async expireTimeouts() {
    const expiredCount = await this.dispatch.expireTimedOutAssignments(new Date());
    return { expiredCount };
  }

  @Get('deliveries/active')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listActiveDeliveries(@Query() query: Record<string, unknown>) {
    return this.dispatch.listJobsByStatuses(
      [
        DeliveryJobStatus.ASSIGNED,
        DeliveryJobStatus.ACCEPTED,
        DeliveryJobStatus.ARRIVED_AT_PICKUP,
        DeliveryJobStatus.PICKUP_CONFIRMED,
        DeliveryJobStatus.PICKED_UP,
        DeliveryJobStatus.IN_TRANSIT,
        DeliveryJobStatus.ARRIVED_AT_CUSTOMER,
      ],
      query,
    );
  }

  @Get('deliveries/failed')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listFailedDeliveries(@Query() query: Record<string, unknown>) {
    return this.dispatch.listJobsByStatuses(
      [DeliveryJobStatus.DELIVERY_FAILED, DeliveryJobStatus.FAILED],
      query,
    );
  }

  @Get('deliveries/returns')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listReturnDeliveries(@Query() query: Record<string, unknown>) {
    return this.dispatch.listJobsByStatuses(
      [
        DeliveryJobStatus.RETURN_REQUIRED,
        DeliveryJobStatus.RETURN_IN_PROGRESS,
        DeliveryJobStatus.RETURNED_TO_SELLER,
        DeliveryJobStatus.RTO_COMPLETED,
      ],
      query,
    );
  }
}

/* ============================================================================
 * 3. Seller Read-Only Delivery Visibility (/api/dc/v1/seller/delivery-jobs)
 * ============================================================================ */

@ApiTags('Seller Delivery Visibility (Read-Only, Tenant-Scoped)')
@ApiBearerAuth()
@Controller('seller/delivery-jobs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerDeliveryJobsController {
  constructor(
    @Inject(DeliveryExecutionService) private readonly execution: DeliveryExecutionService,
  ) {}

  @Get()
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  listDeliveryJobs(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.execution.listSellerDeliveryJobs(req.principal!, query);
  }

  @Get(':jobId')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  getDeliveryJobDetail(@Req() req: AuthenticatedRequest, @Param('jobId') jobId: string) {
    return this.execution.getSellerDeliveryJobDetail(req.principal!, jobId);
  }
}
