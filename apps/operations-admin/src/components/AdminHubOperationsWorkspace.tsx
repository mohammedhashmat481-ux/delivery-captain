import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminHubConsignmentItem,
  AdminHubDashboardData,
  AdminHubExceptionItem,
  AdminHubItem,
  AdminHubPackageItem,
  opsApi,
} from '../api/opsApi';

export function AdminHubOperationsWorkspace({
  token,
  mfaVerified,
  initialDashboard = null,
}: {
  token: string;
  mfaVerified: boolean;
  initialDashboard?: AdminHubDashboardData | null;
}) {
  const [section, setSection] = useState<
    'dashboard' | 'hubs' | 'inbound' | 'consolidation' | 'outbound' | 'exceptions'
  >('dashboard');
  const [dashboard, setDashboard] = useState<AdminHubDashboardData | null>(initialDashboard);
  const [hubs, setHubs] = useState<AdminHubItem[]>([]);
  const [consignments, setConsignments] = useState<AdminHubConsignmentItem[]>([]);
  const [packages, setPackages] = useState<AdminHubPackageItem[]>([]);
  const [exceptions, setExceptions] = useState<AdminHubExceptionItem[]>([]);

  const load = useCallback(async () => {
    const [dRes, hRes, cRes, pRes, eRes] = await Promise.allSettled([
      opsApi.getHubDashboard(token),
      opsApi.listHubs(token),
      opsApi.listHubConsignments(token),
      opsApi.listHubPackages(token),
      opsApi.listHubExceptions(token),
    ]);
    if (dRes.status === 'fulfilled') setDashboard(dRes.value);
    if (hRes.status === 'fulfilled') setHubs(hRes.value.hubs);
    if (cRes.status === 'fulfilled') setConsignments(cRes.value.consignments);
    if (pRes.status === 'fulfilled') setPackages(pRes.value.packages);
    if (eRes.status === 'fulfilled') setExceptions(eRes.value.exceptions);
  }, [token]);

  useEffect(() => {
    if (!initialDashboard && token) void load();
  }, [initialDashboard, token, load]);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-[#173B57]">
            Hub Management &amp; Consolidated Fulfilment (Mode C)
          </h1>
          <p className="text-xs text-[#526475]">
            Opt-in multi-seller consolidation. Modes A, B, and D continue operating independently.
            Hub custody does not transfer ownership or trigger settlements. MFA:{' '}
            <strong>{mfaVerified ? 'Verified' : 'Required for Hub Config'}</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg bg-[#173B57] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          Refresh Hubs
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
        {(
          [
            ['dashboard', 'Hub Dashboard'],
            ['hubs', 'Hubs & Config'],
            ['inbound', 'Inbound Consignments'],
            ['consolidation', 'Consolidation Packages'],
            ['outbound', 'Outbound Dispatch'],
            ['exceptions', 'Exceptions & Returns'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`rounded-lg px-3 py-2 cursor-pointer ${
              section === id
                ? 'bg-[#FF7043] text-white'
                : 'border border-[#DCE3EB] bg-white text-[#173B57]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {section === 'dashboard' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            ['Active / Total Hubs', dashboard ? `${dashboard.activeHubs} / ${dashboard.totalHubs}` : '0 / 0'],
            ['Inbound Consignments', dashboard?.inboundConsignments ?? 0],
            ['Awaiting Receiving', dashboard?.awaitingReceiving ?? 0],
            ['Receiving Exceptions', dashboard?.receivingExceptions ?? 0],
            ['Items Awaiting Sorting', dashboard?.itemsAwaitingSorting ?? 0],
            ['Consolidation Pending', dashboard?.consolidationPending ?? 0],
            ['Packages Dispatch-Ready', dashboard?.packagesReadyForDispatch ?? 0],
            ['Outbound Shipments', dashboard?.outboundShipments ?? 0],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-xl border border-[#DCE3EB] bg-white p-4">
              <p className="text-[11px] font-bold uppercase text-[#526475]">{label}</p>
              <p className="mt-1 text-2xl font-bold text-[#173B57] tabular-nums">{value}</p>
            </div>
          ))}
        </div>
      )}

      {section === 'hubs' && (
        <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 text-xs space-y-2">
          {hubs.length === 0 ? (
            <p className="text-[#526475]">No fulfilment hubs configured yet.</p>
          ) : (
            hubs.map((h) => (
              <div key={h.id} className="flex flex-wrap justify-between border-t border-[#DCE3EB]/60 pt-2">
                <div>
                  <strong className="text-[#173B57]">
                    {h.name} ({h.hubCode})
                  </strong>{' '}
                  · {h.city} ({h.pincode}) · Max Daily: {h.maxDailyConsignments}
                </div>
                <span className="font-bold text-[#173B57]">{h.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'inbound' && (
        <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 text-xs space-y-2">
          {consignments.length === 0 ? (
            <p className="text-[#526475]">No inbound consignments recorded.</p>
          ) : (
            consignments.map((c) => (
              <div key={c.id} className="flex flex-wrap justify-between border-t border-[#DCE3EB]/60 pt-2">
                <span>
                  <strong className="text-[#173B57]">{c.consignmentCode}</strong> · {c.category} ·{' '}
                  Custody: {c.custodyState}
                </span>
                <span className="font-bold">{c.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {(section === 'consolidation' || section === 'outbound') && (
        <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 text-xs space-y-2">
          {packages.length === 0 ? (
            <p className="text-[#526475]">No consolidation packages created yet.</p>
          ) : (
            packages.map((p) => (
              <div key={p.id} className="flex flex-wrap justify-between border-t border-[#DCE3EB]/60 pt-2">
                <span>
                  <strong className="text-[#173B57]">{p.packageCode}</strong> · Order Group:{' '}
                  {p.orderGroupId}
                </span>
                <span className="font-bold">{p.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'exceptions' && (
        <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 text-xs space-y-2">
          {exceptions.length === 0 ? (
            <p className="text-[#526475]">No open hub exceptions.</p>
          ) : (
            exceptions.map((e) => (
              <div key={e.id} className="flex flex-wrap justify-between border-t border-[#DCE3EB]/60 pt-2">
                <span>
                  <strong className="text-[#C62828]">{e.exceptionCode}</strong> ({e.exceptionType}) —{' '}
                  {e.reason}
                </span>
                <span className="font-bold">{e.status}</span>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
