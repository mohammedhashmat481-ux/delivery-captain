import { Global, Module } from '@nestjs/common';
import { PrismaService, TRANSACTION_MANAGER } from './prisma.service';
import {
  ADMIN_MFA_REPOSITORY,
  AUDIT_REPOSITORY,
  AUTH_SESSION_REPOSITORY,
  COD_SETTLEMENT_REPOSITORY,
  IDEMPOTENCY_REPOSITORY,
  LEDGER_REPOSITORY,
  ORDER_PERSISTENCE_REPOSITORY,
  OUTBOX_REPOSITORY,
  RISK_LIMIT_REPOSITORY,
  USER_REPOSITORY,
} from '../repositories/interfaces';
import {
  BRANCH_REPOSITORY,
  CATALOGUE_REPOSITORY,
  CATEGORY_REPOSITORY,
  INVENTORY_REPOSITORY,
  SELLER_ONBOARDING_REPOSITORY,
  SELLER_STAFF_REPOSITORY,
} from '../repositories/phase3.interfaces';
import {
  CHECKOUT_ORDER_REPOSITORY,
  INVENTORY_RESERVATION_REPOSITORY,
} from '../repositories/phase4.interfaces';
import {
  DELIVERY_DISPATCH_REPOSITORY,
  RIDER_MANAGEMENT_REPOSITORY,
} from '../repositories/phase5.interfaces';
import { PHASE6_FINANCE_REPOSITORY } from '../repositories/phase6.interfaces';
import { PHASE7_COURIER_REPOSITORY } from '../repositories/phase7.interfaces';
import { PHASE8_CUSTOMER_REPOSITORY } from '../repositories/phase8.interfaces';
import { PHASE9_ADMIN_PLATFORM_REPOSITORY } from '../repositories/phase9.interfaces';
import { PHASE10_HUB_REPOSITORY } from '../repositories/phase10.interfaces';
import {
  PrismaAdminMfaRepository,
  PrismaAuthSessionRepository,
  PrismaUserRepository,
} from '../repositories/prisma/prisma-auth-user.repositories';
import {
  PrismaAuditRepository,
  PrismaIdempotencyRepository,
  PrismaOutboxRepository,
  PrismaRiskLimitRepository,
} from '../repositories/prisma/prisma-governance.repositories';
import { PrismaLedgerRepository } from '../repositories/prisma/prisma-ledger.repository';
import { PrismaCodAndSettlementRepository } from '../repositories/prisma/prisma-cod-settlement.repository';
import { PrismaOrderPersistenceRepository } from '../repositories/prisma/prisma-order.repository';
import {
  PrismaBranchRepository,
  PrismaSellerOnboardingRepository,
  PrismaSellerStaffRepository,
} from '../repositories/prisma/prisma-seller-branch-staff.repositories';
import {
  PrismaCatalogueRepository,
  PrismaCategoryRepository,
  PrismaInventoryRepository,
} from '../repositories/prisma/prisma-catalogue-inventory.repositories';
import {
  PrismaCheckoutOrderRepository,
  PrismaInventoryReservationRepository,
} from '../repositories/prisma/prisma-checkout-fulfilment.repositories';
import {
  PrismaDeliveryDispatchRepository,
  PrismaRiderManagementRepository,
} from '../repositories/prisma/prisma-local-delivery.repositories';
import { PrismaPhase6FinanceRepository } from '../repositories/prisma/prisma-phase6-finance.repository';
import { PrismaPhase7CourierRepository } from '../repositories/prisma/prisma-phase7-courier.repository';
import { PrismaPhase8CustomerRepository } from '../repositories/prisma/prisma-phase8-customer.repository';
import { PrismaPhase9AdminPlatformRepository } from '../repositories/prisma/prisma-phase9-admin-platform.repository';
import { PrismaPhase10HubRepository } from '../repositories/prisma/prisma-phase10-hub.repository';

/**
 * Global DeliveryCaptain Prisma Persistence Module.
 *
 * Binds ALL 25 repository DI tokens strictly to their PostgreSQL/Prisma implementations.
 * NEVER silently falls back to in-memory storage when PostgreSQL is unavailable.
 */
