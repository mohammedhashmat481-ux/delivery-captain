import crypto from 'crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AccountStatus,
  BusinessCategory,
  PermissionCode,
  ProductStatus,
  RoleCode,
  SellerBusinessType,
  SellerDocumentType,
  SellerOnboardingStatus,
  SellerStaffRole,
} from '@dc/shared-types';
import {
  adminSellerDecisionSchema,
  sellerDocumentSubmitSchema,
  sellerOnboardingRegisterSchema,
  sellerProfileUpdateSchema,
} from '@dc/validation';
import {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequireAdminMfa,
  RequirePermissions,
} from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  BRANCH_REPOSITORY,
  CATALOGUE_REPOSITORY,
  IBranchRepository,
  ICatalogueRepository,
  IInventoryRepository,
  INVENTORY_REPOSITORY,
  ISellerOnboardingRepository,
  ISellerStaffRepository,
  PersistedSellerTenant,
  SELLER_ONBOARDING_REPOSITORY,
  SELLER_STAFF_REPOSITORY,
} from '../../persistence/repositories/phase3.interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';
import { RedisSecurityService } from '../redis-security/redis-security.module';
import { IObjectStorageAdapter, OBJECT_STORAGE_ADAPTER } from '../storage/storage.module';
import { UsersModule, UsersService } from '../users/users.module';
import { SellerAccessService } from './seller-access.service';

/**
 * Controlled 7-state Seller Onboarding state machine.
 */
const ALLOWED_ONBOARDING_TRANSITIONS: Record<SellerOnboardingStatus, SellerOnboardingStatus[]> = {
  [SellerOnboardingStatus.DRAFT]: [SellerOnboardingStatus.SUBMITTED],
  [SellerOnboardingStatus.SUBMITTED]: [
    SellerOnboardingStatus.UNDER_REVIEW,
    SellerOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED,
    SellerOnboardingStatus.APPROVED,
    SellerOnboardingStatus.REJECTED,
  ],
  [SellerOnboardingStatus.UNDER_REVIEW]: [
    SellerOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED,
    SellerOnboardingStatus.APPROVED,
    SellerOnboardingStatus.REJECTED,
  ],
  [SellerOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED]: [
    SellerOnboardingStatus.SUBMITTED,
    SellerOnboardingStatus.UNDER_REVIEW,
    SellerOnboardingStatus.APPROVED,
    SellerOnboardingStatus.REJECTED,
  ],
  [SellerOnboardingStatus.APPROVED]: [
    SellerOnboardingStatus.SUSPENDED,
    SellerOnboardingStatus.UNDER_REVIEW,
  ],
  [SellerOnboardingStatus.REJECTED]: [SellerOnboardingStatus.SUBMITTED],
  [SellerOnboardingStatus.SUSPENDED]: [SellerOnboardingStatus.APPROVED],
};

/**
 * Configurable document checklist by business type.
 * NOTE: GST registration is explicitly optional (NOT mandatory for every seller).
 */
const CONFIGURABLE_DOC_REQUIREMENTS: Record<
  SellerBusinessType,
  { required: SellerDocumentType[]; optional: SellerDocumentType[] }
> = {
  [SellerBusinessType.INDIVIDUAL_PROPRIETOR]: {
    required: [SellerDocumentType.PAN_CARD, SellerDocumentType.ADDRESS_PROOF],
    optional: [SellerDocumentType.GST_CERTIFICATE, SellerDocumentType.IDENTITY_PROOF],
  },
  [SellerBusinessType.PARTNERSHIP]: {
    required: [SellerDocumentType.PAN_CARD, SellerDocumentType.BUSINESS_REGISTRATION, SellerDocumentType.ADDRESS_PROOF],
    optional: [SellerDocumentType.GST_CERTIFICATE],
  },
  [SellerBusinessType.PRIVATE_LIMITED]: {
    required: [SellerDocumentType.PAN_CARD, SellerDocumentType.BUSINESS_REGISTRATION, SellerDocumentType.ADDRESS_PROOF],
    optional: [SellerDocumentType.GST_CERTIFICATE],
  },
  [SellerBusinessType.LLP]: {
    required: [SellerDocumentType.PAN_CARD, SellerDocumentType.BUSINESS_REGISTRATION, SellerDocumentType.ADDRESS_PROOF],
    optional: [SellerDocumentType.GST_CERTIFICATE],
  },
  [SellerBusinessType.RESTAURANT_CLOUD_KITCHEN]: {
    required: [SellerDocumentType.PAN_CARD, SellerDocumentType.ADDRESS_PROOF],
    optional: [SellerDocumentType.FSSAI_LICENSE, SellerDocumentType.GST_CERTIFICATE, SellerDocumentType.BUSINESS_REGISTRATION],
  },
  [SellerBusinessType.KIRANA_LOCAL_STORE]: {
    required: [SellerDocumentType.PAN_CARD, SellerDocumentType.ADDRESS_PROOF],
    optional: [SellerDocumentType.GST_CERTIFICATE, SellerDocumentType.IDENTITY_PROOF],
  },
  [SellerBusinessType.OTHER]: {
    required: [SellerDocumentType.ADDRESS_PROOF],
    optional: [SellerDocumentType.PAN_CARD, SellerDocumentType.GST_CERTIFICATE, SellerDocumentType.BUSINESS_REGISTRATION],
  },
};

