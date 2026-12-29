import { describe, expect, it, vi } from 'vitest';
import {
  DeliveryJobStatus,
  DeliveryJobType,
  FulfilmentMode,
  RiderAssignmentStatus,
  RiderDutyStatus,
  RiderOnboardingStatus,
  RiderVehicleType,
} from '@dc/shared-types';
import { PrismaService } from './prisma/prisma.service';
import {
  PrismaDeliveryDispatchRepository,
  PrismaRiderManagementRepository,
} from './repositories/prisma/prisma-local-delivery.repositories';
import { computeMockHaversineKm } from '../modules/local-delivery/dispatch-engine.service';
import { DELIVERY_JOB_TRANSITIONS } from '../modules/local-delivery/delivery-execution.service';

describe('Phase 5 Prisma Repositories (Controlled Mock PrismaClient) & Core Dispatch Helpers', () => {
  it('PrismaRiderManagementRepository persists rider profiles, private KYC docs and service areas via PrismaClient', async () => {
    const now = new Date();
    const fakeRiderRow = {
      id: 'rider-1',
      userId: 'usr-rider-1',
      riderCode: 'DC-RDR-100',
      fullName: 'Test Rider',
      phoneE164: '+919000000020',
      phoneVerified: true,
      email: null,
      addressLine1: '10 Main St',
      stateCode: 'KA',
      pincode: '583101',
      emergencyContactName: 'EC',
      emergencyContactPhoneE164: '+919000000090',
      vehicleType: RiderVehicleType.MOTORCYCLE,
      vehicleRegistration: 'KA34AB1234',
      drivingLicenceNumberMasked: 'KA34****1234',
      verificationStatus: 'APPROVED' as const,
      onboardingStatus: RiderOnboardingStatus.APPROVED,
      dutyStatus: RiderDutyStatus.ONLINE,
      serviceCity: 'Ballari',
      maxConcurrentJobs: 2,
      supportedFulfilmentModes: [FulfilmentMode.INSTANT_DELIVERY],
      rejectionReason: null,
      additionalInfoRequiredNote: null,
      internalAdminNotes: null,
      isActive: true,
      submittedAt: now,
      approvedAt: now,
      suspendedAt: null,
      lastLatitude: null,
      lastLongitude: null,
      lastLocationAt: null,
      documents: [],
      serviceAreas: [],
      reviews: [],
      createdAt: now,
      updatedAt: now,
    };

    const mockClient = {
      riderProfile: {
        findUnique: vi.fn().mockResolvedValue(fakeRiderRow),
        findMany: vi.fn().mockResolvedValue([fakeRiderRow]),
      },
      riderDocument: {
        create: vi.fn().mockResolvedValue({
          id: 'doc-1',
          riderProfileId: 'rider-1',
          documentType: 'IDENTITY_PROOF',
          documentNumberMasked: 'XXXX-9999',
          storageBucket: 'dc-private-kyc',
          objectKey: 'rider_kyc/rider-1/id.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 50000,
          isPublic: false,
          status: 'SUBMITTED',
          reviewNote: null,
          uploadedByUserId: 'usr-rider-1',
          reviewedByAdminId: null,
          reviewedAt: null,
          createdAt: now,
          updatedAt: now,
        }),
      },
    };
    const prisma = { resolveClient: () => mockClient } as unknown as PrismaService;
    const repo = new PrismaRiderManagementRepository(prisma);

    const found = await repo.findRiderById('rider-1');
    expect(found?.riderCode).toBe('DC-RDR-100');
    const online = await repo.listApprovedOnlineRiders({ serviceCity: 'Ballari' });
    expect(online).toHaveLength(1);
    const doc = await repo.addDocument({
      riderProfileId: 'rider-1',
      documentType: 'IDENTITY_PROOF' as never,
      documentNumberMasked: 'XXXX-9999',
      objectKey: 'rider_kyc/rider-1/id.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 50000,
      uploadedByUserId: 'usr-rider-1',
    });
    expect(doc.storageBucket).toBe('dc-private-kyc');
    expect(doc.isPublic).toBe(false);
  });

  it('PrismaDeliveryDispatchRepository enforces optimistic version locking on DeliveryJob updates', async () => {
    const mockClient = {
      deliveryJob: {
        updateMany: vi.fn().mockResolvedValueOnce({ count: 0 }),
        findUnique: vi.fn(),
      },
      riderAssignment: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'asgn-1',
          deliveryJobId: 'job-1',
          riderProfileId: 'rider-1',
          assignmentType: 'AUTO',
          status: RiderAssignmentStatus.OFFERED,
          isActive: true,
          idempotencyKey: 'idem-1',
          assignedByActorId: 'admin-1',
          selectionReason: 'Best score',
          scoringBreakdownJson: null,
          rejectionReason: null,
          offerExpiresAt: new Date(),
          respondedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      },
    };
    const prisma = { resolveClient: () => mockClient } as unknown as PrismaService;
    const repo = new PrismaDeliveryDispatchRepository(prisma);

    // Stale version returns null cleanly (optimistic concurrency conflict)
    const staleUpdate = await repo.updateDeliveryJobOptimistic('job-1', 1, {
      status: DeliveryJobStatus.ACCEPTED,
    });
    expect(staleUpdate).toBeNull();
    expect(mockClient.deliveryJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'job-1', version: 1 } }),
    );

    const activeAssign = await repo.findActiveAssignmentForJob('job-1');
    expect(activeAssign?.isActive).toBe(true);
    expect(activeAssign?.assignmentType).toBe('AUTO');
  });

  it('computeMockHaversineKm is deterministic and DELIVERY_JOB_TRANSITIONS blocks illegal skips', () => {
    expect(computeMockHaversineKm(15.1394, 76.9214, 15.1394, 76.9214)).toBe(0);
    expect(computeMockHaversineKm(null, null, 15.14, 76.92)).toBe(2.5);
    expect(computeMockHaversineKm(15.1394, 76.9214, 15.15, 76.93)).toBeGreaterThan(0);

    // Cannot skip pickup or complete a cancelled job
    expect(DELIVERY_JOB_TRANSITIONS[DeliveryJobStatus.ACCEPTED].has(DeliveryJobStatus.DELIVERED)).toBe(false);
    expect(DELIVERY_JOB_TRANSITIONS[DeliveryJobStatus.ASSIGNED].has(DeliveryJobStatus.PICKUP_CONFIRMED)).toBe(false);
    expect(DELIVERY_JOB_TRANSITIONS[DeliveryJobStatus.CANCELLED].size).toBe(0);
    expect(DELIVERY_JOB_TRANSITIONS[DeliveryJobStatus.DELIVERED].size).toBe(0);
    expect(DeliveryJobType.INSTANT_FOOD).toBe('INSTANT_FOOD');
  });
});
