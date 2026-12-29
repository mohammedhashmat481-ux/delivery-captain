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
  FulfilmentMode,
  PaymentMethodType,
  ProductStatus,
  RoleCode,
  SellerOnboardingStatus,
} from '@dc/shared-types';
import { generateNumericOtp } from '../../common/crypto';
import { AuthenticatedPrincipal } from '../../common/guards';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  BRANCH_REPOSITORY,
  CATALOGUE_REPOSITORY,
  CATEGORY_REPOSITORY,
  IBranchRepository,
  ICatalogueRepository,
  ICategoryRepository,
  IInventoryRepository,
  INVENTORY_REPOSITORY,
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
} from '../../persistence/repositories/phase5.interfaces';
import {
  IPhase8CustomerRepository,
  PHASE8_CUSTOMER_REPOSITORY,
} from '../../persistence/repositories/phase8.interfaces';
import { MockSmsAdapter } from '../adapters/adapters.module';
import { AuditService } from '../audit/audit.module';
import { AuthService } from '../auth/auth.module';
import { CheckoutService } from '../checkout-fulfilment/checkout.service';
import { FulfilmentRoutingService } from '../checkout-fulfilment/fulfilment-routing.service';
import { OrderFulfilmentService } from '../checkout-fulfilment/order-fulfilment.service';
import { CourierShipmentAndPickupService } from '../courier-logistics/courier-shipment-pickup.service';
import { parseDecimalToMilliUnits } from '../inventory/inventory.module';
import { RedisSecurityService } from '../redis-security/redis-security.module';
import { UsersService } from '../users/users.module';
import { CustomerNotificationsService } from './customer-notifications.service';

@Injectable()
export class CustomerAccountCartTrackingService {
  constructor(
    @Inject(PHASE8_CUSTOMER_REPOSITORY) private readonly repo: IPhase8CustomerRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(MockSmsAdapter) private readonly smsAdapter: MockSmsAdapter,
    @Inject(SELLER_ONBOARDING_REPOSITORY)
    private readonly sellerRepo: ISellerOnboardingRepository,
    @Inject(BRANCH_REPOSITORY) private readonly branchRepo: IBranchRepository,
    @Inject(CATEGORY_REPOSITORY) private readonly categoryRepo: ICategoryRepository,
    @Inject(CATALOGUE_REPOSITORY) private readonly catalogueRepo: ICatalogueRepository,
    @Inject(INVENTORY_REPOSITORY) private readonly inventoryRepo: IInventoryRepository,
    @Inject(CHECKOUT_ORDER_REPOSITORY) private readonly orderRepo: ICheckoutOrderRepository,
    @Inject(DELIVERY_DISPATCH_REPOSITORY)
    private readonly dispatchRepo: IDeliveryDispatchRepository,
    @Inject(FulfilmentRoutingService) private readonly routingService: FulfilmentRoutingService,
    @Inject(CheckoutService) private readonly checkoutService: CheckoutService,
    @Inject(OrderFulfilmentService) private readonly orderFulfilmentService: OrderFulfilmentService,
    @Inject(CourierShipmentAndPickupService)
    private readonly courierShipmentService: CourierShipmentAndPickupService,
    @Inject(CustomerNotificationsService)
    private readonly notifications: CustomerNotificationsService,
    @Inject(RedisSecurityService)
    private readonly redisSecurity: RedisSecurityService,
  ) {}

  private async assertRateLimit(key: string, max = 5, windowMs = 60_000): Promise<void> {
    await this.redisSecurity.assertRateLimit({
      key: `cust:${key}`,
      maxAttempts: max,
      windowMs,
    });
  }

  /* ============================================================================
   * 1. CUSTOMER SELF-REGISTRATION, PASSWORD RECOVERY & PROFILE
   * ============================================================================ */