function sanitizeSellerForSellerView(seller: PersistedSellerTenant) {
  // NEVER expose internalAdminNotes to seller accounts!
  const { internalAdminNotes: _redacted, ...safe } = seller;
  void _redacted;
  return safe;
}

@Injectable()
export class SellerOnboardingService {
  constructor(
    @Inject(SELLER_ONBOARDING_REPOSITORY) private readonly repo: ISellerOnboardingRepository,
    @Inject(SELLER_STAFF_REPOSITORY) private readonly staffRepo: ISellerStaffRepository,
    @Inject(BRANCH_REPOSITORY) private readonly branchRepo: IBranchRepository,
    @Inject(CATALOGUE_REPOSITORY) private readonly catalogueRepo: ICatalogueRepository,
    @Inject(INVENTORY_REPOSITORY) private readonly inventoryRepo: IInventoryRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(OBJECT_STORAGE_ADAPTER) private readonly storage: IObjectStorageAdapter,
    @Inject(SellerAccessService) private readonly sellerAccess: SellerAccessService,
    @Inject(RedisSecurityService) private readonly redisSecurity: RedisSecurityService,
  ) {}

  private assertValidTransition(from: SellerOnboardingStatus, to: SellerOnboardingStatus): void {
    const allowed = ALLOWED_ONBOARDING_TRANSITIONS[from] ?? [];
    if (!allowed.includes(to)) {
      throw new ConflictException({
        code: 'INVALID_ONBOARDING_TRANSITION',
        message: `Invalid seller onboarding transition from ${from} to ${to}.`,
      });
    }
  }

