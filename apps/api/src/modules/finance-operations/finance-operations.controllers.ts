import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  CodCollectionExceptionType,
  LedgerAccountType,
  LocalCodStatus,
  PermissionCode,
  SellerSettlementStatus,
  SettlementPaymentMethod,
} from '@dc/shared-types';
import {
  adminHandoverEscalateSchema,
  adminHandoverRejectSchema,
  adminHandoverVerifySchema,
  adminLedgerReverseSchema,
  adminRefundCreateSchema,
  adminRefundDecisionSchema,
  adminSellerAdjustmentSchema,
  adminSettlementConfirmSchema,
  adminSettlementCreateSchema,
  adminSettlementInitiateSchema,
  adminSettlementReverseSchema,
  riderCodCollectSchema,
  riderHandoverSubmitSchema,
} from '@dc/validation';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequireAdminMfa,
  RequirePermissions,
} from '../../common/guards';
import { z } from 'zod';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { RefundLifecycleStatus } from '../../persistence/repositories/phase6.interfaces';
import { CodOperationsService } from './cod-operations.service';

const releaseReserveBodySchema = z
  .object({
    note: z.string().trim().max(400).optional(),
  })
  .strict();

const completeRefundBodySchema = z
  .object({
    providerRefundRef: z.string().trim().max(120).optional(),
  })
  .strict();
import { SettlementAndRefundService } from './settlement-and-refund.service';

/* ============================================================================
 * 1. Rider COD Collection & Handover API (/api/dc/v1/rider/cod)
 * ============================================================================ */

@ApiTags('Rider COD & Cash Handover')
@ApiBearerAuth()
@Controller('rider/cod')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RiderCodController {
  constructor(@Inject(CodOperationsService) private readonly codOps: CodOperationsService) {}

  @Get('summary')
  @RequirePermissions(PermissionCode.RIDER_COD_COLLECT)
  getSummary(@Req() req: AuthenticatedRequest) {
    return this.codOps.getRiderCodSummary(req.principal!);
  }

  @Get('collections')
  @RequirePermissions(PermissionCode.RIDER_COD_COLLECT)
  listCollections(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: LocalCodStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.codOps.listRiderCodCollections(req.principal!, { status, page, limit });
  }

  @Post('collections/:deliveryJobId/collect')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.RIDER_COD_COLLECT)
  collectCod(
    @Req() req: AuthenticatedRequest,
    @Param('deliveryJobId') deliveryJobId: string,
    @Body(new ZodValidationPipe(riderCodCollectSchema))
    body: {
      collectedAmountMinor: string;
      exceptionType: CodCollectionExceptionType;
      exceptionNote?: string;
      allowPartialByPolicy: boolean;
      idempotencyKey: string;
    },
  ) {
    return this.codOps.collectRiderCod(req.principal!, deliveryJobId, body);
  }

  @Post('handovers')
  @RequirePermissions(PermissionCode.RIDER_COD_COLLECT)
  submitHandover(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(riderHandoverSubmitSchema))
    body: {
      collectionIds: string[];
      depositReference?: string;
      evidenceFileName?: string;
      evidenceMimeType?: string;
      evidenceBase64?: string;
      idempotencyKey: string;
    },
  ) {
    return this.codOps.submitRiderHandover(req.principal!, body);
  }

  @Get('handovers')
  @RequirePermissions(PermissionCode.RIDER_COD_COLLECT)
  listHandovers(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED',
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.codOps.listRiderHandovers(req.principal!, { status, page, limit });
  }
}

/* ============================================================================
 * 2. Operations & Finance Admin COD, Ledger, Payables, Settlements & Refunds
 *    (/api/dc/v1/admin/finance)
 * ============================================================================ */

