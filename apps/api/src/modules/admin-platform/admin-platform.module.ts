import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { RolesModule } from '../roles/roles.module';
import { AdminPlatformDashboardReportsService } from './admin-platform-dashboard-reports.service';
import { AdminPlatformGovernanceService } from './admin-platform-governance.service';
import { AdminPlatformController } from './admin-platform.controller';

@Module({
  imports: [AuditModule, RolesModule],
  controllers: [AdminPlatformController],
  providers: [AdminPlatformDashboardReportsService, AdminPlatformGovernanceService],
  exports: [AdminPlatformDashboardReportsService, AdminPlatformGovernanceService],
})
export class AdminPlatformModule {}
