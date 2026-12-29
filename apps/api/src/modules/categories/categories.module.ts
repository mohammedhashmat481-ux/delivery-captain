import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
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
import { BusinessCategory, PermissionCode } from '@dc/shared-types';
import { categoryCreateSchema, categoryUpdateSchema } from '@dc/validation';
import {
  AuthenticatedPrincipal,
  AuthenticatedRequest,
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
} from '../../common/guards';
import { ZodValidationPipe } from '../../common/zod-validation.pipe';
import { TRANSACTION_MANAGER, TransactionManager } from '../../persistence/prisma/prisma.service';
import {
  CATEGORY_REPOSITORY,
  ICategoryRepository,
  PersistedCategoryAttribute,
} from '../../persistence/repositories/phase3.interfaces';
import { AuditModule, AuditService } from '../audit/audit.module';

@Injectable()
export class CategoriesService {
  constructor(
    @Inject(CATEGORY_REPOSITORY) private readonly repo: ICategoryRepository,
    @Inject(TRANSACTION_MANAGER) private readonly txManager: TransactionManager,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async listCategories(query: Record<string, unknown> = {}) {
    const vertical =
      typeof query.marketplaceVertical === 'string' &&
      Object.values(BusinessCategory).includes(query.marketplaceVertical as BusinessCategory)
        ? (query.marketplaceVertical as BusinessCategory)
        : undefined;
    const isActive =
      query.isActive === 'true' ? true : query.isActive === 'false' ? false : undefined;

    const categories = await this.repo.listCategories({
      marketplaceVertical: vertical,
      isActive,
    });
    return { categories };
  }

  async getCategory(categoryId: string) {
    const category = await this.repo.findById(categoryId);
    if (!category) {
      throw new NotFoundException({ code: 'CATEGORY_NOT_FOUND', message: 'Category not found.' });
    }
    return { category };
  }

  async createCategory(
    adminPrincipal: AuthenticatedPrincipal,
    body: {
      parentId?: string | null;
      slug: string;
      name: string;
      marketplaceVertical: BusinessCategory;
      description?: string;
      displayOrder: number;
      isActive: boolean;
      requiresProductApproval: boolean;
      attributes: Array<Omit<PersistedCategoryAttribute, 'id'>>;
    },
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      if (await this.repo.findBySlug(body.slug, tx)) {
        throw new ConflictException({
          code: 'DUPLICATE_CATEGORY_SLUG',
          message: `Category slug '${body.slug}' already exists.`,
        });
      }
      if (body.parentId) {
        const parent = await this.repo.findById(body.parentId, tx);
        if (!parent) {
          throw new BadRequestException({
            code: 'PARENT_CATEGORY_NOT_FOUND',
            message: 'Specified parent category does not exist.',
          });
        }
      }

      const category = await this.repo.createCategory(
        {
          parentId: body.parentId ?? null,
          slug: body.slug,
          name: body.name,
          marketplaceVertical: body.marketplaceVertical,
          description: body.description ?? null,
          displayOrder: body.displayOrder,
          isActive: body.isActive,
          requiresProductApproval: body.requiresProductApproval,
          attributes: body.attributes,
        },
        tx,
      );

      await this.audit.record(
        {
          actorId: adminPrincipal.sub,
          actorRole: adminPrincipal.roles.join(','),
          action: 'GLOBAL_CATEGORY_CREATED',
          resourceType: 'ProductCategory',
          resourceId: category.id,
          afterJson: { slug: category.slug, vertical: category.marketplaceVertical },
        },
        tx,
      );

      return { category };
    });
  }

  async updateCategory(
    adminPrincipal: AuthenticatedPrincipal,
    categoryId: string,
    body: Partial<{
      parentId: string | null;
      name: string;
      marketplaceVertical: BusinessCategory;
      description: string;
      displayOrder: number;
      isActive: boolean;
      requiresProductApproval: boolean;
    }>,
  ) {
    return this.txManager.runInTransaction(async (tx) => {
      const existing = await this.repo.findById(categoryId, tx);
      if (!existing) {
        throw new NotFoundException({ code: 'CATEGORY_NOT_FOUND', message: 'Category not found.' });
      }
      if (body.parentId && body.parentId === categoryId) {
        throw new BadRequestException({
          code: 'CIRCULAR_CATEGORY_PARENT',
          message: 'A category cannot be its own parent.',
        });
      }

      const category = await this.repo.updateCategory(categoryId, body, tx);
      await this.audit.record(
        {
          actorId: adminPrincipal.sub,
          actorRole: adminPrincipal.roles.join(','),
          action: 'GLOBAL_CATEGORY_UPDATED',
          resourceType: 'ProductCategory',
          resourceId: category.id,
          beforeJson: { name: existing.name, isActive: existing.isActive },
          afterJson: { name: category.name, isActive: category.isActive },
        },
        tx,
      );

      return { category };
    });
  }
}

@ApiTags('Global Categories')
@Controller()
export class CategoriesController {
  constructor(@Inject(CategoriesService) private readonly service: CategoriesService) {}

  @Get('categories')
  list(@Query() query: Record<string, unknown>) {
    return this.service.listCategories(query);
  }

  @Get('categories/:categoryId')
  getOne(@Param('categoryId') categoryId: string) {
    return this.service.getCategory(categoryId);
  }

  @Post('admin/categories')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PermissionCode.OPS_CATEGORIES_MANAGE)
  create(
    @Body(new ZodValidationPipe(categoryCreateSchema))
    body: Parameters<CategoriesService['createCategory']>[1],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.createCategory(req.principal!, body);
  }

  @Patch('admin/categories/:categoryId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions(PermissionCode.OPS_CATEGORIES_MANAGE)
  update(
    @Param('categoryId') categoryId: string,
    @Body(new ZodValidationPipe(categoryUpdateSchema))
    body: Parameters<CategoriesService['updateCategory']>[2],
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.updateCategory(req.principal!, categoryId, body);
  }
}

@Module({
  imports: [AuditModule],
  controllers: [CategoriesController],
  providers: [CategoriesService],
  exports: [CategoriesService],
})
export class CategoriesModule {}
