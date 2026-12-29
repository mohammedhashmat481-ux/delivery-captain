import {
  Body,
  Controller,
  Get,
  Headers,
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
  CourierCodStatus,
  CourierExceptionResolutionStatus,
  CourierExceptionType,
  CourierNormalizedStatus,
  CourierPickupStatus,
  CourierRemittanceVerificationStatus,
  CourierWebhookStatus,
  PermissionCode,
} from '@dc/shared-types';
import {
  adminCourierProviderPatchSchema,
  adminCourierProviderUpsertSchema,
  courierExceptionCreateSchema,
  courierExceptionResolveSchema,
  courierParcelUpsertSchema,
  courierPickupCancelSchema,
  courierPickupScheduleSchema,
  courierRemittanceCreateSchema,
  courierRemittanceDisputeSchema,
  courierRemittanceReverseSchema,
  courierRemittanceVerifySchema,
  courierServiceabilityQuoteSchema,
  courierShipmentBookSchema,
  courierShipmentCancelSchema,
  courierTrackingManualEventSchema,
} from '@dc/validation';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequireAdminMfa,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CourierProviderAndQuoteService } from './courier-provider-quote.service';
import { CourierShipmentAndPickupService } from './courier-shipment-pickup.service';
import { CourierTrackingWebhookCodService } from './courier-tracking-webhook-cod.service';

/* ============================================================================
 * 1. Operations & Finance Admin Courier Logistics API (/api/dc/v1/admin/couriers)
 * ============================================================================ */

