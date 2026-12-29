import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { InventoryMovementType, PermissionCode } from '@dc/shared-types';
import { inventoryAdjustmentSchema } from '@dc/validation';
import {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  BRANCH_REPOSITORY,
  CATALOGUE_REPOSITORY,
  IBranchRepository,
  ICatalogueRepository,
  IInventoryRepository,
  INVENTORY_REPOSITORY,
  PersistedBranchInventory,
} from '../../persistence/repositories/phase3.interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';
import { SellerAccessService } from '../seller-onboarding/seller-access.service';
import { SellerOnboardingModule } from '../seller-onboarding/seller-onboarding.module';

/**
 * Exact fixed-point decimal conversion (scale = 1000 milli-units).
 * NEVER uses floating-point arithmetic for fractional quantities (kg, L, pieces, packets).
 */
export function parseDecimalToMilliUnits(raw: string): bigint {
  const trimmed = raw.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,3}))?$/.exec(trimmed);
  if (!match) {
    throw new BadRequestException({
      code: 'INVALID_QUANTITY_FORMAT',
      message: `Invalid decimal quantity '${raw}'. Maximum 3 decimal places allowed.`,
    });
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2]!);
  const fracPadded = (match[3] ?? '').padEnd(3, '0');
  const frac = BigInt(fracPadded);
  return sign * (whole * 1000n + frac);
}

