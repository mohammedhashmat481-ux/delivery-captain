import {
  AccountStatus,
  CustomerNotificationCategory,
  RoleCode,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
} from '@dc/shared-types';
import { PaginatedResult, PaginationParams } from '../../common/pagination';
import { PersistenceTx } from './interfaces';
import { PersistedCustomerNotification } from './phase8.interfaces';

export interface PersistedSupportCaseNote {
  id: string;
  supportCaseId: string;
  authorAdminId: string;
  authorRole: string;
  note: string;
  createdAt: string;
}

export interface PersistedSupportCase {
  id: string;
  caseCode: string;
  category: SupportCaseCategory;
  priority: SupportCasePriority;
  status: SupportCaseStatus;
  subject: string;
  description: string;
  customerUserId: string | null;
  sellerId: string | null;
  riderProfileId: string | null;
  orderGroupId: string | null;
  sellerOrderId: string | null;
  carrierShipmentId: string | null;
  assignedAdminId: string | null;
  createdByAdminId: string;
  resolutionSummary: string | null;
  resolvedAt: string | null;
  notes: PersistedSupportCaseNote[];
  createdAt: string;
  updatedAt: string;
}

export interface IPhase9AdminPlatformRepository {
  // User Account Status & Role Governance
  updateUserAccountStatus(
    userId: string,
    status: AccountStatus,
    tx?: PersistenceTx,
  ): Promise<void>;
  replaceUserPrimaryRole(
    userId: string,
    roleCode: RoleCode,
    tx?: PersistenceTx,
  ): Promise<void>;

  // Support & Dispute Case Management
  createSupportCase(
    input: {
      caseCode: string;
      category: SupportCaseCategory;
      priority: SupportCasePriority;
      subject: string;
      description: string;
      customerUserId: string | null;
      sellerId: string | null;
      riderProfileId: string | null;
      orderGroupId: string | null;
      sellerOrderId: string | null;
      carrierShipmentId: string | null;
      createdByAdminId: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedSupportCase>;
  findSupportCaseById(id: string, tx?: PersistenceTx): Promise<PersistedSupportCase | null>;
  listSupportCasesPaginated(
    filter: {
      status?: SupportCaseStatus;
      category?: SupportCaseCategory;
      priority?: SupportCasePriority;
      customerUserId?: string;
      orderGroupId?: string;
      search?: string;
    },
    pagination: PaginationParams<'createdAt' | 'priority' | 'status'>,
  ): Promise<PaginatedResult<PersistedSupportCase>>;
  updateSupportCase(
    id: string,
    patch: Partial<{
      status: SupportCaseStatus;
      priority: SupportCasePriority;
      assignedAdminId: string | null;
      resolutionSummary: string | null;
      resolvedAt: Date | null;
    }>,
    tx?: PersistenceTx,
  ): Promise<PersistedSupportCase>;
  addSupportCaseNote(
    input: {
      supportCaseId: string;
      authorAdminId: string;
      authorRole: string;
      note: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedSupportCaseNote>;

  // Cross-Platform Notification Oversight (Read-Only)
  listAllCustomerNotificationsPaginated(
    filter: {
      category?: CustomerNotificationCategory;
      customerUserId?: string;
      unreadOnly?: boolean;
    },
    pagination: PaginationParams<'createdAt'>,
  ): Promise<PaginatedResult<PersistedCustomerNotification>>;
}

export const PHASE9_ADMIN_PLATFORM_REPOSITORY = Symbol('DC_PHASE9_ADMIN_PLATFORM_REPOSITORY');
