import { Module } from '@nestjs/common';
import { AdaptersModule } from '../adapters/adapters.module';
import { AuditModule } from '../audit/audit.module';
import { FinancialFoundationModule } from '../financial-foundation/financial-foundation.module';
import { OutboxModule } from '../outbox/outbox.module';
import { RiskLimitsModule } from '../risk-limits/risk-limits.module';
import { SellerOnboardingModule } from '../seller-onboarding/seller-onboarding.module';
import { CodOperationsService } from './cod-operations.service';
import {
  AdminFinanceController,
  RiderCodController,
  SellerFinanceController,
} from './finance-operations.controllers';
import { SettlementAndRefundService } from './settlement-and-refund.service';

@Module({
  imports: [
    FinancialFoundationModule,
    RiskLimitsModule,
    AdaptersModule,
    AuditModule,
    OutboxModule,
    SellerOnboardingModule,
  ],
  controllers: [RiderCodController, AdminFinanceController, SellerFinanceController],
  providers: [CodOperationsService, SettlementAndRefundService],
  exports: [CodOperationsService, SettlementAndRefundService],
})
export class FinanceOperationsModule {}