@ApiTags('Admin Third-Party Courier Logistics & COD Reconciliation')
@ApiBearerAuth()
@Controller('admin/couriers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminCourierController {
  constructor(
    @Inject(CourierProviderAndQuoteService)
    private readonly providerQuote: CourierProviderAndQuoteService,
    @Inject(CourierShipmentAndPickupService)
    private readonly shipmentPickup: CourierShipmentAndPickupService,
    @Inject(CourierTrackingWebhookCodService)
    private readonly trackingCod: CourierTrackingWebhookCodService,
  ) {}

  /* --- Providers & Health --- */

  @Get('providers')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listProviders(@Query('isActive') isActive?: string) {
    return this.providerQuote.listProviders(
      isActive !== undefined ? { isActive: isActive === 'true' } : undefined,
    );
  }

  @Post('providers')
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  @RequireAdminMfa()
  createProvider(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(adminCourierProviderUpsertSchema))
    body: {
      code: string;
      name: string;
      adapterType: 'MOCK_EXPRESS_AIR' | 'MOCK_SURFACE_LOGISTICS';
      isActive: boolean;
      supportedServices: string[];
      supportedRegions: string[];
      supportsCod: boolean;
      supportsPrepaid: boolean;
      supportsReversePickup: boolean;
      supportsTracking: boolean;
      maxWeightGrams: number;
      maxLengthCm: number;
      maxWidthCm: number;
      maxHeightCm: number;
      credentialRef: string;
      webhookSecretRef: string;
      timeoutMs: number;
      maxRetries: number;
      rateLimitPerMinute: number;
    },
  ) {
    return this.providerQuote.createProvider(req.principal!, body);
  }

  @Patch('providers/:code')
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  @RequireAdminMfa()
  updateProvider(
    @Req() req: AuthenticatedRequest,
    @Param('code') code: string,
    @Body(new ZodValidationPipe(adminCourierProviderPatchSchema))
    body: Record<string, unknown>,
  ) {
    return this.providerQuote.updateProvider(req.principal!, code, body);
  }

  @Post('providers/:code/health-check')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  runHealthCheck(@Req() req: AuthenticatedRequest, @Param('code') code: string) {
    return this.providerQuote.runProviderHealthCheck(req.principal!, code);
  }

  @Get('integration-logs')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listIntegrationLogs(
    @Query('providerCode') providerCode?: string,
    @Query('failedOnly') failedOnly?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.providerQuote.listIntegrationLogs({ providerCode, failedOnly, page, limit });
  }

  /* --- Serviceability & Rate Quotes --- */

  @Post('quotes')
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  createQuotes(
    @Body(new ZodValidationPipe(courierServiceabilityQuoteSchema))
    body: {
      sellerId?: string;
      branchId?: string;
      pickupPincode: string;
      dropPincode: string;
      weightGrams: number;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      declaredValueMinor: bigint;
      isCod: boolean;
      codAmountMinor: bigint;
      serviceType?: string;
      providerCode?: string;
    },
  ) {
    return this.providerQuote.estimateServiceabilityAndRates(body);
  }

  @Get('quotes')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listQuotes(
    @Query('sellerId') sellerId?: string,
    @Query('providerCode') providerCode?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.providerQuote.listRateQuotes({ sellerId, providerCode, page, limit });
  }

  /* --- Shipments, Booking Recovery, Labels, Pickups & Tracking --- */

  @Get('shipments')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listShipments(
    @Req() req: AuthenticatedRequest,
    @Query('sellerId') sellerId?: string,
    @Query('orderGroupId') orderGroupId?: string,
    @Query('carrierCode') carrierCode?: string,
    @Query('normalizedStatus') normalizedStatus?: CourierNormalizedStatus,
    @Query('rtoOnly') rtoOnly?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.shipmentPickup.listShipments(req.principal!, {
      sellerId,
      orderGroupId,
      carrierCode,
      normalizedStatus,
      rtoOnly,
      search,
      page,
      limit,
    });
  }

  @Get('shipments/:shipmentId')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  getShipmentDetail(@Req() req: AuthenticatedRequest, @Param('shipmentId') shipmentId: string) {
    return this.shipmentPickup.getShipmentDetail(req.principal!, shipmentId);
  }

  @Post('shipments')
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  bookShipment(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(courierShipmentBookSchema))
    body: {
      sellerOrderId: string;
      providerCode: string;
      serviceCode: string;
      quoteId?: string;
      parcelId?: string;
      idempotencyKey: string;
      simulateProviderTimeoutAfterBooking: boolean;
    },
  ) {
    return this.shipmentPickup.bookShipment(req.principal!, body);
  }

  @Post('shipments/:shipmentId/recover')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  @RequireAdminMfa()
  recoverShipment(@Req() req: AuthenticatedRequest, @Param('shipmentId') shipmentId: string) {
    return this.shipmentPickup.recoverBookingTimeout(req.principal!, shipmentId);
  }

  @Post('shipments/:shipmentId/cancel')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  @RequireAdminMfa()
  cancelShipment(
    @Req() req: AuthenticatedRequest,
    @Param('shipmentId') shipmentId: string,
    @Body(new ZodValidationPipe(courierShipmentCancelSchema)) body: { reason: string },
  ) {
    return this.shipmentPickup.cancelShipment(req.principal!, shipmentId, body.reason);
  }

  @Get('shipments/:shipmentId/label')
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  getLabel(@Req() req: AuthenticatedRequest, @Param('shipmentId') shipmentId: string) {
    return this.shipmentPickup.getOrGeneratePrivateLabel(req.principal!, shipmentId);
  }

  @Post('shipments/:shipmentId/pickups')
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  schedulePickup(
    @Req() req: AuthenticatedRequest,
    @Param('shipmentId') shipmentId: string,
    @Body(new ZodValidationPipe(courierPickupScheduleSchema))
    body: {
      scheduledWindowStart: string;
      scheduledWindowEnd: string;
      idempotencyKey: string;
      simulateFailure: boolean;
    },
  ) {
    return this.shipmentPickup.schedulePickup(req.principal!, shipmentId, body);
  }

  @Get('pickups')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listPickups(
    @Req() req: AuthenticatedRequest,
    @Query('carrierShipmentId') carrierShipmentId?: string,
    @Query('status') status?: CourierPickupStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.shipmentPickup.listPickups(req.principal!, {
      carrierShipmentId,
      status,
      page,
      limit,
    });
  }

  @Post('pickups/:pickupId/cancel')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  cancelPickup(
    @Req() req: AuthenticatedRequest,
    @Param('pickupId') pickupId: string,
    @Body(new ZodValidationPipe(courierPickupCancelSchema)) body: { reason: string },
  ) {
    return this.shipmentPickup.cancelPickup(req.principal!, pickupId, body.reason);
  }

  @Post('shipments/:shipmentId/tracking-events')
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  recordTrackingEvent(
    @Req() req: AuthenticatedRequest,
    @Param('shipmentId') shipmentId: string,
    @Body(new ZodValidationPipe(courierTrackingManualEventSchema))
    body: {
      providerEventRef: string;
      providerStatus: string;
      normalizedStatus?: CourierNormalizedStatus;
      eventTimestamp?: string;
      locationText?: string;
      description?: string;
      codCollectedMinor?: bigint;
    },
  ) {
    return this.trackingCod.recordManualOrSimulatedTrackingEvent(req.principal!, shipmentId, body);
  }

  /* --- Webhooks Monitor & Controlled Retry --- */

  @Get('webhooks')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listWebhooks(
    @Query('providerCode') providerCode?: string,
    @Query('status') status?: CourierWebhookStatus,
    @Query('failedOnly') failedOnly?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.trackingCod.listWebhookEvents({ providerCode, status, failedOnly, page, limit });
  }

  @Post('webhooks/:webhookEventId/retry')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  @RequireAdminMfa()
  retryWebhook(
    @Req() req: AuthenticatedRequest,
    @Param('webhookEventId') webhookEventId: string,
  ) {
    return this.trackingCod.retryWebhookEvent(req.principal!, webhookEventId);
  }

  /* --- Exceptions & RTO --- */

  @Get('exceptions')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listExceptions(
    @Req() req: AuthenticatedRequest,
    @Query('sellerId') sellerId?: string,
    @Query('carrierShipmentId') carrierShipmentId?: string,
    @Query('resolutionStatus') resolutionStatus?: CourierExceptionResolutionStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.trackingCod.listExceptions(req.principal!, {
      sellerId,
      carrierShipmentId,
      resolutionStatus,
      page,
      limit,
    });
  }

  @Post('shipments/:shipmentId/exceptions')
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  createException(
    @Req() req: AuthenticatedRequest,
    @Param('shipmentId') shipmentId: string,
    @Body(new ZodValidationPipe(courierExceptionCreateSchema))
    body: { exceptionType: CourierExceptionType; reason: string; providerReference?: string },
  ) {
    return this.trackingCod.createException(req.principal!, shipmentId, body);
  }

  @Post('exceptions/:exceptionId/resolve')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_CARRIERS_MANAGE)
  resolveException(
    @Req() req: AuthenticatedRequest,
    @Param('exceptionId') exceptionId: string,
    @Body(new ZodValidationPipe(courierExceptionResolveSchema))
    body: { resolutionStatus: CourierExceptionResolutionStatus; resolutionNote: string },
  ) {
    return this.trackingCod.resolveException(req.principal!, exceptionId, body);
  }

  /* --- Courier COD Remittance & Reconciliation (Finance RBAC + MFA) --- */

  @Get('cod/accounts')
  @RequirePermissions(PermissionCode.FINANCE_COURIER_RECONCILE)
  listCodAccounts(
    @Req() req: AuthenticatedRequest,
    @Query('sellerId') sellerId?: string,
    @Query('carrierCode') carrierCode?: string,
    @Query('status') status?: CourierCodStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.trackingCod.listCourierCodAccounts(req.principal!, {
      sellerId,
      carrierCode,
      status,
      page,
      limit,
    });
  }

  @Get('cod/remittances')
  @RequirePermissions(PermissionCode.FINANCE_COURIER_RECONCILE)
  listRemittances(
    @Query('carrierShipmentId') carrierShipmentId?: string,
    @Query('sellerId') sellerId?: string,
    @Query('remittanceStatus') remittanceStatus?: CourierRemittanceVerificationStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.trackingCod.listCourierRemittancesAdmin({
      carrierShipmentId,
      sellerId,
      remittanceStatus,
      page,
      limit,
    });
  }

  @Get('cod/reconciliation')
  @RequirePermissions(PermissionCode.FINANCE_COURIER_RECONCILE)
  getCodReconciliation() {
    return this.trackingCod.getCourierCodReconciliationSummary();
  }

  @Post('cod/remittances')
  @RequirePermissions(PermissionCode.FINANCE_COURIER_RECONCILE)
  reportRemittance(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(courierRemittanceCreateSchema))
    body: {
      carrierShipmentId: string;
      providerRemittanceRef: string;
      idempotencyKey: string;
      bankUtr?: string;
      remittedGrossMinor: bigint;
      deductionsMinor: bigint;
      evidenceRef?: string;
      remittedAt?: string;
    },
  ) {
    return this.trackingCod.reportCourierRemittance(req.principal!, body);
  }

  @Post('cod/remittances/:remittanceId/verify')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_COURIER_RECONCILE)
  @RequireAdminMfa()
  verifyRemittance(
    @Req() req: AuthenticatedRequest,
    @Param('remittanceId') remittanceId: string,
    @Body(new ZodValidationPipe(courierRemittanceVerifySchema))
    body: { bankUtr: string; releaseReserveOnFullReconcile: boolean; verificationNote?: string },
  ) {
    return this.trackingCod.verifyCourierRemittance(req.principal!, remittanceId, body);
  }

  @Post('cod/remittances/:remittanceId/dispute')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_COURIER_RECONCILE)
  @RequireAdminMfa()
  disputeRemittance(
    @Req() req: AuthenticatedRequest,
    @Param('remittanceId') remittanceId: string,
    @Body(new ZodValidationPipe(courierRemittanceDisputeSchema)) body: { disputeNote: string },
  ) {
    return this.trackingCod.disputeCourierRemittance(req.principal!, remittanceId, body.disputeNote);
  }

  @Post('cod/remittances/:remittanceId/reverse')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_COURIER_RECONCILE)
  @RequireAdminMfa()
  reverseRemittance(
    @Req() req: AuthenticatedRequest,
    @Param('remittanceId') remittanceId: string,
    @Body(new ZodValidationPipe(courierRemittanceReverseSchema))
    body: { reason: string; idempotencyKey: string },
  ) {
    return this.trackingCod.reverseCourierRemittance(req.principal!, remittanceId, body);
  }
}

