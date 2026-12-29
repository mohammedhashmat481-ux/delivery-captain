import { Module } from '@nestjs/common';
import { AdaptersModule } from '../adapters/adapters.module';
import { AuditModule } from '../audit/audit.module';
import { RiskLimitsModule } from '../risk-limits/risk-limits.module';
import { CodAndSettlementService } from './cod-and-settlement.service';
import { FinancialLedgerService } from './ledger.service';

@Module({
  imports: [AdaptersModule, AuditModule, RiskLimitsModule],
  providers: [FinancialLedgerService, CodAndSettlementService],
  exports: [FinancialLedgerService, CodAndSettlementService],
})
export class FinancialFoundationModule {}
