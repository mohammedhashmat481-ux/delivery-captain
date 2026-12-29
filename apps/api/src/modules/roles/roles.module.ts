import { Inject, Injectable, Module } from '@nestjs/common';
import { RoleCode } from '@dc/shared-types';
import { PermissionsModule, PermissionsService } from '../permissions/permissions.module';

export interface RoleDefinition {
  code: RoleCode;
  name: string;
  isAdminRole: boolean;
  permissions: string[];
}

const ADMIN_ROLES = new Set<RoleCode>([
  RoleCode.SUPER_ADMIN,
  RoleCode.OPERATIONS_ADMIN,
  RoleCode.SELLER_APPROVAL_ADMIN,
  RoleCode.DISPATCH_ADMIN,
  RoleCode.FINANCE_ADMIN,
  RoleCode.SUPPORT_ADMIN,
  RoleCode.COMPLIANCE_AUDIT_VIEWER,
]);

@Injectable()
export class RolesService {
  constructor(@Inject(PermissionsService) private readonly permissionsService: PermissionsService) {}

  listRoles(): RoleDefinition[] {
    const names: Record<RoleCode, string> = {
      [RoleCode.SUPER_ADMIN]: 'Super Admin',
      [RoleCode.OPERATIONS_ADMIN]: 'Operations Admin',
      [RoleCode.SELLER_APPROVAL_ADMIN]: 'Seller Approval Admin',
      [RoleCode.DISPATCH_ADMIN]: 'Dispatch Admin',
      [RoleCode.FINANCE_ADMIN]: 'Finance Admin',
      [RoleCode.SUPPORT_ADMIN]: 'Customer Support Admin',
      [RoleCode.COMPLIANCE_AUDIT_VIEWER]: 'Compliance / Audit Viewer',
      [RoleCode.HUB_MANAGER]: 'Hub Manager',
      [RoleCode.HUB_RECEIVING_STAFF]: 'Hub Receiving Staff',
      [RoleCode.HUB_SORTING_STAFF]: 'Hub Sorting Staff',
      [RoleCode.HUB_PACKING_STAFF]: 'Hub Packing Staff',
      [RoleCode.HUB_DISPATCH_STAFF]: 'Hub Dispatch Staff',
      [RoleCode.HUB_AUDITOR]: 'Hub Auditor',
      [RoleCode.SELLER_OWNER]: 'Seller Owner',
      [RoleCode.SELLER_STAFF]: 'Seller Staff',
      [RoleCode.RIDER]: 'Delivery Partner',
      [RoleCode.CUSTOMER]: 'Customer',
    };
    return Object.values(RoleCode).map((code) => ({
      code,
      name: names[code],
      isAdminRole: ADMIN_ROLES.has(code),
      permissions: this.permissionsService.getPermissionsForRole(code),
    }));
  }

  isAdminRole(roles: RoleCode[]): boolean {
    return roles.some((r) => ADMIN_ROLES.has(r));
  }
}

@Module({
  imports: [PermissionsModule],
  providers: [RolesService],
  exports: [RolesService],
})
export class RolesModule {}
