import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BusinessCategory,
  FulfilmentMode,
  SellerBusinessType,
  SellerDocumentStatus,
  SellerDocumentType,
  SellerOnboardingStatus,
  SellerStaffRole,
} from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { PersistenceTx } from '../interfaces';
import {
  IBranchRepository,
  ISellerOnboardingRepository,
  ISellerStaffRepository,
  PersistedSellerBranch,
  PersistedSellerDocument,
  PersistedSellerOnboardingReview,
  PersistedSellerStaffMembership,
  PersistedSellerTenant,
} from '../phase3.interfaces';

function mapSellerTenant(
  row: Prisma.SellerTenantGetPayload<Record<string, never>>,
): PersistedSellerTenant {
  return {
    id: row.id,
    code: row.code,
    legalName: row.legalName,
    displayName: row.displayName,
    ownerName: row.ownerName,
    primaryPhoneE164: row.primaryPhoneE164,
    contactEmail: row.contactEmail,
    businessType: row.businessType as SellerBusinessType,
    businessCategory: row.businessCategory as BusinessCategory,
    preferredCategories: [...row.preferredCategories],
    businessAddressLine1: row.businessAddressLine1,
    city: row.city,
    stateCode: row.stateCode,
    pincode: row.pincode,
    countryCode: row.countryCode,
    businessDescription: row.businessDescription,
    verificationStatus: row.verificationStatus,
    onboardingStatus: row.onboardingStatus as SellerOnboardingStatus,
    commissionBps: row.commissionBps,
    gstinNumber: row.gstinNumber,
    rejectionReason: row.rejectionReason,
    additionalInfoRequiredNote: row.additionalInfoRequiredNote,
    internalAdminNotes: row.internalAdminNotes,
    reverificationRequired: row.reverificationRequired,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    suspendedAt: row.suspendedAt?.toISOString() ?? null,
    createdByUserId: row.createdByUserId,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapSellerDoc(
  row: Prisma.SellerDocumentGetPayload<Record<string, never>>,
): PersistedSellerDocument {
  return {
    id: row.id,
    sellerId: row.sellerId,
    documentType: row.documentType as SellerDocumentType,
    documentNumberMasked: row.documentNumberMasked,
    storageBucket: 'dc-private-kyc',
    objectKey: row.objectKey,
    mimeType: row.mimeType,
    fileSizeBytes: row.fileSizeBytes,
    isPublic: false,
    status: row.status as SellerDocumentStatus,
    reviewNote: row.reviewNote,
    uploadedByUserId: row.uploadedByUserId,
    reviewedByAdminId: row.reviewedByAdminId,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapBranch(
  row: Prisma.SellerBranchGetPayload<{ include: { operatingHours: true } }>,
): PersistedSellerBranch {
  return {
    id: row.id,
    sellerId: row.sellerId,
    branchCode: row.branchCode,
    name: row.name,
    contactName: row.contactName,
    contactPhoneE164: row.contactPhoneE164,
    addressLine1: row.addressLine1,
    city: row.city,
    stateCode: row.stateCode,
    pincode: row.pincode,
    countryCode: row.countryCode,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    serviceRadiusMeters: row.serviceRadiusMeters,
    servicePincodes: [...row.servicePincodes],
    pickupInstructions: row.pickupInstructions,
    supportedFulfilmentModes: row.supportedFulfilmentModes as FulfilmentMode[],
    isOpen: row.isOpen,
    isActive: row.isActive,
    operatingHours: row.operatingHours
      .map((h) => ({
        dayOfWeek: h.dayOfWeek,
        isClosed: h.isClosed,
        openTimeMinutes: h.openTimeMinutes,
        closeTimeMinutes: h.closeTimeMinutes,
      }))
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class PrismaSellerOnboardingRepository implements ISellerOnboardingRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findSellerById(sellerId: string, tx?: PersistenceTx): Promise<PersistedSellerTenant | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerTenant.findUnique({ where: { id: sellerId } });
    return row ? mapSellerTenant(row) : null;
  }

  async findSellerByContactEmail(
    email: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerTenant | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerTenant.findFirst({
      where: { contactEmail: { equals: email.trim().toLowerCase(), mode: 'insensitive' } },
    });
    return row ? mapSellerTenant(row) : null;
  }

  async createSellerTenant(
    input: Parameters<ISellerOnboardingRepository['createSellerTenant']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedSellerTenant> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerTenant.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        code: input.code,
        legalName: input.legalName,
        displayName: input.displayName,
        ownerName: input.ownerName,
        primaryPhoneE164: input.primaryPhoneE164,
        contactEmail: input.contactEmail.toLowerCase(),
        businessType: input.businessType,
        businessCategory: input.businessCategory,
        preferredCategories: input.preferredCategories,
        businessAddressLine1: input.businessAddressLine1,
        city: input.city,
        stateCode: input.stateCode,
        pincode: input.pincode,
        countryCode: input.countryCode,
        businessDescription: input.businessDescription,
        gstinNumber: input.gstinNumber,
        onboardingStatus: input.onboardingStatus,
        verificationStatus:
          input.onboardingStatus === SellerOnboardingStatus.SUBMITTED ? 'UNDER_REVIEW' : 'PENDING',
        submittedAt: input.submittedAt,
        createdByUserId: input.createdByUserId,
      },
    });
    return mapSellerTenant(row);
  }

  async updateSellerTenant(
    sellerId: string,
    patch: Parameters<ISellerOnboardingRepository['updateSellerTenant']>[1],
    tx?: PersistenceTx,
  ): Promise<PersistedSellerTenant> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerTenant.update({
      where: { id: sellerId },
      data: patch,
    });
    return mapSellerTenant(row);
  }

  async listSellersPaginated(
    filter: { onboardingStatus?: SellerOnboardingStatus; businessCategory?: BusinessCategory; search?: string },
    pagination: PaginationParams<'createdAt' | 'displayName' | 'onboardingStatus'>,
  ): Promise<PaginatedResult<PersistedSellerTenant>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.SellerTenantWhereInput = {
      ...(filter.onboardingStatus ? { onboardingStatus: filter.onboardingStatus } : {}),
      ...(filter.businessCategory ? { businessCategory: filter.businessCategory } : {}),
      ...(filter.search
        ? {
            OR: [
              { displayName: { contains: filter.search, mode: 'insensitive' } },
              { legalName: { contains: filter.search, mode: 'insensitive' } },
              { contactEmail: { contains: filter.search, mode: 'insensitive' } },
              { code: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      db.sellerTenant.findMany({
        where,
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.sellerTenant.count({ where }),
    ]);

    return buildPaginatedResult(rows.map(mapSellerTenant), total, pagination);
  }

  async createDocument(
    input: Parameters<ISellerOnboardingRepository['createDocument']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedSellerDocument> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerDocument.create({
      data: {
        sellerId: input.sellerId,
        documentType: input.documentType,
        documentNumberMasked: input.documentNumberMasked,
        storageBucket: 'dc-private-kyc',
        objectKey: input.objectKey,
        mimeType: input.mimeType,
        fileSizeBytes: input.fileSizeBytes,
        isPublic: false,
        uploadedByUserId: input.uploadedByUserId,
      },
    });
    return mapSellerDoc(row);
  }

  async listDocumentsBySeller(
    sellerId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerDocument[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.sellerDocument.findMany({
      where: { sellerId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapSellerDoc);
  }

  async findDocumentById(
    sellerId: string,
    documentId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerDocument | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerDocument.findFirst({ where: { id: documentId, sellerId } });
    return row ? mapSellerDoc(row) : null;
  }

  async createReviewRecord(
    input: Parameters<ISellerOnboardingRepository['createReviewRecord']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedSellerOnboardingReview> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerOnboardingReview.create({ data: input });
    return {
      id: row.id,
      sellerId: row.sellerId,
      fromStatus: row.fromStatus as SellerOnboardingStatus,
      toStatus: row.toStatus as SellerOnboardingStatus,
      decision: row.decision,
      sellerVisibleFeedback: row.sellerVisibleFeedback,
      internalNote: row.internalNote,
      reviewedByAdminId: row.reviewedByAdminId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listReviewsBySeller(
    sellerId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerOnboardingReview[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.sellerOnboardingReview.findMany({
      where: { sellerId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      sellerId: row.sellerId,
      fromStatus: row.fromStatus as SellerOnboardingStatus,
      toStatus: row.toStatus as SellerOnboardingStatus,
      decision: row.decision,
      sellerVisibleFeedback: row.sellerVisibleFeedback,
      internalNote: row.internalNote,
      reviewedByAdminId: row.reviewedByAdminId,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

@Injectable()
export class PrismaBranchRepository implements IBranchRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async createBranch(
    input: Parameters<IBranchRepository['createBranch']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerBranch.create({
      data: {
        sellerId: input.sellerId,
        branchCode: input.branchCode,
        name: input.name,
        contactName: input.contactName,
        contactPhoneE164: input.contactPhoneE164,
        addressLine1: input.addressLine1,
        city: input.city,
        stateCode: input.stateCode,
        pincode: input.pincode,
        countryCode: input.countryCode,
        latitude: input.latitude,
        longitude: input.longitude,
        serviceRadiusMeters: input.serviceRadiusMeters,
        servicePincodes: input.servicePincodes,
        pickupInstructions: input.pickupInstructions,
        supportedFulfilmentModes: input.supportedFulfilmentModes,
        operatingHours: {
          create: input.operatingHours.map((h) => ({
            dayOfWeek: h.dayOfWeek,
            isClosed: h.isClosed,
            openTimeMinutes: h.openTimeMinutes,
            closeTimeMinutes: h.closeTimeMinutes,
          })),
        },
      },
      include: { operatingHours: true },
    });
    return mapBranch(row);
  }

  async findBranchById(
    sellerId: string,
    branchId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerBranch.findFirst({
      where: { id: branchId, sellerId },
      include: { operatingHours: true },
    });
    return row ? mapBranch(row) : null;
  }

  async findBranchByCode(
    sellerId: string,
    branchCode: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerBranch.findUnique({
      where: { sellerId_branchCode: { sellerId, branchCode } },
      include: { operatingHours: true },
    });
    return row ? mapBranch(row) : null;
  }

  async listBranchesBySeller(
    sellerId: string,
    filter?: { isActive?: boolean; allowedBranchIds?: string[] },
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.sellerBranch.findMany({
      where: {
        sellerId,
        ...(filter?.isActive !== undefined ? { isActive: filter.isActive } : {}),
        ...(filter?.allowedBranchIds ? { id: { in: filter.allowedBranchIds } } : {}),
      },
      include: { operatingHours: true },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapBranch);
  }

  async updateBranch(
    sellerId: string,
    branchId: string,
    patch: Parameters<IBranchRepository['updateBranch']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedSellerBranch> {
    const db = this.prisma.resolveClient(tx);
    const { operatingHours, ...scalarPatch } = patch;

    const existing = await db.sellerBranch.findFirst({ where: { id: branchId, sellerId } });
    if (!existing) {
      throw new Error('BRANCH_NOT_FOUND');
    }

    if (operatingHours) {
      await db.sellerBranchOperatingHour.deleteMany({ where: { branchId } });
      await db.sellerBranchOperatingHour.createMany({
        data: operatingHours.map((h) => ({
          branchId,
          dayOfWeek: h.dayOfWeek,
          isClosed: h.isClosed,
          openTimeMinutes: h.openTimeMinutes,
          closeTimeMinutes: h.closeTimeMinutes,
        })),
      });
    }

    const row = await db.sellerBranch.update({
      where: { id: branchId },
      data: scalarPatch,
      include: { operatingHours: true },
    });
    return mapBranch(row);
  }
}

@Injectable()
export class PrismaSellerStaffRepository implements ISellerStaffRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async hydrate(
    row: Prisma.SellerStaffMembershipGetPayload<{ include: { branchMemberships: true } }>,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership> {
    const db = this.prisma.resolveClient(tx);
    const user = await db.user.findUnique({ where: { id: row.userId } });
    return {
      id: row.id,
      sellerId: row.sellerId,
      userId: row.userId,
      email: user?.email ?? null,
      phoneE164: user?.phoneE164 ?? null,
      fullName: user?.fullName ?? 'Seller Staff',
      staffRole: row.staffRole as SellerStaffRole,
      allBranchesAccess: row.allBranchesAccess,
      branchIds: row.branchMemberships.map((bm) => bm.branchId),
      isActive: row.isActive,
      deactivatedAt: row.deactivatedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async findMembershipByUser(
    sellerId: string,
    userId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerStaffMembership.findUnique({
      where: { sellerId_userId: { sellerId, userId } },
      include: { branchMemberships: true },
    });
    return row ? this.hydrate(row, tx) : null;
  }

  async findMembershipById(
    sellerId: string,
    staffId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerStaffMembership.findFirst({
      where: { id: staffId, sellerId },
      include: { branchMemberships: true },
    });
    return row ? this.hydrate(row, tx) : null;
  }

  async listBySeller(
    sellerId: string,
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership[]> {
    const db = this.prisma.resolveClient(tx);
    const rows = await db.sellerStaffMembership.findMany({
      where: { sellerId },
      include: { branchMemberships: true },
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(rows.map((r) => this.hydrate(r, tx)));
  }

  async createMembership(
    input: Parameters<ISellerStaffRepository['createMembership']>[0],
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.sellerStaffMembership.create({
      data: {
        sellerId: input.sellerId,
        userId: input.userId,
        staffRole: input.staffRole,
        allBranchesAccess: input.allBranchesAccess,
        invitedByUserId: input.invitedByUserId,
        branchMemberships: {
          create: input.branchIds.map((branchId) => ({ branchId })),
        },
      },
      include: { branchMemberships: true },
    });
    return {
      id: row.id,
      sellerId: row.sellerId,
      userId: row.userId,
      email: input.email,
      phoneE164: input.phoneE164,
      fullName: input.fullName,
      staffRole: row.staffRole as SellerStaffRole,
      allBranchesAccess: row.allBranchesAccess,
      branchIds: row.branchMemberships.map((bm) => bm.branchId),
      isActive: row.isActive,
      deactivatedAt: null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async updateMembership(
    sellerId: string,
    staffId: string,
    patch: Parameters<ISellerStaffRepository['updateMembership']>[2],
    tx?: PersistenceTx,
  ): Promise<PersistedSellerStaffMembership> {
    const db = this.prisma.resolveClient(tx);
    const existing = await db.sellerStaffMembership.findFirst({ where: { id: staffId, sellerId } });
    if (!existing) throw new Error('STAFF_NOT_FOUND');

    if (patch.branchIds) {
      await db.sellerBranchMembership.deleteMany({ where: { staffMembershipId: staffId } });
      if (patch.branchIds.length > 0) {
        await db.sellerBranchMembership.createMany({
          data: patch.branchIds.map((branchId) => ({ staffMembershipId: staffId, branchId })),
        });
      }
    }

    const row = await db.sellerStaffMembership.update({
      where: { id: staffId },
      data: {
        ...(patch.staffRole !== undefined ? { staffRole: patch.staffRole } : {}),
        ...(patch.allBranchesAccess !== undefined
          ? { allBranchesAccess: patch.allBranchesAccess }
          : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
        ...(patch.deactivatedAt !== undefined ? { deactivatedAt: patch.deactivatedAt } : {}),
      },
      include: { branchMemberships: true },
    });
    return this.hydrate(row, tx);
  }
}
