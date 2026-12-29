import { Module } from '@nestjs/common';
import { AdaptersModule } from '../adapters/adapters.module';
import { AuditModule } from '../audit/audit.module';
import { SellerOnboardingModule } from '../seller-onboarding/seller-onboarding.module';
import { DeliveryExecutionService } from './delivery-execution.service';
import { DispatchEngineService } from './dispatch-engine.service';
import {
  AdminDispatchController,
  AdminRidersController,
  PrivateProofPhotoController,
  RiderOperationsController,
  RiderPublicApplicationController,
  SellerDeliveryJobsController,
} from './local-delivery.controllers';
import { RiderManagementService } from './rider-management.service';

@Module({
  imports: [AuditModule, AdaptersModule, SellerOnboardingModule],
  controllers: [
    RiderPublicApplicationController,
    RiderOperationsController,
    PrivateProofPhotoController,
    AdminRidersController,
    AdminDispatchController,
    SellerDeliveryJobsController,
  ],
  providers: [RiderManagementService, DispatchEngineService, DeliveryExecutionService],
  exports: [RiderManagementService, DispatchEngineService, DeliveryExecutionService],
})
export class LocalDeliveryModule {}
