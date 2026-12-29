import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RoleCode, SellerOnboardingStatus, SellerStaffRole } from '@dc/shared-types';
import { AuthenticatedPrincipal } from '../../common/guards';
import {
  ISellerOnboardingRepository,
  ISellerStaffRepository,
  PersistedSellerTenant,
  SELLER_ONBOARDING_REPOSITORY,
  SELLER_STAFF_REPOSITORY,
} from '../../persistence/repositories/phase3.interfaces';

export type SellerCapability =
  | 'PROFILE_READ'
  | 'PROFILE_WRITE'
  | 'BRANCH_READ'
  | 'BRANCH_WRITE'
  | 'STAFF_READ'
  | 'STAFF_WRITE'
  | 'CATALOG_READ'
  | 'CATALOG_WRITE'
  | 'INVENTORY_READ'
  | 'INVENTORY_WRITE'
  | 'ORDERS_READ'
  | 'ORDERS_WRITE';

const STAFF_ROLE_CAPABILITIES: Record<SellerStaffRole, ReadonlySet<SellerCapability>> = {
  [SellerStaffRole.SELLER_OWNER]: new Set<SellerCapability>([
    'PROFILE_READ',
    'PROFILE_WRITE',
    'BRANCH_READ',
    'BRANCH_WRITE',
    'STAFF_READ',
    'STAFF_WRITE',
    'CATALOG_READ',
    'CATALOG_WRITE',
    'INVENTORY_READ',
    'INVENTORY_WRITE',
    'ORDERS_READ',
    'ORDERS_WRITE',
  ]),
  [SellerStaffRole.SELLER_MANAGER]: new Set<SellerCapability>([
    'PROFILE_READ',
    'PROFILE_WRITE',
    'BRANCH_READ',
    'BRANCH_WRITE',
    'STAFF_READ',
    'CATALOG_READ',
    'CATALOG_WRITE',
    'INVENTORY_READ',
    'INVENTORY_WRITE',
    'ORDERS_READ',
    'ORDERS_WRITE',
  ]),
  [SellerStaffRole.BRANCH_MANAGER]: new Set<SellerCapability>([
    'PROFILE_READ',
    'BRANCH_READ',
    'BRANCH_WRITE',
    'CATALOG_READ',
    'INVENTORY_READ',
    'INVENTORY_WRITE',
    'ORDERS_READ',
    'ORDERS_WRITE',
  ]),
  [SellerStaffRole.CATALOGUE_MANAGER]: new Set<SellerCapability>([
    'PROFILE_READ',
    'BRANCH_READ',
    'CATALOG_READ',
    'CATALOG_WRITE',
  ]),
  [SellerStaffRole.INVENTORY_MANAGER]: new Set<SellerCapability>([
    'PROFILE_READ',
    'BRANCH_READ',
    'CATALOG_READ',
    'INVENTORY_READ',
    'INVENTORY_WRITE',
    'ORDERS_READ',
  ]),
  [SellerStaffRole.READ_ONLY_STAFF]: new Set<SellerCapability>([
    'PROFILE_READ',
    'BRANCH_READ',
    'CATALOG_READ',
    'INVENTORY_READ',
    'ORDERS_READ',
  ]),
};

export interface ResolvedSellerAccess {
  sellerId: string;
  seller: PersistedSellerTenant;
  staffRole: SellerStaffRole;
  allBranchesAccess: boolean;
  allowedBranchIds: string[] | undefined; // undefined => all branches of this seller
}

/**
 * Authoritative server-side Seller Tenant, Status, Staff-Role & Branch Access resolver.
 * NEVER trusts frontend-supplied sellerId or role flags.
 */
@Injectable()
export class SellerAccessService {
  constructor(
    @Inject(SELLER_ONBOARDING_REPOSITORY)
    private readonly sellerRepo: ISellerOnboardingRepository,
    @Inject(SELLER_STAFF_REPOSITORY)
    private readonly staffRepo: ISellerStaffRepository,
  ) {}

  async resolveAccess(
    principal: AuthenticatedPrincipal,
    options: {
      capability: SellerCapability;
      requireApprovedSeller?: boolean;
      allowSuspendedForRead?: boolean;
      branchId?: string;
    },
  ): Promise<ResolvedSellerAccess> {
    if (!principal.sellerId) {
      throw new ForbiddenException({
        code: 'SELLER_CONTEXT_REQUIRED',
        message: 'Authenticated account is not associated with a DeliveryCaptain seller tenant.',
      });
    }

    const seller = await this.sellerRepo.findSellerById(principal.sellerId);
    if (!seller) {
      throw new NotFoundException({
        code: 'SELLER_NOT_FOUND',
        message: 'Seller tenant account was not found.',
      });
    }

    if (
      !options.allowSuspendedForRead &&
      (seller.onboardingStatus === SellerOnboardingStatus.SUSPENDED || !seller.isActive)
    ) {
      throw new ForbiddenException({
        code: 'SELLER_ACCOUNT_SUSPENDED',
        message: 'Your seller account is suspended. Contact DeliveryCaptain Operations support.',
      });
    }

    if (
      options.requireApprovedSeller &&
      seller.onboardingStatus !== SellerOnboardingStatus.APPROVED
    ) {
      throw new ForbiddenException({
        code: 'SELLER_NOT_APPROVED',
        message: `This action requires an APPROVED seller account (current status: ${seller.onboardingStatus}).`,
      });
    }

    // Resolve granular SellerStaffMembership (if present), falling back to SELLER_OWNER only for owners
    const membership = await this.staffRepo.findMembershipByUser(seller.id, principal.sub);
    let staffRole: SellerStaffRole;
    let allBranchesAccess: boolean;
    let allowedBranchIds: string[] | undefined;

    if (membership) {
      if (!membership.isActive) {
        throw new ForbiddenException({
          code: 'STAFF_MEMBERSHIP_INACTIVE',
          message: 'Your seller staff access has been deactivated.',
        });
      }
      staffRole = membership.staffRole;
      allBranchesAccess =
        membership.allBranchesAccess ||
        staffRole === SellerStaffRole.SELLER_OWNER ||
        staffRole === SellerStaffRole.SELLER_MANAGER;
      allowedBranchIds = allBranchesAccess ? undefined : membership.branchIds;
    } else if (principal.roles.includes(RoleCode.SELLER_OWNER)) {
      staffRole = SellerStaffRole.SELLER_OWNER;
      allBranchesAccess = true;
      allowedBranchIds = undefined;
    } else {
      throw new ForbiddenException({
        code: 'STAFF_MEMBERSHIP_REQUIRED',
        message: 'No active seller staff membership found for this user.',
      });
    }

    const allowedCaps = STAFF_ROLE_CAPABILITIES[staffRole];
    if (!allowedCaps.has(options.capability)) {
      throw new ForbiddenException({
        code: 'SELLER_ROLE_FORBIDDEN',
        message: `Staff role ${staffRole} is not authorised for ${options.capability}.`,
      });
    }

    if (options.branchId && !allBranchesAccess) {
      if (!allowedBranchIds || !allowedBranchIds.includes(options.branchId)) {
        throw new ForbiddenException({
          code: 'BRANCH_ACCESS_DENIED',
          message: 'You are not authorised to access or modify this branch.',
        });
      }
    }

    return {
      sellerId: seller.id,
      seller,
      staffRole,
      allBranchesAccess,
      allowedBranchIds,
    };
  }
}