  async registerCustomer(
    body: {
      fullName: string;
      email?: string;
      phoneE164: string;
      password: string;
      defaultCity?: string;
      defaultPincode?: string;
      deviceId?: string;
    },
    ipAddress?: string,
  ) {
    await this.assertRateLimit(`reg:${ipAddress ?? 'local'}:${body.phoneE164}`, 5, 60_000);

    // Strictly force RoleCode.CUSTOMER — NEVER accept role from frontend!
    const user = await this.txManager.runInTransaction(async (tx) => {
      const created = await this.usersService.createUser(
        {
          fullName: body.fullName,
          email: body.email,
          phoneE164: body.phoneE164,
          password: body.password,
          roleCode: RoleCode.CUSTOMER,
          status: AccountStatus.ACTIVE,
        },
        tx,
      );
      await this.repo.upsertProfile(
        created.id,
        {
          defaultCity: body.defaultCity ?? null,
          defaultPincode: body.defaultPincode ?? null,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: created.id,
          actorRole: RoleCode.CUSTOMER,
          action: 'CUSTOMER_REGISTERED',
          resourceType: 'User',
          resourceId: created.id,
          ipAddress,
        },
        tx,
      );
      return created;
    });

    await this.notifications.emitNotification({
      customerUserId: user.id,
      category: CustomerNotificationCategory.ACCOUNT_NOTICE,
      title: 'Welcome to DeliveryCaptain',
      body: `Hi ${user.fullName}, your DeliveryCaptain customer account is ready.`,
      actionRoute: '/account',
    });

    // Delegate session & JWT issuance strictly to existing AuthService
    const loginSession = await this.authService.login(
      {
        identifier: body.email ?? body.phoneE164,
        password: body.password,
        deviceId: body.deviceId,
      },
      ipAddress,
    );

    return {
      ...loginSession,
      registered: true,
    };
  }

  async requestPasswordReset(identifier: string, ipAddress?: string) {
    await this.assertRateLimit(`pwreset:${ipAddress ?? 'local'}:${identifier.toLowerCase()}`, 5, 60_000);

    const user = await this.usersService.findByIdentifier(identifier);
    if (user && user.status === AccountStatus.ACTIVE && user.roles.includes(RoleCode.CUSTOMER)) {
      const otp = generateNumericOtp(6);
      if (user.phoneE164) {
        await this.smsAdapter.sendOtp(user.phoneE164, otp, 'CUSTOMER_PASSWORD_RESET');
      }
      await this.audit.record({
        actorId: user.id,
        actorRole: RoleCode.CUSTOMER,
        action: 'CUSTOMER_PASSWORD_RESET_REQUESTED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress,
      });
    }

    // Generic anti-enumeration response — NEVER return plaintext OTP or account existence!
    return {
      accepted: true,
      channelMode: 'MOCK_LOCAL_SMS_ONLY',
      message:
        'If an active customer account matches that contact, a recovery code has been dispatched via the configured notification adapter.',
    };
  }

  async getProfile(principal: AuthenticatedPrincipal) {
    const user = await this.usersService.findById(principal.sub);
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Customer not found.' });
    }
    const [profile, addresses, unreadNotifications] = await Promise.all([
      this.repo.findProfileByUserId(principal.sub),
      this.repo.listAddresses(principal.sub),
      this.repo.countUnreadNotifications(principal.sub),
    ]);