@Global()
@Module({
  providers: [
    PrismaService,
    { provide: TRANSACTION_MANAGER, useExisting: PrismaService },
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    { provide: AUTH_SESSION_REPOSITORY, useClass: PrismaAuthSessionRepository },
    { provide: ADMIN_MFA_REPOSITORY, useClass: PrismaAdminMfaRepository },
    { provide: AUDIT_REPOSITORY, useClass: PrismaAuditRepository },
    { provide: IDEMPOTENCY_REPOSITORY, useClass: PrismaIdempotencyRepository },
    { provide: OUTBOX_REPOSITORY, useClass: PrismaOutboxRepository },
    { provide: RISK_LIMIT_REPOSITORY, useClass: PrismaRiskLimitRepository },
    { provide: LEDGER_REPOSITORY, useClass: PrismaLedgerRepository },
    { provide: COD_SETTLEMENT_REPOSITORY, useClass: PrismaCodAndSettlementRepository },
    { provide: ORDER_PERSISTENCE_REPOSITORY, useClass: PrismaOrderPersistenceRepository },
    { provide: SELLER_ONBOARDING_REPOSITORY, useClass: PrismaSellerOnboardingRepository },
    { provide: BRANCH_REPOSITORY, useClass: PrismaBranchRepository },
    { provide: SELLER_STAFF_REPOSITORY, useClass: PrismaSellerStaffRepository },
    { provide: CATEGORY_REPOSITORY, useClass: PrismaCategoryRepository },
    { provide: CATALOGUE_REPOSITORY, useClass: PrismaCatalogueRepository },
    { provide: INVENTORY_REPOSITORY, useClass: PrismaInventoryRepository },
    { provide: INVENTORY_RESERVATION_REPOSITORY, useClass: PrismaInventoryReservationRepository },
    { provide: CHECKOUT_ORDER_REPOSITORY, useClass: PrismaCheckoutOrderRepository },
    { provide: RIDER_MANAGEMENT_REPOSITORY, useClass: PrismaRiderManagementRepository },
    { provide: DELIVERY_DISPATCH_REPOSITORY, useClass: PrismaDeliveryDispatchRepository },
    { provide: PHASE6_FINANCE_REPOSITORY, useClass: PrismaPhase6FinanceRepository },
    { provide: PHASE7_COURIER_REPOSITORY, useClass: PrismaPhase7CourierRepository },
    { provide: PHASE8_CUSTOMER_REPOSITORY, useClass: PrismaPhase8CustomerRepository },
    { provide: PHASE9_ADMIN_PLATFORM_REPOSITORY, useClass: PrismaPhase9AdminPlatformRepository },
    { provide: PHASE10_HUB_REPOSITORY, useClass: PrismaPhase10HubRepository },
  ],
  exports: [
    PrismaService,
    TRANSACTION_MANAGER,
    USER_REPOSITORY,
    AUTH_SESSION_REPOSITORY,
    ADMIN_MFA_REPOSITORY,
    AUDIT_REPOSITORY,
    IDEMPOTENCY_REPOSITORY,
    OUTBOX_REPOSITORY,
    RISK_LIMIT_REPOSITORY,
    LEDGER_REPOSITORY,
    COD_SETTLEMENT_REPOSITORY,
    ORDER_PERSISTENCE_REPOSITORY,
    SELLER_ONBOARDING_REPOSITORY,
    BRANCH_REPOSITORY,
    SELLER_STAFF_REPOSITORY,
    CATEGORY_REPOSITORY,
    CATALOGUE_REPOSITORY,
    INVENTORY_REPOSITORY,
    INVENTORY_RESERVATION_REPOSITORY,
    CHECKOUT_ORDER_REPOSITORY,
    RIDER_MANAGEMENT_REPOSITORY,
    DELIVERY_DISPATCH_REPOSITORY,
    PHASE6_FINANCE_REPOSITORY,
    PHASE7_COURIER_REPOSITORY,
    PHASE8_CUSTOMER_REPOSITORY,
    PHASE9_ADMIN_PLATFORM_REPOSITORY,
    PHASE10_HUB_REPOSITORY,
  ],
})
export class PrismaModule {}
