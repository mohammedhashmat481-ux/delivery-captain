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
import { FulfilmentMode, PaymentMethodType, PermissionCode } from '@dc/shared-types';
import {
  checkoutPreviewSchema,
  checkoutSubmitSchema,
  mockCarrierEventSchema,
  orderCancelSchema,
  sellerOrderAcceptSchema,
  sellerOrderPrepUpdateSchema,
  sellerOrderRejectSchema,
} from '@dc/validation';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CheckoutService } from './checkout.service';
import { OrderFulfilmentService } from './order-fulfilment.service';

/* ============================================================================
 * 1. Unified Multi-Seller Checkout Controller (/api/dc/v1/checkout)
 * ============================================================================ */

@ApiTags('Checkout (Unified Multi-Seller)')
@ApiBearerAuth()
@Controller('checkout')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CheckoutController {
  constructor(
    @Inject(CheckoutService) private readonly checkoutService: CheckoutService,
  ) {}

  @Post('preview')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  preview(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(checkoutPreviewSchema))
    body: {
      items: Array<{
        sellerId: string;
        branchId: string;
        productId: string;
        variantId: string;
        quantity: string;
      }>;
      deliveryAddress: {
        recipientName: string;
        phoneE164: string;
        addressLine1: string;
        addressLine2?: string | null;
        landmark?: string | null;
        city: string;
        stateCode: string;
        pincode: string;
        countryCode: string;
        latitude?: number | null;
        longitude?: number | null;
      };
      paymentMethod: PaymentMethodType;
      deliveryInstructions?: string | null;
      requestedFulfilmentMode?: FulfilmentMode;
    },
  ) {
    return this.checkoutService.previewCheckout(req.principal!, body);
  }

  @Post()
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  async submit(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(checkoutSubmitSchema))
    body: {
      idempotencyKey: string;
      items: Array<{
        sellerId: string;
        branchId: string;
        productId: string;
        variantId: string;
        quantity: string;
      }>;
      deliveryAddress: {
        recipientName: string;
        phoneE164: string;
        addressLine1: string;
        addressLine2?: string | null;
        landmark?: string | null;
        city: string;
        stateCode: string;
        pincode: string;
        countryCode: string;
        latitude?: number | null;
        longitude?: number | null;
      };
      paymentMethod: PaymentMethodType;
      deliveryInstructions?: string | null;
      requestedFulfilmentMode?: FulfilmentMode;
    },
  ) {
    const result = await this.checkoutService.executeCheckout(req.principal!, body);
    const g = result.orderGroup;
    return {
      duplicatePrevented: result.duplicatePrevented,
      orderGroup: {
        id: g.id,
        orderGroupCode: g.orderGroupCode,
        status: g.status,
        paymentMethod: g.paymentMethod,
        currencyCode: g.currencyCode,
        itemsSubtotalMinor: g.itemsSubtotalMinor.toString(),
        deliveryFeeTotalMinor: g.deliveryFeeTotalMinor.toString(),
        taxTotalMinor: g.taxTotalMinor.toString(),
        grandTotalMinor: g.grandTotalMinor.toString(),
        deliveryCity: g.deliveryCity,
        deliveryPincode: g.deliveryPincode,
        separateDeliveriesCount: g.sellerOrders.length,
        createdAt: g.createdAt,
        deliveries: g.sellerOrders.map((so) => ({
          sellerOrderId: so.id,
          sellerOrderCode: so.sellerOrderCode,
          sellerId: so.sellerId,
          branchId: so.sellerBranchId,
          businessCategory: so.businessCategory,
          fulfilmentMode: so.fulfilmentMode,
          status: so.status,
          itemSubtotalMinor: so.itemSubtotalMinor.toString(),
          deliveryFeeMinor: (so.fulfilmentGroups[0]?.deliveryFeeMinor ?? 0n).toString(),
          codPayableOnDeliveryMinor: (so.fulfilmentGroups[0]?.codExpectedMinor ?? 0n).toString(),
          promisedEtaAt: so.fulfilmentGroups[0]?.promisedEtaAt ?? null,
          localDeliveryJobId: so.deliveryJobs[0]?.id ?? null,
          carrierShipment: so.carrierShipments[0]
            ? {
                id: so.carrierShipments[0].id,
                carrierCode: so.carrierShipments[0].carrierCode,
                awbNumber: so.carrierShipments[0].awbNumber,
                status: so.carrierShipments[0].status,
                isMockShipment: so.carrierShipments[0].isMockShipment,
              }
            : null,
          items: so.items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            productName: i.productNameSnapshot,
            variantName: i.variantNameSnapshot,
            sku: i.skuSnapshot,
            unitType: i.unitType,
            quantity: i.quantity,
            unitPriceMinor: i.unitPriceMinor.toString(),
            lineSubtotalMinor: i.lineSubtotalMinor.toString(),
          })),
        })),
      },
      codObligations: result.codObligations,
    };
  }
}

/* ============================================================================
 * 2. Customer Order History, Tracking & Cancellation Controller (/api/dc/v1/orders)
 * ============================================================================ */

