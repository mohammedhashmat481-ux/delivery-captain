import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { InventoryMovementType, InventoryReservationStatus } from '@dc/shared-types';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import { PersistenceTx } from '../../persistence/repositories/interfaces';
import {
  IInventoryRepository,
  INVENTORY_REPOSITORY,
} from '../../persistence/repositories/phase3.interfaces';
import {
  IInventoryReservationRepository,
  INVENTORY_RESERVATION_REPOSITORY,
  PersistedInventoryReservation,
} from '../../persistence/repositories/phase4.interfaces';
import {
  formatMilliUnitsToDecimal,
  parseDecimalToMilliUnits,
} from '../inventory/inventory.module';

export interface ReserveInventoryLineInput {
  orderGroupId: string;
  sellerOrderId: string;
  sellerId: string;
  branchId: string;
  variantId: string;
  quantity: string;
  trackInventory: boolean;
  idempotencyKey: string;
  ttlMinutes?: number;
}

const DEFAULT_RESERVATION_TTL_MINUTES = 30;

/**
 * Transaction-Safe Inventory Reservation Engine.
 *
 * Guarantees:
 * - Exact BigInt milli-unit precision (zero floating-point drift).
 * - Optimistic concurrency (`BranchInventory.version`) preventing concurrent overselling.
 * - Zero negative available stock.
 * - Zero double-deduction on confirmation and zero double-release on retries.
 */
@Injectable()
export class InventoryReservationService {
  constructor(
    @Inject(INVENTORY_REPOSITORY) private readonly inventoryRepo: IInventoryRepository,
    @Inject(INVENTORY_RESERVATION_REPOSITORY)
    private readonly reservationRepo: IInventoryReservationRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
  ) {}

  async reserveLineInTx(
    input: ReserveInventoryLineInput,
    actorUserId: string,
    tx: PersistenceTx,
  ): Promise<PersistedInventoryReservation | null> {
    if (!input.trackInventory) {
      return null;
    }

    const existingRes = await this.reservationRepo.findByIdempotencyKey(input.idempotencyKey, tx);
    if (existingRes) {
      return existingRes;
    }

    const qtyMilli = parseDecimalToMilliUnits(input.quantity);
    if (qtyMilli <= 0n) {
      throw new BadRequestException({
        code: 'INVALID_RESERVATION_QUANTITY',
        message: 'Reservation quantity must be strictly positive.',
      });
    }

    const inv = await this.inventoryRepo.findByBranchAndVariant(
      input.sellerId,
      input.branchId,
      input.variantId,
      tx,
    );
    if (!inv) {
      throw new BadRequestException({
        code: 'INVENTORY_NOT_INITIALIZED',
        message: `Inventory record not found for variant ${input.variantId} at branch ${input.branchId}.`,
      });
    }

    const availableMilli = parseDecimalToMilliUnits(inv.availableQuantity);
    const reservedMilli = parseDecimalToMilliUnits(inv.reservedQuantity);

    if (availableMilli < qtyMilli) {
      throw new BadRequestException({
        code: 'INSUFFICIENT_BRANCH_INVENTORY',
        message: `Insufficient stock for variant ${input.variantId} at branch ${input.branchId}: requested ${input.quantity}, available ${inv.availableQuantity}.`,
      });
    }

    const nextAvailableMilli = availableMilli - qtyMilli;
    const nextReservedMilli = reservedMilli + qtyMilli;

    const updatedInv = await this.inventoryRepo.updateInventoryOptimistic(
      {
        inventoryId: inv.id,
        sellerId: input.sellerId,
        expectedVersion: inv.version,
        availableQuantity: formatMilliUnitsToDecimal(nextAvailableMilli),
        reservedQuantity: formatMilliUnitsToDecimal(nextReservedMilli),
      },
      tx,
    );

    if (!updatedInv) {
      throw new ConflictException({
        code: 'INVENTORY_RESERVATION_CONFLICT',
        message:
          'Concurrent checkout modified branch inventory before reservation could lock stock. Please retry.',
      });
    }

    const ttlMs = (input.ttlMinutes ?? DEFAULT_RESERVATION_TTL_MINUTES) * 60 * 1000;
    const reservation = await this.reservationRepo.createReservation(
      {
        inventoryId: inv.id,
        orderGroupId: input.orderGroupId,
        sellerOrderId: input.sellerOrderId,
        sellerId: input.sellerId,
        branchId: input.branchId,
        variantId: input.variantId,
        quantity: formatMilliUnitsToDecimal(qtyMilli),
        status: InventoryReservationStatus.RESERVED,
        idempotencyKey: input.idempotencyKey,
        expiresAt: new Date(Date.now() + ttlMs),
      },
      tx,
    );

    await this.inventoryRepo.createMovement(
      {
        inventoryId: inv.id,
        sellerId: input.sellerId,
        branchId: input.branchId,
        variantId: input.variantId,
        movementType: InventoryMovementType.RESERVATION_HOLD,
        quantityDelta: formatMilliUnitsToDecimal(-qtyMilli),
        quantityBefore: inv.availableQuantity,
        quantityAfter: updatedInv.availableQuantity,
        reason: `Checkout reservation for orderGroup ${input.orderGroupId} / sellerOrder ${input.sellerOrderId}`,
        idempotencyKey: `mov-hold-${input.idempotencyKey}`,
        actorUserId,
      },
      tx,
    );

    return reservation;
  }

