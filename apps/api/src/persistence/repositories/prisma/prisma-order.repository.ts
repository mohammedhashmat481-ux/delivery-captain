import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BusinessCategory, FulfilmentMode } from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateOrderGroupPersistenceInput,
  IOrderPersistenceRepository,
  PersistedOrderGroupAggregate,
  PersistedSellerOrderSummary,
  PersistenceTx,
} from '../interfaces';

type PrismaOrderGroupWithChildren = Prisma.CustomerOrderGroupGetPayload<{
  include: { sellerOrders: true; fulfilmentGroups: true };
}>;

function mapOrderGroup(row: PrismaOrderGroupWithChildren): PersistedOrderGroupAggregate {
  return {
    id: row.id,
    orderGroupCode: row.orderGroupCode,
    externalSource: row.externalSource,
    externalOrderRef: row.externalOrderRef,
    customerRefId: row.customerRefId,
    idempotencyKey: row.idempotencyKey,
    itemsSubtotalMinor: row.itemsSubtotalMinor,
    deliveryFeeTotalMinor: row.deliveryFeeTotalMinor,
    taxTotalMinor: row.taxTotalMinor,
    grandTotalMinor: row.grandTotalMinor,
    paymentMethod: row.paymentMethod,
    status: row.status,
    deliveryCity: row.deliveryCity,
    deliveryPincode: row.deliveryPincode,
    createdAt: row.createdAt.toISOString(),
    sellerOrders: row.sellerOrders.map((so) => ({
      id: so.id,
      orderGroupId: so.orderGroupId,
      sellerId: so.sellerId,
      sellerBranchId: so.sellerBranchId,
      sellerOrderCode: so.sellerOrderCode,
      businessCategory: so.businessCategory as BusinessCategory,
      itemSubtotalMinor: so.itemSubtotalMinor,
      commissionMinor: so.commissionMinor,
      taxMinor: so.taxMinor,
      sellerNetExpectedMinor: so.sellerNetExpectedMinor,
      status: so.status,
      createdAt: so.createdAt.toISOString(),
    })),
    fulfilmentGroups: row.fulfilmentGroups.map((fg) => ({
      id: fg.id,
      sellerOrderId: fg.sellerOrderId,
      sellerId: fg.sellerId,
      fulfilmentMode: fg.fulfilmentMode as FulfilmentMode,
      deliveryFeeMinor: fg.deliveryFeeMinor,
      codExpectedMinor: fg.codExpectedMinor,
      status: fg.status,
    })),
  };
}

@Injectable()
export class PrismaOrderPersistenceRepository implements IOrderPersistenceRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findOrderGroupByIdempotencyKey(
    idempotencyKey: string,
    tx?: PersistenceTx,
  ): Promise<PersistedOrderGroupAggregate | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerOrderGroup.findUnique({
      where: { idempotencyKey },
      include: { sellerOrders: true, fulfilmentGroups: true },
    });
    return row ? mapOrderGroup(row) : null;
  }

  async findOrderGroupById(
    id: string,
    tx?: PersistenceTx,
  ): Promise<PersistedOrderGroupAggregate | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.customerOrderGroup.findUnique({
      where: { id },
      include: { sellerOrders: true, fulfilmentGroups: true },
    });
    return row ? mapOrderGroup(row) : null;
  }

  /**
   * Atomically persists a parent CustomerOrderGroup with all child SellerOrders
   * and category-specific FulfilmentGroups inside a single PostgreSQL ACID transaction.
   */
  async createOrderGroupWithSellerOrders(
    input: CreateOrderGroupPersistenceInput,
    tx?: PersistenceTx,
  ): Promise<PersistedOrderGroupAggregate> {
    const execute = async (client: ReturnType<PrismaService['resolveClient']>) => {
      const parent = await client.customerOrderGroup.create({
        data: {
          orderGroupCode: input.orderGroupCode,
          externalSource: input.externalSource,
          externalOrderRef: input.externalOrderRef ?? null,
          customerRefId: input.customerRefId,
          idempotencyKey: input.idempotencyKey,
          itemsSubtotalMinor: input.itemsSubtotalMinor,
          deliveryFeeTotalMinor: input.deliveryFeeTotalMinor,
          taxTotalMinor: input.taxTotalMinor,
          grandTotalMinor: input.grandTotalMinor,
          paymentMethod: input.paymentMethod,
          deliveryCity: input.deliveryCity,
          deliveryPincode: input.deliveryPincode,
        },
      });

      for (const soInput of input.sellerOrders) {
        const so = await client.sellerOrder.create({
          data: {
            orderGroupId: parent.id,
            sellerId: soInput.sellerId,
            sellerBranchId: soInput.sellerBranchId ?? null,
            sellerOrderCode: soInput.sellerOrderCode,
            businessCategory: soInput.businessCategory,
            itemSubtotalMinor: soInput.itemSubtotalMinor,
            commissionMinor: soInput.commissionMinor,
            taxMinor: soInput.taxMinor,
            sellerNetExpectedMinor: soInput.sellerNetExpectedMinor,
          },
        });

        await client.fulfilmentGroup.create({
          data: {
            orderGroupId: parent.id,
            sellerOrderId: so.id,
            sellerId: soInput.sellerId,
            fulfilmentMode: soInput.fulfilmentMode,
            deliveryFeeMinor: soInput.deliveryFeeMinor,
            codExpectedMinor: soInput.codExpectedMinor,
          },
        });
      }

      const full = await client.customerOrderGroup.findUniqueOrThrow({
        where: { id: parent.id },
        include: { sellerOrders: true, fulfilmentGroups: true },
      });
      return mapOrderGroup(full);
    };

    if (tx) return execute(this.prisma.resolveClient(tx));
    return this.prisma.runInTransaction((innerTx) => execute(innerTx));
  }

  /**
   * Strict repository-level tenant isolation: ALWAYS filters by `sellerId`.
   */
  async listSellerOrdersPaginated(
    sellerId: string,
    filter: { status?: string },
    pagination: PaginationParams<'createdAt' | 'itemSubtotalMinor' | 'status'>,
  ): Promise<PaginatedResult<PersistedSellerOrderSummary>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.SellerOrderWhereInput = {
      sellerId,
      ...(filter.status ? { status: filter.status as Prisma.EnumSellerOrderStatusFilter } : {}),
    };

    const [rows, total] = await Promise.all([
      db.sellerOrder.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.sellerOrder.count({ where }),
    ]);

    return buildPaginatedResult(
      rows.map((so) => ({
        id: so.id,
        orderGroupId: so.orderGroupId,
        sellerId: so.sellerId,
        sellerBranchId: so.sellerBranchId,
        sellerOrderCode: so.sellerOrderCode,
        businessCategory: so.businessCategory as BusinessCategory,
        itemSubtotalMinor: so.itemSubtotalMinor,
        commissionMinor: so.commissionMinor,
        taxMinor: so.taxMinor,
        sellerNetExpectedMinor: so.sellerNetExpectedMinor,
        status: so.status,
        createdAt: so.createdAt.toISOString(),
      })),
      total,
      pagination,
    );
  }
}
