export interface QueuedOfflineMutation {
  id: string;
  idempotencyKey: string;
  actionType: 'GPS_BATCH' | 'POD_RETRY' | 'HANDOVER_RECEIPT_RETRY';
  payloadJson: string;
  capturedAtIso: string;
  attempts: number;
}

/**
 * Deterministic FIFO offline queue contract backed by expo-sqlite in Phase 3+.
 * Contended security actions (Accept Offer, Verify Delivery OTP, COD Collection)
 * intentionally require live server confirmation and MUST NOT be faked offline.
 */
export class OfflineMutationQueue {
  private readonly items: QueuedOfflineMutation[] = [];

  constructor(private readonly maxCapacity = 2000) {}

  enqueue(item: Omit<QueuedOfflineMutation, 'attempts'>): QueuedOfflineMutation {
    if (this.items.some((x) => x.idempotencyKey === item.idempotencyKey)) {
      return this.items.find((x) => x.idempotencyKey === item.idempotencyKey)!;
    }
    if (this.items.length >= this.maxCapacity) {
      this.items.shift();
    }
    const stored: QueuedOfflineMutation = { ...item, attempts: 0 };
    this.items.push(stored);
    return stored;
  }

  peekNext(): QueuedOfflineMutation | undefined {
    return this.items[0];
  }

  acknowledge(id: string): void {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx !== -1) this.items.splice(idx, 1);
  }

  size(): number {
    return this.items.length;
  }
}
