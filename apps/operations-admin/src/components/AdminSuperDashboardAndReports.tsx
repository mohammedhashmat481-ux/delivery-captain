import React, { useCallback, useEffect, useState } from 'react';
import { PermissionCode } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import {
  AdminBusinessReportData,
  AdminDeliveryReportData,
  AdminFinancialReportData,
  AdminPlatformDashboardData,
  opsApi,
} from '../api/opsApi';

function formatPaise(minorStr: string | undefined): string {
  const minor = BigInt(minorStr || '0');
  const abs = minor < 0n ? -minor : minor;
  return `${minor < 0n ? '-' : ''}₹${(abs / 100n).toString()}.${(abs % 100n)
    .toString()
    .padStart(2, '0')}`;
}

function MetricCard({
  label,
  value,
  tone = 'navy',
}: {
  label: string;
  value: string | number;
  tone?: 'navy' | 'coral' | 'success';
}) {
  const color =
    tone === 'success'
      ? dcColors.success
      : tone === 'coral'
        ? dcColors.coralAccessibleText
        : dcColors.navy;
  return (
    <div className="rounded-xl border border-[#DCE3EB] bg-white p-4">
      <div className="text-[11px] font-bold uppercase tracking-wide text-[#526475]">{label}</div>
      <div className="mt-1.5 text-2xl font-bold tabular-nums" style={{ color }}>
        {value}
      </div>
    </div>
  );
}