    return {
      profile: {
        userId: user.id,
        fullName: user.fullName,
        email: user.email,
        phoneE164: user.phoneE164,
        status: user.status,
        roles: user.roles,
        defaultCity: profile?.defaultCity ?? null,
        defaultPincode: profile?.defaultPincode ?? null,
        pushNotificationsEnabled: profile?.pushNotificationsEnabled ?? true,
        smsNotificationsEnabled: profile?.smsNotificationsEnabled ?? true,
        emailNotificationsEnabled: profile?.emailNotificationsEnabled ?? true,
        savedAddressesCount: addresses.length,
        unreadNotificationsCount: unreadNotifications,
      },
    };
  }

  async updateProfile(
    principal: AuthenticatedPrincipal,
    body: {
      fullName?: string;
      defaultCity?: string | null;
      defaultPincode?: string | null;
      pushNotificationsEnabled?: boolean;
      smsNotificationsEnabled?: boolean;
      emailNotificationsEnabled?: boolean;
    },
  ) {
    await this.txManager.runInTransaction(async (tx) => {
      if (body.fullName) {
        await this.repo.updateUserFullName(principal.sub, body.fullName, tx);
      }
      await this.repo.upsertProfile(
        principal.sub,
        {
          defaultCity: body.defaultCity,
          defaultPincode: body.defaultPincode,
          pushNotificationsEnabled: body.pushNotificationsEnabled,
          smsNotificationsEnabled: body.smsNotificationsEnabled,
          emailNotificationsEnabled: body.emailNotificationsEnabled,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'CUSTOMER_PROFILE_UPDATED',
          resourceType: 'CustomerProfile',
          resourceId: principal.sub,
        },
        tx,
      );
    });
    return this.getProfile(principal);
  }

  /* ============================================================================
   * 2. SAVED ADDRESS MANAGEMENT (Strict IDOR Protection)
   * ============================================================================ */

  async listAddresses(principal: AuthenticatedPrincipal) {
    const addresses = await this.repo.listAddresses(principal.sub);
    return { addresses };
  }

  async createAddress(
    principal: AuthenticatedPrincipal,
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
    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.listAddresses(principal.sub, tx);
      const shouldBeDefault = body.isDefault || existing.length === 0;
      if (shouldBeDefault) {
        await this.repo.clearDefaultAddresses(principal.sub, tx);
      }
      const address = await this.repo.createAddress(
        {
          customerUserId: principal.sub,
          label: body.label,
          recipientName: body.recipientName,
          phoneE164: body.phoneE164,
          addressLine1: body.addressLine1,
          addressLine2: body.addressLine2 ?? null,
          landmark: body.landmark ?? null,
          city: body.city,
          stateCode: body.stateCode,
          pincode: body.pincode,
          countryCode: body.countryCode,
          deliveryInstructions: body.deliveryInstructions ?? null,
          isDefault: shouldBeDefault,
        },
        tx,
      );
      return { address };
    });
  }

  async updateAddress(
    principal: AuthenticatedPrincipal,
    addressId: string,
    body: Partial<{
      label: string;
      recipientName: string;
      phoneE164: string;
      addressLine1: string;
      addressLine2: string | null;
      landmark: string | null;
      city: string;
      stateCode: string;
      pincode: string;
      countryCode: string;
      deliveryInstructions: string | null;
      isDefault: boolean;
    }>,
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findAddressById(addressId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'ADDRESS_NOT_FOUND', message: 'Address not found.' });
      }
      if (existing.customerUserId !== principal.sub) {
        throw new ForbiddenException({
          code: 'ADDRESS_OWNERSHIP_DENIED',
          message: 'You are not authorized to modify this address.',
        });
      }
      if (body.isDefault) {
        await this.repo.clearDefaultAddresses(principal.sub, tx);
      }
      const address = await this.repo.updateAddress(addressId, body, tx);
      return { address };
    });
  }

  async setDefaultAddress(principal: AuthenticatedPrincipal, addressId: string) {
    return this.updateAddress(principal, addressId, { isDefault: true });
  }

  async deleteAddress(principal: AuthenticatedPrincipal, addressId: string) {
    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findAddressById(addressId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'ADDRESS_NOT_FOUND', message: 'Address not found.' });
      }
      if (existing.customerUserId !== principal.sub) {
        throw new ForbiddenException({
          code: 'ADDRESS_OWNERSHIP_DENIED',
          message: 'You are not authorized to delete this address.',
        });
      }
      await this.repo.deleteAddress(addressId, tx);
      const remaining = await this.repo.listAddresses(principal.sub, tx);
      if (existing.isDefault && remaining.length > 0 && !remaining.some((a) => a.isDefault)) {
        await this.repo.updateAddress(remaining[0]!.id, { isDefault: true }, tx);
      }
      return { deleted: true, addressId };
    });
  }

  /* ============================================================================
   * 3. PERSISTENT UNIFIED MULTI-SELLER CART (Authoritative Backend Pricing & Stock)
   * ============================================================================ */

  async getCart(principal: AuthenticatedPrincipal) {
    const rawItems = await this.repo.listCartItems(principal.sub);
    const categories = await this.categoryRepo.listCategories({});
    const categoryMap = new Map(categories.map((c) => [c.id, c]));

    const groupsMap = new Map<
      string,
      {
        sellerId: string;
        sellerName: string;
        branchId: string;
        branchName: string;
        branchIsOpen: boolean;
        fulfilmentMode: FulfilmentMode;
        subtotalMinor: bigint;
        items: Array<{
          cartItemId: string;
          sellerId: string;
          branchId: string;
          productId: string;
          variantId: string;
          productName: string;
          variantName: string;
          unitType: string;
          quantity: string;
          unitPriceMinor: string;
          lineSubtotalMinor: string;
          availableQuantity: string;
          isAvailable: boolean;
          unavailableReason: string | null;
        }>;
      }
    >();

    let itemsSubtotalMinor = 0n;
    let unavailableCount = 0;

    // OPEN-005: deduplicate & parallelize per-request entity lookups inside getCart (zero stale cache)
    const uniqueSellerIds = [...new Set(rawItems.map((ci) => ci.sellerId))];
    const uniqueBranchKeys = [...new Set(rawItems.map((ci) => `${ci.sellerId}::${ci.branchId}`))];
    const uniqueProductKeys = [...new Set(rawItems.map((ci) => `${ci.sellerId}::${ci.productId}`))];
    const uniqueInvKeys = [
      ...new Set(rawItems.map((ci) => `${ci.sellerId}::${ci.branchId}::${ci.variantId}`)),
    ];

    const [sellerEntries, branchEntries, productEntries, invEntries] = await Promise.all([
      Promise.all(
        uniqueSellerIds.map(async (id) => [id, await this.sellerRepo.findSellerById(id)] as const),
      ),
      Promise.all(
        uniqueBranchKeys.map(async (k) => {
          const [sId, bId] = k.split('::');
          return [k, await this.branchRepo.findBranchById(sId!, bId!)] as const;
        }),
      ),
      Promise.all(
        uniqueProductKeys.map(async (k) => {
          const [sId, pId] = k.split('::');
          return [k, await this.catalogueRepo.findProductByIdForSeller(sId!, pId!)] as const;
        }),
      ),
      Promise.all(
        uniqueInvKeys.map(async (k) => {
          const [sId, bId, vId] = k.split('::');
          return [k, await this.inventoryRepo.findByBranchAndVariant(sId!, bId!, vId!)] as const;
        }),
      ),
    ]);
    const sellerCache = new Map(sellerEntries);
    const branchCache = new Map(branchEntries);
    const productCache = new Map(productEntries);
    const invCache = new Map(invEntries);

    for (const ci of rawItems) {
      const seller = sellerCache.get(ci.sellerId) ?? null;
      const branch = branchCache.get(`${ci.sellerId}::${ci.branchId}`) ?? null;
      const product = productCache.get(`${ci.sellerId}::${ci.productId}`) ?? null;
      const variant = product?.variants.find((v) => v.id === ci.variantId) ?? null;
      const inv = invCache.get(`${ci.sellerId}::${ci.branchId}::${ci.variantId}`) ?? null;

      let unavailableReason: string | null = null;
      if (!seller || seller.onboardingStatus !== SellerOnboardingStatus.APPROVED || !seller.isActive) {
        unavailableReason = 'Seller is currently unavailable.';
      } else if (!branch || !branch.isActive || !branch.isOpen) {
        unavailableReason = 'Store branch is currently closed.';
      } else if (
        !product ||
        (product.status !== ProductStatus.APPROVED && product.status !== ProductStatus.ACTIVE) ||
        !product.isAvailable
      ) {
        unavailableReason = 'Product is no longer available.';
      } else if (!variant || !variant.isActive || !variant.isAvailable) {
        unavailableReason = 'Selected product variant is unavailable.';
      } else if (
        variant.trackInventory &&
        (!inv || (!inv.allowNegativeStock && Number(inv.availableQuantity) < Number(ci.quantity)))
      ) {
        unavailableReason = `Insufficient stock (available: ${inv?.availableQuantity ?? '0'}).`;
      }

      if (unavailableReason) unavailableCount += 1;

      const unitPriceMinor = variant?.sellingPriceMinor ?? 0n;
      const qtyMilli = parseDecimalToMilliUnits(ci.quantity);
      const lineSubtotalMinor = (unitPriceMinor * qtyMilli + 500n) / 1000n;
      if (!unavailableReason) {
        itemsSubtotalMinor += lineSubtotalMinor;
      }

      const category = product ? categoryMap.get(product.categoryId) : undefined;
      const mode =
        seller && branch
          ? this.routingService.resolveDefaultModeForCategory(
              category?.marketplaceVertical ?? seller.businessCategory,
            )
          : FulfilmentMode.LOCAL_STORE_DELIVERY;

      const groupKey = `${ci.sellerId}::${ci.branchId}`;
      let group = groupsMap.get(groupKey);
      if (!group) {
        group = {
          sellerId: ci.sellerId,
          sellerName: seller?.displayName ?? 'Unavailable Seller',
          branchId: ci.branchId,
          branchName: branch?.name ?? 'Unavailable Branch',
          branchIsOpen: Boolean(branch?.isActive && branch?.isOpen),
          fulfilmentMode: mode,
          subtotalMinor: 0n,
          items: [],
        };
        groupsMap.set(groupKey, group);
      }
      if (!unavailableReason) group.subtotalMinor += lineSubtotalMinor;

      group.items.push({
        cartItemId: ci.id,
        sellerId: ci.sellerId,
        branchId: ci.branchId,
        productId: ci.productId,
        variantId: ci.variantId,
        productName: product?.name ?? 'Unavailable Product',
        variantName: variant?.name ?? 'Unavailable Variant',
        unitType: variant?.unitType ?? 'PIECE',
        quantity: ci.quantity,
        unitPriceMinor: unitPriceMinor.toString(),
        lineSubtotalMinor: lineSubtotalMinor.toString(),
        availableQuantity: inv?.availableQuantity ?? '0',
        isAvailable: unavailableReason === null,
        unavailableReason,
      });
    }

    const sellerGroups = Array.from(groupsMap.values()).map((g) => ({
      ...g,
      subtotalMinor: g.subtotalMinor.toString(),
    }));

    return {
      cart: {
        itemCount: rawItems.length,
        sellerGroupCount: sellerGroups.length,
        unavailableItemCount: unavailableCount,
        canCheckout: rawItems.length > 0 && unavailableCount === 0,
        itemsSubtotalMinor: itemsSubtotalMinor.toString(),
        multiDeliveryNotice:
          sellerGroups.length > 1
            ? `Your cart contains items from ${sellerGroups.length} separate sellers/branches. Final delivery fees and independent ETAs are calculated at checkout.`
            : null,
        sellerGroups,
      },
    };
  }

  async addToCart(
    principal: AuthenticatedPrincipal,
    body: {
      sellerId: string;
      branchId: string;
      productId: string;
      variantId: string;
      quantity: string;
    },
  ) {
    const seller = await this.sellerRepo.findSellerById(body.sellerId);
    if (!seller || seller.onboardingStatus !== SellerOnboardingStatus.APPROVED || !seller.isActive) {
      throw new BadRequestException({ code: 'SELLER_UNAVAILABLE', message: 'Seller is not available.' });
    }
    const branch = await this.branchRepo.findBranchById(body.sellerId, body.branchId);
    if (!branch || !branch.isActive || !branch.isOpen) {
      throw new BadRequestException({
        code: 'BRANCH_UNAVAILABLE',
        message: 'Selected store branch is closed or unavailable.',
      });
    }
    const product = await this.catalogueRepo.findProductByIdForSeller(body.sellerId, body.productId);
    if (
      !product ||
      (product.status !== ProductStatus.APPROVED && product.status !== ProductStatus.ACTIVE) ||
      !product.isAvailable
    ) {
      throw new BadRequestException({
        code: 'PRODUCT_UNAVAILABLE',
        message: 'Product is not available for purchase.',
      });
    }
    const variant = product.variants.find((v) => v.id === body.variantId);
    if (!variant || !variant.isActive || !variant.isAvailable) {
      throw new BadRequestException({
        code: 'VARIANT_UNAVAILABLE',
        message: 'Selected variant is not available.',
      });
    }
    const inv = await this.inventoryRepo.findByBranchAndVariant(
      body.sellerId,
      body.branchId,
      body.variantId,
    );
    if (
      variant.trackInventory &&
      (!inv || (!inv.allowNegativeStock && Number(inv.availableQuantity) < Number(body.quantity)))
    ) {
      throw new BadRequestException({
        code: 'INSUFFICIENT_STOCK',
        message: `Requested quantity exceeds available stock (${inv?.availableQuantity ?? '0'}).`,
      });
    }

    await this.repo.upsertCartItem({
      customerUserId: principal.sub,
      sellerId: body.sellerId,
      branchId: body.branchId,
      productId: body.productId,
      variantId: body.variantId,
      quantity: body.quantity,
    });

    return this.getCart(principal);
  }

  async updateCartItem(principal: AuthenticatedPrincipal, cartItemId: string, quantity: string) {
    const existing = await this.repo.findCartItemById(cartItemId);
    if (!existing) {
      throw new NotFoundException({ code: 'CART_ITEM_NOT_FOUND', message: 'Cart item not found.' });
    }
    if (existing.customerUserId !== principal.sub) {
      throw new ForbiddenException({
        code: 'CART_OWNERSHIP_DENIED',
        message: 'You are not authorized to modify this cart item.',
      });
    }
    if (Number(quantity) <= 0) {
      await this.repo.deleteCartItem(cartItemId);
      return this.getCart(principal);
    }

    const inv = await this.inventoryRepo.findByBranchAndVariant(
      existing.sellerId,
      existing.branchId,
      existing.variantId,
    );
    if (inv && !inv.allowNegativeStock && Number(inv.availableQuantity) < Number(quantity)) {
      throw new BadRequestException({
        code: 'INSUFFICIENT_STOCK',
        message: `Requested quantity exceeds available stock (${inv.availableQuantity}).`,
      });
    }

    await this.repo.updateCartItemQuantity(cartItemId, quantity);
    return this.getCart(principal);
  }

  async removeCartItem(principal: AuthenticatedPrincipal, cartItemId: string) {
    const existing = await this.repo.findCartItemById(cartItemId);
    if (!existing) {
      throw new NotFoundException({ code: 'CART_ITEM_NOT_FOUND', message: 'Cart item not found.' });
    }
    if (existing.customerUserId !== principal.sub) {
      throw new ForbiddenException({
        code: 'CART_OWNERSHIP_DENIED',
        message: 'You are not authorized to remove this cart item.',
      });
    }
    await this.repo.deleteCartItem(cartItemId);
    return this.getCart(principal);
  }

  async clearCart(principal: AuthenticatedPrincipal) {
    const removedCount = await this.repo.clearCart(principal.sub);
    return { removedCount, ...(await this.getCart(principal)) };
  }

  /* ============================================================================
   * 4. CUSTOMER CHECKOUT WRAPPER (Delegates 100% to Phase 4 CheckoutService)
   *    + Clears Cart + Emits ORDER_CONFIRMATION In-App Notification
   * ============================================================================ */

  async submitCustomerCheckout(
    principal: AuthenticatedPrincipal,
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
      clearCart?: boolean;
    },
  ) {
    // Strictly reuse existing Phase 4 CheckoutService — ZERO duplicate order/inventory/COD code!
    const result = await this.checkoutService.executeCheckout(principal, body);
    const g = result.orderGroup;

    if (!result.duplicatePrevented) {
      if (body.clearCart !== false) {
        await this.repo.clearCart(principal.sub);
      }
      await this.notifications.emitNotification({
        customerUserId: principal.sub,
        category: CustomerNotificationCategory.ORDER_CONFIRMATION,
        title: `Order ${g.orderGroupCode} Confirmed`,
        body:
          g.sellerOrders.length > 1
            ? `Your order has been placed with ${g.sellerOrders.length} separate deliveries. Track each delivery individually.`
            : 'Your order has been confirmed and sent to the seller.',
        orderGroupId: g.id,
        actionRoute: `/orders/${g.id}`,
        metadataJson: {
          orderGroupCode: g.orderGroupCode,
          separateDeliveriesCount: g.sellerOrders.length,
          paymentMethod: g.paymentMethod,
        },
      });
    }

    return {
      duplicatePrevented: result.duplicatePrevented,
      paymentNotice:
        g.paymentMethod === PaymentMethodType.ONLINE
          ? 'ONLINE_PAYMENT_DEV_MOCK_ONLY — Live payment gateway is not connected; payment status remains server-controlled.'
          : 'COD payable per physical delivery as shown in your breakdown.',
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
        })),
      },
      codObligations: result.codObligations,
    };
  }

  async cancelCustomerOrderWithNotification(
    principal: AuthenticatedPrincipal,
    orderGroupId: string,
    body: { reason: string; sellerOrderId?: string },
  ) {
    const res = await this.orderFulfilmentService.cancelCustomerOrder(principal, orderGroupId, body);
    await this.notifications.emitNotification({
      customerUserId: principal.sub,
      category: CustomerNotificationCategory.CANCELLATION,
      title: 'Order Cancellation Updated',
      body: body.sellerOrderId
        ? `A seller delivery in your order was cancelled. Reason: ${body.reason}`
        : `Your order cancellation was processed. Reason: ${body.reason}`,
      orderGroupId,
      sellerOrderId: body.sellerOrderId ?? null,
      actionRoute: `/orders/${orderGroupId}`,
    });
    return res;
  }

  /* ============================================================================
   * 5. UNIFIED MULTI-DELIVERY TRACKING AGGREGATOR (Phases 4 + 5 + 6 + 7)
   * ============================================================================ */

  async getUnifiedOrderTracking(principal: AuthenticatedPrincipal, orderGroupId: string) {
    const orderGroup = await this.orderRepo.findOrderGroupById(orderGroupId);
    if (!orderGroup) {
      throw new NotFoundException({ code: 'ORDER_NOT_FOUND', message: 'Order not found.' });
    }
    if (orderGroup.customerRefId !== principal.sub) {
      throw new ForbiddenException({
        code: 'ORDER_OWNERSHIP_DENIED',
        message: 'You are not authorized to view tracking for this order.',
      });
    }

    const [baseTracking, courierShipmentsData] = await Promise.all([
      this.orderFulfilmentService.getCustomerOrderTracking(principal, orderGroupId),
      this.courierShipmentService.getCustomerOrderShipments(principal, orderGroupId),
    ]);

    const courierBySellerOrderId = new Map<
      string,
      (typeof courierShipmentsData.shipments)[number]
    >(courierShipmentsData.shipments.map((s) => [s.sellerOrderId, s]));

    const deliveries = [];
    for (const so of orderGroup.sellerOrders) {
      const fg = so.fulfilmentGroups[0];
      const djSummary = so.deliveryJobs[0];
      const djDetail = djSummary ? await this.dispatchRepo.findJobById(djSummary.id) : null;
      const courierDetail = courierBySellerOrderId.get(so.id) ?? null;
      const seller = await this.sellerRepo.findSellerById(so.sellerId);

      const timelineEvents = orderGroup.trackingEvents
        .filter((e) => e.sellerOrderId === so.id)
        .map((e) => ({
          id: e.id,
          source: e.carrierShipmentId ? 'COURIER' : e.deliveryJobId ? 'LOCAL_DELIVERY' : 'ORDER',
          title: e.eventTitle,
          description: e.eventDescription,
          statusCode: e.eventCode,
          occurredAt: e.occurredAt,
        }));

      deliveries.push({
        sellerOrderId: so.id,
        sellerOrderCode: so.sellerOrderCode,
        sellerId: so.sellerId,
        sellerName: seller?.displayName ?? 'Seller',
        businessCategory: so.businessCategory,
        fulfilmentMode: so.fulfilmentMode,
        sellerOrderStatus: so.status,
        prepEstimateMinutes: so.prepEstimateMinutes,
        itemSubtotalMinor: so.itemSubtotalMinor.toString(),
        deliveryFeeMinor: (fg?.deliveryFeeMinor ?? 0n).toString(),
        codPayableOnDeliveryMinor: (fg?.codExpectedMinor ?? 0n).toString(),
        promisedEtaAt: fg?.promisedEtaAt ?? null,
        items: so.items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          productName: i.productNameSnapshot,
          variantName: i.variantNameSnapshot,
          quantity: i.quantity,
          unitPriceMinor: i.unitPriceMinor.toString(),
          lineSubtotalMinor: i.lineSubtotalMinor.toString(),
        })),
        localDelivery: djSummary
          ? {
              deliveryJobId: djSummary.id,
              status: djDetail?.status ?? djSummary.status,
              riderAssigned: Boolean(djDetail?.riderProfileId ?? djSummary.riderProfileId),
              liveLocationAvailable: false,
              trackingNotice:
                'Status-based tracking active. Live GPS map streaming is not configured in local development mode.',
              deliveredAt: djDetail?.deliveredAt ?? null,
              failureReason: djDetail?.failureReason ?? null,
            }
          : null,
        courierShipment: courierDetail,
        orderTimeline: timelineEvents,
      });
    }

    return {
      orderGroupId: orderGroup.id,
      orderGroupCode: orderGroup.orderGroupCode,
      overallStatus: orderGroup.status,
      paymentMethod: orderGroup.paymentMethod,
      grandTotalMinor: orderGroup.grandTotalMinor.toString(),
      separateDeliveriesCount: deliveries.length,
      honestDeliveryNotice:
        deliveries.length > 1
          ? `This order consists of ${deliveries.length} separate deliveries. Each seller delivery has its own timeline and ETA.`
          : 'Single delivery order.',
      liveLocationSupported: false,
      pollingRecommendedIntervalMs: 15000,
      paymentStatus: orderGroup.payments[0]?.status ?? 'PENDING',
      refunds: orderGroup.refunds.map((r) => ({
        id: r.id,
        sellerOrderId: r.sellerOrderId,
        amountMinor: r.amountMinor.toString(),
        status: r.status,
        reason: r.reason,
        createdAt: r.createdAt,
      })),
      deliveries,
      baseTrackingSummary: baseTracking,
    };
  }
}
