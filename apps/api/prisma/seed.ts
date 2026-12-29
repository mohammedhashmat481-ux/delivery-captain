/**
 * DeliveryCaptain Phase 2 Local-Only Synthetic Seed Script
 *
 * SAFETY:
 * - Refuses to run if NODE_ENV === 'production' or DATABASE_URL does not target local `deliverycaptain_dev`.
 * - Refuses any URL referencing `bellaryonline`.
 * - Seeds ONLY synthetic test roles, permissions, sample seller tenants, and `LOCAL_DEV_TEST_ONLY` risk limits.
 * - NEVER creates production accounts or real user records.
 */
import {
  BusinessCategory,
  PrismaClient,
  RiskLimitEnvironment,
  RoleCode,
  VerificationStatus,
} from '@prisma/client';

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? '';
  if (
    process.env.NODE_ENV === 'production' ||
    dbUrl.toLowerCase().includes('bellaryonline') ||
    !dbUrl.includes('127.0.0.1') ||
    !dbUrl.includes('deliverycaptain_dev')
  ) {
    throw new Error(
      'REFUSED: Local seed may ONLY run against isolated local 127.0.0.1 deliverycaptain_dev database.',
    );
  }

  const prisma = new PrismaClient();
  try {
    const roles: Array<{ code: RoleCode; name: string; description: string }> = [
      { code: RoleCode.SUPER_ADMIN, name: 'Super Admin', description: 'Full DeliveryCaptain control' },
      { code: RoleCode.OPERATIONS_ADMIN, name: 'Operations Admin', description: 'Dispatch, riders, sellers & COD verification' },
      { code: RoleCode.FINANCE_ADMIN, name: 'Finance Admin', description: 'Ledger, courier reconciliation & settlements' },
      { code: RoleCode.SUPPORT_ADMIN, name: 'Support Admin', description: 'Tickets and order exception resolution' },
      { code: RoleCode.SELLER_OWNER, name: 'Seller Owner', description: 'Full tenant-scoped store & settlement view' },
      { code: RoleCode.SELLER_STAFF, name: 'Seller Staff', description: 'Branch order preparation & handover' },
      { code: RoleCode.RIDER, name: 'Delivery Partner', description: 'Assigned delivery & COD collection execution' },
    ];

    for (const role of roles) {
      await prisma.role.upsert({
        where: { code: role.code },
        update: { name: role.name, description: role.description },
        create: role,
      });
    }

    const syntheticSellers = [
      {
        id: 'seller-a',
        code: 'DEV-REST-A',
        legalName: 'Synthetic Restaurant A Pvt Ltd',
        displayName: 'Synthetic Restaurant A',
        businessCategory: BusinessCategory.FOOD,
        verificationStatus: VerificationStatus.APPROVED,
        commissionBps: 1500,
      },
      {
        id: 'seller-b',
        code: 'DEV-GROC-B',
        legalName: 'Synthetic Grocery B Retail',
        displayName: 'Synthetic Grocery B',
        businessCategory: BusinessCategory.GROCERY,
        verificationStatus: VerificationStatus.APPROVED,
        commissionBps: 1000,
      },
    ];

    for (const seller of syntheticSellers) {
      await prisma.sellerTenant.upsert({
        where: { id: seller.id },
        update: { displayName: seller.displayName },
        create: seller,
      });
    }

    const globalCategories = [
      { slug: 'restaurants-food', name: 'Restaurants & Food', marketplaceVertical: BusinessCategory.FOOD, displayOrder: 1 },
      { slug: 'grocery', name: 'Grocery', marketplaceVertical: BusinessCategory.GROCERY, displayOrder: 2 },
      { slug: 'vegetables-fruits', name: 'Vegetables & Fruits', marketplaceVertical: BusinessCategory.VEGETABLES_FRUITS, displayOrder: 3 },
      { slug: 'milk-daily-essentials', name: 'Milk & Daily Essentials', marketplaceVertical: BusinessCategory.MILK_ESSENTIALS, displayOrder: 4 },
      { slug: 'clothing-fashion', name: 'Clothing & Fashion', marketplaceVertical: BusinessCategory.FASHION, displayOrder: 5 },
      { slug: 'electronics', name: 'Electronics', marketplaceVertical: BusinessCategory.ELECTRONICS, displayOrder: 6 },
      { slug: 'general-retail', name: 'General Retail', marketplaceVertical: BusinessCategory.GENERAL_RETAIL, displayOrder: 7 },
    ];

    for (const cat of globalCategories) {
      await prisma.productCategory.upsert({
        where: { slug: cat.slug },
        update: { name: cat.name, displayOrder: cat.displayOrder },
        create: {
          ...cat,
          isActive: true,
          requiresProductApproval: true,
        },
      });
    }

    const devTestLimits = [
      {
        key: 'max_cod_per_delivery_minor',
        valueMinorOrInt: 500000n,
        unit: 'PAISE',
        description: 'LOCAL_DEV_TEST_ONLY max COD per delivery (requires owner approval for prod)',
      },
      {
        key: 'max_outstanding_cod_per_rider_minor',
        valueMinorOrInt: 300000n,
        unit: 'PAISE',
        description: 'LOCAL_DEV_TEST_ONLY max unverified COD cash per rider',
      },
      {
        key: 'max_cod_handover_delay_hours',
        valueMinorOrInt: 24n,
        unit: 'HOURS',
        description: 'LOCAL_DEV_TEST_ONLY max COD cash handover delay before alert/block',
      },
      {
        key: 'max_courier_cod_outstanding_minor',
        valueMinorOrInt: 5000000n,
        unit: 'PAISE',
        description: 'LOCAL_DEV_TEST_ONLY max unremitted COD per 3PL carrier',
      },
      {
        key: 'seller_payout_hold_days_default',
        valueMinorOrInt: 2n,
        unit: 'DAYS',
        description: 'LOCAL_DEV_TEST_ONLY seller return/refund reserve hold window',
      },
      {
        key: 'max_unfunded_refund_exposure_minor',
        valueMinorOrInt: 200000n,
        unit: 'PAISE',
        description: 'LOCAL_DEV_TEST_ONLY max unfunded refund exposure per seller',
      },
    ];

    for (const limit of devTestLimits) {
      await prisma.riskLimitConfig.upsert({
        where: { key: limit.key },
        update: {},
        create: {
          ...limit,
          environment: RiskLimitEnvironment.LOCAL_DEV_TEST_ONLY,
          approvedForProduction: false,
        },
      });
    }

    console.warn('[dc-seed] Local synthetic roles, sample seller tenants & LOCAL_DEV_TEST_ONLY risk limits seeded.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
