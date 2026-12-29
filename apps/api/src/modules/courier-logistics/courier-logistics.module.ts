import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { FinancialFoundationModule } from '../financial-foundation/financial-foundation.module';
import { OutboxModule } from '../outbox/outbox.module';
import { SellerOnboardingModule } from '../seller-onboarding/seller-onboarding.module';
import {
  AdminCourierController,
  CourierWebhookController,
  CustomerShipmentTrackingController,
  SellerShippingController,
} from './courier-logistics.controllers';
import { CourierProviderAndQuoteService } from './courier-provider-quote.service';
import { CourierShipmentAndPickupService } from './courier-shipment-pickup.service';
import { CourierTrackingWebhookCodService } from './courier-tracking-webhook-cod.service';
import {
  CourierAdapterRegistry,
  MockExpressAirAdapter,
  MockSurfaceLogisticsAdapter,
} from './mock-courier.adapters';

@Module({
  imports: [FinancialFoundationModule, AuditModule, OutboxModule, SellerOnboardingModule],
  controllers: [
    AdminCourierController,
    SellerShippingController,
    CourierWebhookController,
    CustomerShipmentTrackingController,
  ],
  providers: [
    MockExpressAirAdapter,
    MockSurfaceLogisticsAdapter,
    CourierAdapterRegistry,
    CourierProviderAndQuoteService,
    CourierShipmentAndPickupService,
    CourierTrackingWebhookCodService,
  ],
  exports: [
    CourierAdapterRegistry,
    CourierProviderAndQuoteService,
    CourierShipmentAndPickupService,
    CourierTrackingWebhookCodService,
  ],
})
export class CourierLogisticsModule {}
