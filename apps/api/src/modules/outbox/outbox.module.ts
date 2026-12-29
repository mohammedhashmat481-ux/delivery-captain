import { Inject, Injectable, Module } from '@nestjs/common';
import {
  IOutboxRepository,
  OUTBOX_REPOSITORY,
  OutboxEventStatus,
  PersistedOutboxEvent,
  PersistenceTx,
} from '../../persistence/repositories/interfaces';

export type { OutboxEventStatus };
export type OutboxRecord = PersistedOutboxEvent;

@Injectable()
export class OutboxService {
  constructor(@Inject(OUTBOX_REPOSITORY) private readonly repo: IOutboxRepository) {}

  async enqueue(
    input: {
      aggregateType: string;
      aggregateId: string;
      eventType: string;
      payloadJson: Record<string, unknown>;
    },
    tx?: PersistenceTx,
  ): Promise<OutboxRecord> {
    return this.repo.enqueue(input, tx);
  }

  async listPending(limit = 100): Promise<OutboxRecord[]> {
    return this.repo.listPending(limit);
  }

  async markPublished(id: string, tx?: PersistenceTx): Promise<void> {
    await this.repo.markPublished(id, new Date(), tx);
  }

  async markFailed(id: string, errorMessage: string, tx?: PersistenceTx): Promise<void> {
    await this.repo.markFailed(id, errorMessage, tx);
  }

  async listAll(): Promise<OutboxRecord[]> {
    return this.repo.listAll();
  }
}

@Module({
  providers: [OutboxService],
  exports: [OutboxService],
})
export class OutboxModule {}
