import { ConflictException, Inject, Injectable, Module } from '@nestjs/common';
import { sha256Hex } from '../../common/crypto';
import {
  IDEMPOTENCY_REPOSITORY,
  IIdempotencyRepository,
  PersistenceTx,
} from '../../persistence/repositories/interfaces';

@Injectable()
export class IdempotencyService {
  constructor(@Inject(IDEMPOTENCY_REPOSITORY) private readonly repo: IIdempotencyRepository) {}

  async execute<T>(params: {
    key: string;
    actorId: string;
    endpoint: string;
    payload: unknown;
    ttlMs?: number;
    tx?: PersistenceTx;
    handler: () => Promise<{ statusCode: number; response: T }>;
  }): Promise<{ statusCode: number; response: T; replayed: boolean }> {
    const now = new Date();
    const requestHash = sha256Hex(
      JSON.stringify(params.payload ?? {}, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
    );

    const existing = await this.repo.findByKey(params.key, params.tx);
    if (existing && existing.expiresAt.getTime() > now.getTime()) {
      if (
        existing.actorId !== params.actorId ||
        existing.endpoint !== params.endpoint ||
        existing.requestHash !== requestHash
      ) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'Idempotency key was already used with a different request payload or actor.',
        });
      }
      return {
        statusCode: existing.statusCode,
        response: existing.responseJson as T,
        replayed: true,
      };
    }

    const result = await params.handler();
    await this.repo.upsert(
      {
        key: params.key,
        actorId: params.actorId,
        endpoint: params.endpoint,
        requestHash,
        statusCode: result.statusCode,
        responseJson: result.response,
        expiresAt: new Date(now.getTime() + (params.ttlMs ?? 24 * 60 * 60 * 1000)),
      },
      params.tx,
    );

    return { ...result, replayed: false };
  }
}

@Module({
  providers: [IdempotencyService],
  exports: [IdempotencyService],
})
export class IdempotencyModule {}