  /**
   * Confirms RESERVED stock when the seller accepts/fulfils the order.
   * Available quantity was ALREADY decremented at reservation time, so confirmation
   * clears reservedQuantity without double-deducting available stock!
   */
  async confirmForSellerOrderInTx(
    sellerOrderId: string,
    tx: PersistenceTx,
  ): Promise<PersistedInventoryReservation[]> {
    const reservations = await this.reservationRepo.listBySellerOrder(sellerOrderId, tx);
    const confirmed: PersistedInventoryReservation[] = [];

    for (const res of reservations) {
      if (res.status === InventoryReservationStatus.CONFIRMED) {
        confirmed.push(res);
        continue;
      }
      if (
        res.status !== InventoryReservationStatus.RESERVED &&
        res.status !== InventoryReservationStatus.PENDING
      ) {
        continue;
      }

      const inv = await this.inventoryRepo.findByBranchAndVariant(
        res.sellerId,
        res.branchId,
        res.variantId,
        tx,
      );
      if (inv) {
        const reservedMilli = parseDecimalToMilliUnits(inv.reservedQuantity);
        const qtyMilli = parseDecimalToMilliUnits(res.quantity);
        const nextReservedMilli = reservedMilli >= qtyMilli ? reservedMilli - qtyMilli : 0n;

        const updatedInv = await this.inventoryRepo.updateInventoryOptimistic(
          {
            inventoryId: inv.id,
            sellerId: res.sellerId,
            expectedVersion: inv.version,
            availableQuantity: inv.availableQuantity,
            reservedQuantity: formatMilliUnitsToDecimal(nextReservedMilli),
          },
          tx,
        );
        if (!updatedInv) {
          throw new ConflictException({
            code: 'INVENTORY_CONFIRM_CONFLICT',
            message: 'Concurrent inventory update prevented reservation confirmation. Retry.',
          });
        }
      }

      const updated = await this.reservationRepo.updateReservationStatus(
        res.id,
        {
          status: InventoryReservationStatus.CONFIRMED,
          confirmedAt: new Date(),
        },
        tx,
      );
      confirmed.push(updated);
    }

    return confirmed;
  }

