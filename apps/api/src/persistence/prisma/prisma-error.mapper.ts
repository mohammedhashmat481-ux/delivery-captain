import { HttpStatus } from '@nestjs/common';

export interface MappedPersistenceError {
  statusCode: number;
  code: string;
  message: string;
}

interface PrismaErrorLike {
  name?: string;
  code?: string;
  message?: string;
}

const DB_UNAVAILABLE_CODES = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1003',
  'P1008',
  'P1009',
  'P1010',
  'P1011',
  'P1017',
  'P2024',
]);

/**
 * Maps Prisma / PostgreSQL errors to safe, non-leaky API error payloads.
 * NEVER exposes connection strings, credentials, SQL statements, or schema internals.
 */
export function mapPrismaErrorToHttp(error: unknown): MappedPersistenceError | null {
  if (!error || typeof error !== 'object') return null;

  const err = error as PrismaErrorLike;
  const name = err.name ?? '';
  const code = err.code ?? '';

  if (
    name === 'PrismaClientInitializationError' ||
    name === 'PrismaClientRustPanicError' ||
    DB_UNAVAILABLE_CODES.has(code)
  ) {
    return {
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      code: 'DATABASE_UNAVAILABLE',
      message: 'Database service is currently unavailable. Please try again later.',
    };
  }

  if (code === 'P2002') {
    return {
      statusCode: HttpStatus.CONFLICT,
      code: 'UNIQUE_CONSTRAINT_VIOLATION',
      message: 'A record with the provided unique identifier already exists.',
    };
  }

  if (code === 'P2003') {
    return {
      statusCode: HttpStatus.BAD_REQUEST,
      code: 'FOREIGN_KEY_VIOLATION',
      message: 'Referenced resource does not exist or cannot be linked.',
    };
  }

  if (code === 'P2025') {
    return {
      statusCode: HttpStatus.NOT_FOUND,
      code: 'RECORD_NOT_FOUND',
      message: 'Requested record was not found.',
    };
  }

  if (code === 'P2034') {
    return {
      statusCode: HttpStatus.CONFLICT,
      code: 'TRANSACTION_CONFLICT',
      message: 'Concurrent modification detected. Please retry the request safely.',
    };
  }

  if (name === 'PrismaClientValidationError') {
    return {
      statusCode: HttpStatus.BAD_REQUEST,
      code: 'PERSISTENCE_VALIDATION_ERROR',
      message: 'Invalid persistence query parameters.',
    };
  }

  return null;
}

/**
 * Strips credentials from a PostgreSQL URL for safe diagnostic logging.
 */
export function sanitizeDatabaseTarget(rawUrl: string): {
  host: string;
  port: string;
  database: string;
  schema: string;
} {
  try {
    const u = new URL(rawUrl);
    return {
      host: u.hostname,
      port: u.port || '5432',
      database: u.pathname.replace(/^\//, '') || 'unknown',
      schema: u.searchParams.get('schema') || 'deliverycaptain',
    };
  } catch {
    return { host: 'invalid', port: '0', database: 'invalid', schema: 'unknown' };
  }
}