/* ============================================================================
 * 2. Seller-Scoped Third-Party Shipping Portal (/api/dc/v1/seller/shipping)
 * ============================================================================ */

@ApiTags('Seller Third-Party Shipping (Tenant-Isolated)')
@ApiBearerAuth()
@Controller('seller/shipping')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerShippingController {
  constructor(
    @Inject(CourierProviderAndQuoteService)
    private readonly providerQuote: CourierProviderAndQuoteService,
    @Inject(CourierShipmentAndPickupService)
    private readonly shipmentPickup: CourierShipmentAndPickupService,
    @Inject(CourierTrackingWebhookCodService)
    private readonly trackingCod: CourierTrackingWebhookCodService,
  ) {}

  @Post('quotes')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  getSellerQuotes(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(courierServiceabilityQuoteSchema))
    body: {
      branchId?: string;
      pickupPincode: string;
      dropPincode: string;
      weightGrams: number;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      declaredValueMinor: bigint;
      isCod: boolean;
      codAmountMinor: bigint;
      serviceType?: string;
      providerCode?: string;
    },
  ) {
    return this.providerQuote.estimateServiceabilityAndRates({
      ...body,
      sellerId: req.principal!.sellerId,
    });
  }

  @Post('parcels')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  upsertParcel(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(courierParcelUpsertSchema))
    body: {
      sellerOrderId: string;
      branchId?: string;
      weightGrams: number;
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      packageCount: number;
      declaredValueMinor: bigint;
      itemDescription: string;
      shipmentCategory: string;
      handlingInstructions?: string;
      confirmPacked: boolean;
    },
  ) {
    return this.shipmentPickup.upsertParcel(req.principal!, body);
  }

  @Post('shipments')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  bookShipment(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(courierShipmentBookSchema))
    body: {
      sellerOrderId: string;
      providerCode: string;
      serviceCode: string;
      quoteId?: string;
      parcelId?: string;
      idempotencyKey: string;
      simulateProviderTimeoutAfterBooking: boolean;
    },
  ) {
    return this.shipmentPickup.bookShipment(req.principal!, body);
  }

  @Get('shipments')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  listShipments(
    @Req() req: AuthenticatedRequest,
    @Query('normalizedStatus') normalizedStatus?: CourierNormalizedStatus,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.shipmentPickup.listShipments(req.principal!, {
      normalizedStatus,
      search,
      page,
      limit,
    });
  }

  @Get('shipments/:shipmentId')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  getShipmentDetail(@Req() req: AuthenticatedRequest, @Param('shipmentId') shipmentId: string) {
    return this.shipmentPickup.getShipmentDetail(req.principal!, shipmentId);
  }

  @Get('shipments/:shipmentId/label')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  getLabel(@Req() req: AuthenticatedRequest, @Param('shipmentId') shipmentId: string) {
    return this.shipmentPickup.getOrGeneratePrivateLabel(req.principal!, shipmentId);
  }

  @Post('shipments/:shipmentId/pickups')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  schedulePickup(
    @Req() req: AuthenticatedRequest,
    @Param('shipmentId') shipmentId: string,
    @Body(new ZodValidationPipe(courierPickupScheduleSchema))
    body: {
      scheduledWindowStart: string;
      scheduledWindowEnd: string;
      idempotencyKey: string;
      simulateFailure: boolean;
    },
  ) {
    return this.shipmentPickup.schedulePickup(req.principal!, shipmentId, body);
  }

  @Post('pickups/:pickupId/cancel')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  cancelPickup(
    @Req() req: AuthenticatedRequest,
    @Param('pickupId') pickupId: string,
    @Body(new ZodValidationPipe(courierPickupCancelSchema)) body: { reason: string },
  ) {
    return this.shipmentPickup.cancelPickup(req.principal!, pickupId, body.reason);
  }

  @Get('pickups')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  listPickups(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: CourierPickupStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.shipmentPickup.listPickups(req.principal!, { status, page, limit });
  }

  @Get('exceptions')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  listExceptions(
    @Req() req: AuthenticatedRequest,
    @Query('resolutionStatus') resolutionStatus?: CourierExceptionResolutionStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.trackingCod.listExceptions(req.principal!, { resolutionStatus, page, limit });
  }

  @Get('cod')
  @RequirePermissions(PermissionCode.SELLER_SETTLEMENTS_READ)
  listSellerCourierCod(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: CourierCodStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.trackingCod.listCourierCodAccounts(req.principal!, { status, page, limit });
  }
}

