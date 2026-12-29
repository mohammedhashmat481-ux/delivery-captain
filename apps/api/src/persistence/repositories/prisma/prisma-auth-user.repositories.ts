import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccountStatus, RoleCode } from '@dc/shared-types';
import { buildPaginatedResult, PaginatedResult, PaginationParams } from '../../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import {
  IAdminMfaRepository,
  IAuthSessionRepository,
  IUserRepository,
  PersistedAdminMfa,
  PersistedAuthSession,
  PersistedUser,
  PersistenceTx,
} from '../interfaces';

type PrismaUserWithRoles = Prisma.UserGetPayload<{
  include: { userRoles: { include: { role: true } } };
}>;

function mapUser(row: PrismaUserWithRoles): PersistedUser {
  return {
    id: row.id,
    email: row.email,
    phoneE164: row.phoneE164,
    fullName: row.fullName,
    passwordHash: row.passwordHash,
    status: row.status as AccountStatus,
    roles: row.userRoles.map((ur) => ur.role.code as RoleCode),
    sellerId: row.sellerId ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class PrismaUserRepository implements IUserRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findById(id: string, tx?: PersistenceTx): Promise<PersistedUser | null> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.user.findUnique({
      where: { id },
      include: { userRoles: { include: { role: true } } },
    });
    return row ? mapUser(row) : null;
  }

  async findByIdentifier(identifier: string, tx?: PersistenceTx): Promise<PersistedUser | null> {
    const db = this.prisma.resolveClient(tx);
    const trimmed = identifier.trim();
    const lowered = trimmed.toLowerCase();
    const row = await db.user.findFirst({
      where: {
        OR: [
          { email: { equals: lowered, mode: 'insensitive' } },
          { phoneE164: trimmed },
        ],
      },
      include: { userRoles: { include: { role: true } } },
    });
    return row ? mapUser(row) : null;
  }

  async create(
    input: {
      email: string | null;
      phoneE164: string | null;
      fullName: string;
      passwordHash: string;
      status: AccountStatus;
      roleCode: RoleCode;
      sellerId?: string;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedUser> {
    const db = this.prisma.resolveClient(tx);
    const role = await db.role.upsert({
      where: { code: input.roleCode },
      update: {},
      create: { code: input.roleCode, name: input.roleCode },
    });

    const created = await db.user.create({
      data: {
        email: input.email,
        phoneE164: input.phoneE164,
        fullName: input.fullName,
        passwordHash: input.passwordHash,
        status: input.status,
        sellerId: input.sellerId ?? null,
        userRoles: {
          create: { roleId: role.id },
        },
      },
      include: { userRoles: { include: { role: true } } },
    });

    return mapUser(created);
  }

  async listPaginated(
    filter: { status?: AccountStatus; sellerId?: string; search?: string; roleCodes?: RoleCode[] },
    pagination: PaginationParams<'createdAt' | 'fullName' | 'status'>,
  ): Promise<PaginatedResult<PersistedUser>> {
    const db = this.prisma.resolveClient();
    const where: Prisma.UserWhereInput = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.sellerId ? { sellerId: filter.sellerId } : {}),
      ...(filter.roleCodes && filter.roleCodes.length > 0
        ? { userRoles: { some: { role: { code: { in: filter.roleCodes } } } } }
        : {}),
      ...(filter.search
        ? {
            OR: [
              { fullName: { contains: filter.search, mode: 'insensitive' } },
              { email: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      db.user.findMany({
        where,
        include: { userRoles: { include: { role: true } } },
        orderBy: { [pagination.sortBy]: pagination.sortOrder },
        skip: pagination.skip,
        take: pagination.limit,
      }),
      db.user.count({ where }),
    ]);

    return buildPaginatedResult(rows.map(mapUser), total, pagination);
  }
}

@Injectable()
export class PrismaAuthSessionRepository implements IAuthSessionRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(
    input: Omit<PersistedAuthSession, 'rotatedToId' | 'revokedAt' | 'revokedReason'>,
    tx?: PersistenceTx,
  ): Promise<PersistedAuthSession> {
    const db = this.prisma.resolveClient(tx);
    const row = await db.authSession.create({
      data: {
        id: input.id,
        userId: input.userId,
        deviceId: input.deviceId,
        tokenFamilyId: input.tokenFamilyId,
        refreshTokenHash: input.refreshTokenHash,
        mfaVerified: input.mfaVerified,
        expiresAt: input.expiresAt,
        createdIp: input.createdIp,
      },
    });
    return row;
  }

  async findById(id: string, tx?: PersistenceTx): Promise<PersistedAuthSession | null> {
    const db = this.prisma.resolveClient(tx);
    return db.authSession.findUnique({ where: { id } });
  }

  async findByRefreshTokenHash(
    hash: string,
    tx?: PersistenceTx,
  ): Promise<PersistedAuthSession | null> {
    const db = this.prisma.resolveClient(tx);
    return db.authSession.findUnique({ where: { refreshTokenHash: hash } });
  }

  async rotateSession(
    params: {
      oldSessionId: string;
      nextSession: Omit<PersistedAuthSession, 'rotatedToId' | 'revokedAt' | 'revokedReason'>;
      revokedAt: Date;
    },
    tx?: PersistenceTx,
  ): Promise<PersistedAuthSession> {
    const execute = async (client: ReturnType<PrismaService['resolveClient']>) => {
      await client.authSession.update({
        where: { id: params.oldSessionId },
        data: {
          rotatedToId: params.nextSession.id,
          revokedAt: params.revokedAt,
          revokedReason: 'ROTATED',
        },
      });
      return client.authSession.create({
        data: {
          id: params.nextSession.id,
          userId: params.nextSession.userId,
          deviceId: params.nextSession.deviceId,
          tokenFamilyId: params.nextSession.tokenFamilyId,
          refreshTokenHash: params.nextSession.refreshTokenHash,
          mfaVerified: params.nextSession.mfaVerified,
          expiresAt: params.nextSession.expiresAt,
          createdIp: params.nextSession.createdIp,
        },
      });
    };

    if (tx) return execute(this.prisma.resolveClient(tx));
    return this.prisma.runInTransaction((innerTx) => execute(innerTx));
  }

  async revokeTokenFamily(
    tokenFamilyId: string,
    reason: string,
    revokedAt: Date,
    tx?: PersistenceTx,
  ): Promise<number> {
    const db = this.prisma.resolveClient(tx);
    const result = await db.authSession.updateMany({
      where: { tokenFamilyId, revokedAt: null },
      data: { revokedAt, revokedReason: reason },
    });
    return result.count;
  }

  async markSessionExpired(sessionId: string, revokedAt: Date, tx?: PersistenceTx): Promise<void> {
    const db = this.prisma.resolveClient(tx);
    await db.authSession.update({
      where: { id: sessionId },
      data: { revokedAt, revokedReason: 'EXPIRED' },
    });
  }
}

@Injectable()
export class PrismaAdminMfaRepository implements IAdminMfaRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByUserId(userId: string, tx?: PersistenceTx): Promise<PersistedAdminMfa | null> {
    const db = this.prisma.resolveClient(tx);
    return db.adminMfa.findUnique({ where: { userId } });
  }

  async upsertSetup(
    input: { userId: string; totpSecretEnc: string; recoveryCodeHashes: string[] },
    tx?: PersistenceTx,
  ): Promise<PersistedAdminMfa> {
    const db = this.prisma.resolveClient(tx);
    return db.adminMfa.upsert({
      where: { userId: input.userId },
      update: {
        totpSecretEnc: input.totpSecretEnc,
        isEnabled: false,
        recoveryCodeHashes: input.recoveryCodeHashes,
      },
      create: {
        userId: input.userId,
        totpSecretEnc: input.totpSecretEnc,
        isEnabled: false,
        recoveryCodeHashes: input.recoveryCodeHashes,
      },
    });
  }

  async markEnabled(userId: string, verifiedAt: Date, tx?: PersistenceTx): Promise<PersistedAdminMfa> {
    const db = this.prisma.resolveClient(tx);
    return db.adminMfa.update({
      where: { userId },
      data: { isEnabled: true, lastVerifiedAt: verifiedAt },
    });
  }

  async updateRecoveryCodeHashes(
    userId: string,
    recoveryCodeHashes: string[],
    tx?: PersistenceTx,
  ): Promise<PersistedAdminMfa> {
    const db = this.prisma.resolveClient(tx);
    return db.adminMfa.update({
      where: { userId },
      data: { recoveryCodeHashes },
    });
  }
}
