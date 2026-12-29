import { Module } from '@nestjs/common';
import { AdaptersModule } from '../adapters/adapters.module';
import { AuditModule } from '../audit/audit.module';
import { CourierLogisticsModule } from '../courier-logistics/courier-logistics.module';
import { FinancialFoundationModule } from '../financial-foundation/financial-foundation.module';
import { OutboxModule } from '../outbox/outbox.module';
import { RiskLimitsModule } from '../risk-limits/risk-limits.module';
import { SellerOnboardingModule } from '../seller-onboarding/seller-onboarding.module';
import {
  AdminOrdersController,
  CheckoutController,
  CustomerOrdersController,
  SellerOrderFulfilmentController,
} from './checkout-fulfilment.controllers';
import { CheckoutService } from './checkout.service';
import { FulfilmentRoutingService } from './fulfilment-routing.service';
import { InventoryReservationService } from './inventory-reservation.service';
import { OrderFulfilmentService } from './order-fulfilment.service';

@Module({
  imports: [
    AuditModule,
    OutboxModule,
    RiskLimitsModule,
    AdaptersModule,
    CourierLogisticsModule,
    FinancialFoundationModule,
    SellerOnboardingModule,
  ],
  controllers: [
    CheckoutController,
    CustomerOrdersController,
    SellerOrderFulfilmentController,
    AdminOrdersController,
  ],
  providers: [
    FulfilmentRoutingService,
    InventoryReservationService,
    CheckoutService,
    OrderFulfilmentService,
  ],
  exports: [
    FulfilmentRoutingService,
    InventoryReservationService,
    CheckoutService,
    OrderFulfilmentService,
  ],
})
export class CheckoutFulfilmentModule {}
