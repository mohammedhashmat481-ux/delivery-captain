import { Injectable, Module } from '@nestjs/common';
import { PermissionCode, RoleCode } from '@dc/shared-types';

const ALL_PERMISSIONS = Object.values(PermissionCode);

const ROLE_PERMISSION_MAP: Record<RoleCode, PermissionCode[]> = {
  [RoleCode.SUPER_ADMIN]: ALL_PERMISSIONS,
  [RoleCode.OPERATIONS_ADMIN]: [
    PermissionCode.ADMIN_USERS_READ,
    PermissionCode.ADMIN_AUDIT_READ,
    PermissionCode.ADMIN_RISK_LIMITS_READ,
    PermissionCode.OPS_ORDERS_READ,
    PermissionCode.OPS_ORDERS_OVERRIDE,
    PermissionCode.OPS_RIDERS_MANAGE,
    PermissionCode.OPS_SELLERS_MANAGE,
    PermissionCode.OPS_CATEGORIES_MANAGE,
    PermissionCode.OPS_PRODUCTS_REVIEW,
    PermissionCode.OPS_COD_VERIFY,
    PermissionCode.OPS_CARRIERS_MANAGE,
    PermissionCode.SUPPORT_TICKETS_READ,
    PermissionCode.SUPPORT_TICKETS_RESOLVE,
  ],
  [RoleCode.SELLER_APPROVAL_ADMIN]: [
    PermissionCode.OPS_SELLERS_MANAGE,
    PermissionCode.OPS_CATEGORIES_MANAGE,
    PermissionCode.OPS_PRODUCTS_REVIEW,
    PermissionCode.OPS_ORDERS_READ,
  ],
  [RoleCode.DISPATCH_ADMIN]: [
    PermissionCode.OPS_ORDERS_READ,
    PermissionCode.OPS_RIDERS_MANAGE,
    PermissionCode.OPS_CARRIERS_MANAGE,
  ],
  [RoleCode.FINANCE_ADMIN]: [
    PermissionCode.ADMIN_AUDIT_READ,
    PermissionCode.ADMIN_RISK_LIMITS_READ,
    PermissionCode.FINANCE_LEDGER_READ,
    PermissionCode.FINANCE_SETTLEMENT_CREATE,
    PermissionCode.FINANCE_SETTLEMENT_APPROVE,
    PermissionCode.FINANCE_COURIER_RECONCILE,
    PermissionCode.FINANCE_REFUND_APPROVE,
    PermissionCode.OPS_ORDERS_READ,
  ],
  [RoleCode.SUPPORT_ADMIN]: [
    PermissionCode.ADMIN_USERS_READ,
    PermissionCode.OPS_ORDERS_READ,
    PermissionCode.SUPPORT_TICKETS_READ,
    PermissionCode.SUPPORT_TICKETS_RESOLVE,
  ],
  [RoleCode.COMPLIANCE_AUDIT_VIEWER]: [
    PermissionCode.ADMIN_AUDIT_READ,
    PermissionCode.ADMIN_USERS_READ,
    PermissionCode.OPS_ORDERS_READ,
    PermissionCode.HUB_AUDIT_READ,
  ],
  [RoleCode.HUB_MANAGER]: [
    PermissionCode.HUB_OPERATIONS_READ,
    PermissionCode.HUB_RECEIVE,
    PermissionCode.HUB_SORT,
    PermissionCode.HUB_PACK,
    PermissionCode.HUB_DISPATCH,
    PermissionCode.HUB_AUDIT_READ,
  ],
  [RoleCode.HUB_RECEIVING_STAFF]: [
    PermissionCode.HUB_OPERATIONS_READ,
    PermissionCode.HUB_RECEIVE,
  ],
  [RoleCode.HUB_SORTING_STAFF]: [
    PermissionCode.HUB_OPERATIONS_READ,
    PermissionCode.HUB_SORT,
  ],
  [RoleCode.HUB_PACKING_STAFF]: [
    PermissionCode.HUB_OPERATIONS_READ,
    PermissionCode.HUB_PACK,
  ],
  [RoleCode.HUB_DISPATCH_STAFF]: [
    PermissionCode.HUB_OPERATIONS_READ,
    PermissionCode.HUB_DISPATCH,
  ],
  [RoleCode.HUB_AUDITOR]: [
    PermissionCode.HUB_OPERATIONS_READ,
    PermissionCode.HUB_AUDIT_READ,
  ],
  [RoleCode.SELLER_OWNER]: [
    PermissionCode.SELLER_STORE_READ,
    PermissionCode.SELLER_STORE_WRITE,
    PermissionCode.SELLER_BRANCHES_MANAGE,
    PermissionCode.SELLER_CATALOG_READ,
    PermissionCode.SELLER_CATALOG_WRITE,
    PermissionCode.SELLER_INVENTORY_READ,
    PermissionCode.SELLER_INVENTORY_WRITE,
    PermissionCode.SELLER_STAFF_MANAGE,
    PermissionCode.SELLER_ORDERS_READ,
    PermissionCode.SELLER_ORDERS_MANAGE,
    PermissionCode.SELLER_SETTLEMENTS_READ,
  ],
  [RoleCode.SELLER_STAFF]: [
    PermissionCode.SELLER_STORE_READ,
    PermissionCode.SELLER_BRANCHES_MANAGE,
    PermissionCode.SELLER_CATALOG_READ,
    PermissionCode.SELLER_CATALOG_WRITE,
    PermissionCode.SELLER_INVENTORY_READ,
    PermissionCode.SELLER_INVENTORY_WRITE,
    PermissionCode.SELLER_ORDERS_READ,
    PermissionCode.SELLER_ORDERS_MANAGE,
  ],
  [RoleCode.RIDER]: [
    PermissionCode.RIDER_PROFILE_READ,
    PermissionCode.RIDER_DUTY_MANAGE,
    PermissionCode.RIDER_JOBS_EXECUTE,
    PermissionCode.RIDER_COD_COLLECT,
    PermissionCode.RIDER_EARNINGS_READ,
  ],
  [RoleCode.CUSTOMER]: [
    PermissionCode.CUSTOMER_CHECKOUT,
    PermissionCode.CUSTOMER_ORDERS_READ,
  ],
};

@Injectable()
export class PermissionsService {
  getPermissionsForRole(role: RoleCode): PermissionCode[] {
    return [...(ROLE_PERMISSION_MAP[role] ?? [])];
  }

  resolvePermissionsForRoles(roles: RoleCode[]): PermissionCode[] {
    const unique = new Set<PermissionCode>();
    for (const r of roles) {
      for (const perm of this.getPermissionsForRole(r)) {
        unique.add(perm);
      }
    }
    return Array.from(unique);
  }

  listAllPermissions(): PermissionCode[] {
    return [...ALL_PERMISSIONS];
  }
}

@Module({
  providers: [PermissionsService],
  exports: [PermissionsService],
})
export class PermissionsModule {}
