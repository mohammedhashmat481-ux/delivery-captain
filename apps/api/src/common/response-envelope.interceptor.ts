import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import crypto from 'crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Observable, map } from 'rxjs';

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();

    const existingId = req.headers['x-request-id'];
    const requestId =
      typeof existingId === 'string' && existingId.trim().length > 0
        ? existingId.trim().slice(0, 64)
        : `req_${crypto.randomUUID()}`;

    req.headers['x-request-id'] = requestId;
    reply.header('x-request-id', requestId);

    return next.handle().pipe(
      map((data) => ({
        data,
        meta: {
          requestId,
          serverTime: new Date().toISOString(),
        },
      })),
    );
  }
}