@ApiTags('Operations & Finance Admin — COD, Ledger, Settlements & Refunds')
@ApiBearerAuth()
@Controller('admin/finance')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminFinanceController {
  constructor(
    @Inject(CodOperationsService) private readonly codOps: CodOperationsService,
    @Inject(SettlementAndRefundService) private readonly settlements: SettlementAndRefundService,
  ) {}

  /* --- COD Overview, Collections, Handovers & Reconciliation --- */

  @Get('cod/overview')
  getCodOverview(@Req() req: AuthenticatedRequest) {
    return this.codOps.getCodOverview(req.principal!);
  }

  @Get('reconciliation')
  getReconciliation(@Req() req: AuthenticatedRequest) {
    return this.codOps.getCodOverview(req.principal!);
  }

  @Get('cod/collections')
  listCodCollections(
    @Req() req: AuthenticatedRequest,
    @Query('riderId') riderId?: string,
    @Query('status') status?: LocalCodStatus,
    @Query('orderGroupId') orderGroupId?: string,
    @Query('exceptionOnly') exceptionOnly?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.codOps.listCodCollectionsAdmin(req.principal!, {
      riderId,
      status,
      orderGroupId,
      exceptionOnly,
      search,
      page,
      limit,
    });
  }

  @Get('handovers')
  listHandovers(
    @Req() req: AuthenticatedRequest,
    @Query('riderId') riderId?: string,
    @Query('status') status?: 'SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SHORTAGE_DISPUTED',
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.codOps.listHandoversAdmin(req.principal!, {
      riderId,
      status,
      search,
      page,
      limit,
    });
  }

  @Post('handovers/:batchId/verify')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_COD_VERIFY)
  @RequireAdminMfa()
  verifyHandover(
    @Req() req: AuthenticatedRequest,
    @Param('batchId') batchId: string,
    @Body(new ZodValidationPipe(adminHandoverVerifySchema))
    body: {
      verifiedTotalMinor: string;
      releaseReserveImmediately: boolean;
      verificationNote?: string;
    },
  ) {
    return this.codOps.verifyHandoverAdmin(req.principal!, batchId, body);
  }

  @Post('handovers/:batchId/reject')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_COD_VERIFY)
  @RequireAdminMfa()
  rejectHandover(
    @Req() req: AuthenticatedRequest,
    @Param('batchId') batchId: string,
    @Body(new ZodValidationPipe(adminHandoverRejectSchema)) body: { reason: string },
  ) {
    return this.codOps.rejectHandoverAdmin(req.principal!, batchId, body);
  }

  @Post('handovers/:batchId/escalate')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.OPS_COD_VERIFY)
  @RequireAdminMfa()
  escalateHandover(
    @Req() req: AuthenticatedRequest,
    @Param('batchId') batchId: string,
    @Body(new ZodValidationPipe(adminHandoverEscalateSchema))
    body: {
      escalationNote: string;
      escalationStatus: 'OPEN' | 'UNDER_INVESTIGATION' | 'RESOLVED';
    },
  ) {
    return this.codOps.escalateHandoverDisputeAdmin(req.principal!, batchId, body);
  }

  /* --- Double-Entry Financial Ledger --- */

  @Get('ledger/accounts')
  @RequirePermissions(PermissionCode.FINANCE_LEDGER_READ)
  listLedgerAccounts(
    @Query('accountType') accountType?: LedgerAccountType,
    @Query('ownerId') ownerId?: string,
  ) {
    return this.settlements.listLedgerAccounts({ accountType, ownerId });
  }

  @Get('ledger/transactions')
  @RequirePermissions(PermissionCode.FINANCE_LEDGER_READ)
  listLedgerTransactions(
    @Query('txType') txType?: string,
    @Query('referenceType') referenceType?: string,
    @Query('referenceId') referenceId?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.settlements.listLedgerTransactions({
      txType,
      referenceType,
      referenceId,
      search,
      page,
      limit,
    });
  }

  @Post('ledger/transactions/:transactionId/reverse')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_APPROVE)
  @RequireAdminMfa()
  reverseLedgerTransaction(
    @Req() req: AuthenticatedRequest,
    @Param('transactionId') transactionId: string,
    @Body(new ZodValidationPipe(adminLedgerReverseSchema))
    body: { reason: string; idempotencyKey: string },
  ) {
    return this.settlements.reverseLedgerTransaction(req.principal!, transactionId, body);
  }

  /* --- Seller Payables & Adjustments --- */

  @Get('payables')
  @RequirePermissions(PermissionCode.FINANCE_LEDGER_READ)
  listPayables(
    @Query('sellerId') sellerId?: string,
    @Query('status')
    status?: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED',
    @Query('orderGroupId') orderGroupId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.settlements.listSellerPayablesAdmin({
      sellerId,
      status,
      orderGroupId,
      page,
      limit,
    });
  }

  @Post('payables/:sellerOrderId/release-reserve')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_CREATE)
  @RequireAdminMfa()
  releasePayableReserve(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
    @Body(new ZodValidationPipe(releaseReserveBodySchema.default({})))
    body?: { note?: string },
  ) {
    return this.settlements.releasePayableReserve(req.principal!, sellerOrderId, body?.note);
  }

  @Post('payables/:sellerOrderId/adjust')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_CREATE)
  @RequireAdminMfa()
  adjustSellerPayable(
    @Req() req: AuthenticatedRequest,
    @Param('sellerOrderId') sellerOrderId: string,
    @Body(new ZodValidationPipe(adminSellerAdjustmentSchema))
    body: {
      adjustmentType: 'CREDIT' | 'DEBIT';
      amountMinor: string;
      reason: string;
      idempotencyKey: string;
    },
  ) {
    return this.settlements.createSellerAdjustment(req.principal!, sellerOrderId, body);
  }

  /* --- Seller Settlements (Maker -> Checker -> Initiate -> Confirm -> Retry -> Reverse) --- */

  @Get('settlements')
  @RequirePermissions(PermissionCode.FINANCE_LEDGER_READ)
  listSettlements(
    @Query('sellerId') sellerId?: string,
    @Query('status') status?: SellerSettlementStatus,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.settlements.listSettlementsAdmin({ sellerId, status, search, page, limit });
  }

  @Post('settlements')
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_CREATE)
  @RequireAdminMfa()
  createSettlements(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(adminSettlementCreateSchema))
    body: {
      sellerId?: string;
      sellerOrderIds?: string[];
      sellerIds?: string[];
      paymentMethod: SettlementPaymentMethod;
      supportingDocRef?: string;
      idempotencyKey: string;
    },
  ) {
    return this.settlements.createSettlementBatches(req.principal!, body);
  }

  @Post('settlements/:settlementId/approve')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_APPROVE)
  @RequireAdminMfa()
  approveSettlement(
    @Req() req: AuthenticatedRequest,
    @Param('settlementId') settlementId: string,
  ) {
    return this.settlements.approveSettlement(req.principal!, settlementId);
  }

  @Post('settlements/:settlementId/initiate-payment')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_APPROVE)
  @RequireAdminMfa()
  initiateSettlementPayment(
    @Req() req: AuthenticatedRequest,
    @Param('settlementId') settlementId: string,
    @Body(new ZodValidationPipe(adminSettlementInitiateSchema))
    body: { forceMockFailure: boolean; supportingDocRef?: string },
  ) {
    return this.settlements.initiateSettlementPayment(req.principal!, settlementId, body);
  }

  @Post('settlements/:settlementId/retry')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_APPROVE)
  @RequireAdminMfa()
  retrySettlementPayment(
    @Req() req: AuthenticatedRequest,
    @Param('settlementId') settlementId: string,
    @Body(new ZodValidationPipe(adminSettlementInitiateSchema))
    body: { forceMockFailure: boolean; supportingDocRef?: string },
  ) {
    return this.settlements.initiateSettlementPayment(req.principal!, settlementId, body);
  }

  @Post('settlements/:settlementId/confirm-payment')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_APPROVE)
  @RequireAdminMfa()
  confirmSettlementPayment(
    @Req() req: AuthenticatedRequest,
    @Param('settlementId') settlementId: string,
    @Body(new ZodValidationPipe(adminSettlementConfirmSchema))
    body: { bankOrUtrReference: string; supportingDocRef?: string },
  ) {
    return this.settlements.confirmSettlementPayment(req.principal!, settlementId, body);
  }

  @Post('settlements/:settlementId/reverse')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_SETTLEMENT_APPROVE)
  @RequireAdminMfa()
  reverseSettlement(
    @Req() req: AuthenticatedRequest,
    @Param('settlementId') settlementId: string,
    @Body(new ZodValidationPipe(adminSettlementReverseSchema))
    body: { reason: string; idempotencyKey: string },
  ) {
    return this.settlements.reverseCompletedSettlement(req.principal!, settlementId, body);
  }

  /* --- Refunds --- */

  @Get('refunds')
  @RequirePermissions(PermissionCode.FINANCE_REFUND_APPROVE)
  listRefunds(
    @Query('orderGroupId') orderGroupId?: string,
    @Query('sellerOrderId') sellerOrderId?: string,
    @Query('status') status?: RefundLifecycleStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.settlements.listRefundsAdmin({ orderGroupId, sellerOrderId, status, page, limit });
  }

  @Post('refunds')
  @RequirePermissions(PermissionCode.FINANCE_REFUND_APPROVE)
  createRefund(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(adminRefundCreateSchema))
    body: {
      orderGroupId: string;
      sellerOrderId?: string;
      amountMinor: string;
      reason: string;
      isCodRefundException: boolean;
      idempotencyKey: string;
    },
  ) {
    return this.settlements.createRefundRequest(req.principal!, body);
  }

  @Post('refunds/:refundId/decide')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_REFUND_APPROVE)
  @RequireAdminMfa()
  decideRefund(
    @Req() req: AuthenticatedRequest,
    @Param('refundId') refundId: string,
    @Body(new ZodValidationPipe(adminRefundDecisionSchema))
    body: { decision: 'APPROVE' | 'REJECT'; rejectionReason?: string },
  ) {
    return this.settlements.decideRefund(req.principal!, refundId, body);
  }

  @Post('refunds/:refundId/complete')
  @HttpCode(200)
  @RequirePermissions(PermissionCode.FINANCE_REFUND_APPROVE)
  @RequireAdminMfa()
  completeRefund(
    @Req() req: AuthenticatedRequest,
    @Param('refundId') refundId: string,
    @Body(new ZodValidationPipe(completeRefundBodySchema.default({})))
    body?: { providerRefundRef?: string },
  ) {
    return this.settlements.completeRefund(req.principal!, refundId, body ?? {});
  }
}

