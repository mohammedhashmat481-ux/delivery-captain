import { Module } from '@nestjs/common';
import { AdaptersModule } from '../adapters/adapters.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CheckoutFulfilmentModule } from '../checkout-fulfilment/checkout-fulfilment.module';
import { CourierLogisticsModule } from '../courier-logistics/courier-logistics.module';
import { UsersModule } from '../users/users.module';
import { CustomerAccountCartTrackingService } from './customer-account-cart-tracking.service';
import {
  CustomerAuthController,
  CustomerExperienceController,
  CustomerStorefrontController,
} from './customer-experience.controllers';
import { CustomerNotificationsService } from './customer-notifications.service';
import { CustomerStorefrontService } from './customer-storefront.service';

@Module({
  imports: [
    AdaptersModule,
    AuditModule,
    AuthModule,
    UsersModule,
    CheckoutFulfilmentModule,
    CourierLogisticsModule,
  ],
  controllers: [
    CustomerStorefrontController,
    CustomerAuthController,
    CustomerExperienceController,
  ],
  providers: [
    CustomerNotificationsService,
    CustomerStorefrontService,
    CustomerAccountCartTrackingService,
  ],
  exports: [
    CustomerNotificationsService,
    CustomerStorefrontService,
    CustomerAccountCartTrackingService,
  ],
})
export class CustomerExperienceModule {}
