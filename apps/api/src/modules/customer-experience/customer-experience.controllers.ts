import {
  Body,
  Controller,
  Delete,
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
import type { FastifyRequest } from 'fastify';
import {
  CustomerDevicePlatform,
  FulfilmentMode,
  PaymentMethodType,
  PermissionCode,
} from '@dc/shared-types';
import {
  checkoutSubmitSchema,
  customerAddressCreateSchema,
  customerAddressUpdateSchema,
  customerCartAddItemSchema,
  customerCartUpdateItemSchema,
  customerPasswordResetRequestSchema,
  customerProfileUpdateSchema,
  customerPushTokenRegisterSchema,
  customerRegisterSchema,
  orderCancelSchema,
} from '@dc/validation';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { CustomerAccountCartTrackingService } from './customer-account-cart-tracking.service';
import { CustomerNotificationsService } from './customer-notifications.service';
import { CustomerStorefrontService } from './customer-storefront.service';

/* ============================================================================
 * 1. Customer Public Storefront & Product Discovery (/api/dc/v1/storefront)
 * ============================================================================ */

@ApiTags('Customer Storefront & Discovery')
@Controller('storefront')
export class CustomerStorefrontController {
  constructor(
    @Inject(CustomerStorefrontService) private readonly storefront: CustomerStorefrontService,
  ) {}

  @Get('home')
  getHome(@Query() query: Record<string, unknown>) {
    return this.storefront.getHomeFeed(query);
  }

  @Get('sellers')
  listSellers(@Query() query: Record<string, unknown>) {
    return this.storefront.listSellers(query);
  }

  @Get('sellers/:sellerId')
  getSeller(@Param('sellerId') sellerId: string) {
    return this.storefront.getSellerDetail(sellerId);
  }

  @Get('products')
  searchProducts(@Query() query: Record<string, unknown>) {
    return this.storefront.searchProducts(query);
  }

  @Get('products/:productId')
  getProduct(@Param('productId') productId: string, @Query('branchId') branchId?: string) {
    return this.storefront.getProductDetail(productId, branchId);
  }
}

/* ============================================================================
 * 2. Customer Self-Registration & Password Recovery (/api/dc/v1/customer/auth)
 * ============================================================================ */

@ApiTags('Customer Auth')
@Controller('customer/auth')
export class CustomerAuthController {
  constructor(
    @Inject(CustomerAccountCartTrackingService)
    private readonly service: CustomerAccountCartTrackingService,
  ) {}

  @Post('register')
  register(
    @Body(new ZodValidationPipe(customerRegisterSchema))
    body: {
      fullName: string;
      email?: string;
      phoneE164: string;
      password: string;
      defaultCity?: string;
      defaultPincode?: string;
      deviceId?: string;
    },
    @Req() req: FastifyRequest,
  ) {
    return this.service.registerCustomer(body, req.ip);
  }

  @Post('password-reset/request')
  @HttpCode(200)
  requestPasswordReset(
    @Body(new ZodValidationPipe(customerPasswordResetRequestSchema))
    body: { identifier: string },
    @Req() req: FastifyRequest,
  ) {
    return this.service.requestPasswordReset(body.identifier, req.ip);
  }
}

/* ============================================================================
 * 3. Authenticated Customer Account, Addresses, Cart, Checkout, Tracking & Notifications
 *    (/api/dc/v1/customer/*)
 * ============================================================================ */

@ApiTags('Customer Account, Cart, Tracking & Notifications')
@ApiBearerAuth()
@Controller('customer')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CustomerExperienceController {
  constructor(
    @Inject(CustomerAccountCartTrackingService)
    private readonly service: CustomerAccountCartTrackingService,
    @Inject(CustomerNotificationsService)
    private readonly notifications: CustomerNotificationsService,
  ) {}

  /* --- Profile --- */

  @Get('profile')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.service.getProfile(req.principal!);
  }

  @Patch('profile')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(customerProfileUpdateSchema))
    body: {
      fullName?: string;
      defaultCity?: string | null;
      defaultPincode?: string | null;
      pushNotificationsEnabled?: boolean;
      smsNotificationsEnabled?: boolean;
      emailNotificationsEnabled?: boolean;
    },
  ) {
    return this.service.updateProfile(req.principal!, body);
  }

  /* --- Saved Addresses --- */

  @Get('addresses')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  listAddresses(@Req() req: AuthenticatedRequest) {
    return this.service.listAddresses(req.principal!);
  }

  @Post('addresses')
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  createAddress(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(customerAddressCreateSchema))
    body: {
      label: string;
      recipientName: string;
      phoneE164: string;
      addressLine1: string;
      addressLine2?: string | null;
      landmark?: string | null;
      city: string;
      stateCode: string;
      pincode: string;
      countryCode: string;
      deliveryInstructions?: string | null;
      isDefault: boolean;
    },
  ) {
    return this.service.createAddress(req.principal!, body);
  }

  @Patch('addresses/:addressId')
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  updateAddress(
    @Req() req: AuthenticatedRequest,
    @Param('addressId') addressId: string,
    @Body(new ZodValidationPipe(customerAddressUpdateSchema))
    body: Record<string, unknown>,
  ) {
    return this.service.updateAddress(req.principal!, addressId, body);
  }

  @Post('addresses/:addressId/default')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  setDefaultAddress(@Req() req: AuthenticatedRequest, @Param('addressId') addressId: string) {
    return this.service.setDefaultAddress(req.principal!, addressId);
  }

  @Delete('addresses/:addressId')
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  deleteAddress(@Req() req: AuthenticatedRequest, @Param('addressId') addressId: string) {
    return this.service.deleteAddress(req.principal!, addressId);
  }

  /* --- Persistent Multi-Seller Cart --- */

  @Get('cart')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  getCart(@Req() req: AuthenticatedRequest) {
    return this.service.getCart(req.principal!);
  }

  @Post('cart/items')
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  addToCart(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(customerCartAddItemSchema))
    body: {
      sellerId: string;
      branchId: string;
      productId: string;
      variantId: string;
      quantity: string;
    },
  ) {
    return this.service.addToCart(req.principal!, body);
  }

  @Patch('cart/items/:cartItemId')
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  updateCartItem(
    @Req() req: AuthenticatedRequest,
    @Param('cartItemId') cartItemId: string,
    @Body(new ZodValidationPipe(customerCartUpdateItemSchema)) body: { quantity: string },
  ) {
    return this.service.updateCartItem(req.principal!, cartItemId, body.quantity);
  }

  @Delete('cart/items/:cartItemId')
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  removeCartItem(@Req() req: AuthenticatedRequest, @Param('cartItemId') cartItemId: string) {
    return this.service.removeCartItem(req.principal!, cartItemId);
  }

  @Delete('cart')
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  clearCart(@Req() req: AuthenticatedRequest) {
    return this.service.clearCart(req.principal!);
  }

  /* --- Customer Checkout Wrapper (Reuses Phase 4 CheckoutService + Clears Cart + Emits Notification) --- */

  @Post('checkout')
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  submitCustomerCheckout(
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
    return this.service.submitCustomerCheckout(req.principal!, body);
  }

  @Post('orders/:orderGroupId/cancel')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.CUSTOMER_CHECKOUT)
  cancelOrderWithNotification(
    @Req() req: AuthenticatedRequest,
    @Param('orderGroupId') orderGroupId: string,
    @Body(new ZodValidationPipe(orderCancelSchema))
    body: { reason: string; sellerOrderId?: string },
  ) {
    return this.service.cancelCustomerOrderWithNotification(req.principal!, orderGroupId, body);
  }

  /* --- Unified Multi-Delivery Order Tracking --- */

  @Get('orders/:orderGroupId/unified-tracking')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  getUnifiedTracking(
    @Req() req: AuthenticatedRequest,
    @Param('orderGroupId') orderGroupId: string,
  ) {
    return this.service.getUnifiedOrderTracking(req.principal!, orderGroupId);
  }

  /* --- In-App Notifications & Push Token Registration --- */

  @Get('notifications')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  listNotifications(@Req() req: AuthenticatedRequest, @Query() query: Record<string, unknown>) {
    return this.notifications.listMyNotifications(req.principal!, query);
  }

  @Post('notifications/:notificationId/read')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  markNotificationRead(
    @Req() req: AuthenticatedRequest,
    @Param('notificationId') notificationId: string,
  ) {
    return this.notifications.markRead(req.principal!, notificationId);
  }

  @Post('notifications/read-all')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  markAllNotificationsRead(@Req() req: AuthenticatedRequest) {
    return this.notifications.markAllRead(req.principal!);
  }

  @Post('devices/push-token')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  registerPushToken(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(customerPushTokenRegisterSchema))
    body: {
      deviceId: string;
      platform: CustomerDevicePlatform;
      pushToken: string;
      appVersion?: string;
    },
  ) {
    return this.notifications.registerPushToken(req.principal!, body);
  }

  @Delete('devices/push-token/:deviceId')
  @RequirePermissions(PermissionCode.CUSTOMER_ORDERS_READ)
  unregisterPushToken(@Req() req: AuthenticatedRequest, @Param('deviceId') deviceId: string) {
    return this.notifications.unregisterPushToken(req.principal!, deviceId);
  }
}
