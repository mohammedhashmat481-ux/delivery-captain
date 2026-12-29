import React, { useCallback, useEffect, useState } from 'react';
import { dcColors } from '@dc/ui-tokens';
import {
  AdminAuditLogItem,
  AdminCodCollectionItem,
  AdminCodOverview,
  AdminHandoverBatchItem,
  AdminLedgerAccountItem,
  AdminLedgerTransactionItem,
  AdminRefundItem,
  AdminSellerAdjustmentItem,
  AdminSellerPayableItem,
  AdminSellerSettlementItem,
  opsApi,
} from '../api/opsApi';

export type FinanceScreenId =
  | 'COD_OVERVIEW'
  | 'RIDER_CASH_COLLECTION'
  | 'PENDING_HANDOVERS'
  | 'CASH_VERIFICATION'
  | 'CASH_DISPUTES'
  | 'RECONCILIATION'
  | 'FINANCIAL_LEDGER'
  | 'SELLER_PAYABLES'
  | 'SETTLEMENT_BATCHES'
  | 'SETTLEMENT_HISTORY'
  | 'REFUND_MANAGEMENT'
  | 'FINANCIAL_AUDIT_LOGS';

export const FINANCE_SCREENS: Array<{ id: FinanceScreenId; label: string }> = [
  { id: 'COD_OVERVIEW', label: '1. COD Overview' },
  { id: 'RIDER_CASH_COLLECTION', label: '2. Rider Cash Collection' },
  { id: 'PENDING_HANDOVERS', label: '3. Pending Handovers' },
  { id: 'CASH_VERIFICATION', label: '4. Cash Verification' },
  { id: 'CASH_DISPUTES', label: '5. Cash Disputes & Shortages' },
  { id: 'RECONCILIATION', label: '6. Reconciliation' },
  { id: 'FINANCIAL_LEDGER', label: '7. Financial Ledger' },
  { id: 'SELLER_PAYABLES', label: '8. Seller Payables' },
  { id: 'SETTLEMENT_BATCHES', label: '9. Settlement Batches' },
  { id: 'SETTLEMENT_HISTORY', label: '10. Settlement History' },
  { id: 'REFUND_MANAGEMENT', label: '11. Refund Management' },
  { id: 'FINANCIAL_AUDIT_LOGS', label: '12. Financial Audit Logs' },
];

function formatInr(minorStr: string | null | undefined): string {
  if (!minorStr) return '₹0.00';
  const minor = BigInt(minorStr);
  const sign = minor < 0n ? '-' : '';
  const abs = minor < 0n ? -minor : minor;
  const rupees = abs / 100n;
  const paise = (abs % 100n).toString().padStart(2, '0');
  return `${sign}₹${rupees.toString()}.${paise}`;
}

function StatusPill({ status }: { status: string }) {
  const isSuccess = [
    'VERIFIED',
    'CASH_VERIFIED_BY_OPS',
    'ELIGIBLE',
    'SELLER_PAYABLE_ELIGIBLE',
    'SETTLED',
    'COMPLETED',
    'SELLER_SETTLED',
  ].includes(status);
  const isDanger = [
    'REJECTED',
    'FAILED',
    'SHORTAGE_DISPUTED',
    'CASH_SHORTAGE_DISPUTE',
    'CASH_NOT_HANDED_OVER',
    'CASH_HANDOVER_REJECTED',
    'REVERSED',
  ].includes(status);
  const bg = isSuccess ? dcColors.successSoft : isDanger ? dcColors.dangerSoft : '#FEF3C7';
  const color = isSuccess ? dcColors.success : isDanger ? dcColors.danger : '#B45309';

  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold"
      style={{ backgroundColor: bg, color }}
    >
      {status}
    </span>
  );
}

interface Props {
  token: string;
  mfaVerified: boolean;
  currentAdminId: string;
}

