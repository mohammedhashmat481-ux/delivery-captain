import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Logger } from 'pino';
import { ZodError } from 'zod';
import { mapPrismaErrorToHttp } from '../persistence/prisma/prisma-error.mapper';

@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const req = ctx.getRequest<FastifyRequest>();
    const requestId = (req.headers['x-request-id'] as string | undefined) || String(req.id || 'req');

    if (exception instanceof ZodError) {
      reply.status(HttpStatus.BAD_REQUEST).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: exception.issues[0]?.message || 'Request validation failed.',
          details: { issues: exception.issues },
          requestId,
        },
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const resp = exception.getResponse();
      const body =
        typeof resp === 'object' && resp !== null ? (resp as Record<string, unknown>) : {};
      const code =
        typeof body.code === 'string'
          ? body.code
          : status === 401
            ? 'UNAUTHORIZED'
            : status === 403
              ? 'FORBIDDEN'
              : status === 404
                ? 'NOT_FOUND'
                : status === 409
                  ? 'CONFLICT'
                  : status === 429
                    ? 'RATE_LIMITED'
                    : 'BAD_REQUEST';
      const message =
        typeof body.message === 'string'
          ? body.message
          : Array.isArray(body.message)
            ? String(body.message[0])
            : exception.message;

      reply.status(status).send({
        error: {
          code,
          message,
          ...(body.details && typeof body.details === 'object'
            ? { details: body.details as Record<string, unknown> }
            : {}),
          requestId,
        },
      });
      return;
    }

    const mappedDbError = mapPrismaErrorToHttp(exception);
    if (mappedDbError) {
      this.logger.error(
        { code: mappedDbError.code, requestId, url: req.url },
        'Persistence layer error handled safely',
      );
      reply.status(mappedDbError.statusCode).send({
        error: {
          code: mappedDbError.code,
          message: mappedDbError.message,
          requestId,
        },
      });
      return;
    }

    this.logger.error({ err: exception, requestId, url: req.url }, 'Unhandled API exception');
    reply.status(HttpStatus.INTERNAL_SERVER_ERROR).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
        requestId,
      },
    });
  }
}
