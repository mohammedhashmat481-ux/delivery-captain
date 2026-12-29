import React, { useCallback, useEffect, useState } from 'react';
import {
  AccountStatus,
  RoleCode,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
} from '@dc/shared-types';
import {
  AdminAuditLogItem,
  AdminCustomerDetail,
  AdminCustomerItem,
  AdminDirectoryUserItem,
  AdminPlatformNotificationItem,
  AdminRoleMatrixItem,
  AdminSupportCaseItem,
  opsApi,
} from '../api/opsApi';

/* ============================================================================
 * 1. Customer Management Workspace
 * ============================================================================ */

export function AdminCustomersPanel({
  token,
  mfaVerified,
  initialCustomers = [],
}: {
  token: string;
  mfaVerified: boolean;
  initialCustomers?: AdminCustomerItem[];
}) {
  const [customers, setCustomers] = useState<AdminCustomerItem[]>(initialCustomers);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AdminCustomerDetail | null>(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await opsApi.listCustomers(token, { search: search || undefined });
    setCustomers(res.customers);
  }, [token, search]);

  useEffect(() => {
    if (initialCustomers.length === 0 && token) void load();
  }, [initialCustomers.length, token, load]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-[#173B57]">Customer Management</h2>
          <p className="text-xs text-[#526475]">
            Search customers, inspect order/payment/cancellation history, and manage account status
            (passwords, OTPs &amp; tokens are never exposed).
          </p>
        </div>
        <div className="flex gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email or phone"
            className="rounded-lg border border-[#DCE3EB] bg-white px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg bg-[#173B57] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Search
          </button>
        </div>
      </div>

      {msg ? <div className="rounded-xl bg-[#E9F7F0] p-3 text-xs text-[#173B57]">{msg}</div> : null}

      <div className="rounded-xl border border-[#DCE3EB] bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F5F7FA] text-[#526475] uppercase">
            <tr>
              <th className="p-3">Customer</th>
              <th className="p-3">Contact</th>
              <th className="p-3">Status</th>
              <th className="p-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE3EB]">
            {customers.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-5 text-center text-[#526475]">
                  No customer records matched.
                </td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-semibold text-[#173B57]">{c.fullName}</td>
                  <td className="p-3">{c.email ?? c.phoneE164 ?? '—'}</td>
                  <td className="p-3">{c.status}</td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => void opsApi.getCustomerDetail(token, c.id).then(setSelected)}
                      className="rounded-lg border border-[#173B57] px-2.5 py-1 font-semibold text-[#173B57] cursor-pointer"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selected ? (
        <div className="rounded-xl border border-[#DCE3EB] bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#173B57]">{selected.customer.fullName}</h3>
              <p className="text-xs text-[#526475]">
                Status: <strong>{selected.customer.status}</strong> · Orders:{' '}
                <strong>{selected.orderSummary.totalOrders}</strong> (Cancelled:{' '}
                {selected.orderSummary.cancelledOrders}) · Support Cases:{' '}
                {selected.supportCases.length}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Audit reason (5+ chars)"
                className="rounded-lg border border-[#DCE3EB] px-2.5 py-1.5"
              />
              <button
                type="button"
                disabled={!mfaVerified || reason.trim().length < 5}
                onClick={async () => {
                  const next =
                    selected.customer.status === AccountStatus.ACTIVE
                      ? AccountStatus.SUSPENDED
                      : AccountStatus.ACTIVE;
                  await opsApi.updateCustomerStatus(token, selected.customer.id, {
                    status: next,
                    reason,
                  });
                  setMsg(`Customer status updated to ${next} (audited).`);
                  setReason('');
                  await load();
                  setSelected(await opsApi.getCustomerDetail(token, selected.customer.id));
                }}
                className="rounded-lg bg-[#FF7043] px-3 py-1.5 font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {selected.customer.status === AccountStatus.ACTIVE
                  ? 'Suspend Account (MFA)'
                  : 'Reactivate Account (MFA)'}
              </button>
            </div>
          </div>
          {selected.addressesAuthorized && selected.addresses.length > 0 ? (
            <div className="text-xs text-[#243748]">
              <strong>Saved Addresses:</strong>{' '}
              {selected.addresses.map((a) => `${a.label} (${a.city} ${a.pincode})`).join(' · ')}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/* ============================================================================
 * 2. Support & Dispute Case Management Workspace
 * ============================================================================ */

export function AdminSupportCasesPanel({
  token,
  initialCases = [],
}: {
  token: string;
  initialCases?: AdminSupportCaseItem[];
}) {
  const [cases, setCases] = useState<AdminSupportCaseItem[]>(initialCases);
  const [category, setCategory] = useState<SupportCaseCategory>(
    SupportCaseCategory.CUSTOMER_COMPLAINT,
  );
  const [priority, setPriority] = useState<SupportCasePriority>(SupportCasePriority.MEDIUM);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [orderGroupId, setOrderGroupId] = useState('');

  const load = useCallback(async () => {
    const res = await opsApi.listSupportCases(token);
    setCases(res.cases);
  }, [token]);

  useEffect(() => {
    if (initialCases.length === 0 && token) void load();
  }, [initialCases.length, token, load]);

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-[#173B57]">Support &amp; Dispute Management</h2>
        <p className="text-xs text-[#526475]">
          Central case tracker for customer, order, delivery, seller, rider, courier, COD &amp;
          refund disputes (no external live messaging channels simulated).
        </p>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await opsApi.createSupportCase(token, {
            category,
            priority,
            subject,
            description,
            orderGroupId: orderGroupId || undefined,
          });
          setSubject('');
          setDescription('');
          setOrderGroupId('');
          await load();
        }}
        className="grid gap-3 rounded-xl border border-[#DCE3EB] bg-white p-4 sm:grid-cols-3 text-xs"
      >
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as SupportCaseCategory)}
          className="rounded-lg border border-[#DCE3EB] px-2.5 py-2"
        >
          {Object.values(SupportCaseCategory).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as SupportCasePriority)}
          className="rounded-lg border border-[#DCE3EB] px-2.5 py-2"
        >
          {Object.values(SupportCasePriority).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <input
          value={orderGroupId}
          onChange={(e) => setOrderGroupId(e.target.value)}
          placeholder="Order Group ID (optional)"
          className="rounded-lg border border-[#DCE3EB] px-2.5 py-2"
        />
        <input
          required
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Case subject"
          className="rounded-lg border border-[#DCE3EB] px-2.5 py-2 sm:col-span-3"
        />
        <textarea
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Detailed dispute or complaint summary"
          rows={2}
          className="rounded-lg border border-[#DCE3EB] px-2.5 py-2 sm:col-span-3"
        />
        <button
          type="submit"
          className="rounded-lg bg-[#173B57] px-4 py-2 font-semibold text-white sm:col-span-3 cursor-pointer"
        >
          Open Support / Dispute Case
        </button>
      </form>

      <div className="space-y-2.5">
        {cases.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DCE3EB] bg-white p-6 text-center text-xs text-[#526475]">
            No open support or dispute cases.
          </div>
        ) : (
          cases.map((c) => (
            <div key={c.id} className="rounded-xl border border-[#DCE3EB] bg-white p-4 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-[#173B57]">
                  {c.caseCode} — {c.subject}
                </strong>
                <span className="rounded-full bg-[#EBF1F6] px-2.5 py-0.5 font-bold text-[#173B57]">
                  {c.status} · {c.priority}
                </span>
              </div>
              <p className="text-[#526475]">{c.description}</p>
              <div className="flex gap-2 pt-1">
                {c.status !== SupportCaseStatus.RESOLVED ? (
                  <button
                    type="button"
                    onClick={() =>
                      void opsApi
                        .updateSupportCase(token, c.id, {
                          status: SupportCaseStatus.RESOLVED,
                          resolutionSummary: 'Resolved by Operations',
                        })
                        .then(load)
                    }
                    className="rounded-lg bg-[#249B65] px-3 py-1 font-semibold text-white cursor-pointer"
                  >
                    Mark Resolved
                  </button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

/* ============================================================================
 * 3. Notification Oversight, Admin Users & RBAC, Audit Log Explorer
 * ============================================================================ */

export function AdminNotificationsMonitorPanel({
  token,
  initialItems = [],
}: {
  token: string;
  initialItems?: AdminPlatformNotificationItem[];
}) {
  const [items, setItems] = useState<AdminPlatformNotificationItem[]>(initialItems);
  const [notice, setNotice] = useState(
    'Read-only notification monitor. Real SMS, email, WhatsApp, and FCM resends are disabled in local development.',
  );

  useEffect(() => {
    if (initialItems.length === 0 && token) {
      void opsApi.listPlatformNotifications(token).then((res) => {
        setItems(res.notifications);
        setNotice(res.liveResendDisabledNotice);
      });
    }
  }, [initialItems.length, token]);

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-[#173B57]">Central Notification Oversight</h2>
        <p className="text-xs text-[#526475]">{notice}</p>
      </div>
      <div className="rounded-xl border border-[#DCE3EB] bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F5F7FA] text-[#526475] uppercase">
            <tr>
              <th className="p-3">Category</th>
              <th className="p-3">Recipient Ref</th>
              <th className="p-3">Channel</th>
              <th className="p-3">Status</th>
              <th className="p-3">Title</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE3EB]">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-5 text-center text-[#526475]">
                  No notification records yet.
                </td>
              </tr>
            ) : (
              items.map((n) => (
                <tr key={n.id}>
                  <td className="p-3 font-semibold text-[#173B57]">{n.category}</td>
                  <td className="p-3 font-mono">{n.recipientUserId}</td>
                  <td className="p-3">{n.channel}</td>
                  <td className="p-3">{n.status}</td>
                  <td className="p-3">{n.title}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function AdminUsersRbacPanel({
  token,
  mfaVerified,
  initialRoles = [],
  initialAdmins = [],
}: {
  token: string;
  mfaVerified: boolean;
  initialRoles?: AdminRoleMatrixItem[];
  initialAdmins?: AdminDirectoryUserItem[];
}) {
  const [roles, setRoles] = useState<AdminRoleMatrixItem[]>(initialRoles);
  const [admins, setAdmins] = useState<AdminDirectoryUserItem[]>(initialAdmins);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [rRes, aRes] = await Promise.all([
      opsApi.listRolesMatrix(token),
      opsApi.listAdminUsers(token),
    ]);
    setRoles(rRes.roles);
    setAdmins(aRes.adminUsers);
  }, [token]);

  useEffect(() => {
    if (initialRoles.length === 0 && token) void load();
  }, [initialRoles.length, token, load]);

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-[#173B57]">Admin Users &amp; RBAC Governance</h2>
        <p className="text-xs text-[#526475]">
          Granular role-to-permission enforcement (Super Admin, Operations, Seller Approval,
          Dispatch, Finance, Support, Compliance Audit Viewer). Role &amp; status mutations require
          TOTP MFA and prevent self-modification or privilege escalation.
        </p>
      </div>

      {feedback ? (
        <div className="rounded-xl bg-[#E9F7F0] p-3 text-xs text-[#173B57]">{feedback}</div>
      ) : null}

      <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 space-y-2">
        <h3 className="text-sm font-bold text-[#173B57]">Admin Accounts ({admins.length})</h3>
        {admins.map((u) => (
          <div
            key={u.id}
            className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EB]/60 pt-2 text-xs"
          >
            <div>
              <strong className="text-[#173B57]">{u.fullName}</strong> ({u.email ?? u.id}) ·{' '}
              <span className="font-semibold">{u.roles.join(', ')}</span> · {u.status}
            </div>
            <button
              type="button"
              disabled={!mfaVerified}
              onClick={async () => {
                await opsApi.assignAdminRole(token, u.id, {
                  roleCode: RoleCode.COMPLIANCE_AUDIT_VIEWER,
                  reason: 'Role review update via Operations Console',
                });
                setFeedback(`Updated role for ${u.fullName} (audited).`);
                await load();
              }}
              className="rounded-lg border border-[#173B57] px-2.5 py-1 font-semibold text-[#173B57] disabled:opacity-50 cursor-pointer"
            >
              Set Audit Viewer (MFA)
            </button>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-[#DCE3EB] bg-white p-4 space-y-2">
        <h3 className="text-sm font-bold text-[#173B57]">Backend Role-Permission Matrix</h3>
        <div className="grid gap-2 sm:grid-cols-2 text-xs">
          {roles
            .filter((r) => r.isAdminRole)
            .map((r) => (
              <div key={r.code} className="rounded-lg bg-[#F5F7FA] p-3">
                <p className="font-bold text-[#173B57]">
                  {r.name} ({r.code})
                </p>
                <p className="mt-1 text-[11px] text-[#526475]">
                  {r.permissions.length} permission(s): {r.permissions.slice(0, 6).join(', ')}
                  {r.permissions.length > 6 ? '…' : ''}
                </p>
              </div>
            ))}
        </div>
      </div>
    </section>
  );
}

export function AdminAuditLogsPanel({
  token,
  initialLogs = [],
}: {
  token: string;
  initialLogs?: AdminAuditLogItem[];
}) {
  const [logs, setLogs] = useState<AdminAuditLogItem[]>(initialLogs);
  const [actionFilter, setActionFilter] = useState('');

  const load = useCallback(async () => {
    const res = await opsApi.listAuditLogs(token, { action: actionFilter || undefined });
    setLogs(res.items);
  }, [token, actionFilter]);

  useEffect(() => {
    if (initialLogs.length === 0 && token) void load();
  }, [initialLogs.length, token, load]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-[#173B57]">Immutable Audit Log Explorer</h2>
          <p className="text-xs text-[#526475]">
            Read-only tamper-resistant record of sensitive platform operations (secrets &amp; tokens
            scrubbed automatically).
          </p>
        </div>
        <div className="flex gap-2">
          <input
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Filter by action code"
            className="rounded-lg border border-[#DCE3EB] bg-white px-3 py-2 text-xs"
          />
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg bg-[#173B57] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            Filter
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#DCE3EB] bg-white overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F5F7FA] text-[#526475] uppercase">
            <tr>
              <th className="p-3">Timestamp</th>
              <th className="p-3">Action</th>
              <th className="p-3">Actor Role</th>
              <th className="p-3">Resource</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE3EB]">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-5 text-center text-[#526475]">
                  No audit events recorded yet.
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id}>
                  <td className="p-3 font-mono text-[11px]">{l.createdAt}</td>
                  <td className="p-3 font-semibold text-[#173B57]">{l.action}</td>
                  <td className="p-3">{l.actorRole ?? 'SYSTEM'}</td>
                  <td className="p-3">
                    {l.resourceType} ({l.resourceId})
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
