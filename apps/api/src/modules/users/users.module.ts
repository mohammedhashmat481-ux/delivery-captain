import {
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  Module,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccountStatus, PermissionCode, RoleCode } from '@dc/shared-types';
import { hashPassword } from '../../common/password';
import {
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  SellerTenantGuard,
} from '../../common/guards';
import { parsePaginationQuery } from '../../common/pagination';
import {
  IUserRepository,
  PersistedUser,
  PersistenceTx,
  USER_REPOSITORY,
} from '../../persistence/repositories/interfaces';

export type UserEntity = PersistedUser;

@Injectable()
export class UsersService {
  constructor(@Inject(USER_REPOSITORY) private readonly userRepo: IUserRepository) {}

  async createUser(
    input: {
      email?: string;
      phoneE164?: string;
      fullName: string;
      password: string;
      roleCode: RoleCode;
      sellerId?: string;
      status?: AccountStatus;
    },
    tx?: PersistenceTx,
  ): Promise<UserEntity> {
    const normalizedEmail = input.email?.trim().toLowerCase() ?? null;
    const normalizedPhone = input.phoneE164?.trim() ?? null;
    if (!normalizedEmail && !normalizedPhone) {
      throw new ConflictException({
        code: 'CONTACT_REQUIRED',
        message: 'Either email or phoneE164 is required.',
      });
    }

    if (normalizedEmail) {
      const existingEmail = await this.userRepo.findByIdentifier(normalizedEmail, tx);
      if (existingEmail) {
        throw new ConflictException({ code: 'DUPLICATE_EMAIL', message: 'Email already exists.' });
      }
    }
    if (normalizedPhone) {
      const existingPhone = await this.userRepo.findByIdentifier(normalizedPhone, tx);
      if (existingPhone) {
        throw new ConflictException({ code: 'DUPLICATE_PHONE', message: 'Phone already exists.' });
      }
    }

    return this.userRepo.create(
      {
        email: normalizedEmail,
        phoneE164: normalizedPhone,
        fullName: input.fullName,
        passwordHash: await hashPassword(input.password),
        status: input.status ?? AccountStatus.ACTIVE,
        roleCode: input.roleCode,
        sellerId: input.sellerId,
      },
      tx,
    );
  }

  async findByIdentifier(identifier: string, tx?: PersistenceTx): Promise<UserEntity | null> {
    return this.userRepo.findByIdentifier(identifier, tx);
  }

  async findById(id: string, tx?: PersistenceTx): Promise<UserEntity | null> {
    return this.userRepo.findById(id, tx);
  }

  async listSafeUsersPaginated(query: Record<string, unknown> = {}) {
    const pagination = parsePaginationQuery(
      query,
      ['createdAt', 'fullName', 'status'] as const,
      'createdAt',
    );
    const status =
      typeof query.status === 'string' &&
      Object.values(AccountStatus).includes(query.status as AccountStatus)
        ? (query.status as AccountStatus)
        : undefined;
    const sellerId =
      typeof query.sellerId === 'string' && query.sellerId.trim()
        ? query.sellerId.trim()
        : undefined;
    const search =
      typeof query.search === 'string' && query.search.trim() ? query.search.trim() : undefined;

    const result = await this.userRepo.listPaginated({ status, sellerId, search }, pagination);
    return {
      users: result.items.map((u) => ({
        id: u.id,
        email: u.email,
        phoneE164: u.phoneE164,
        fullName: u.fullName,
        status: u.status,
        roles: u.roles,
        sellerId: u.sellerId ?? null,
      })),
      pagination: result.pagination,
    };
  }
}

@ApiTags('Users & Tenant Scope')
@ApiBearerAuth()
@Controller()
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class UsersController {
  constructor(@Inject(UsersService) private readonly usersService: UsersService) {}

  @Get('admin/users')
  @RequirePermissions(PermissionCode.ADMIN_USERS_READ)
  listUsers(@Query() query: Record<string, unknown>) {
    return this.usersService.listSafeUsersPaginated(query);
  }

  @Get('sellers/:sellerId/tenant-check')
  @UseGuards(SellerTenantGuard)
  @RequirePermissions(PermissionCode.SELLER_STORE_READ)
  sellerTenantCheck(@Param('sellerId') sellerId: string, @Req() req: AuthenticatedRequest) {
    return {
      sellerId,
      authenticatedUserId: req.principal!.sub,
      tenantIsolated: true,
      placeholderNotice: 'Phase 2 seller tenant isolation verification endpoint',
    };
  }
}

@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
