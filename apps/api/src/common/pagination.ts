import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export type SortOrder = 'asc' | 'desc';

export interface PaginationParams<TSortField extends string = string> {
  page: number;
  limit: number;
  skip: number;
  sortBy: TSortField;
  sortOrder: SortOrder;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

const basePaginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.string().trim().min(1).max(64).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

/**
 * Parses and validates pagination & sorting query parameters against an explicit
 * per-resource allowlist of sortable column keys (blocks arbitrary column injection).
 */
export function parsePaginationQuery<TSortField extends string>(
  rawQuery: Record<string, unknown> | undefined,
  allowedSortFields: readonly TSortField[],
  defaultSortBy: TSortField,
): PaginationParams<TSortField> {
  const parsed = basePaginationSchema.safeParse(rawQuery ?? {});
  if (!parsed.success) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Invalid pagination parameters.',
    });
  }

  const requestedSort = parsed.data.sortBy ?? defaultSortBy;
  if (!allowedSortFields.includes(requestedSort as TSortField)) {
    throw new BadRequestException({
      code: 'INVALID_SORT_FIELD',
      message: `Unsupported sortBy field. Allowed values: ${allowedSortFields.join(', ')}.`,
    });
  }

  return {
    page: parsed.data.page,
    limit: parsed.data.limit,
    skip: (parsed.data.page - 1) * parsed.data.limit,
    sortBy: requestedSort as TSortField,
    sortOrder: parsed.data.sortOrder,
  };
}

export function buildPaginatedResult<T>(
  items: T[],
  total: number,
  params: Pick<PaginationParams, 'page' | 'limit'>,
): PaginatedResult<T> {
  return {
    items,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / params.limit),
    },
  };
}