@ApiTags('Customer Orders & Unified Tracking')
@ApiBearerAuth()
@Controller('orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CustomerOrdersController {
  constructor(
    @Inject(OrderFulfilmentService) private readonly fulfilmentService: OrderFulfilmentService,
  ) {}

  @Get()
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  listOwnOrders(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.fulfilmentService.listCustomerOrders(req.principal!, query);
  }

  @Get(':orderGroupId')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  getOrderDetail(
    @Req() req: AuthenticatedRequest,
    @Param('orderGroupId') orderGroupId: string,
  ) {
    return this.fulfilmentService.getCustomerOrderDetail(req.principal!, orderGroupId);
  }

  @Get(':orderGroupId/tracking')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  getOrderTracking(
    @Req() req: AuthenticatedRequest,
    @Param('orderGroupId') orderGroupId: string,
  ) {
    return this.fulfilmentService.getCustomerOrderTracking(req.principal!, orderGroupId);
  }

  @Post(':orderGroupId/cancel')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  cancelOrder(
    @Req() req: AuthenticatedRequest,
    @Param('orderGroupId') orderGroupId: string,
    @Body(new ZodValidationPipe(orderCancelSchema))
    body: { reason: string; sellerOrderId?: string },
  ) {
    return this.fulfilmentService.cancelCustomerOrder(req.principal!, orderGroupId, body);
  }
}

/* ============================================================================
 * 3. Seller Order Management Controller (/api/dc/v1/seller/orders)
 * ============================================================================ */

@ApiTags('Seller Orders & Fulfilment Workflows')
@ApiBearerAuth()
@Controller('seller/orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerOrderFulfilmentController {
  constructor(
    @Inject(OrderFulfilmentService) private readonly fulfilmentService: OrderFulfilmentService,
  ) {}

  @Get()
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  listOrders(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.fulfilmentService.listSellerOrders(req.principal!, query);
  }

  @Get(':sellerOrderId')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  getOrderDetail(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
  ) {
    return this.fulfilmentService.getSellerOrderDetail(req.principal!, sellerOrderId);
  }

  @Post(':sellerOrderId/accept')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  acceptOrder(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
    @Body(new ZodValidationPipe(sellerOrderAcceptSchema))
    body: { prepEstimateMinutes?: number },
  ) {
    return this.fulfilmentService.acceptSellerOrder(req.principal!, sellerOrderId, body);
  }

  @Post(':sellerOrderId/reject')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  rejectOrder(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
    @Body(new ZodValidationPipe(sellerOrderRejectSchema))
    body: { reason: string },
  ) {
    return this.fulfilmentService.rejectSellerOrder(req.principal!, sellerOrderId, body);
  }

  @Post(':sellerOrderId/preparing')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  markPreparing(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
    @Body(new ZodValidationPipe(sellerOrderAcceptSchema))
    body: { prepEstimateMinutes?: number },
  ) {
    return this.fulfilmentService.markSellerOrderPreparing(req.principal!, sellerOrderId, body);
  }

  @Post(':sellerOrderId/packed')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  markPacked(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
  ) {
    return this.fulfilmentService.markSellerOrderPacked(req.principal!, sellerOrderId);
  }

  @Post(':sellerOrderId/ready')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  markReady(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
  ) {
    return this.fulfilmentService.markSellerOrderReadyForPickup(req.principal!, sellerOrderId);
  }

  @Patch(':sellerOrderId/prep-estimate')
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  updatePrepEstimate(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
    @Body(new ZodValidationPipe(sellerOrderPrepUpdateSchema))
    body: { prepEstimateMinutes: number },
  ) {
    return this.fulfilmentService.updateSellerPrepEstimate(req.principal!, sellerOrderId, body);
  }

  @Post(':sellerOrderId/cancel')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.SELLER_ORDERS_MANAGE)
  cancelOrder(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
    @Body(new ZodValidationPipe(sellerOrderRejectSchema))
    body: { reason: string },
  ) {
    return this.fulfilmentService.cancelSellerOrderBySeller(req.principal!, sellerOrderId, body);
  }
}

/* ============================================================================
 * 4. Operations Admin Global Order Monitoring Controller (/api/dc/v1/admin/orders)
 * ============================================================================ */

@ApiTags('Operations Admin — Global Orders & Fulfilment')
@ApiBearerAuth()
@Controller('admin/orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminOrdersController {
  constructor(
    @Inject(OrderFulfilmentService) private readonly fulfilmentService: OrderFulfilmentService,
  ) {}

  @Get()
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  listOrders(@Query() query: Record<string, unknown>) {
    return this.fulfilmentService.listAdminOrders(query);
  }

  @Get(':orderGroupId')
  @RequirePermissions(PermissionCode.OPS_ORDERS_READ)
  getOrderDetail(@Param('orderGroupId') orderGroupId: string) {
    return this.fulfilmentService.getAdminOrderDetail(orderGroupId);
  }

  @Post(':orderGroupId/carrier-shipments/:shipmentId/simulate-event')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_ORDERS_OVERRIDE)
  simulateMockCarrierEvent(
    @Req() req: AuthenticatedRequest,
    @Param('orderGroupId') orderGroupId: string,
    @Param('shipmentId') shipmentId: string,
    @Body(new ZodValidationPipe(mockCarrierEventSchema))
    body: {
      status:
        | 'PICKED_UP'
        | 'IN_TRANSIT'
        | 'OUT_FOR_DELIVERY'
        | 'DELIVERED'
        | 'FAILED_DELIVERY'
        | 'RTO_INITIATED';
      locationText?: string;
      note?: string;
    },
  ) {
    return this.fulfilmentService.simulateMockCarrierEvent(
      req.principal!,
      orderGroupId,
      shipmentId,
      body,
    );
  }
}
