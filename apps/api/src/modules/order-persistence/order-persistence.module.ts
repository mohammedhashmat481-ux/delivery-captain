import crypto from 'crypto';
import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  assertNonNegativePaise,
  assertPositivePaise,
  BusinessCategory,
  FulfilmentMode,
  PermissionCode,
} from '@dc/shared-types';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  SellerTenantGuard,
} from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  IOrderPersistenceRepository,
  ORDER_PERSISTENCE_REPOSITORY,
  PersistedOrderGroupAggregate,
} from '../../persistence/repositories/interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';
import { OutboxModule, OutboxService } from '../outbox/outbox.module';

export interface PersistParentOrderCommand {
  idempotencyKey: string;
  customerRefId: string;
  externalSource?: 'BELLARY_ONLINE' | 'WOOCOMMERCE' | 'DIRECT_API' | 'EXTERNAL_OMS';
  externalOrderRef?: string | null;
  paymentMethod: 'COD' | 'ONLINE' | 'MIXED';
  deliveryCity: string;
  deliveryPincode: string;
  actorId: string;
  sellerSlices: Array<{
    sellerId: string;
    sellerBranchId?: string | null;
    businessCategory: BusinessCategory;
    fulfilmentMode: FulfilmentMode;
    itemSubtotalMinor: bigint;
    commissionBps: number;
    taxMinor: bigint;
    deliveryFeeMinor: bigint;
  }>;
}

/**
 * Transaction-Safe Multi-Seller Parent Order + Child SellerOrder Persistence Service.
 *
 * Implements Phase 2 Section 8 Transaction #1 WITHOUT implementing full Phase 3
 * customer checkout or catalogue workflows:
 * - Recomputes ALL monetary totals server-side in BIGINT paise (NEVER trusts frontend totals).
 * - Atomically writes CustomerOrderGroup + SellerOrder[] + FulfilmentGroup[] + OutboxEvent + AuditLog.
 * - Enforces idempotency on `idempotencyKey`.
 * - Enforces strict seller tenant scoping on read queries.
 */
@Injectable()
export class OrderPersistenceService {
  constructor(
    @Inject(ORDER_PERSISTENCE_REPOSITORY) private readonly repo: IOrderPersistenceRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async createParentOrderWithSellerOrders(
    cmd: PersistParentOrderCommand,
  ): Promise<{ orderGroup: PersistedOrderGroupAggregate; duplicatePrevented: boolean }> {
    if (cmd.sellerSlices.length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_SELLER_ORDERS',
        message: 'Parent order group requires at least one seller order slice.',
      });
    }

    // Recompute every monetary total strictly on server using integer BIGINT paise
    let itemsSubtotalMinor = 0n;
    let deliveryFeeTotalMinor = 0n;
    let taxTotalMinor = 0n;

    const preparedSellerOrders = cmd.sellerSlices.map((slice, index) => {
      assertPositivePaise(slice.itemSubtotalMinor, 'itemSubtotalMinor');
      assertNonNegativePaise(slice.taxMinor, 'taxMinor');
      assertNonNegativePaise(slice.deliveryFeeMinor, 'deliveryFeeMinor');
      if (!Number.isInteger(slice.commissionBps) || slice.commissionBps < 0 || slice.commissionBps > 10_000) {
        throw new BadRequestException({
          code: 'INVALID_COMMISSION_BPS',
          message: 'Commission basis points must be an integer between 0 and 10000.',
        });
      }

      const commissionMinor = (slice.itemSubtotalMinor * BigInt(slice.commissionBps)) / 10_000n;
      const sellerNetExpectedMinor = slice.itemSubtotalMinor - commissionMinor;
      const codExpectedMinor =
        cmd.paymentMethod === 'COD'
          ? slice.itemSubtotalMinor + slice.taxMinor + slice.deliveryFeeMinor
          : 0n;

      itemsSubtotalMinor += slice.itemSubtotalMinor;
      deliveryFeeTotalMinor += slice.deliveryFeeMinor;
      taxTotalMinor += slice.taxMinor;

      return {
        sellerId: slice.sellerId,
        sellerBranchId: slice.sellerBranchId ?? null,
        sellerOrderCode: `SO-${crypto.randomUUID().slice(0, 8).toUpperCase()}-${index + 1}`,
        businessCategory: slice.businessCategory,
        fulfilmentMode: slice.fulfilmentMode,
        itemSubtotalMinor: slice.itemSubtotalMinor,
        commissionMinor,
        taxMinor: slice.taxMinor,
        sellerNetExpectedMinor,
        deliveryFeeMinor: slice.deliveryFeeMinor,
        codExpectedMinor,
      };
    });