export function AdminSuperDashboardPanel({
  token,
  mfaVerified,
  initialData = null,
}: {
  token: string;
  mfaVerified: boolean;
  initialData?: AdminPlatformDashboardData | null;
}) {
  const [data, setData] = useState<AdminPlatformDashboardData | null>(initialData);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await opsApi.getPlatformDashboard(token, {
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [token, fromDate, toDate]);

  useEffect(() => {
    if (!initialData && token) void load();
  }, [initialData, token, load]);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#173B57]">Super Admin Central Dashboard</h1>
          <p className="text-xs text-[#526475]">
            Real-time operational metrics from DeliveryCaptain backend repositories · Session MFA:{' '}
            <strong>{mfaVerified ? 'Verified' : 'Not Verified'}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-[#DCE3EB] bg-white px-2.5 py-2"
          />
          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-[#DCE3EB] bg-white px-2.5 py-2"
          />
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg bg-[#173B57] px-4 py-2 font-semibold text-white cursor-pointer"
          >
            {loading ? 'Refreshing...' : 'Apply Filter'}
          </button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl bg-[#FDECEC] p-3.5 text-sm text-[#C62828]">
          {error}
        </div>
      ) : null}

      {data ? (
        <>
          <div className="space-y-2">
            <h2 className="text-sm font-bold uppercase tracking-wide text-[#173B57]">
              Platform Overview
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
              <MetricCard label="Total Customers" value={data.platformOverview.totalCustomers} />
              <MetricCard label="Active Customers" value={data.platformOverview.activeCustomers} tone="success" />
              <MetricCard label="Active Sellers" value={`${data.platformOverview.activeSellers} / ${data.platformOverview.totalSellers}`} />
              <MetricCard label="Pending Seller Approvals" value={data.platformOverview.pendingSellerApprovals} tone="coral" />
              <MetricCard label="Branches / Products" value={`${data.platformOverview.totalBranches} / ${data.platformOverview.totalProducts}`} />
              <MetricCard label="Available / Active Riders" value={`${data.platformOverview.availableRiders} / ${data.platformOverview.activeRiders}`} tone="success" />
              <MetricCard label="Total Orders" value={data.platformOverview.totalOrders} />
              <MetricCard label="Awaiting / Fulfilling" value={`${data.platformOverview.ordersAwaitingProcessing} / ${data.platformOverview.ordersBeingFulfilled}`} />
              <MetricCard label="Completed Orders" value={data.platformOverview.completedOrders} tone="success" />
              <MetricCard label="Cancelled Orders" value={data.platformOverview.cancelledOrders} tone="coral" />
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-bold uppercase tracking-wide text-[#173B57]">
              Delivery &amp; Courier Overview
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MetricCard label="Active Local Deliveries" value={data.deliveryOverview.activeLocalDeliveries} />
              <MetricCard label="Riders On Delivery" value={data.deliveryOverview.ridersOnDelivery} tone="success" />
              <MetricCard label="Unassigned Jobs" value={data.deliveryOverview.unassignedDeliveryJobs} tone="coral" />
              <MetricCard label="Failed Delivery Attempts" value={data.deliveryOverview.failedDeliveryAttempts} tone="coral" />
              <MetricCard label="Active Courier Shipments" value={data.deliveryOverview.activeCourierShipments} />
              <MetricCard label="Courier Exceptions" value={data.deliveryOverview.courierExceptions} tone="coral" />
              <MetricCard label="RTO Shipments" value={data.deliveryOverview.rtoShipments} tone="coral" />
            </div>
          </div>

          {data.financialOverview ? (
            <div className="space-y-2">
              <h2 className="text-sm font-bold uppercase tracking-wide text-[#173B57]">
                Financial Oversight (Authoritative Backend Ledger Totals)
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <MetricCard label="COD Awaiting Handover" value={formatPaise(data.financialOverview.codAwaitingHandoverMinor)} tone="coral" />
                <MetricCard label="COD Awaiting Verify" value={formatPaise(data.financialOverview.codAwaitingVerificationMinor)} tone="coral" />
                <MetricCard label="Verified COD" value={formatPaise(data.financialOverview.verifiedCodMinor)} tone="success" />
                <MetricCard label="Seller Payable Balance" value={formatPaise(data.financialOverview.sellerPayableBalanceMinor)} />
                <MetricCard label="Settlements Pending" value={`${data.financialOverview.settlementsPendingCount} (${formatPaise(data.financialOverview.settlementsPendingMinor)})`} />
                <MetricCard label="Refunds Pending" value={`${data.financialOverview.refundsPendingCount} (${formatPaise(data.financialOverview.refundsPendingMinor)})`} tone="coral" />
                <MetricCard label="Reconciliation Exceptions" value={data.financialOverview.reconciliationExceptionsCount} tone="coral" />
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 text-xs text-[#526475]">
              Financial overview requires FINANCE_LEDGER_READ or OPS_COD_VERIFY permission.
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-[#DCE3EB] bg-white p-8 text-center text-sm text-[#526475]">
          {loading ? 'Loading real platform metrics...' : 'No dashboard metrics loaded yet.'}
        </div>
      )}
    </section>
  );
}

export function AdminReportsAnalyticsWorkspace({
  token,
  permissions,
  initialBusiness = null,
}: {
  token: string;
  permissions: string[];
  initialBusiness?: AdminBusinessReportData | null;
}) {
  const canFinance = permissions.includes(PermissionCode.FINANCE_LEDGER_READ);
  const [business, setBusiness] = useState<AdminBusinessReportData | null>(initialBusiness);
  const [delivery, setDelivery] = useState<AdminDeliveryReportData | null>(null);
  const [financial, setFinancial] = useState<AdminFinancialReportData | null>(null);
  const [csvPreview, setCsvPreview] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    const [bRes, dRes, fRes] = await Promise.allSettled([
      opsApi.getBusinessReport(token),
      opsApi.getDeliveryReport(token),
      canFinance ? opsApi.getFinancialReport(token) : Promise.reject(new Error('No finance perm')),
    ]);
    if (bRes.status === 'fulfilled') setBusiness(bRes.value);
    if (dRes.status === 'fulfilled') setDelivery(dRes.value);
    if (fRes.status === 'fulfilled') setFinancial(fRes.value);
  }, [token, canFinance]);

  useEffect(() => {
    if (!initialBusiness && token) void loadReports();
  }, [initialBusiness, token, loadReports]);

  async function handleCsvExport(type: 'business' | 'delivery' | 'financial') {
    setStatusMsg(null);
    try {
      const csv = await opsApi.downloadReportCsv(token, type);
      setCsvPreview(csv);
      setStatusMsg(`Authorized ${type} CSV exported (logged in Audit Trail).`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Export failed.');
    }
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-[#173B57]">Reporting &amp; Analytics</h2>
          <p className="text-xs text-[#526475]">
            Backend-verified Business, Delivery &amp; Financial reports with permission-checked CSV
            exports (max 1,000 rows, PII-scrubbed).
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => void handleCsvExport('business')}
            className="rounded-lg bg-[#173B57] px-3 py-2 text-white cursor-pointer"
          >
            Export Business CSV
          </button>
          <button
            type="button"
            onClick={() => void handleCsvExport('delivery')}
            className="rounded-lg border border-[#173B57] bg-white px-3 py-2 text-[#173B57] cursor-pointer"
          >
            Export Delivery CSV
          </button>
          {canFinance ? (
            <button
              type="button"
              onClick={() => void handleCsvExport('financial')}
              className="rounded-lg bg-[#FF7043] px-3 py-2 text-white cursor-pointer"
            >
              Export Financial CSV
            </button>
          ) : null}
        </div>
      </div>

      {statusMsg ? (
        <div className="rounded-xl bg-[#E9F7F0] p-3 text-xs font-semibold text-[#173B57]">
          {statusMsg}
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-[#173B57]">Business Summary</h3>
          {business ? (
            <div className="text-xs space-y-1 text-[#243748]">
              <p>Total Orders: <strong>{business.totalOrders}</strong></p>
              <p>Completed: <strong>{business.completedOrders}</strong> · Cancelled: <strong>{business.cancelledOrders}</strong></p>
              <p>Active Categories: <strong>{business.ordersByCategory.length}</strong></p>
              <p>Fulfilment Modes: <strong>{business.ordersByFulfilmentMode.map((m) => `${m.fulfilmentMode}(${m.sellerOrdersCount})`).join(', ') || 'None'}</strong></p>
            </div>
          ) : (
            <p className="text-xs text-[#526475]">No order data yet.</p>
          )}
        </div>

        <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-[#173B57]">Delivery &amp; Courier Report</h3>
          {delivery ? (
            <div className="text-xs space-y-1 text-[#243748]">
              <p>Local Jobs: <strong>{delivery.localDelivery.totalJobs}</strong> (Delivered: {delivery.localDelivery.deliveredJobs}, Failed: {delivery.localDelivery.failedJobs})</p>
              <p>Local Success Rate: <strong>{delivery.localDelivery.successRatePercent ?? 'N/A'}%</strong></p>
              <p>Courier Shipments: <strong>{delivery.thirdPartyCourier.totalShipments}</strong> (RTO: {delivery.thirdPartyCourier.rtoShipments})</p>
            </div>
          ) : (
            <p className="text-xs text-[#526475]">No delivery data yet.</p>
          )}
        </div>

        <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 space-y-2">
          <h3 className="text-sm font-bold text-[#173B57]">Financial Reconciliation Report</h3>
          {financial ? (
            <div className="text-xs space-y-1 text-[#243748]">
              <p>Expected COD: <strong>{formatPaise(financial.reconciliationSummary.totalExpectedCodMinor)}</strong></p>
              <p>Ops Verified COD: <strong>{formatPaise(financial.reconciliationSummary.totalOpsVerifiedMinor)}</strong></p>
              <p>Courier COD Outstanding: <strong>{formatPaise(financial.courierCodSummary.outstandingTotalMinor)}</strong></p>
              <p>Refunds Completed: <strong>{formatPaise(financial.reconciliationSummary.totalRefundsCompletedMinor)}</strong></p>
            </div>
          ) : (
            <p className="text-xs text-[#526475]">
              {canFinance ? 'Loading financial report...' : 'FINANCE_LEDGER_READ permission required.'}
            </p>
          )}
        </div>
      </div>

      {csvPreview ? (
        <pre className="max-h-48 overflow-auto rounded-xl border border-[#DCE3EB] bg-[#F5F7FA] p-3 text-[11px] text-[#173B57]">
          {csvPreview}
        </pre>
      ) : null}
    </section>
  );
}
