import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import {
  CustomerHubTrackingController,
  HubOperationsController,
  SellerHubConsignmentsController,
} from './hub-operations.controllers';
import { HubOperationsService } from './hub-operations.service';

@Module({
  imports: [AuditModule],
  controllers: [
    HubOperationsController,
    SellerHubConsignmentsController,
    CustomerHubTrackingController,
  ],
  providers: [HubOperationsService],
  exports: [HubOperationsService],
})
export class HubOperationsModule {}