export function formatMilliUnitsToDecimal(milli: bigint): string {
  const neg = milli < 0n;
  const abs = neg ? -milli : milli;
  const whole = abs / 1000n;
  const frac = abs % 1000n;
  if (frac === 0n) {
    return `${neg ? '-' : ''}${whole.toString()}`;
  }
  const fracStr = frac.toString().padStart(3, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole.toString()}.${fracStr}`;
}

export function computeStockState(
  availableQuantity: string,
  lowStockThreshold: string,
): 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK' {
  const avail = parseDecimalToMilliUnits(availableQuantity);
  const threshold = parseDecimalToMilliUnits(lowStockThreshold);
  if (avail <= 0n) return 'OUT_OF_STOCK';
  if (avail <= threshold) return 'LOW_STOCK';
  return 'IN_STOCK';
}

function enrichInventory(inv: PersistedBranchInventory) {
  return {
    ...inv,
    stockState: computeStockState(inv.availableQuantity, inv.lowStockThreshold),
  };
}

@Injectable()
export class InventoryService {
  constructor(
    @Inject(INVENTORY_REPOSITORY) private readonly repo: IInventoryRepository,
    @Inject(BRANCH_REPOSITORY) private readonly branchRepo: IBranchRepository,
    @Inject(CATALOGUE_REPOSITORY) private readonly catalogueRepo: ICatalogueRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listInventory(principal: AuthenticatedPrincipal, query: Record<string, unknown>) {
    const requestedBranchId =
      typeof query.branchId === 'string' && query.branchId.trim()
        ? query.branchId.trim()
        : undefined;

    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'INVENTORY_READ',
      branchId: requestedBranchId,
    });

    const items = await this.repo.listBySeller(access.sellerId, {
      branchId: requestedBranchId,
      allowedBranchIds: access.allowedBranchIds,
    });
    return {
      inventory: items.map(enrichInventory),
    };
  }

  async getInventoryByVariant(principal: AuthenticatedPrincipal, variantId: string) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'INVENTORY_READ',
    });
    const variant = await this.catalogueRepo.findVariantByIdForSeller(access.sellerId, variantId);
    if (!variant) {
      throw new NotFoundException({ code: 'VARIANT_NOT_FOUND', message: 'Product variant not found.' });
    }
    const items = await this.repo.listBySeller(access.sellerId, {
      variantId,
      allowedBranchIds: access.allowedBranchIds,
    });
    return {
      variantId,
      inventory: items.map(enrichInventory),
    };
  }

  /**
   * Transaction-safe, optimistic-concurrency-protected inventory adjustment with
   * exact milli-unit decimal precision, negative-stock protection, and movement audit log.
   */
  async adjustInventory(
    principal: AuthenticatedPrincipal,
    body: {
      branchId: string;
      variantId: string;
      movementType: InventoryMovementType;
      quantityDelta: string;
      lowStockThreshold?: string;
      reason: string;
      idempotencyKey?: string;
      expectedVersion?: number;
    },
  ) {
    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'INVENTORY_WRITE',
      requireApprovedSeller: true,
      branchId: body.branchId,
    });

    const deltaMilli = parseDecimalToMilliUnits(body.quantityDelta);
    if (deltaMilli === 0n && body.lowStockThreshold === undefined) {
      throw new BadRequestException({
        code: 'ZERO_STOCK_ADJUSTMENT',
        message: 'Quantity delta must be non-zero unless updating lowStockThreshold.',
      });
    }

    return this.txManager.runInTransaction(
      async (tx) => {
        if (body.idempotencyKey) {
          const existingMove = await this.repo.findMovementByIdempotencyKey(body.idempotencyKey, tx);
          if (existingMove) {
            const currentInv = await this.repo.findByBranchAndVariant(
              access.sellerId,
              body.branchId,
              body.variantId,
              tx,
            );
            return {
              inventory: currentInv ? enrichInventory(currentInv) : null,
              movement: existingMove,
              duplicatePrevented: true,
            };
          }
        }

        const branch = await this.branchRepo.findBranchById(access.sellerId, body.branchId, tx);
        if (!branch) {
          throw new NotFoundException({
            code: 'BRANCH_NOT_FOUND',
            message: 'Target branch not found for your seller account.',
          });
        }

        const variant = await this.catalogueRepo.findVariantByIdForSeller(
          access.sellerId,
          body.variantId,
          tx,
        );
        if (!variant) {
          throw new NotFoundException({
            code: 'VARIANT_NOT_FOUND',
            message: 'Product variant not found for your seller account.',
          });
        }

        let existing = await this.repo.findByBranchAndVariant(
          access.sellerId,
          body.branchId,
          body.variantId,
          tx,
        );

        let beforeMilli = 0n;
        let updatedInv: PersistedBranchInventory;

        if (!existing) {
          if (deltaMilli < 0n) {
            throw new BadRequestException({
              code: 'NEGATIVE_INVENTORY_FORBIDDEN',
              message: 'Stock quantity cannot be negative.',
            });
          }
          const afterStr = formatMilliUnitsToDecimal(deltaMilli);
          updatedInv = await this.repo.createInventory(
            {
              sellerId: access.sellerId,
              branchId: branch.id,
              productId: variant.productId,
              variantId: variant.id,
              unitType: variant.unitType,
              availableQuantity: afterStr,
              reservedQuantity: '0',
              lowStockThreshold: body.lowStockThreshold ?? '5',
              allowNegativeStock: false,
            },
            tx,
          );
          existing = updatedInv;
        } else {
          beforeMilli = parseDecimalToMilliUnits(existing.availableQuantity);
          const nextMilli = beforeMilli + deltaMilli;

          if (nextMilli < 0n && !existing.allowNegativeStock) {
            throw new BadRequestException({
              code: 'NEGATIVE_INVENTORY_FORBIDDEN',
              message: `Insufficient stock: current available is ${existing.availableQuantity}, adjustment ${body.quantityDelta} would result in negative stock.`,
            });
          }

          const targetVersion = body.expectedVersion ?? existing.version;
          const result = await this.repo.updateInventoryOptimistic(
            {
              inventoryId: existing.id,
              sellerId: access.sellerId,
              expectedVersion: targetVersion,
              availableQuantity: formatMilliUnitsToDecimal(nextMilli),
              ...(body.lowStockThreshold !== undefined
                ? { lowStockThreshold: body.lowStockThreshold }
                : {}),
            },
            tx,
          );

          if (!result) {
            throw new ConflictException({
              code: 'INVENTORY_CONCURRENCY_CONFLICT',
              message:
                'Inventory was updated concurrently by another request. Refresh current stock and retry.',
            });
          }
          updatedInv = result;
        }

        const movement = await this.repo.createMovement(
          {
            inventoryId: updatedInv.id,
            sellerId: access.sellerId,
            branchId: branch.id,
            variantId: variant.id,
            movementType: body.movementType,
            quantityDelta: formatMilliUnitsToDecimal(deltaMilli),
            quantityBefore: formatMilliUnitsToDecimal(beforeMilli),
            quantityAfter: updatedInv.availableQuantity,
            reason: body.reason,
            idempotencyKey: body.idempotencyKey ?? null,
            actorUserId: principal.sub,
          },
          tx,
        );

        await this.audit.record(
          {
            actorId: principal.sub,
            actorRole: access.staffRole,
            action: 'INVENTORY_ADJUSTED',
            resourceType: 'BranchInventory',
            resourceId: updatedInv.id,
            beforeJson: { availableQuantity: movement.quantityBefore },
            afterJson: {
              availableQuantity: movement.quantityAfter,
              quantityDelta: movement.quantityDelta,
              movementType: body.movementType,
              reason: body.reason,
            },
          },
          tx,
        );

        return {
          inventory: enrichInventory(updatedInv),
          movement,
          duplicatePrevented: false,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async listMovements(principal: AuthenticatedPrincipal, query: Record<string, unknown>) {
    const branchId =
      typeof query.branchId === 'string' && query.branchId.trim()
        ? query.branchId.trim()
        : undefined;
    const variantId =
      typeof query.variantId === 'string' && query.variantId.trim()
        ? query.variantId.trim()
        : undefined;

    const access = await this.sellerAccess.resolveAccess(principal, {
      capability: 'INVENTORY_READ',
      branchId,
    });
    const pagination = parsePaginationQuery(query, ['createdAt'] as const, 'createdAt');

    const result = await this.repo.listMovementsPaginated(
      access.sellerId,
      { branchId, variantId, allowedBranchIds: access.allowedBranchIds },
      pagination,
    );
    return {
      movements: result.items,
      pagination: result.pagination,
    };
  }
}

@ApiTags('Seller Inventory Foundation')
@ApiBearerAuth()
@Controller('seller/inventory')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerInventoryController {
  constructor(@Inject(InventoryService) private readonly service: InventoryService) {}

  @Get()
  @RequirePermissions(PermissionCode.SELLER_INVENTORY_READ)
  list(@Query() query: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    return this.service.listInventory(req.principal!, query);
  }

  @Get('movements')
  @RequirePermissions(PermissionCode.SELLER_INVENTORY_READ)
  movements(@Query() query: Record<string, unknown>, @Req() req: AuthenticatedRequest) {
    return this.service.listMovements(req.principal!, query);
  }

  @Get(':variantId')
  @RequirePermissions(PermissionCode.SELLER_INVENTORY_READ)
  getByVariant(@Param('variantId') variantId: string, @Req() req: AuthenticatedRequest) {
    return this.service.getInventoryByVariant(req.principal!, variantId);
  }

  @Post('adjustments')
  @RequirePermissions(PermissionCode.SELLER_INVENTORY_WRITE)
  adjust(
    @Body(new ZodValidationPipe(inventoryAdjustmentSchema))
    body: Parameters<InventoryService['adjustInventory']>[1],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adjustInventory(req.principal!, body);
  }
}

@Module({
  imports: [SellerOnboardingModule, AuditModule],
  controllers: [SellerInventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
