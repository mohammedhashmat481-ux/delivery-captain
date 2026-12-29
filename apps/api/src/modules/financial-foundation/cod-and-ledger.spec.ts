import { describe, expect, it, beforeEach } from 'vitest';
import {
  CourierCodStatus,
  LedgerAccountType,
  LedgerEntryDirection,
  LocalCodStatus,
  SellerSettlementStatus,
} from '@dc/shared-types';
import { AuditService } from '../audit/audit.module';
import { MockPayoutAdapter } from '../adapters/adapters.module';
import { RiskLimitsService } from '../risk-limits/risk-limits.module';
import { FinancialLedgerService } from './ledger.service';
import { CodAndSettlementService } from './cod-and-settlement.service';
import {
  InMemoryAuditRepository,
  InMemoryCodAndSettlementRepository,
  InMemoryLedgerRepository,
  InMemoryRiskLimitRepository,
  InMemoryTransactionManager,
} from '../../persistence/testing/in-memory-repositories';

describe('Financial Ledger, Local Rider COD, Courier Partial Remittance & All 15 Multi-Seller Scenarios', () => {
  let txManager: InMemoryTransactionManager;
  let audit: AuditService;
  let riskLimits: RiskLimitsService;
  let payoutAdapter: MockPayoutAdapter;
  let ledger: FinancialLedgerService;
  let cod: CodAndSettlementService;

  beforeEach(() => {
    txManager = new InMemoryTransactionManager();
    audit = new AuditService(new InMemoryAuditRepository());
    riskLimits = new RiskLimitsService(new InMemoryRiskLimitRepository(), txManager, audit);
    payoutAdapter = new MockPayoutAdapter();
    ledger = new FinancialLedgerService(new InMemoryLedgerRepository(), txManager);
    cod = new CodAndSettlementService(
      new InMemoryCodAndSettlementRepository(),
      txManager,
      ledger,
      riskLimits,
      payoutAdapter,
      audit,
    );
  });

  it('enforces strict double-entry ledger balance, paise precision, duplicate prevention, and immutable reversals', async () => {
    const a1 = await ledger.getOrCreateAccount(LedgerAccountType.COMPANY_CASH_OR_BANK);
    const a2 = await ledger.getOrCreateAccount(LedgerAccountType.PLATFORM_COLLECTION_CLEARING);

    await expect(
      ledger.postTransaction({
        idempotencyKey: 'tx-unbal-1',
        txType: 'TEST',
        referenceType: 'Test',
        referenceId: '1',
        description: 'Unbalanced',
        entries: [
          { accountId: a1.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 10000n },
          { accountId: a2.id, direction: LedgerEntryDirection.CREDIT, amountMinor: 9999n },
        ],
      }),
    ).rejects.toThrow();

    const first = await ledger.postTransaction({
      idempotencyKey: 'tx-bal-1',
      txType: 'TEST',
      referenceType: 'Test',
      referenceId: '1',
      description: 'Balanced 100.00 INR',
      entries: [
        { accountId: a1.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 10000n },
        { accountId: a2.id, direction: LedgerEntryDirection.CREDIT, amountMinor: 10000n },
      ],
    });
    expect(first.duplicatePrevented).toBe(false);
    const dup = await ledger.postTransaction({
      idempotencyKey: 'tx-bal-1',
      txType: 'TEST',
      referenceType: 'Test',
      referenceId: '1',
      description: 'Duplicate retry',
      entries: [
        { accountId: a1.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 10000n },
        { accountId: a2.id, direction: LedgerEntryDirection.CREDIT, amountMinor: 10000n },
      ],
    });
    expect(dup.duplicatePrevented).toBe(true);
    expect(await ledger.getAccountBalance(LedgerAccountType.COMPANY_CASH_OR_BANK)).toBe(10000n);

    await ledger.reverseTransaction({
      originalTransactionId: first.transaction.id,
      idempotencyKey: 'rev-tx-bal-1',
      reason: 'Bank recall',
      actorId: 'usr-finance-maker-1',
    });
    expect(await ledger.getAccountBalance(LedgerAccountType.COMPANY_CASH_OR_BANK)).toBe(0n);
    expect((await ledger.verifyGlobalBalanceInvariant()).balanced).toBe(true);
  });

  it('Scenario 1: One restaurant, one rider (full 6-stage COD lifecycle + Maker-Checker settlement)', async () => {
    const c1 = await cod.registerLocalCodDue({
      orderGroupId: 'cog-1',
      fulfilmentGroupId: 'fg-1',
      deliveryJobId: 'job-rest-1',
      riderId: 'rider-1',
      deliveryFeeMinor: 3000n,
      allocations: [
        { sellerOrderId: 'so-rest-1', sellerId: 'seller-rest-a', itemSubtotalMinor: 25000n, commissionMinor: 3750n },
      ],
    });
    expect(c1.expectedAmountMinor).toBe(28000n);
    expect(c1.status).toBe(LocalCodStatus.COD_AMOUNT_DUE);

    await cod.recordRiderCodCollection({
      deliveryJobId: 'job-rest-1',
      riderId: 'rider-1',
      collectedAmountMinor: 28000n,
      deliveryOtpVerified: true,
      idempotencyKey: 'idem-sc1-collect',
    });
    expect(await ledger.getAccountBalance(LedgerAccountType.COMPANY_CASH_OR_BANK)).toBe(0n);
    expect((await cod.getPayable('so-rest-1'))?.status).toBe('PENDING_VERIFICATION');

    await expect(
      cod.createSellerSettlementBatch({
        sellerId: 'seller-rest-a',
        sellerOrderIds: ['so-rest-1'],
        createdByAdminId: 'admin-maker',
        idempotencyKey: 'set-premature-1',
      }),
    ).rejects.toThrow();

    const batch = await cod.submitRiderCashHandover({ riderId: 'rider-1', collectionIds: [c1.id] });
    await cod.verifyCashHandoverBatch({
      batchId: batch.id,
      adminId: 'admin-ops',
      verifiedTotalMinor: 28000n,
      releaseReserveImmediately: true,
    });
    expect(await ledger.getAccountBalance(LedgerAccountType.COMPANY_CASH_OR_BANK)).toBe(28000n);
    expect((await cod.getPayable('so-rest-1'))?.status).toBe('ELIGIBLE');
    expect((await cod.getPayable('so-rest-1'))?.netPayableMinor).toBe(21250n);

    const { settlement } = await cod.createSellerSettlementBatch({
      sellerId: 'seller-rest-a',
      sellerOrderIds: ['so-rest-1'],
      createdByAdminId: 'admin-maker',
      idempotencyKey: 'set-sc1-1',
    });
    await expect(
      cod.approveAndDisburseSettlement({ settlementId: settlement.id, approvedByAdminId: 'admin-maker' }),
    ).rejects.toThrow();

    const completed = await cod.approveAndDisburseSettlement({
      settlementId: settlement.id,
      approvedByAdminId: 'admin-checker',
    });
    expect(completed.status).toBe(SellerSettlementStatus.COMPLETED);
    expect(completed.payoutProviderRef).toMatch(/^MOCK_UTR_/);
    expect((await cod.getPayable('so-rest-1'))?.status).toBe('SETTLED');
    expect((await ledger.verifyGlobalBalanceInvariant()).balanced).toBe(true);
    expect(txManager.transactionCount).toBeGreaterThanOrEqual(7);
  });

  it('Scenario 2 & 3: Two restaurants (two riders) & Restaurant + Grocery (separate riders, isolated cash liability)', async () => {
    const rA = await cod.registerLocalCodDue({
      orderGroupId: 'cog-23',
      fulfilmentGroupId: 'fg-rest-a',
      deliveryJobId: 'job-rA',
      riderId: 'rider-1',
      deliveryFeeMinor: 3000n,
      allocations: [{ sellerOrderId: 'so-rA', sellerId: 'seller-rA', itemSubtotalMinor: 25000n, commissionMinor: 2500n }],
    });
    const gB = await cod.registerLocalCodDue({
      orderGroupId: 'cog-23',
      fulfilmentGroupId: 'fg-groc-b',
      deliveryJobId: 'job-gB',
      riderId: 'rider-2',
      deliveryFeeMinor: 2000n,
      allocations: [{ sellerOrderId: 'so-gB', sellerId: 'seller-gB', itemSubtotalMinor: 18000n, commissionMinor: 1800n }],
    });

    await expect(
      cod.recordRiderCodCollection({
        deliveryJobId: 'job-gB',
        riderId: 'rider-1',
        collectedAmountMinor: 20000n,
        deliveryOtpVerified: true,
        idempotencyKey: 'idem-wrong-rider',
      }),
    ).rejects.toThrow();

    await cod.recordRiderCodCollection({
      deliveryJobId: 'job-rA',
      riderId: 'rider-1',
      collectedAmountMinor: 28000n,
      deliveryOtpVerified: true,
      idempotencyKey: 'idem-rA',
    });
    await cod.recordRiderCodCollection({
      deliveryJobId: 'job-gB',
      riderId: 'rider-2',
      collectedAmountMinor: 20000n,
      deliveryOtpVerified: true,
      idempotencyKey: 'idem-gB',
    });

    await expect(
      cod.submitRiderCashHandover({ riderId: 'rider-1', collectionIds: [rA.id, gB.id] }),
    ).rejects.toThrow();
    expect(await ledger.getAccountBalance(LedgerAccountType.RIDER_CASH_IN_HAND, 'rider-1')).toBe(28000n);
    expect(await ledger.getAccountBalance(LedgerAccountType.RIDER_CASH_IN_HAND, 'rider-2')).toBe(20000n);
    expect((await ledger.verifyGlobalBalanceInvariant()).balanced).toBe(true);
  });

  it('Scenario 4 & 5: Grocery (local rider) + Clothing (courier) + Electronics (3 sellers, 3 delivery groups)', async () => {
    const groc = await cod.registerLocalCodDue({
      orderGroupId: 'cog-3groups',
      fulfilmentGroupId: 'fg-groc',
      deliveryJobId: 'job-groc-1',
      riderId: 'rider-1',
      deliveryFeeMinor: 2000n,
      allocations: [{ sellerOrderId: 'so-groc', sellerId: 'seller-groc', itemSubtotalMinor: 18000n, commissionMinor: 1800n }],
    });
    const cloth = await cod.registerCourierCodExpected({
      orderGroupId: 'cog-3groups',
      sellerOrderId: 'so-cloth',
      sellerId: 'seller-cloth',
      carrierShipmentId: 'cship-cloth',
      awbNumber: 'MOCKAWB001',
      itemSubtotalMinor: 70000n,
      shippingFeeMinor: 4000n,
      commissionMinor: 7000n,
    });
    const elec = await cod.registerCourierCodExpected({
      orderGroupId: 'cog-3groups',
      sellerOrderId: 'so-elec',
      sellerId: 'seller-elec',
      carrierShipmentId: 'cship-elec',
      awbNumber: 'MOCKAWB002',
      itemSubtotalMinor: 90000n,
      shippingFeeMinor: 4000n,
      commissionMinor: 9000n,
    });

    expect(groc.expectedAmountMinor).toBe(20000n);
    expect(cloth.expectedCodMinor).toBe(74000n);
    expect(elec.expectedCodMinor).toBe(94000n);

    await cod.recordCourierDeliveryWebhook({
      carrierShipmentId: 'cship-cloth',
      externalEventId: 'wh-cloth-deliv',
      reportedCollectedMinor: 74000n,
    });
    expect((await cod.getCourierCod('cship-cloth'))?.status).toBe(CourierCodStatus.COURIER_REMITTANCE_PENDING);
    expect((await cod.getPayable('so-cloth'))?.status).toBe('PENDING_VERIFICATION');
    expect((await ledger.verifyGlobalBalanceInvariant()).balanced).toBe(true);
  });

  it('Scenario 6 & 7: Partial cancellation before dispatch AND partial cancellation after one delivery', async () => {
    const restJob = await cod.registerLocalCodDue({
      orderGroupId: 'cog-pcan',
      fulfilmentGroupId: 'fg-1',
      deliveryJobId: 'job-pcan-1',
      riderId: 'rider-1',
      deliveryFeeMinor: 3000n,
      allocations: [{ sellerOrderId: 'so-1', sellerId: 'seller-1', itemSubtotalMinor: 25000n, commissionMinor: 2500n }],
    });
    await cod.registerLocalCodDue({
      orderGroupId: 'cog-pcan',
      fulfilmentGroupId: 'fg-2',
      deliveryJobId: 'job-pcan-2',
      riderId: 'rider-2',
      deliveryFeeMinor: 2000n,
      allocations: [{ sellerOrderId: 'so-2', sellerId: 'seller-2', itemSubtotalMinor: 18000n, commissionMinor: 1800n }],
    });

    await cod.recordRiderCodCollection({
      deliveryJobId: 'job-pcan-1',
      riderId: 'rider-1',
      collectedAmountMinor: 28000n,
      deliveryOtpVerified: true,
      idempotencyKey: 'idem-pcan-1',
    });

    const cancelled2 = await cod.cancelLocalCodBeforeCollection('job-pcan-2');
    expect(cancelled2.expectedAmountMinor).toBe(0n);
    expect(cancelled2.cancelled).toBe(true);
    expect((await cod.getPayable('so-2'))?.status).toBe('REVERSED');

    const b = await cod.submitRiderCashHandover({ riderId: 'rider-1', collectionIds: [restJob.id] });
    await cod.verifyCashHandoverBatch({
      batchId: b.id,
      adminId: 'ops-1',
      verifiedTotalMinor: 28000n,
      releaseReserveImmediately: true,
    });
    expect((await cod.getPayable('so-1'))?.status).toBe('ELIGIBLE');
    expect((await ledger.verifyGlobalBalanceInvariant()).balanced).toBe(true);
  });

  it('Scenario 8 & 9: Rider cash shortage AND Rider cash handover rejection', async () => {
    const job1 = await cod.registerLocalCodDue({
      orderGroupId: 'cog-short',
      fulfilmentGroupId: 'fg-s',
      deliveryJobId: 'job-short-1',
      riderId: 'rider-s',
      deliveryFeeMinor: 2000n,
      allocations: [{ sellerOrderId: 'so-short-1', sellerId: 'seller-s', itemSubtotalMinor: 48000n, commissionMinor: 4800n }],
    });
    await cod.recordRiderCodCollection({
      deliveryJobId: 'job-short-1',
      riderId: 'rider-s',
      collectedAmountMinor: 50000n,
      deliveryOtpVerified: true,
      idempotencyKey: 'idem-short-1',
    });

    const b1 = await cod.submitRiderCashHandover({ riderId: 'rider-s', collectionIds: [job1.id] });
    const rejected = await cod.rejectCashHandoverBatch(b1.id, 'ops-1', 'Unverified UPI reference');
    expect(rejected.status).toBe('REJECTED');
    expect((await cod.getLocalCod('job-short-1'))?.status).toBe(LocalCodStatus.CASH_HANDOVER_REJECTED);

    const b2 = await cod.submitRiderCashHandover({ riderId: 'rider-s', collectionIds: [job1.id] });
    const verifiedShort = await cod.verifyCashHandoverBatch({
      batchId: b2.id,
      adminId: 'ops-1',
      verifiedTotalMinor: 40000n,
    });
    expect(verifiedShort.status).toBe('SHORTAGE_DISPUTED');
    expect(verifiedShort.shortageTotalMinor).toBe(10000n);
    expect((await cod.getLocalCod('job-short-1'))?.status).toBe(LocalCodStatus.CASH_SHORTAGE_DISPUTE);
    expect(await ledger.getAccountBalance(LedgerAccountType.RIDER_CASH_SHORTAGE_RECEIVABLE, 'rider-s')).toBe(10000n);
    expect(await ledger.getAccountBalance(LedgerAccountType.COMPANY_CASH_OR_BANK)).toBe(40000n);
    expect((await ledger.verifyGlobalBalanceInvariant()).balanced).toBe(true);
  });

  it('Scenario 10, 11 & 12: Courier partial remittances (₹1200 + ₹800 = ₹2000), delayed remittance & duplicate courier webhook', async () => {
    await cod.registerCourierCodExpected({
      orderGroupId: 'cog-cour',
      sellerOrderId: 'so-cour',
      sellerId: 'seller-cour',
      carrierShipmentId: 'cship-2000',
      awbNumber: 'MOCKAWB2000',
      itemSubtotalMinor: 195000n,
      shippingFeeMinor: 5000n,
      commissionMinor: 19500n,
    });

    const w1 = await cod.recordCourierDeliveryWebhook({
      carrierShipmentId: 'cship-2000',
      externalEventId: 'evt-deliv-2000',
      reportedCollectedMinor: 200000n,
      remittanceCycleDays: 5,
    });
    const w2 = await cod.recordCourierDeliveryWebhook({
      carrierShipmentId: 'cship-2000',
      externalEventId: 'evt-deliv-2000',
      reportedCollectedMinor: 200000n,
    });
    expect(w1.duplicateIgnored).toBe(false);
    expect(w2.duplicateIgnored).toBe(true);

    const r1 = await cod.recordCourierRemittance({
      carrierShipmentId: 'cship-2000',
      providerRemittanceRef: 'CREM-REF-001',
      idempotencyKey: 'idem-crem-1',
      bankUtr: 'UTR-PART-1',
      remittedGrossMinor: 120000n,
      deductionsMinor: 5000n,
      adminId: 'fin-1',
    });
    expect(r1.account.status).toBe(CourierCodStatus.COURIER_PARTIALLY_REMITTED);
    expect(r1.account.outstandingMinor).toBe(80000n);
    expect((await cod.getPayable('so-cour'))?.status).toBe('PENDING_VERIFICATION');

    const delayed = await cod.flagDelayedCourierRemittance('cship-2000', Date.now() + 10 * 86_400_000);
    expect(delayed.status).toBe(CourierCodStatus.COURIER_REMITTANCE_DISPUTED);

    const r2 = await cod.recordCourierRemittance({
      carrierShipmentId: 'cship-2000',
      providerRemittanceRef: 'CREM-REF-002',
      idempotencyKey: 'idem-crem-2',
      bankUtr: 'UTR-PART-2',
      remittedGrossMinor: 80000n,
      deductionsMinor: 0n,
      adminId: 'fin-1',
      releaseReserveOnFullReconcile: true,
    });
    expect(r2.account.remittances).toHaveLength(2);
    expect(r2.account.outstandingMinor).toBe(0n);
    expect(r2.account.totalBankCreditMinor).toBe(195000n);
    expect(r2.account.status).toBe(CourierCodStatus.COURIER_REMITTANCE_RECONCILED);
    expect((await cod.getPayable('so-cour'))?.status).toBe('ELIGIBLE');
    expect((await ledger.verifyGlobalBalanceInvariant()).balanced).toBe(true);
  });

  it('Scenario 13, 14 & 15: Duplicate collection request, Shipment split, Refund after partial collection & Payout failure rollback', async () => {
    await cod.registerLocalCodDue({
      orderGroupId: 'cog-split',
      fulfilmentGroupId: 'fg-hub',
      deliveryJobId: 'job-hub-1',
      riderId: 'rider-a',
      deliveryFeeMinor: 4000n,
      allocations: [
        { sellerOrderId: 'so-cloth-c', sellerId: 'seller-c', itemSubtotalMinor: 70000n, commissionMinor: 7000n },
        { sellerOrderId: 'so-elec-d', sellerId: 'seller-d', itemSubtotalMinor: 90000n, commissionMinor: 9000n },
      ],
    });
    const { original, splitJob } = await cod.splitLocalCodJob({
      originalDeliveryJobId: 'job-hub-1',
      newDeliveryJobId: 'job-hub-2',
      newRiderId: 'rider-b',
      movedSellerOrderIds: ['so-elec-d'],
    });
    expect(original.expectedAmountMinor).toBe(74000n);
    expect(splitJob.expectedAmountMinor).toBe(90000n);

    const col1 = await cod.recordRiderCodCollection({
      deliveryJobId: 'job-hub-1',
      riderId: 'rider-a',
      collectedAmountMinor: 74000n,
      deliveryOtpVerified: true,
      idempotencyKey: 'idem-hub-1',
    });
    const colReplay = await cod.recordRiderCodCollection({
      deliveryJobId: 'job-hub-1',
      riderId: 'rider-a',
      collectedAmountMinor: 74000n,
      deliveryOtpVerified: true,
      idempotencyKey: 'idem-hub-1',
    });
    expect(col1.duplicatePrevented).toBe(false);
    expect(colReplay.duplicatePrevented).toBe(true);
    await expect(
      cod.recordRiderCodCollection({
        deliveryJobId: 'job-hub-1',
        riderId: 'rider-a',
        collectedAmountMinor: 74000n,
        deliveryOtpVerified: true,
        idempotencyKey: 'idem-hub-1-second-attempt',
      }),
    ).rejects.toThrow();

    const hb = await cod.submitRiderCashHandover({ riderId: 'rider-a', collectionIds: [original.id] });
    await cod.verifyCashHandoverBatch({
      batchId: hb.id,
      adminId: 'ops-1',
      verifiedTotalMinor: 74000n,
      releaseReserveImmediately: true,
    });

    const updatedPayable = await cod.processPartialRefundAfterCollection({
      sellerOrderId: 'so-cloth-c',
      refundAmountMinor: 20000n,
      idempotencyKey: 'ref-cloth-1',
      adminId: 'fin-1',
    });
    expect(updatedPayable.netPayableMinor).toBe(43000n);

    const { settlement: sFail } = await cod.createSellerSettlementBatch({
      sellerId: 'seller-c',
      sellerOrderIds: ['so-cloth-c'],
      createdByAdminId: 'fin-maker',
      idempotencyKey: 'set-fail-1',
    });
    const failedRes = await cod.approveAndDisburseSettlement({
      settlementId: sFail.id,
      approvedByAdminId: 'fin-checker',
      forceMockFailure: true,
    });
    expect(failedRes.status).toBe(SellerSettlementStatus.FAILED);
    expect((await cod.getPayable('so-cloth-c'))?.status).toBe('ELIGIBLE');
    expect((await ledger.verifyGlobalBalanceInvariant()).balanced).toBe(true);
  });
});