/* ============================================================================
 * 3. Seller Financial Portal — STRICTLY READ-ONLY & TENANT-ISOLATED
 *    (/api/dc/v1/seller/finance)
 * ============================================================================ */

@ApiTags('Seller Financial Portal (Read-Only)')
@ApiBearerAuth()
@Controller('seller/finance')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SellerFinanceController {
  constructor(
    @Inject(SettlementAndRefundService) private readonly settlements: SettlementAndRefundService,
  ) {}

  @Get('summary')
  @RequirePermissions(PermissionCode.SELLER_SETTLEMENTS_READ)
  getSummary(@Req() req: AuthenticatedRequest) {
    return this.settlements.getSellerFinanceSummary(req.principal!);
  }

  @Get('payables')
  @RequirePermissions(PermissionCode.SELLER_SETTLEMENTS_READ)
  listPayables(
    @Req() req: AuthenticatedRequest,
    @Query('status')
    status?: 'PENDING_VERIFICATION' | 'ON_HOLD_RESERVE' | 'ELIGIBLE' | 'SETTLED' | 'REVERSED',
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.settlements.listSellerPayables(req.principal!, { status, page, limit });
  }

  @Get('settlements')
  @RequirePermissions(PermissionCode.SELLER_SETTLEMENTS_READ)
  listSettlements(
    @Req() req: AuthenticatedRequest,
    @Query('status') status?: SellerSettlementStatus,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.settlements.listSellerSettlements(req.principal!, { status, page, limit });
  }

  @Get('statement.csv')
  @RequirePermissions(PermissionCode.SELLER_SETTLEMENTS_READ)
  async exportCsv(@Req() req: AuthenticatedRequest, @Res() reply: FastifyReply) {
    const csv = await this.settlements.exportSellerStatementCsv(req.principal!);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="deliverycaptain-seller-statement.csv"')
      .send(csv);
  }
}
