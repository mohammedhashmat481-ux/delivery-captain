import { describe, expect, it } from 'vitest';
import { LedgerEntryDirection } from '@dc/shared-types';
import {
  fileUploadRequestSchema,
  ledgerTransactionInputSchema,
  strongPasswordSchema,
} from './index';

describe('@dc/validation schemas', () => {
  it('accepts balanced double-entry ledger transaction and rejects unbalanced ones', () => {
    const valid = ledgerTransactionInputSchema.safeParse({
      idempotencyKey: 'tx-key-0001',
      txType: 'COD_VERIFIED',
      referenceType: 'CODCollection',
      referenceId: 'cod-1',
      description: 'Ops verified rider COD cash',
      entries: [
        { accountId: 'acc-bank', direction: LedgerEntryDirection.DEBIT, amountMinor: 28000n },
        { accountId: 'acc-rider', direction: LedgerEntryDirection.CREDIT, amountMinor: 28000n },
      ],
    });
    expect(valid.success).toBe(true);

    const unbalanced = ledgerTransactionInputSchema.safeParse({
      idempotencyKey: 'tx-key-0002',
      txType: 'COD_VERIFIED',
      referenceType: 'CODCollection',
      referenceId: 'cod-1',
      description: 'Unbalanced attempt',
      entries: [
        { accountId: 'acc-bank', direction: LedgerEntryDirection.DEBIT, amountMinor: 28000n },
        { accountId: 'acc-rider', direction: LedgerEntryDirection.CREDIT, amountMinor: 27000n },
      ],
    });
    expect(unbalanced.success).toBe(false);
  });

  it('enforces strong passwords and safe upload constraints', () => {
    expect(strongPasswordSchema.safeParse('weak').success).toBe(false);
    expect(strongPasswordSchema.safeParse('StrongPass!2026').success).toBe(true);

    expect(
      fileUploadRequestSchema.safeParse({
        purpose: 'RIDER_KYC',
        mimeType: 'image/jpeg',
        fileSizeBytes: 1024 * 500,
      }).success,
    ).toBe(true);

    expect(
      fileUploadRequestSchema.safeParse({
        purpose: 'RIDER_KYC',
        mimeType: 'application/x-msdownload',
        fileSizeBytes: 1024,
      }).success,
    ).toBe(false);
  });
});