  async registerSeller(input: {
    businessName: string;
    legalBusinessName?: string;
    ownerName: string;
    primaryPhoneE164: string;
    email: string;
    password?: string;
    businessType: SellerBusinessType;
    primaryCategory: BusinessCategory;
    preferredCategories: BusinessCategory[];
    businessAddressLine1: string;
    city: string;
    stateCode: string;
    pincode: string;
    countryCode: string;
    businessDescription?: string;
    gstinNumber?: string;
    submitImmediately?: boolean;
  }) {
    const normalizedEmail = input.email.trim().toLowerCase();

    return this.txManager.runInTransaction(async (tx) => {
      const existingSeller = await this.repo.findSellerByContactEmail(normalizedEmail, tx);
      if (existingSeller) {
        throw new ConflictException({
          code: 'DUPLICATE_SELLER_REGISTRATION',
          message: 'A seller application with this business email already exists.',
        });
      }

      const initialStatus = input.submitImmediately
        ? SellerOnboardingStatus.SUBMITTED
        : SellerOnboardingStatus.DRAFT;

      const sellerId = crypto.randomUUID();
      const code = `SEL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

      let ownerUserId: string | null = null;
      if (input.password) {
        const createdUser = await this.usersService.createUser(
          {
            email: normalizedEmail,
            phoneE164: input.primaryPhoneE164,
            fullName: input.ownerName,
            password: input.password,
            roleCode: RoleCode.SELLER_OWNER,
            sellerId,
            status: AccountStatus.ACTIVE,
          },
          tx,
        );
        ownerUserId = createdUser.id;
      }

      const seller = await this.repo.createSellerTenant(
        {
          id: sellerId,
          code,
          legalName: input.legalBusinessName ?? input.businessName,
          displayName: input.businessName,
          ownerName: input.ownerName,
          primaryPhoneE164: input.primaryPhoneE164,
          contactEmail: normalizedEmail,
          businessType: input.businessType,
          businessCategory: input.primaryCategory,
          preferredCategories: input.preferredCategories,
          businessAddressLine1: input.businessAddressLine1,
          city: input.city,
          stateCode: input.stateCode,
          pincode: input.pincode,
          countryCode: input.countryCode,
          businessDescription: input.businessDescription ?? null,
          gstinNumber: input.gstinNumber ?? null,
          onboardingStatus: initialStatus,
          submittedAt: input.submitImmediately ? new Date() : null,
          createdByUserId: ownerUserId,
        },
        tx,
      );

      if (ownerUserId) {
        await this.staffRepo.createMembership(
          {
            sellerId: seller.id,
            userId: ownerUserId,
            fullName: input.ownerName,
            email: normalizedEmail,
            phoneE164: input.primaryPhoneE164,
            staffRole: SellerStaffRole.SELLER_OWNER,
            allBranchesAccess: true,
            branchIds: [],
            invitedByUserId: ownerUserId,
          },
          tx,
        );
      }

      await this.audit.record(
        {
          actorId: ownerUserId,
          actorRole: RoleCode.SELLER_OWNER,
          action: input.submitImmediately
            ? 'SELLER_ONBOARDING_SUBMITTED'
            : 'SELLER_ONBOARDING_REGISTERED',
          resourceType: 'SellerTenant',
          resourceId: seller.id,
          afterJson: {
            code: seller.code,
            onboardingStatus: seller.onboardingStatus,
            businessType: seller.businessType,
          },
        },
        tx,
      );

      return {
        seller: sanitizeSellerForSellerView(seller),
        documentRequirements: CONFIGURABLE_DOC_REQUIREMENTS[seller.businessType],
      };
    });
  }

  async getSellerProfile(principal: AuthenticatedPrincipal) {
    const { seller } = await this.sellerAccess.resolveAccess(principal, {
      capability: 'PROFILE_READ',
      allowSuspendedForRead: true,
    });
    const documents = await this.repo.listDocumentsBySeller(seller.id);
    return {
      profile: sanitizeSellerForSellerView(seller),
      documents,
      documentRequirements: CONFIGURABLE_DOC_REQUIREMENTS[seller.businessType],
    };
  }

  async getOnboardingStatus(principal: AuthenticatedPrincipal) {
    const { seller } = await this.sellerAccess.resolveAccess(principal, {
      capability: 'PROFILE_READ',
      allowSuspendedForRead: true,
    });
    const [documents, reviews] = await Promise.all([
      this.repo.listDocumentsBySeller(seller.id),
      this.repo.listReviewsBySeller(seller.id),
    ]);

    return {
      sellerId: seller.id,
      onboardingStatus: seller.onboardingStatus,
      verificationStatus: seller.verificationStatus,
      reverificationRequired: seller.reverificationRequired,
      rejectionReason: seller.rejectionReason,
      additionalInfoRequiredNote: seller.additionalInfoRequiredNote,
      submittedAt: seller.submittedAt,
      approvedAt: seller.approvedAt,
      suspendedAt: seller.suspendedAt,
      documentRequirements: CONFIGURABLE_DOC_REQUIREMENTS[seller.businessType],
      submittedDocumentTypes: documents.map((d) => d.documentType),
      reviewHistory: reviews.map((r) => ({
        id: r.id,
        fromStatus: r.fromStatus,
        toStatus: r.toStatus,
        decision: r.decision,
        feedback: r.sellerVisibleFeedback,
        createdAt: r.createdAt,
      })),
    };
  }

  async submitApplicationForReview(principal: AuthenticatedPrincipal) {
    const { seller } = await this.sellerAccess.resolveAccess(principal, {
      capability: 'PROFILE_WRITE',
    });

    this.assertValidTransition(seller.onboardingStatus, SellerOnboardingStatus.SUBMITTED);

    const docs = await this.repo.listDocumentsBySeller(seller.id);
    const reqs = CONFIGURABLE_DOC_REQUIREMENTS[seller.businessType];
    const submittedTypes = new Set(docs.map((d) => d.documentType));
    const missing = reqs.required.filter((reqType) => !submittedTypes.has(reqType));
    if (missing.length > 0) {
      throw new BadRequestException({
        code: 'REQUIRED_DOCUMENTS_MISSING',
        message: `Please upload required verification documents before submitting: ${missing.join(', ')}.`,
      });
    }

    return this.txManager.runInTransaction(async (tx) => {
      const updated = await this.repo.updateSellerTenant(
        seller.id,
        {
          onboardingStatus: SellerOnboardingStatus.SUBMITTED,
          verificationStatus: 'UNDER_REVIEW',
          submittedAt: new Date(),
          rejectionReason: null,
          additionalInfoRequiredNote: null,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'SELLER_ONBOARDING_SUBMITTED',
          resourceType: 'SellerTenant',
          resourceId: seller.id,
          beforeJson: { onboardingStatus: seller.onboardingStatus },
          afterJson: { onboardingStatus: updated.onboardingStatus },
        },
        tx,
      );

      return { profile: sanitizeSellerForSellerView(updated) };
    });
  }

  async updateSellerProfile(
    principal: AuthenticatedPrincipal,
    body: {
      displayName?: string;
      legalName?: string;
      ownerName?: string;
      primaryPhoneE164?: string;
      contactEmail?: string;
      businessAddressLine1?: string;
      city?: string;
      stateCode?: string;
      pincode?: string;
      countryCode?: string;
      businessDescription?: string;
      gstinNumber?: string | null;
      preferredCategories?: BusinessCategory[];
      requestReverification?: boolean;
    },
  ) {
    const { seller } = await this.sellerAccess.resolveAccess(principal, {
      capability: 'PROFILE_WRITE',
    });

    const isApproved = seller.onboardingStatus === SellerOnboardingStatus.APPROVED;
    const verifiedFieldTouched =
      (body.legalName !== undefined && body.legalName !== seller.legalName) ||
      (body.gstinNumber !== undefined && body.gstinNumber !== seller.gstinNumber) ||
      (body.ownerName !== undefined && body.ownerName !== seller.ownerName);

    // Verified fields cannot be freely modified after approval unless explicit re-verification workflow is triggered
    if (isApproved && verifiedFieldTouched && !body.requestReverification) {
      throw new ForbiddenException({
        code: 'VERIFIED_FIELD_LOCKED',
        message:
          'Legal name, owner name, and GSTIN are locked after approval. Set requestReverification=true to submit a re-verification request.',
      });
    }

    return this.txManager.runInTransaction(async (tx) => {
      const nextStatus =
        isApproved && verifiedFieldTouched && body.requestReverification
          ? SellerOnboardingStatus.UNDER_REVIEW
          : seller.onboardingStatus;

      const updated = await this.repo.updateSellerTenant(
        seller.id,
        {
          ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
          ...(body.legalName !== undefined ? { legalName: body.legalName } : {}),
          ...(body.ownerName !== undefined ? { ownerName: body.ownerName } : {}),
          ...(body.primaryPhoneE164 !== undefined ? { primaryPhoneE164: body.primaryPhoneE164 } : {}),
          ...(body.contactEmail !== undefined
            ? { contactEmail: body.contactEmail.toLowerCase() }
            : {}),
          ...(body.businessAddressLine1 !== undefined
            ? { businessAddressLine1: body.businessAddressLine1 }
            : {}),
          ...(body.city !== undefined ? { city: body.city } : {}),
          ...(body.stateCode !== undefined ? { stateCode: body.stateCode } : {}),
          ...(body.pincode !== undefined ? { pincode: body.pincode } : {}),
          ...(body.countryCode !== undefined ? { countryCode: body.countryCode } : {}),
          ...(body.businessDescription !== undefined
            ? { businessDescription: body.businessDescription }
            : {}),
          ...(body.gstinNumber !== undefined ? { gstinNumber: body.gstinNumber } : {}),
          ...(body.preferredCategories !== undefined
            ? { preferredCategories: body.preferredCategories }
            : {}),
          ...(isApproved && verifiedFieldTouched
            ? {
                onboardingStatus: nextStatus,
                verificationStatus: 'UNDER_REVIEW',
                reverificationRequired: true,
              }
            : {}),
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action:
            isApproved && verifiedFieldTouched
              ? 'SELLER_PROFILE_REVERIFICATION_TRIGGERED'
              : 'SELLER_PROFILE_UPDATED',
          resourceType: 'SellerTenant',
          resourceId: seller.id,
          beforeJson: { displayName: seller.displayName, legalName: seller.legalName },
          afterJson: {
            displayName: updated.displayName,
            legalName: updated.legalName,
            onboardingStatus: updated.onboardingStatus,
          },
        },
        tx,
      );

      return { profile: sanitizeSellerForSellerView(updated) };
    });
  }

  async submitSellerDocument(
    principal: AuthenticatedPrincipal,
    body: {
      documentType: SellerDocumentType;
      documentNumberMasked?: string;
      mimeType: string;
      fileSizeBytes: number;
    },
  ) {
    const { seller } = await this.sellerAccess.resolveAccess(principal, {
      capability: 'PROFILE_WRITE',
    });

    const upload = await this.storage.createSignedUploadUrl({
      purpose: 'SELLER_DOCUMENT',
      ownerId: seller.id,
      mimeType: body.mimeType,
      fileSizeBytes: body.fileSizeBytes,
    });

    if (upload.bucket !== 'dc-private-kyc' || upload.isPublicBucket) {
      throw new ForbiddenException({
        code: 'PRIVATE_BUCKET_REQUIRED',
        message: 'Seller verification documents must be stored strictly in dc-private-kyc.',
      });
    }

    return this.txManager.runInTransaction(async (tx) => {
      const doc = await this.repo.createDocument(
        {
          sellerId: seller.id,
          documentType: body.documentType,
          documentNumberMasked: body.documentNumberMasked ?? null,
          storageBucket: 'dc-private-kyc',
          objectKey: upload.objectKey,
          mimeType: body.mimeType,
          fileSizeBytes: body.fileSizeBytes,
          uploadedByUserId: principal.sub,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: principal.sub,
          actorRole: principal.roles.join(','),
          action: 'SELLER_DOCUMENT_SUBMITTED',
          resourceType: 'SellerDocument',
          resourceId: doc.id,
          afterJson: {
            sellerId: seller.id,
            documentType: doc.documentType,
            bucket: doc.storageBucket,
          },
        },
        tx,
      );

      return { document: doc, upload };
    });
  }

  async getSellerDashboard(principal: AuthenticatedPrincipal) {
    const { seller, allowedBranchIds } = await this.sellerAccess.resolveAccess(principal, {
      capability: 'PROFILE_READ',
      allowSuspendedForRead: true,
    });

    const [branches, productsPage, inventories] = await Promise.all([
      this.branchRepo.listBranchesBySeller(seller.id, { allowedBranchIds }),
      this.catalogueRepo.listProductsForSellerPaginated(
        seller.id,
        {},
        { page: 1, limit: 100, skip: 0, sortBy: 'createdAt', sortOrder: 'desc' },
      ),
      this.inventoryRepo.listBySeller(seller.id, { allowedBranchIds }),
    ]);

    const activeBranches = branches.filter((b) => b.isActive).length;
    const totalProducts = productsPage.pagination.total;
    const activeProducts = productsPage.items.filter((p) => p.status === ProductStatus.ACTIVE).length;
    const pendingProductApprovals = productsPage.items.filter(
      (p) => p.status === ProductStatus.PENDING_REVIEW,
    ).length;

    let lowStockCount = 0;
    let outOfStockCount = 0;
    for (const inv of inventories) {
      const avail = Number(inv.availableQuantity);
      const thresh = Number(inv.lowStockThreshold);
      if (avail <= 0) outOfStockCount += 1;
      else if (avail <= thresh) lowStockCount += 1;
    }

    const notifications: Array<{ tone: 'info' | 'warning' | 'danger' | 'success'; message: string }> = [];
    if (seller.onboardingStatus === SellerOnboardingStatus.APPROVED) {
      notifications.push({ tone: 'success', message: 'Your seller account is approved and active.' });
    } else if (seller.onboardingStatus === SellerOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED) {
      notifications.push({
        tone: 'warning',
        message: seller.additionalInfoRequiredNote || 'Operations requested additional verification details.',
      });
    } else if (seller.onboardingStatus === SellerOnboardingStatus.REJECTED) {
      notifications.push({
        tone: 'danger',
        message: seller.rejectionReason || 'Your application was rejected. Review feedback and resubmit.',
      });
    } else if (seller.onboardingStatus === SellerOnboardingStatus.SUSPENDED) {
      notifications.push({
        tone: 'danger',
        message: 'Your seller account is currently suspended.',
      });
    } else {
      notifications.push({
        tone: 'info',
        message: `Onboarding status: ${seller.onboardingStatus}.`,
      });
    }

    return {
      sellerId: seller.id,
      displayName: seller.displayName,
      onboardingStatus: seller.onboardingStatus,
      verificationStatus: seller.verificationStatus,
      metrics: {
        activeBranches,
        totalBranches: branches.length,
        totalProducts,
        activeProducts,
        pendingProductApprovals,
        lowStockItems: lowStockCount,
        outOfStockItems: outOfStockCount,
      },
      notifications,
    };
  }

  /* ============================================================================
   * OPERATIONS ADMIN SELLER MANAGEMENT
   * ============================================================================ */

  async adminListSellers(query: Record<string, unknown>) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'displayName', 'onboardingStatus'] as const,
      'createdAt',
    );
    const onboardingStatus =
      typeof query.onboardingStatus === 'string' &&
      Object.values(SellerOnboardingStatus).includes(
        query.onboardingStatus as SellerOnboardingStatus,
      )
        ? (query.onboardingStatus as SellerOnboardingStatus)
        : undefined;
    const businessCategory =
      typeof query.businessCategory === 'string' &&
      Object.values(BusinessCategory).includes(query.businessCategory as BusinessCategory)
        ? (query.businessCategory as BusinessCategory)
        : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;

    return this.repo.listSellersPaginated({ onboardingStatus, businessCategory, search }, pagination);
  }

  async adminGetSellerDetail(sellerId: string) {
    const seller = await this.repo.findSellerById(sellerId);
    if (!seller) {
      throw new NotFoundException({ code: 'SELLER_NOT_FOUND', message: 'Seller not found.' });
    }
    const [documents, reviews, branches] = await Promise.all([
      this.repo.listDocumentsBySeller(sellerId),
      this.repo.listReviewsBySeller(sellerId),
      this.branchRepo.listBranchesBySeller(sellerId),
    ]);
    return {
      seller,
      documents,
      reviews,
      branches,
      documentRequirements: CONFIGURABLE_DOC_REQUIREMENTS[seller.businessType],
    };
  }

  async adminGetPrivateDocumentReadAccess(
    sellerId: string,
    documentId: string,
    adminPrincipal: AuthenticatedPrincipal,
  ) {
    const doc = await this.repo.findDocumentById(sellerId, documentId);
    if (!doc) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Seller document not found.' });
    }
    const token = await this.storage.createSignedPrivateReadUrl({
      bucket: doc.storageBucket,
      objectKey: doc.objectKey,
      actorId: adminPrincipal.sub,
    });
    await this.audit.record({
      actorId: adminPrincipal.sub,
      actorRole: adminPrincipal.roles.join(','),
      action: 'SELLER_PRIVATE_DOCUMENT_ACCESSED',
      resourceType: 'SellerDocument',
      resourceId: doc.id,
      afterJson: { sellerId, documentType: doc.documentType },
    });
    return { document: doc, access: token };
  }

  async adminTransitionSeller(params: {
    sellerId: string;
    targetStatus: SellerOnboardingStatus;
    decision: 'APPROVE' | 'REJECT' | 'REQUEST_INFORMATION' | 'SUSPEND' | 'REACTIVATE';
    adminPrincipal: AuthenticatedPrincipal;
    reason?: string;
    sellerVisibleFeedback?: string;
    internalNote?: string;
  }) {
    const seller = await this.repo.findSellerById(params.sellerId);
    if (!seller) {
      throw new NotFoundException({ code: 'SELLER_NOT_FOUND', message: 'Seller not found.' });
    }

    // Seller must NEVER approve/modify their own application
    if (
      seller.createdByUserId === params.adminPrincipal.sub ||
      params.adminPrincipal.sellerId === seller.id
    ) {
      throw new ForbiddenException({
        code: 'SELF_APPROVAL_FORBIDDEN',
        message: 'A user cannot perform administrative onboarding decisions on their own seller account.',
      });
    }

    if (
      (params.decision === 'REJECT' ||
        params.decision === 'REQUEST_INFORMATION' ||
        params.decision === 'SUSPEND') &&
      !params.reason
    ) {
      throw new BadRequestException({
        code: 'DECISION_REASON_REQUIRED',
        message: `A written administrative reason is required for ${params.decision}.`,
      });
    }

    this.assertValidTransition(seller.onboardingStatus, params.targetStatus);

    return this.txManager.runInTransaction(async (tx) => {
      const verificationStatusMap: Record<
        SellerOnboardingStatus,
        'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED'
      > = {
        [SellerOnboardingStatus.DRAFT]: 'PENDING',
        [SellerOnboardingStatus.SUBMITTED]: 'UNDER_REVIEW',
        [SellerOnboardingStatus.UNDER_REVIEW]: 'UNDER_REVIEW',
        [SellerOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED]: 'PENDING',
        [SellerOnboardingStatus.APPROVED]: 'APPROVED',
        [SellerOnboardingStatus.REJECTED]: 'REJECTED',
        [SellerOnboardingStatus.SUSPENDED]: 'SUSPENDED',
      };

      const updated = await this.repo.updateSellerTenant(
        seller.id,
        {
          onboardingStatus: params.targetStatus,
          verificationStatus: verificationStatusMap[params.targetStatus],
          rejectionReason:
            params.decision === 'REJECT' ? (params.reason ?? null) : null,
          additionalInfoRequiredNote:
            params.decision === 'REQUEST_INFORMATION'
              ? (params.sellerVisibleFeedback ?? params.reason ?? null)
              : null,
          ...(params.internalNote !== undefined ? { internalAdminNotes: params.internalNote } : {}),
          ...(params.targetStatus === SellerOnboardingStatus.APPROVED
            ? {
                approvedAt: new Date(),
                suspendedAt: null,
                reverificationRequired: false,
                isActive: true,
              }
            : {}),
          ...(params.targetStatus === SellerOnboardingStatus.SUSPENDED
            ? { suspendedAt: new Date(), isActive: false }
            : {}),
        },
        tx,
      );

      await this.repo.createReviewRecord(
        {
          sellerId: seller.id,
          fromStatus: seller.onboardingStatus,
          toStatus: params.targetStatus,
          decision: params.decision,
          sellerVisibleFeedback: params.sellerVisibleFeedback ?? params.reason ?? null,
          internalNote: params.internalNote ?? null,
          reviewedByAdminId: params.adminPrincipal.sub,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: params.adminPrincipal.sub,
          actorRole: params.adminPrincipal.roles.join(','),
          action: `SELLER_ADMIN_${params.decision}`,
          resourceType: 'SellerTenant',
          resourceId: seller.id,
          beforeJson: { onboardingStatus: seller.onboardingStatus },
          afterJson: {
            onboardingStatus: updated.onboardingStatus,
            reason: params.reason ?? null,
          },
        },
        tx,
      );

      if (params.targetStatus === SellerOnboardingStatus.SUSPENDED) {
        const userIdsToRevoke = new Set<string>();
        if (updated.createdByUserId) userIdsToRevoke.add(updated.createdByUserId);
        const staffList = await this.staffRepo.listBySeller(updated.id);
        for (const s of staffList) {
          userIdsToRevoke.add(s.userId);
        }
        await Promise.all(
          Array.from(userIdsToRevoke).map((uid) => this.redisSecurity.revokeUserTokens(uid)),
        );
      }

      return { seller: updated };
    });
  }
}

@ApiTags('Seller Onboarding & Profile')
@Controller('seller')
export class SellerOnboardingController {
  constructor(
    @Inject(SellerOnboardingService) private readonly service: SellerOnboardingService,
  ) {}

  @Post('onboarding')
  register(
    @Body(new ZodValidationPipe(sellerOnboardingRegisterSchema))
    body: Parameters<SellerOnboardingService['registerSeller']>[0],
  ) {
    return this.service.registerSeller(body);
  }

  @Get('dashboard')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PermissionCode.SELLER_STORE_READ)
  dashboard(@Req() req: AuthenticatedRequest) {
    return this.service.getSellerDashboard(req.principal!);
  }

  @Get('profile')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PermissionCode.SELLER_STORE_READ)
  getProfile(@Req() req: AuthenticatedRequest) {
    return this.service.getSellerProfile(req.principal!);
  }

  @Patch('profile')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PermissionCode.SELLER_STORE_WRITE)
  updateProfile(
    @Body(new ZodValidationPipe(sellerProfileUpdateSchema))
    body: Parameters<SellerOnboardingService['updateSellerProfile']>[1],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.updateSellerProfile(req.principal!, body);
  }

  @Get('onboarding/status')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PermissionCode.SELLER_STORE_READ)
  onboardingStatus(@Req() req: AuthenticatedRequest) {
    return this.service.getOnboardingStatus(req.principal!);
  }

  @Post('onboarding/submit')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PermissionCode.SELLER_STORE_WRITE)
  @HttpCode(HttpStatus.OK)
  submitOnboarding(@Req() req: AuthenticatedRequest) {
    return this.service.submitApplicationForReview(req.principal!);
  }

  @Post('onboarding/documents')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PermissionCode.SELLER_STORE_WRITE)
  submitDocument(
    @Body(new ZodValidationPipe(sellerDocumentSubmitSchema))
    body: Parameters<SellerOnboardingService['submitSellerDocument']>[1],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.submitSellerDocument(req.principal!, body);
  }
}

@ApiTags('Admin Seller Management')
@ApiBearerAuth()
@Controller('admin/sellers')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AdminSellerController {
  constructor(
    @Inject(SellerOnboardingService) private readonly service: SellerOnboardingService,
  ) {}

  @Get()
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  listSellers(@Query() query: Record<string, unknown>) {
    return this.service.adminListSellers(query);
  }

  @Get(':sellerId')
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  getSeller(@Param('sellerId') sellerId: string) {
    return this.service.adminGetSellerDetail(sellerId);
  }

  @Get(':sellerId/documents/:documentId/access')
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  getDocumentAccess(
    @Param('sellerId') sellerId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adminGetPrivateDocumentReadAccess(sellerId, documentId, req.principal!);
  }

  @Post(':sellerId/approve')
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  @RequireAdminMfa()
  @HttpCode(HttpStatus.OK)
  approve(
    @Param('sellerId') sellerId: string,
    @Body(new ZodValidationPipe(adminSellerDecisionSchema))
    body: { reason?: string; sellerVisibleFeedback?: string; internalNote?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adminTransitionSeller({
      sellerId,
      targetStatus: SellerOnboardingStatus.APPROVED,
      decision: 'APPROVE',
      adminPrincipal: req.principal!,
      ...body,
    });
  }

  @Post(':sellerId/reject')
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  @RequireAdminMfa()
  @HttpCode(HttpStatus.OK)
  reject(
    @Param('sellerId') sellerId: string,
    @Body(new ZodValidationPipe(adminSellerDecisionSchema))
    body: { reason?: string; sellerVisibleFeedback?: string; internalNote?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adminTransitionSeller({
      sellerId,
      targetStatus: SellerOnboardingStatus.REJECTED,
      decision: 'REJECT',
      adminPrincipal: req.principal!,
      ...body,
    });
  }

  @Post(':sellerId/request-information')
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  @HttpCode(HttpStatus.OK)
  requestInfo(
    @Param('sellerId') sellerId: string,
    @Body(new ZodValidationPipe(adminSellerDecisionSchema))
    body: { reason?: string; sellerVisibleFeedback?: string; internalNote?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adminTransitionSeller({
      sellerId,
      targetStatus: SellerOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED,
      decision: 'REQUEST_INFORMATION',
      adminPrincipal: req.principal!,
      ...body,
    });
  }

  @Post(':sellerId/suspend')
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  @RequireAdminMfa()
  @HttpCode(HttpStatus.OK)
  suspend(
    @Param('sellerId') sellerId: string,
    @Body(new ZodValidationPipe(adminSellerDecisionSchema))
    body: { reason?: string; sellerVisibleFeedback?: string; internalNote?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adminTransitionSeller({
      sellerId,
      targetStatus: SellerOnboardingStatus.SUSPENDED,
      decision: 'SUSPEND',
      adminPrincipal: req.principal!,
      ...body,
    });
  }

  @Post(':sellerId/reactivate')
  @RequirePermissions(PermissionCode.OPS_SELLERS_MANAGE)
  @RequireAdminMfa()
  @HttpCode(HttpStatus.OK)
  reactivate(
    @Param('sellerId') sellerId: string,
    @Body(new ZodValidationPipe(adminSellerDecisionSchema))
    body: { reason?: string; sellerVisibleFeedback?: string; internalNote?: string },
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.adminTransitionSeller({
      sellerId,
      targetStatus: SellerOnboardingStatus.APPROVED,
      decision: 'REACTIVATE',
      adminPrincipal: req.principal!,
      ...body,
    });
  }
}

@Module({
  imports: [UsersModule, AuditModule],
  controllers: [SellerOnboardingController, AdminSellerController],
  providers: [SellerAccessService, SellerOnboardingService],
  exports: [SellerAccessService, SellerOnboardingService],
})
export class SellerOnboardingModule {}