export function AdminFinanceWorkspace({ token, mfaVerified, currentAdminId }: Props) {
  const [screen, setScreen] = useState<FinanceScreenId>('COD_OVERVIEW');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const [overview, setOverview] = useState<AdminCodOverview | null>(null);
  const [collections, setCollections] = useState<AdminCodCollectionItem[]>([]);
  const [handovers, setHandovers] = useState<AdminHandoverBatchItem[]>([]);
  const [accounts, setAccounts] = useState<AdminLedgerAccountItem[]>([]);
  const [ledgerBalanced, setLedgerBalanced] = useState<boolean>(true);
  const [transactions, setTransactions] = useState<AdminLedgerTransactionItem[]>([]);
  const [payables, setPayables] = useState<AdminSellerPayableItem[]>([]);
  const [adjustments, setAdjustments] = useState<AdminSellerAdjustmentItem[]>([]);
  const [settlements, setSettlements] = useState<AdminSellerSettlementItem[]>([]);
  const [refunds, setRefunds] = useState<AdminRefundItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);

  // Interactive form inputs
  const [searchTerm, setSearchTerm] = useState('');
  const [verifyBatchId, setVerifyBatchId] = useState('');
  const [verifyAmountPaise, setVerifyAmountPaise] = useState('');
  const [releaseReserveNow, setReleaseReserveNow] = useState(true);
  const [rejectReason, setRejectReason] = useState('');
  const [utrRefInput, setUtrRefInput] = useState('');
  const [refundOrderGroupId, setRefundOrderGroupId] = useState('');
  const [refundSellerOrderId, setRefundSellerOrderId] = useState('');
  const [refundAmountMinor, setRefundAmountMinor] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const loadFinanceData = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, col, hb, acc, tx, pay, setl, ref, aud] = await Promise.allSettled([
        opsApi.getCodOverview(token),
        opsApi.listCodCollections(token, { search: searchTerm || undefined }),
        opsApi.listHandovers(token),
        opsApi.listLedgerAccounts(token),
        opsApi.listLedgerTransactions(token),
        opsApi.listPayables(token),
        opsApi.listSettlements(token),
        opsApi.listRefunds(token),
        opsApi.listAuditLogs(token),
      ]);
      if (ov.status === 'fulfilled') setOverview(ov.value);
      if (col.status === 'fulfilled') setCollections(col.value.items);
      if (hb.status === 'fulfilled') setHandovers(hb.value.items);
      if (acc.status === 'fulfilled') {
        setAccounts(acc.value.items);
        setLedgerBalanced(acc.value.balanced);
      }
      if (tx.status === 'fulfilled') setTransactions(tx.value.items);
      if (pay.status === 'fulfilled') {
        setPayables(pay.value.items);
        setAdjustments(pay.value.adjustments);
      }
      if (setl.status === 'fulfilled') setSettlements(setl.value.items);
      if (ref.status === 'fulfilled') setRefunds(ref.value.items);
      if (aud.status === 'fulfilled') setAuditLogs(aud.value.items);
    } finally {
      setLoading(false);
    }
  }, [token, searchTerm]);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData]);

  const runAction = async (fn: () => Promise<void>, successText: string) => {
    setBanner(null);
    try {
      await fn();
      setBanner({ tone: 'success', text: successText });
      await loadFinanceData();
    } catch (err) {
      setBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Finance operation failed.',
      });
    }
  };

  const pendingHandovers = handovers.filter((h) => h.status === 'SUBMITTED');
  const disputedHandovers = handovers.filter(
    (h) => h.status === 'SHORTAGE_DISPUTED' || h.status === 'REJECTED',
  );
  const exceptionCollections = collections.filter(
    (c) =>
      c.exceptionType !== 'NONE' ||
      c.status === 'CASH_SHORTAGE_DISPUTE' ||
      c.status === 'CASH_NOT_HANDED_OVER' ||
      c.status === 'CASH_HANDOVER_REJECTED',
  );

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
              Finance, COD Reconciliation &amp; Seller Settlements
            </h2>
            <p className="text-xs text-[#526475]">
              All amounts rendered in exact INR from integer paise. Live bank/payment APIs are not connected (LOCAL_DEV_MOCK_ONLY).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="px-3 py-1 rounded-full text-xs font-semibold"
              style={{
                backgroundColor: mfaVerified ? dcColors.successSoft : '#FEF3C7',
                color: mfaVerified ? dcColors.success : '#B45309',
              }}
            >
              {mfaVerified ? 'MFA Verified Session' : 'MFA Required for Approvals'}
            </span>
            <button
              type="button"
              onClick={() => void loadFinanceData()}
              className="min-h-[38px] px-3.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: dcColors.navy }}
            >
              {loading ? 'Refreshing...' : 'Refresh Data'}
            </button>
          </div>
        </div>

        <nav aria-label="Finance sub-navigation" className="flex flex-wrap gap-1.5 pt-2 border-t border-[#E6ECF2]">
          {FINANCE_SCREENS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setScreen(item.id);
                setBanner(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border ${
                screen === item.id
                  ? 'text-white border-transparent'
                  : 'bg-[#F5F7FA] text-[#173B57] border-[#DCE3EB] hover:bg-[#E9EFF5]'
              }`}
              style={screen === item.id ? { backgroundColor: dcColors.coral } : undefined}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>

      {banner && (
        <div
          role="alert"
          className="p-3.5 rounded-xl text-sm font-medium border"
          style={{
            backgroundColor: banner.tone === 'error' ? dcColors.dangerSoft : dcColors.successSoft,
            color: banner.tone === 'error' ? dcColors.danger : dcColors.success,
            borderColor: dcColors.border,
          }}
        >
          {banner.text}
        </div>
      )}

      {/* 1. COD OVERVIEW */}
      {screen === 'COD_OVERVIEW' && (
        <div className="space-y-4">
          {!overview ? (
            <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 text-sm text-[#526475]">
              No COD overview records loaded yet.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard label="Expected COD Total" value={formatInr(overview.totalExpectedCodMinor)} sub={`${overview.totalCodOrdersCount} COD deliveries`} />
                <MetricCard label="Rider Collected (Unverified + Verified)" value={formatInr(overview.totalRiderCollectedMinor)} sub={`Held by Riders: ${formatInr(overview.totalRiderHeldUnverifiedMinor)}`} />
                <MetricCard label="Ops Verified Physical Cash" value={formatInr(overview.totalOpsVerifiedMinor)} tone="success" sub={`Verified Batches: ${overview.verifiedHandoversCount}`} />
                <MetricCard label="Shortages & Disputes" value={formatInr(overview.totalShortageDisputedMinor)} tone={overview.unresolvedDisputesCount > 0 ? 'danger' : 'neutral'} sub={`Unresolved Disputes: ${overview.unresolvedDisputesCount}`} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <MetricCard label="Pending / Reserve Seller Payables" value={formatInr(overview.pendingPayablesMinor)} sub="Not yet eligible for settlement" />
                <MetricCard label="Eligible Seller Payables" value={formatInr(overview.eligiblePayablesMinor)} tone="success" sub="Verified cash & reserve cleared" />
                <MetricCard label="Settled Seller Payables" value={formatInr(overview.settledPayablesMinor)} sub={`Global Ledger: ${overview.ledgerBalanced ? 'BALANCED (0 drift)' : 'DRIFT DETECTED'}`} />
              </div>
              <div className="bg-white rounded-xl border border-[#DCE3EB] p-4 text-xs text-[#526475]">
                {overview.accountingNote}
              </div>
            </>
          )}
        </div>
      )}

      {/* 2. RIDER CASH COLLECTION */}
      {screen === 'RIDER_CASH_COLLECTION' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold text-[#173B57]">Rider COD Collections</h3>
            <input
              type="search"
              placeholder="Search deliveryJobId, orderGroupId, ref..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-sm w-64"
            />
          </div>
          {collections.length === 0 ? (
            <p className="text-sm text-[#526475]">No COD collections recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE3EB] text-[#526475]">
                    <th className="py-2 pr-3">Delivery Job</th>
                    <th className="py-2 pr-3">Rider</th>
                    <th className="py-2 pr-3">Expected</th>
                    <th className="py-2 pr-3">Collected</th>
                    <th className="py-2 pr-3">Verified</th>
                    <th className="py-2 pr-3">Shortage</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {collections.map((c) => (
                    <tr key={c.id} className="border-b border-[#EEF2F6]">
                      <td className="py-2.5 pr-3 font-mono">{c.deliveryJobId.slice(0, 12)}</td>
                      <td className="py-2.5 pr-3">{c.riderId ? c.riderId.slice(0, 10) : 'Unassigned'}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{formatInr(c.expectedAmountMinor)}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{formatInr(c.collectedAmountMinor)}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{formatInr(c.verifiedAmountMinor)}</td>
                      <td className="py-2.5 pr-3 tabular-nums">{formatInr(c.shortageAmountMinor)}</td>
                      <td className="py-2.5"><StatusPill status={c.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. PENDING HANDOVERS */}
      {screen === 'PENDING_HANDOVERS' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <h3 className="text-base font-bold text-[#173B57]">Pending Cash Handovers ({pendingHandovers.length})</h3>
          {pendingHandovers.length === 0 ? (
            <p className="text-sm text-[#526475]">No pending rider cash handovers awaiting verification.</p>
          ) : (
            <div className="space-y-3">
              {pendingHandovers.map((h) => (
                <div key={h.id} className="p-4 rounded-xl border border-[#DCE3EB] flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="font-bold text-sm text-[#173B57]">{h.batchCode} — Rider {h.riderId.slice(0, 10)}</div>
                    <div className="text-xs text-[#526475]">
                      Declared: <strong>{formatInr(h.declaredTotalMinor)}</strong> • Collections: {h.collectionIds.length} • Ref: {h.depositReference || 'None'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill status={h.status} />
                    <button
                      type="button"
                      onClick={() => {
                        setVerifyBatchId(h.id);
                        setVerifyAmountPaise(h.declaredTotalMinor);
                        setScreen('CASH_VERIFICATION');
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: dcColors.navy }}
                    >
                      Review &amp; Verify
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. CASH VERIFICATION */}
      {screen === 'CASH_VERIFICATION' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <h3 className="text-base font-bold text-[#173B57]">Operations Physical Cash Verification (MFA Required)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#173B57]" htmlFor="fin-verify-batch">
                Handover Batch ID
              </label>
              <select
                id="fin-verify-batch"
                value={verifyBatchId}
                onChange={(e) => {
                  const id = e.target.value;
                  setVerifyBatchId(id);
                  const found = pendingHandovers.find((b) => b.id === id);
                  if (found) setVerifyAmountPaise(found.declaredTotalMinor);
                }}
                className="w-full min-h-[40px] px-3 rounded-lg border border-[#DCE3EB] text-sm bg-white"
              >
                <option value="">Select pending handover batch...</option>
                {pendingHandovers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchCode} — Declared {formatInr(b.declaredTotalMinor)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#173B57]" htmlFor="fin-verify-amt">
                Verified Physical Cash (paise)
              </label>
              <input
                id="fin-verify-amt"
                type="text"
                value={verifyAmountPaise}
                onChange={(e) => setVerifyAmountPaise(e.target.value.replace(/\D/g, ''))}
                placeholder="e.g. 50000 for ₹500.00"
                className="w-full min-h-[40px] px-3 rounded-lg border border-[#DCE3EB] text-sm tabular-nums"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#173B57]">
            <input
              type="checkbox"
              checked={releaseReserveNow}
              onChange={(e) => setReleaseReserveNow(e.target.checked)}
            />
            Release reserve immediately on exact verification (mark seller payable ELIGIBLE)
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!verifyBatchId || !verifyAmountPaise}
              onClick={() =>
                void runAction(async () => {
                  await opsApi.verifyHandover(token, verifyBatchId, {
                    verifiedTotalMinor: verifyAmountPaise,
                    releaseReserveImmediately: releaseReserveNow,
                  });
                }, 'Physical cash handover verified and posted to immutable ledger.')
              }
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: dcColors.success }}
            >
              Confirm Physical Cash Count
            </button>
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Rejection reason (min 5 chars)"
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs w-64"
            />
            <button
              type="button"
              disabled={!verifyBatchId || rejectReason.trim().length < 5}
              onClick={() =>
                void runAction(async () => {
                  await opsApi.rejectHandover(token, verifyBatchId, rejectReason.trim());
                  setRejectReason('');
                }, 'Handover batch rejected and returned to rider for resubmission.')
              }
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#C62828] cursor-pointer disabled:opacity-50"
            >
              Reject Handover
            </button>
          </div>
        </div>
      )}

      {/* 5. CASH DISPUTES & SHORTAGES */}
      {screen === 'CASH_DISPUTES' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <h3 className="text-base font-bold text-[#173B57]">
            Cash Disputes, Shortages &amp; Exceptions ({disputedHandovers.length} batches, {exceptionCollections.length} collections)
          </h3>
          {disputedHandovers.length === 0 && exceptionCollections.length === 0 ? (
            <p className="text-sm text-[#526475]">No cash shortages or payment disputes currently recorded.</p>
          ) : (
            <div className="space-y-3">
              {disputedHandovers.map((b) => (
                <div key={b.id} className="p-4 rounded-xl border border-[#F5C2C7] bg-[#FFF8F8] flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-[#173B57]">{b.batchCode} — Shortage: {formatInr(b.shortageTotalMinor)}</div>
                    <div className="text-[#526475]">
                      Declared {formatInr(b.declaredTotalMinor)} vs Verified {formatInr(b.verifiedTotalMinor)} • Escalation: {b.escalationStatus || 'NONE'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusPill status={b.status} />
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(async () => {
                          await opsApi.escalateHandover(token, b.id, {
                            escalationStatus: 'UNDER_INVESTIGATION',
                            escalationNote: 'Escalated from Ops Finance Dispute Desk for rider cash audit.',
                          });
                        }, `Batch ${b.batchCode} escalated for investigation.`)
                      }
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: dcColors.coral }}
                    >
                      Escalate Dispute
                    </button>
                  </div>
                </div>
              ))}
              {exceptionCollections.map((c) => (
                <div key={c.id} className="p-3 rounded-lg border border-[#DCE3EB] text-xs flex justify-between items-center">
                  <div>
                    <span className="font-semibold text-[#173B57]">{c.deliveryJobId.slice(0, 12)}</span> — {c.exceptionType}: {c.exceptionNote || 'No note'} (Shortage {formatInr(c.shortageAmountMinor)})
                  </div>
                  <StatusPill status={c.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. RECONCILIATION */}
      {screen === 'RECONCILIATION' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <h3 className="text-base font-bold text-[#173B57]">COD Cash Reconciliation Summary</h3>
          {!overview ? (
            <p className="text-sm text-[#526475]">Reconciliation metrics unavailable.</p>
          ) : (
            <table className="w-full text-left text-sm border-collapse">
              <tbody>
                <ReconRow label="1. Total Expected COD (Active Orders)" value={formatInr(overview.totalExpectedCodMinor)} />
                <ReconRow label="2. Total Cash Collected by Riders" value={formatInr(overview.totalRiderCollectedMinor)} />
                <ReconRow label="3. Expected vs Collected Difference" value={formatInr(overview.expectedVsCollectedDiffMinor)} />
                <ReconRow label="4. Total Handover Submitted by Riders" value={formatInr(overview.totalHandoverSubmittedMinor)} />
                <ReconRow label="5. Total Physical Cash Verified by Ops" value={formatInr(overview.totalOpsVerifiedMinor)} />
                <ReconRow label="6. Collected vs Verified Outstanding Gap" value={formatInr(overview.collectedVsVerifiedDiffMinor)} />
                <ReconRow label="7. Total Shortage / Disputed Cash" value={formatInr(overview.totalShortageDisputedMinor)} />
                <ReconRow label="8. Completed Refunds Deducted" value={formatInr(overview.totalRefundsCompletedMinor)} />
                <ReconRow
                  label="9. Global Double-Entry Ledger Invariant"
                  value={overview.ledgerBalanced ? 'BALANCED (Net Drift = ₹0.00)' : `DRIFT: ${overview.ledgerNetDriftMinor} paise`}
                />
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* 7. FINANCIAL LEDGER */}
      {screen === 'FINANCIAL_LEDGER' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#173B57]">Ledger Accounts ({accounts.length})</h3>
              <StatusPill status={ledgerBalanced ? 'VERIFIED' : 'FAILED'} />
            </div>
            {accounts.length === 0 ? (
              <p className="text-sm text-[#526475]">No ledger accounts created yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {accounts.map((a) => (
                  <div key={a.id} className="p-3 rounded-lg border border-[#DCE3EB] text-xs">
                    <div className="font-mono font-semibold text-[#173B57]">{a.code}</div>
                    <div className="text-base font-bold mt-1 tabular-nums">{formatInr(a.balanceMinor)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
            <h3 className="text-base font-bold text-[#173B57]">Immutable Ledger Transactions ({transactions.length})</h3>
            {transactions.length === 0 ? (
              <p className="text-sm text-[#526475]">No ledger transactions recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#DCE3EB] text-[#526475]">
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Reference</th>
                      <th className="py-2 pr-3">Debit</th>
                      <th className="py-2 pr-3">Credit</th>
                      <th className="py-2">Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((t) => (
                      <tr key={t.id} className="border-b border-[#EEF2F6]">
                        <td className="py-2 pr-3 font-semibold text-[#173B57]">{t.txType}</td>
                        <td className="py-2 pr-3 font-mono">{t.referenceType}:{t.referenceId.slice(0, 8)}</td>
                        <td className="py-2 pr-3 tabular-nums">{formatInr(t.totalDebitMinor)}</td>
                        <td className="py-2 pr-3 tabular-nums">{formatInr(t.totalCreditMinor)}</td>
                        <td className="py-2">{t.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 8. SELLER PAYABLES */}
      {screen === 'SELLER_PAYABLES' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#173B57]">Seller Payables ({payables.length}) • Adjustments ({adjustments.length})</h3>
            <button
              type="button"
              onClick={() =>
                void runAction(async () => {
                  await opsApi.createSettlements(token, {
                    paymentMethod: 'MOCK_BANK_TRANSFER',
                    idempotencyKey: `ui-batch-${Date.now()}`,
                  });
                }, 'Settlement batch(es) created for all eligible sellers.')
              }
              className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: dcColors.navy }}
            >
              Generate Eligible Settlement Batches
            </button>
          </div>
          {payables.length === 0 ? (
            <p className="text-sm text-[#526475]">No seller payables recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE3EB] text-[#526475]">
                    <th className="py-2 pr-3">Seller</th>
                    <th className="py-2 pr-3">Gross</th>
                    <th className="py-2 pr-3">Commission</th>
                    <th className="py-2 pr-3">Refunds/Ded.</th>
                    <th className="py-2 pr-3">Net Payable</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {payables.map((p) => (
                    <tr key={p.id} className="border-b border-[#EEF2F6]">
                      <td className="py-2 pr-3 font-mono">{p.sellerId}</td>
                      <td className="py-2 pr-3 tabular-nums">{formatInr(p.grossMinor)}</td>
                      <td className="py-2 pr-3 tabular-nums">{formatInr(p.commissionMinor)}</td>
                      <td className="py-2 pr-3 tabular-nums">
                        {formatInr((BigInt(p.refundsDeductedMinor) + BigInt(p.deductionsMinor)).toString())}
                      </td>
                      <td className="py-2 pr-3 font-bold tabular-nums">{formatInr(p.netPayableMinor)}</td>
                      <td className="py-2 pr-3"><StatusPill status={p.status} /></td>
                      <td className="py-2">
                        {p.status === 'ON_HOLD_RESERVE' && (
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(async () => {
                                await opsApi.releasePayableReserve(token, p.sellerOrderId, 'Ops reserve release');
                              }, 'Reserve released; payable is now ELIGIBLE.')
                            }
                            className="px-2.5 py-1 rounded text-xs font-semibold text-white cursor-pointer"
                            style={{ backgroundColor: dcColors.success }}
                          >
                            Release Reserve
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 9. SETTLEMENT BATCHES (ACTIVE WORKFLOW) */}
      {screen === 'SETTLEMENT_BATCHES' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#173B57]">Active Settlement Batches (Maker-Checker &amp; Two-Step Payout)</h3>
            <input
              type="text"
              value={utrRefInput}
              onChange={(e) => setUtrRefInput(e.target.value)}
              placeholder="UTR / Bank Ref for Confirmation"
              className="min-h-[36px] px-3 rounded-lg border border-[#DCE3EB] text-xs w-64"
            />
          </div>
          {settlements.filter((s) => s.status !== 'COMPLETED' && s.status !== 'REVERSED').length === 0 ? (
            <p className="text-sm text-[#526475]">No active settlements awaiting approval, initiation, or confirmation.</p>
          ) : (
            <div className="space-y-3">
              {settlements
                .filter((s) => s.status !== 'COMPLETED' && s.status !== 'REVERSED')
                .map((s) => (
                  <div key={s.id} className="p-4 rounded-xl border border-[#DCE3EB] flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 text-xs">
                      <div className="font-bold text-sm text-[#173B57]">
                        {s.batchCode} — Seller {s.sellerId} — {formatInr(s.totalNetMinor)}
                      </div>
                      <div className="text-[#526475]">
                        Maker: {s.createdByAdminId.slice(0, 12)} • Checker: {s.approvedByAdminId ? s.approvedByAdminId.slice(0, 12) : 'Pending'} • Method: {s.paymentMethod}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill status={s.status} />
                      {s.status === 'PENDING_APPROVAL' && (
                        <button
                          type="button"
                          disabled={s.createdByAdminId === currentAdminId}
                          title={s.createdByAdminId === currentAdminId ? 'Maker cannot approve own batch' : 'Approve as Checker'}
                          onClick={() =>
                            void runAction(async () => {
                              await opsApi.approveSettlement(token, s.id);
                            }, `Settlement ${s.batchCode} approved by Checker.`)
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
                          style={{ backgroundColor: dcColors.navy }}
                        >
                          Approve (Checker)
                        </button>
                      )}
                      {s.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await opsApi.initiateSettlementPayment(token, s.id, { forceMockFailure: false });
                            }, `Mock payout initiated for ${s.batchCode}.`)
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                          style={{ backgroundColor: dcColors.coral }}
                        >
                          Initiate Mock Payment
                        </button>
                      )}
                      {s.status === 'FAILED' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await opsApi.retrySettlementPayment(token, s.id);
                            }, `Retry initiated for ${s.batchCode}.`)
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                          style={{ backgroundColor: dcColors.coral }}
                        >
                          Retry Payment
                        </button>
                      )}
                      {s.status === 'DISBURSING' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await opsApi.confirmSettlementPayment(token, s.id, {
                                bankOrUtrReference: utrRefInput.trim() || `UTR-MOCK-${Date.now()}`,
                              });
                            }, `Settlement ${s.batchCode} confirmed & ledger posted.`)
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                          style={{ backgroundColor: dcColors.success }}
                        >
                          Confirm Payment (UTR)
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* 10. SETTLEMENT HISTORY */}
      {screen === 'SETTLEMENT_HISTORY' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <h3 className="text-base font-bold text-[#173B57]">Settlement History ({settlements.length})</h3>
          {settlements.length === 0 ? (
            <p className="text-sm text-[#526475]">No settlement history yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE3EB] text-[#526475]">
                    <th className="py-2 pr-3">Batch</th>
                    <th className="py-2 pr-3">Seller</th>
                    <th className="py-2 pr-3">Net Amount</th>
                    <th className="py-2 pr-3">UTR / Ref</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Control</th>
                  </tr>
                </thead>
                <tbody>
                  {settlements.map((s) => (
                    <tr key={s.id} className="border-b border-[#EEF2F6]">
                      <td className="py-2 pr-3 font-semibold text-[#173B57]">{s.batchCode}</td>
                      <td className="py-2 pr-3 font-mono">{s.sellerId}</td>
                      <td className="py-2 pr-3 tabular-nums">{formatInr(s.totalNetMinor)}</td>
                      <td className="py-2 pr-3 font-mono">{s.payoutProviderRef || '—'}</td>
                      <td className="py-2 pr-3"><StatusPill status={s.status} /></td>
                      <td className="py-2">
                        {s.status === 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(async () => {
                                await opsApi.reverseSettlement(token, s.id, {
                                  reason: 'Controlled reversal entry initiated from Finance Admin.',
                                  idempotencyKey: `ui-rev-${s.id}`,
                                });
                              }, `Settlement ${s.batchCode} reversed via immutable reversal ledger entry.`)
                            }
                            className="px-2.5 py-1 rounded text-xs font-semibold text-white bg-[#C62828] cursor-pointer"
                          >
                            Reverse via Ledger
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 11. REFUND MANAGEMENT */}
      {screen === 'REFUND_MANAGEMENT' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
            <h3 className="text-base font-bold text-[#173B57]">Create Refund Request</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Order Group ID"
                value={refundOrderGroupId}
                onChange={(e) => setRefundOrderGroupId(e.target.value)}
                className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs"
              />
              <input
                type="text"
                placeholder="Seller Order ID (optional)"
                value={refundSellerOrderId}
                onChange={(e) => setRefundSellerOrderId(e.target.value)}
                className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs"
              />
              <input
                type="text"
                placeholder="Amount (paise)"
                value={refundAmountMinor}
                onChange={(e) => setRefundAmountMinor(e.target.value.replace(/\D/g, ''))}
                className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs tabular-nums"
              />
              <input
                type="text"
                placeholder="Reason (min 5 chars)"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs"
              />
            </div>
            <button
              type="button"
              disabled={!refundOrderGroupId || !refundAmountMinor || refundReason.trim().length < 5}
              onClick={() =>
                void runAction(async () => {
                  await opsApi.createRefund(token, {
                    orderGroupId: refundOrderGroupId.trim(),
                    sellerOrderId: refundSellerOrderId.trim() || undefined,
                    amountMinor: refundAmountMinor,
                    reason: refundReason.trim(),
                    isCodRefundException: true,
                    idempotencyKey: `ui-ref-${Date.now()}`,
                  });
                  setRefundAmountMinor('');
                  setRefundReason('');
                }, 'Refund request created (awaiting separate approval and completion).')
              }
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: dcColors.navy }}
            >
              Submit Refund Request
            </button>
          </div>
          <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
            <h3 className="text-base font-bold text-[#173B57]">Refund Queue ({refunds.length})</h3>
            {refunds.length === 0 ? (
              <p className="text-sm text-[#526475]">No refunds recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {refunds.map((r) => (
                  <div key={r.id} className="p-3 rounded-lg border border-[#DCE3EB] flex flex-wrap justify-between items-center gap-2 text-xs">
                    <div>
                      <span className="font-bold text-[#173B57]">{formatInr(r.amountMinor)}</span> • Order {r.orderGroupId.slice(0, 10)} • {r.reason}
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill status={r.status} />
                      {r.status === 'REQUESTED' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await opsApi.decideRefund(token, r.id, { decision: 'APPROVE' });
                            }, 'Refund approved (awaiting completion disbursement).')
                          }
                          className="px-2.5 py-1 rounded text-white font-semibold cursor-pointer"
                          style={{ backgroundColor: dcColors.navy }}
                        >
                          Approve
                        </button>
                      )}
                      {r.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await opsApi.completeRefund(token, r.id);
                            }, 'Refund completed and posted to ledger.')
                          }
                          className="px-2.5 py-1 rounded text-white font-semibold cursor-pointer"
                          style={{ backgroundColor: dcColors.success }}
                        >
                          Complete Refund
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 12. FINANCIAL AUDIT LOGS */}
      {screen === 'FINANCIAL_AUDIT_LOGS' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">Financial &amp; Operational Audit Trail ({auditLogs.length})</h3>
          {auditLogs.length === 0 ? (
            <p className="text-sm text-[#526475]">No audit events recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE3EB] text-[#526475]">
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Resource</th>
                    <th className="py-2 pr-3">Actor Role</th>
                    <th className="py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((a) => (
                    <tr key={a.id} className="border-b border-[#EEF2F6]">
                      <td className="py-2 pr-3 font-semibold text-[#173B57]">{a.action}</td>
                      <td className="py-2 pr-3 font-mono">{a.resourceType}:{a.resourceId.slice(0, 10)}</td>
                      <td className="py-2 pr-3">{a.actorRole || 'SYSTEM'}</td>
                      <td className="py-2">{a.createdAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'neutral' | 'success' | 'danger';
}) {
  const color =
    tone === 'success' ? dcColors.success : tone === 'danger' ? dcColors.danger : dcColors.navy;
  return (
    <div className="bg-white rounded-xl border border-[#DCE3EB] p-4 space-y-1">
      <div className="text-xs font-semibold text-[#526475]">{label}</div>
      <div className="text-xl font-bold tabular-nums" style={{ color }}>
        {value}
      </div>
      <div className="text-[11px] text-[#526475]">{sub}</div>
    </div>
  );
}

function ReconRow({ label, value }: { label: string; value: string }) {
  return (
    <tr className="border-b border-[#EEF2F6]">
      <td className="py-2.5 pr-4 text-[#173B57] font-medium">{label}</td>
      <td className="py-2.5 font-bold text-right tabular-nums text-[#173B57]">{value}</td>
    </tr>
  );
}
