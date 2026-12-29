/**
 * DeliveryCaptain Phase 13 — Idempotent Production Reference Seed Script
 *
 * SAFETY:
 * - Refuses to run unless DC_APP_ENV === 'production' AND
 *   DC_RISK_LIMITS_ENV === 'PRODUCTION_OWNER_APPROVED'.
 * - Refuses any DATABASE_URL referencing `bellaryonline`, `schema=public`, `dev`, or `staging`.
 * - Seeds ONLY reference metadata: 17 RoleCode values and 7 base product categories.
 * - Does NOT seed test users, passwords, risk limits with guessed values, orders, or payments.
 * - Does NOT delete or reset any existing records.
 */
import { BusinessCategory, PrismaClient, RoleCode } from '@prisma/client';

async function main() {
  const appEnv = process.env.DC_APP_ENV ?? '';
  const riskEnv = process.env.DC_RISK_LIMITS_ENV ?? '';
  const dbUrl = process.env.DATABASE_URL ?? '';
  const lowerUrl = dbUrl.toLowerCase();

  if (appEnv !== 'production') {
    throw new Error('REFUSED: seed-production.ts requires DC_APP_ENV=production.');
  }
  if (riskEnv !== 'PRODUCTION_OWNER_APPROVED') {
    throw new Error(
      'REFUSED: seed-production.ts requires DC_RISK_LIMITS_ENV=PRODUCTION_OWNER_APPROVED.',
    );
  }
  if (lowerUrl.includes('bellaryonline') || lowerUrl.includes('schema=public')) {
    throw new Error('FATAL ISOLATION GUARD: Refusing Bellary Online or public schema DATABASE_URL.');
  }
  if (lowerUrl.includes('deliverycaptain_dev') || lowerUrl.includes('deliverycaptain_staging')) {
    throw new Error('REFUSED: seed-production.ts must never target dev or staging databases.');
  }
  if (!lowerUrl.includes('schema=deliverycaptain')) {
    throw new Error('REFUSED: DATABASE_URL must explicitly specify schema=deliverycaptain.');
  }

  const prisma = new PrismaClient();
  try {
    const roles: Array<{ code: RoleCode; name: string; description: string }> = [
      { code: RoleCode.SUPER_ADMIN, name: 'Super Admin', description: 'Full DeliveryCaptain production administration' },
      { code: RoleCode.OPERATIONS_ADMIN, name: 'Operations Admin', description: 'Dispatch, riders, sellers & COD verification' },
      { code: RoleCode.SELLER_APPROVAL_ADMIN, name: 'Seller Approval Admin', description: 'Seller KYC & onboarding approvals' },
      { code: RoleCode.DISPATCH_ADMIN, name: 'Dispatch Admin', description: 'Rider eligibility & delivery dispatch' },
      { code: RoleCode.FINANCE_ADMIN, name: 'Finance Admin', description: 'Ledger, courier reconciliation & settlements' },
      { code: RoleCode.SUPPORT_ADMIN, name: 'Support Admin', description: 'Support cases and dispute resolution' },
      { code: RoleCode.COMPLIANCE_AUDIT_VIEWER, name: 'Compliance Audit Viewer', description: 'Read-only audit log inspection' },
      { code: RoleCode.HUB_MANAGER, name: 'Hub Manager', description: 'Assigned hub management' },
      { code: RoleCode.HUB_RECEIVING_STAFF, name: 'Hub Receiving Staff', description: 'Inbound receiving and QC' },
      { code: RoleCode.HUB_SORTING_STAFF, name: 'Hub Sorting Staff', description: 'Order-grouped sorting' },
      { code: RoleCode.HUB_PACKING_STAFF, name: 'Hub Packing Staff', description: 'Consolidated package packing' },
      { code: RoleCode.HUB_DISPATCH_STAFF, name: 'Hub Dispatch Staff', description: 'Outbound handover execution' },
      { code: RoleCode.HUB_AUDITOR, name: 'Hub Auditor', description: 'Read-only hub custody audit' },
      { code: RoleCode.SELLER_OWNER, name: 'Seller Owner', description: 'Tenant-scoped store & settlement view' },
      { code: RoleCode.SELLER_STAFF, name: 'Seller Staff', description: 'Branch order preparation & handover' },
      { code: RoleCode.RIDER, name: 'Delivery Partner', description: 'Assigned delivery & COD collection execution' },
      { code: RoleCode.CUSTOMER, name: 'Customer', description: 'Marketplace customer account' },
    ];

    for (const role of roles) {
      await prisma.role.upsert({
        where: { code: role.code },
        update: { name: role.name, description: role.description },
        create: role,
      });
    }

    const categories = [
      { slug: 'restaurants-food', name: 'Restaurants & Food', marketplaceVertical: BusinessCategory.FOOD, displayOrder: 1 },
      { slug: 'grocery', name: 'Grocery', marketplaceVertical: BusinessCategory.GROCERY, displayOrder: 2 },
      { slug: 'vegetables-fruits', name: 'Vegetables & Fruits', marketplaceVertical: BusinessCategory.VEGETABLES_FRUITS, displayOrder: 3 },
      { slug: 'milk-daily-essentials', name: 'Milk & Daily Essentials', marketplaceVertical: BusinessCategory.MILK_ESSENTIALS, displayOrder: 4 },
      { slug: 'clothing-fashion', name: 'Clothing & Fashion', marketplaceVertical: BusinessCategory.FASHION, displayOrder: 5 },
      { slug: 'electronics', name: 'Electronics', marketplaceVertical: BusinessCategory.ELECTRONICS, displayOrder: 6 },
      { slug: 'general-retail', name: 'General Retail', marketplaceVertical: BusinessCategory.GENERAL_RETAIL, displayOrder: 7 },
    ];

    for (const cat of categories) {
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

    console.warn(
      '[dc-seed-production] Verified 17 reference roles and 7 categories. Zero test accounts/orders created. Configure owner-approved RiskLimitConfig values separately via approved admin/SQL change control.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
