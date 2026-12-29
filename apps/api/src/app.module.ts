import { Global, Module } from '@nestjs/common';
import { AppEnvConfig, loadAppConfig } from './config/env';
import { JwtAuthGuard, PermissionsGuard, SellerTenantGuard } from './common/guards';
import { PrismaModule } from './persistence/prisma/prisma.module';
import { AdaptersModule } from './modules/adapters/adapters.module';
import { AdminPlatformModule } from './modules/admin-platform/admin-platform.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BranchesModule } from './modules/branches/branches.module';
import { CatalogueModule } from './modules/catalogue/catalogue.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { CheckoutFulfilmentModule } from './modules/checkout-fulfilment/checkout-fulfilment.module';
import { CourierLogisticsModule } from './modules/courier-logistics/courier-logistics.module';
import { CustomerExperienceModule } from './modules/customer-experience/customer-experience.module';
import { FinanceOperationsModule } from './modules/finance-operations/finance-operations.module';
import { HubOperationsModule } from './modules/hub-operations/hub-operations.module';
import { FinancialFoundationModule } from './modules/financial-foundation/financial-foundation.module';
import { HealthModule } from './modules/health/health.module';
import { IdempotencyModule } from './modules/idempotency/idempotency.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { LocalDeliveryModule } from './modules/local-delivery/local-delivery.module';
import { OrderPersistenceModule } from './modules/order-persistence/order-persistence.module';
import { OutboxModule } from './modules/outbox/outbox.module';
import { PermissionsModule } from './modules/permissions/permissions.module';
import { QueueModule } from './modules/queue/queue.module';
import { RedisSecurityModule } from './modules/redis-security/redis-security.module';
import { RiskLimitsModule } from './modules/risk-limits/risk-limits.module';
import { RolesModule } from './modules/roles/roles.module';
import { SellerOnboardingModule } from './modules/seller-onboarding/seller-onboarding.module';
import { SellerStaffModule } from './modules/seller-staff/seller-staff.module';
import { StorageModule } from './modules/storage/storage.module';
import { UsersModule } from './modules/users/users.module';

@Global()
@Module({
  providers: [
    {
      provide: AppEnvConfig,
      useFactory: () => loadAppConfig(),
    },
    JwtAuthGuard,
    PermissionsGuard,
    SellerTenantGuard,
  ],
  exports: [AppEnvConfig, JwtAuthGuard, PermissionsGuard, SellerTenantGuard],
})
class CoreFoundationGlobalModule {}

@Module({
  imports: [
    CoreFoundationGlobalModule,
    PrismaModule,
    StorageModule,
    RedisSecurityModule,
    QueueModule,
    HealthModule,
    AuditModule,
    PermissionsModule,
    RolesModule,
    UsersModule,
    AuthModule,
    IdempotencyModule,
    OutboxModule,
    RiskLimitsModule,
    AdaptersModule,
    FinancialFoundationModule,
    OrderPersistenceModule,
    SellerOnboardingModule,
    BranchesModule,
    SellerStaffModule,
    CategoriesModule,
    CatalogueModule,
    InventoryModule,
    CheckoutFulfilmentModule,
    LocalDeliveryModule,
    FinanceOperationsModule,
    CourierLogisticsModule,
    CustomerExperienceModule,
    AdminPlatformModule,
    HubOperationsModule,
  ],
})
export class AppModule {}
