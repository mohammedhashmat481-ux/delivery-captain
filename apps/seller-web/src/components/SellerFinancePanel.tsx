import React from 'react';
import { dcColors } from '@dc/ui-tokens';
import {
  formatPaiseToInr,
  SellerFinanceAdjustmentItem,
  SellerFinancePayableItem,
  SellerFinanceSettlementItem,
  SellerFinanceSummary,
} from '../api/sellerApi';

interface Props {
  summary: SellerFinanceSummary | null;
  payables: SellerFinancePayableItem[];
  adjustments: SellerFinanceAdjustmentItem[];
  settlements: SellerFinanceSettlementItem[];
  onDownloadStatement: () => Promise<void>;
}

/**
 * Seller Financial Portal — STRICTLY READ-ONLY.
 * Sellers can view their own sales, commission, adjustments, refunds, eligible/pending/settled
 * payables, settlement history, and export CSV statements, but NEVER approve or alter payouts.
 */
export function SellerFinancePanel({
  summary,
  payables,
  adjustments,
  settlements,
  onDownloadStatement,
}: Props) {
  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
            Finance &amp; Settlements (Read-Only)
          </h2>
          <p className="text-xs text-[#526475] mt-1">
            {summary?.policyNote ??
              'Settlements are calculated from verified collections and executed by DeliveryCaptain Finance.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onDownloadStatement()}
          className="min-h-[40px] px-4 rounded-lg text-xs font-semibold text-white cursor-pointer"
          style={{ backgroundColor: dcColors.navy }}
        >
          Download CSV Statement
        </button>
      </div>

      {!summary ? (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 text-sm text-[#526475]">
          No financial records available for your seller account yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <FinanceCard label="Gross Sales" value={formatPaiseToInr(summary.grossSalesMinor)} sub={`${summary.payablesCount} seller orders`} />
          <FinanceCard label="Pending Verification / Reserve" value={formatPaiseToInr((BigInt(summary.pendingVerificationPayableMinor) + BigInt(summary.onHoldReservePayableMinor)).toString())} sub="Awaiting ops cash verification / hold clearance" />
          <FinanceCard label="Eligible for Settlement" value={formatPaiseToInr(summary.eligiblePayableMinor)} tone="success" sub="Ready for Finance settlement batch" />
          <FinanceCard label="Settled Payouts" value={formatPaiseToInr(summary.settledPayableMinor)} sub={`Commission: ${formatPaiseToInr(summary.commissionTotalMinor)} • Refunds: ${formatPaiseToInr(summary.refundsDeductedMinor)}`} />
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
        <h3 className="text-base font-bold text-[#173B57]">Payable Breakdown ({payables.length})</h3>
        {payables.length === 0 ? (
          <p className="text-sm text-[#526475]">No order payables recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#DCE3EB] text-[#526475]">
                  <th className="py-2 pr-3">Seller Order</th>
                  <th className="py-2 pr-3">Gross</th>
                  <th className="py-2 pr-3">Commission</th>
                  <th className="py-2 pr-3">Adjustments</th>
                  <th className="py-2 pr-3">Refunds</th>
                  <th className="py-2 pr-3">Net Payable</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {payables.map((p) => (
                  <tr key={p.id} className="border-b border-[#EEF2F6]">
                    <td className="py-2 pr-3 font-mono">{p.sellerOrderId.slice(0, 12)}</td>
                    <td className="py-2 pr-3 tabular-nums">{formatPaiseToInr(p.grossMinor)}</td>
                    <td className="py-2 pr-3 tabular-nums">{formatPaiseToInr(p.commissionMinor)}</td>
                    <td className="py-2 pr-3 tabular-nums">{formatPaiseToInr(p.deductionsMinor)}</td>
                    <td className="py-2 pr-3 tabular-nums">{formatPaiseToInr(p.refundsDeductedMinor)}</td>
                    <td className="py-2 pr-3 font-bold tabular-nums">{formatPaiseToInr(p.netPayableMinor)}</td>
                    <td className="py-2 font-semibold text-[#173B57]">{p.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {adjustments.length > 0 && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-2">
          <h3 className="text-base font-bold text-[#173B57]">Authorized Financial Adjustments ({adjustments.length})</h3>
          {adjustments.map((a) => (
            <div key={a.id} className="text-xs p-2.5 rounded-lg bg-[#F5F7FA] flex justify-between">
              <span>{a.adjustmentType} • Order {a.sellerOrderId.slice(0, 10)} — {a.reason}</span>
              <span className="font-bold tabular-nums">{formatPaiseToInr(a.amountMinor)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
        <h3 className="text-base font-bold text-[#173B57]">Settlement History ({settlements.length})</h3>
        {settlements.length === 0 ? (
          <p className="text-sm text-[#526475]">No settlement payouts completed yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#DCE3EB] text-[#526475]">
                  <th className="py-2 pr-3">Batch Code</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Bank / UTR Reference</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {settlements.map((s) => (
                  <tr key={s.id} className="border-b border-[#EEF2F6]">
                    <td className="py-2 pr-3 font-semibold text-[#173B57]">{s.batchCode}</td>
                    <td className="py-2 pr-3">{s.paymentMethod}</td>
                    <td className="py-2 pr-3 font-bold tabular-nums">{formatPaiseToInr(s.totalNetMinor)}</td>
                    <td className="py-2 pr-3 font-mono">{s.payoutProviderRef || 'Pending Confirmation'}</td>
                    <td className="py-2 font-semibold">{s.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function FinanceCard({
  label,
  value,
  sub,
  tone = 'navy',
}: {
  label: string;
  value: string;
  sub: string;
  tone?: 'navy' | 'success';
}) {
  return (
    <div className="bg-white rounded-xl border border-[#DCE3EB] p-4 space-y-1">
      <div className="text-xs font-semibold text-[#526475]">{label}</div>
      <div className="text-xl font-bold tabular-nums" style={{ color: tone === 'success' ? dcColors.success : dcColors.navy }}>
        {value}
      </div>
      <div className="text-[11px] text-[#526475]">{sub}</div>
    </div>
  );
}