  /**
   * Releases or cancels reservations for a seller order and restores branch availableQuantity.
   * Idempotent: already-released/cancelled/expired reservations are never restored twice.
   */
  async releaseForSellerOrderInTx(
    params: {
      sellerOrderId: string;
      targetStatus:
        | InventoryReservationStatus.RELEASED
        | InventoryReservationStatus.CANCELLED
        | InventoryReservationStatus.EXPIRED;
      reason: string;
      actorUserId: string;
    },
    tx: PersistenceTx,
  ): Promise<PersistedInventoryReservation[]> {
    const reservations = await this.reservationRepo.listBySellerOrder(params.sellerOrderId, tx);
    const released: PersistedInventoryReservation[] = [];

    for (const res of reservations) {
      if (
        res.status === InventoryReservationStatus.RELEASED ||
        res.status === InventoryReservationStatus.CANCELLED ||
        res.status === InventoryReservationStatus.EXPIRED
      ) {
        released.push(res);
        continue;
      }

      const wasReserved =
        res.status === InventoryReservationStatus.RESERVED ||
        res.status === InventoryReservationStatus.PENDING;

      const inv = await this.inventoryRepo.findByBranchAndVariant(
        res.sellerId,
        res.branchId,
        res.variantId,
        tx,
      );
      if (inv) {
        const availMilli = parseDecimalToMilliUnits(inv.availableQuantity);
        const reservedMilli = parseDecimalToMilliUnits(inv.reservedQuantity);
        const qtyMilli = parseDecimalToMilliUnits(res.quantity);

        const nextAvailMilli = availMilli + qtyMilli;
        const nextReservedMilli = wasReserved
          ? reservedMilli >= qtyMilli
            ? reservedMilli - qtyMilli
            : 0n
          : reservedMilli;

        const updatedInv = await this.inventoryRepo.updateInventoryOptimistic(
          {
            inventoryId: inv.id,
            sellerId: res.sellerId,
            expectedVersion: inv.version,
            availableQuantity: formatMilliUnitsToDecimal(nextAvailMilli),
            reservedQuantity: formatMilliUnitsToDecimal(nextReservedMilli),
          },
          tx,
        );
        if (!updatedInv) {
          throw new ConflictException({
            code: 'INVENTORY_RELEASE_CONFLICT',
            message: 'Concurrent inventory update prevented reservation release. Retry.',
          });
        }

        await this.inventoryRepo.createMovement(
          {
            inventoryId: inv.id,
            sellerId: res.sellerId,
            branchId: res.branchId,
            variantId: res.variantId,
            movementType: wasReserved
              ? InventoryMovementType.RESERVATION_RELEASE
              : InventoryMovementType.RETURN_RESTOCK,
            quantityDelta: formatMilliUnitsToDecimal(qtyMilli),
            quantityBefore: inv.availableQuantity,
            quantityAfter: updatedInv.availableQuantity,
            reason: `${params.targetStatus}: ${params.reason}`,
            idempotencyKey: `mov-rel-${res.id}`,
            actorUserId: params.actorUserId,
          },
          tx,
        );
      }

      const updated = await this.reservationRepo.updateReservationStatus(
        res.id,
        {
          status: params.targetStatus,
          releasedAt: new Date(),
          releaseReason: params.reason,
        },
        tx,
      );
      released.push(updated);
    }

    return released;
  }

  /**
   * Transaction-safe expiration sweeper for abandoned/stale reservations.
   */
  async expireStaleReservations(now = new Date(), actorUserId = 'system-sweeper'): Promise<number> {
    const expiredCandidates = await this.reservationRepo.listExpiredActive(now, 100);
    let count = 0;

    for (const res of expiredCandidates) {
      await this.txManager.runInTransaction(async (tx) => {
        const inv = await this.inventoryRepo.findByBranchAndVariant(
          res.sellerId,
          res.branchId,
          res.variantId,
          tx,
        );
        if (inv) {
          const availMilli = parseDecimalToMilliUnits(inv.availableQuantity);
          const reservedMilli = parseDecimalToMilliUnits(inv.reservedQuantity);
          const qtyMilli = parseDecimalToMilliUnits(res.quantity);
          const nextAvail = availMilli + qtyMilli;
          const nextReserved = reservedMilli >= qtyMilli ? reservedMilli - qtyMilli : 0n;

          const updated = await this.inventoryRepo.updateInventoryOptimistic(
            {
              inventoryId: inv.id,
              sellerId: res.sellerId,
              expectedVersion: inv.version,
              availableQuantity: formatMilliUnitsToDecimal(nextAvail),
              reservedQuantity: formatMilliUnitsToDecimal(nextReserved),
            },
            tx,
          );
          if (!updated) return;

          await this.inventoryRepo.createMovement(
            {
              inventoryId: inv.id,
              sellerId: res.sellerId,
              branchId: res.branchId,
              variantId: res.variantId,
              movementType: InventoryMovementType.RESERVATION_RELEASE,
              quantityDelta: formatMilliUnitsToDecimal(qtyMilli),
              quantityBefore: inv.availableQuantity,
              quantityAfter: updated.availableQuantity,
              reason: 'Reservation TTL expired automatically',
              idempotencyKey: `mov-exp-${res.id}`,
              actorUserId,
            },
            tx,
          );
        }

        await this.reservationRepo.updateReservationStatus(
          res.id,
          {
            status: InventoryReservationStatus.EXPIRED,
            releasedAt: now,
            releaseReason: 'RESERVATION_TTL_EXPIRED',
          },
          tx,
        );
        count += 1;
      });
    }

    return count;
  }
}