/* ============================================================================
 * 3. Hardened Courier Webhook Receiver (/api/dc/v1/webhooks/couriers/:providerCode)
 * ============================================================================ */

@ApiTags('Courier Webhooks (HMAC-SHA256 + Timestamp Verified)')
@Controller('webhooks/couriers')
export class CourierWebhookController {
  constructor(
    @Inject(CourierTrackingWebhookCodService)
    private readonly trackingCod: CourierTrackingWebhookCodService,
  ) {}

  @Post(':providerCode')
  @HttpCode(200)
  receiveWebhook(
    @Param('providerCode') providerCode: string,
    @Headers('x-dc-signature') signatureHeader: string | undefined,
    @Headers('x-dc-timestamp') timestampHeader: string | undefined,
    @Req() req: AuthenticatedRequest & { rawBody?: string | Buffer },
    @Body() rawPayload: unknown,
  ) {
    const rawBody =
      typeof req.rawBody === 'string'
        ? req.rawBody
        : Buffer.isBuffer(req.rawBody)
          ? req.rawBody.toString('utf8')
          : JSON.stringify(req.body ?? rawPayload ?? {});

    return this.trackingCod.ingestProviderWebhook({
      providerCode,
      rawBody,
      signatureHeader,
      timestampHeader,
      rawPayload,
    });
  }
}

/* ============================================================================
 * 4. Customer Shipment Tracking Data Foundation (Phase 8 Handoff)
 * ============================================================================ */

@ApiTags('Customer Shipment Tracking Foundation (Phase 8)')
@ApiBearerAuth()
@Controller('customer/orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CustomerShipmentTrackingController {
  constructor(
    @Inject(CourierShipmentAndPickupService)
    private readonly shipmentPickup: CourierShipmentAndPickupService,
  ) {}

  @Get(':orderGroupId/shipments')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  getOrderShipments(
    @Req() req: AuthenticatedRequest,
    @Param('orderGroupId') orderGroupId: string,
  ) {
    return this.shipmentPickup.getCustomerOrderShipments(req.principal!, orderGroupId);
  }
}