    const grandTotalMinor = itemsSubtotalMinor + deliveryFeeTotalMinor + taxTotalMinor;

    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findOrderGroupByIdempotencyKey(cmd.idempotencyKey, tx);
      if (existing) {
        return { orderGroup: existing, duplicatePrevented: true };
      }

      const orderGroup = await this.repo.createOrderGroupWithSellerOrders(
        {
          orderGroupCode: `COG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          externalSource: cmd.externalSource ?? 'DIRECT_API',
          externalOrderRef: cmd.externalOrderRef ?? null,
          customerRefId: cmd.customerRefId,
          idempotencyKey: cmd.idempotencyKey,
          paymentMethod: cmd.paymentMethod,
          deliveryCity: cmd.deliveryCity,
          deliveryPincode: cmd.deliveryPincode,
          itemsSubtotalMinor,
          deliveryFeeTotalMinor,
          taxTotalMinor,
          grandTotalMinor,
          sellerOrders: preparedSellerOrders,
        },
        tx,
      );

      await this.outbox.enqueue(
        {
          aggregateType: 'CustomerOrderGroup',
          aggregateId: orderGroup.id,
          eventType: 'ORDER_GROUP_PERSISTED',
          payloadJson: {
            orderGroupCode: orderGroup.orderGroupCode,
            sellerOrderCount: orderGroup.sellerOrders.length,
            grandTotalMinor: orderGroup.grandTotalMinor.toString(),
          },
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: cmd.actorId,
          actorRole: null,
          action: 'ORDER_GROUP_CREATED',
          resourceType: 'CustomerOrderGroup',
          resourceId: orderGroup.id,
          afterJson: {
            orderGroupCode: orderGroup.orderGroupCode,
            sellerOrderCount: orderGroup.sellerOrders.length,
            grandTotalMinor: orderGroup.grandTotalMinor.toString(),
          },
        },
        tx,
      );

      return { orderGroup, duplicatePrevented: false };
    });
  }

  async listSellerOrdersForTenant(sellerId: string, query: Record<string, unknown> = {}) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'itemSubtotalMinor', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' && query.status.trim() ? query.status.trim() : undefined;

    const result = await this.repo.listSellerOrdersPaginated(sellerId, { status }, pagination);
    return {
      sellerId,
      orders: result.items.map((o) => ({
        ...o,
        itemSubtotalMinor: o.itemSubtotalMinor.toString(),
        commissionMinor: o.commissionMinor.toString(),
        taxMinor: o.taxMinor.toString(),
        sellerNetExpectedMinor: o.sellerNetExpectedMinor.toString(),
      })),
      pagination: result.pagination,
    };
  }
}

@ApiTags('Seller Orders (Tenant-Scoped Read Shell)')
@ApiBearerAuth()
@Controller('sellers/:sellerId/orders')
@UseGuards(JwtAuthGuard, PermissionsGuard, SellerTenantGuard)
export class SellerOrdersReadController {
  constructor(
    @Inject(OrderPersistenceService) private readonly orderPersistence: OrderPersistenceService,
  ) {}

  @Get()
  @RequirePermissions(PermissionCode.SELLER_ORDERS_READ)
  listOwnSellerOrders(
    @Param('sellerId') sellerId: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.orderPersistence.listSellerOrdersForTenant(sellerId, query);
  }
}

@Module({
  imports: [OutboxModule, AuditModule],
  controllers: [SellerOrdersReadController],
  providers: [OrderPersistenceService],
  exports: [OrderPersistenceService],
})
export class OrderPersistenceModule {}
