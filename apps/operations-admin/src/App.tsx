import React, { useCallback, useEffect, useState } from 'react';
import { PermissionCode } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import {
  AdminCategoryItem,
  AdminDeliveryJobItem,
  AdminOrderGroupItem,
  AdminProductItem,
  AdminRiderItem,
  AdminSellerItem,
  opsApi,
  OpsSession,
} from './api/opsApi';
import { AdminCourierWorkspace } from './components/AdminCourierWorkspace';
import { AdminFinanceWorkspace } from './components/AdminFinanceWorkspace';
import {
  AdminAuditLogsPanel,
  AdminCustomersPanel,
  AdminNotificationsMonitorPanel,
  AdminSupportCasesPanel,
  AdminUsersRbacPanel,
} from './components/AdminGovernanceWorkspaces';
import { AdminHubOperationsWorkspace } from './components/AdminHubOperationsWorkspace';
import { AdminOrdersPanel } from './components/AdminOrdersPanel';
import {
  AdminDispatchBoardPanel,
  AdminRidersPanel,
} from './components/AdminRiderDispatchPanels';
import {
  AdminCategoriesPanel,
  AdminProductsReviewPanel,
  AdminSellersPanel,
} from './components/AdminSellerPanels';
import {
  AdminReportsAnalyticsWorkspace,
  AdminSuperDashboardPanel,
} from './components/AdminSuperDashboardAndReports';

type OpsTab =
  | 'dashboard'
  | 'customers'
  | 'sellers'
  | 'orders'
  | 'riders'
  | 'dispatch'
  | 'couriers'
  | 'hubs'
  | 'finance'
  | 'support'
  | 'notifications'
  | 'reports'
  | 'categories'
  | 'products'
  | 'rbac'
  | 'audit';

const OPS_NAV_ITEMS: Array<{
  id: OpsTab;
  label: string;
  requiredPermission: PermissionCode;
  altPermission?: PermissionCode;
}> = [
  { id: 'dashboard', label: 'Central Dashboard', requiredPermission: PermissionCode.OPS_ORDERS_READ },
  { id: 'customers', label: 'Customer Management', requiredPermission: PermissionCode.ADMIN_USERS_READ },
  { id: 'sellers', label: 'Sellers & Branches', requiredPermission: PermissionCode.OPS_SELLERS_MANAGE },
  { id: 'orders', label: 'Unified Orders & Fulfilment', requiredPermission: PermissionCode.OPS_ORDERS_READ },
  { id: 'riders', label: 'Riders & KYC Review', requiredPermission: PermissionCode.OPS_RIDERS_MANAGE },
  { id: 'dispatch', label: 'Dispatch & Local Deliveries', requiredPermission: PermissionCode.OPS_ORDERS_READ },
  {
    id: 'couriers',
    label: 'Third-Party Couriers & RTO',
    requiredPermission: PermissionCode.OPS_CARRIERS_MANAGE,
    altPermission: PermissionCode.FINANCE_COURIER_RECONCILE,
  },
  {
    id: 'hubs',
    label: 'Hubs & Consolidation (Mode C)',
    requiredPermission: PermissionCode.HUB_OPERATIONS_READ,
    altPermission: PermissionCode.HUB_ADMIN_MANAGE,
  },
  {
    id: 'finance',
    label: 'Finance, COD & Settlements',
    requiredPermission: PermissionCode.OPS_COD_VERIFY,
    altPermission: PermissionCode.FINANCE_LEDGER_READ,
  },
  { id: 'support', label: 'Support & Dispute Cases', requiredPermission: PermissionCode.SUPPORT_TICKETS_READ },
  { id: 'notifications', label: 'Notification Oversight', requiredPermission: PermissionCode.OPS_ORDERS_READ },
  { id: 'reports', label: 'Reports & CSV Export', requiredPermission: PermissionCode.OPS_ORDERS_READ },
  { id: 'categories', label: 'Global Categories', requiredPermission: PermissionCode.OPS_CATEGORIES_MANAGE },
  { id: 'products', label: 'Product Oversight', requiredPermission: PermissionCode.OPS_PRODUCTS_REVIEW },
  { id: 'rbac', label: 'Admin Users & RBAC', requiredPermission: PermissionCode.ADMIN_USERS_READ },
  { id: 'audit', label: 'Immutable Audit Logs', requiredPermission: PermissionCode.ADMIN_AUDIT_READ },
];

export function App({ initialSession = null }: { initialSession?: OpsSession | null } = {}) {
  const [session, setSession] = useState<OpsSession | null>(initialSession);
  const [tab, setTab] = useState<OpsTab>('dashboard');
  const [identifier, setIdentifier] = useState('superadmin.dev@deliverycaptain.local');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const [sellers, setSellers] = useState<AdminSellerItem[]>([]);
  const [orders, setOrders] = useState<AdminOrderGroupItem[]>([]);
  const [riders, setRiders] = useState<AdminRiderItem[]>([]);
  const [unassignedJobs, setUnassignedJobs] = useState<AdminDeliveryJobItem[]>([]);
  const [activeJobs, setActiveJobs] = useState<AdminDeliveryJobItem[]>([]);
  const [failedJobs, setFailedJobs] = useState<AdminDeliveryJobItem[]>([]);
  const [returnJobs, setReturnJobs] = useState<AdminDeliveryJobItem[]>([]);
  const [categories, setCategories] = useState<AdminCategoryItem[]>([]);
  const [products, setProducts] = useState<AdminProductItem[]>([]);

  const loadAdminData = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [sRes, oRes, rRes, uRes, aRes, fRes, retRes, cRes, pRes] = await Promise.allSettled([
        opsApi.listSellers(token),
        opsApi.listOrders(token),
        opsApi.listRiders(token),
        opsApi.listUnassignedJobs(token),
        opsApi.listDeliveriesQueue(token, 'active'),
        opsApi.listDeliveriesQueue(token, 'failed'),
        opsApi.listDeliveriesQueue(token, 'returns'),
        opsApi.listCategories(),
        opsApi.listProducts(token),
      ]);
      if (sRes.status === 'fulfilled') setSellers(sRes.value.items);
      if (oRes.status === 'fulfilled') setOrders(oRes.value.items);
      if (rRes.status === 'fulfilled') setRiders(rRes.value.items);
      if (uRes.status === 'fulfilled') setUnassignedJobs(uRes.value.items);
      if (aRes.status === 'fulfilled') setActiveJobs(aRes.value.items);
      if (fRes.status === 'fulfilled') setFailedJobs(fRes.value.items);
      if (retRes.status === 'fulfilled') setReturnJobs(retRes.value.items);
      if (cRes.status === 'fulfilled') setCategories(cRes.value.categories);
      if (pRes.status === 'fulfilled') setProducts(pRes.value.products);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.accessToken) {
      void loadAdminData(session.accessToken);
    }
  }, [session?.accessToken, loadAdminData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setLoading(true);
    try {
      const data = await opsApi.login(identifier, password, totpCode.trim() || undefined);
      setSession(data);
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Authentication failed.',
      });
    } finally {
      setLoading(false);
    }
  };

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: dcColors.softGrey }}>
        <div className="w-full max-w-md bg-white rounded-xl border border-[#DCE3EB] p-7 shadow-xs space-y-5">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold" style={{ color: dcColors.navy }}>
              DeliveryCaptain Operations Console
            </h1>
            <p className="text-sm text-[#526475]">
              Independent Operations Portal (Bellary Online Super Admin remains separate &amp; untouched).
            </p>
          </div>

          {feedback && (
            <div role="alert" className="p-3 rounded-lg bg-[#FDECEC] text-[#C62828] text-sm font-medium">
              {feedback.message}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-[#173B57]" htmlFor="ops-id">
                Admin Email
              </label>
              <input
                id="ops-id"
                type="email"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-[10px] border border-[#DCE3EB] bg-white text-sm"
                required
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-[#173B57]" htmlFor="ops-pw">
                Password
              </label>
              <input
                id="ops-pw"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-[10px] border border-[#DCE3EB] bg-white text-sm"
                required
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-[#173B57]" htmlFor="ops-totp">
                TOTP MFA Code (if enabled)
              </label>
              <input
                id="ops-totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="6-digit code"
                className="w-full min-h-[44px] px-3.5 rounded-[10px] border border-[#DCE3EB] bg-white text-sm tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded-[10px] font-semibold text-white text-sm cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: dcColors.navy }}
            >
              {loading ? 'Verifying...' : 'Sign In to Operations Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const permSet = new Set(session.user.permissions);
  const visibleNav = OPS_NAV_ITEMS.filter(
    (item) =>
      permSet.has(item.requiredPermission) ||
      (item.altPermission ? permSet.has(item.altPermission) : false),
  );
  const activeTab: OpsTab = visibleNav.some((n) => n.id === tab)
    ? tab
    : (visibleNav[0]?.id ?? tab);

  const runAdminAction = async (fn: () => Promise<void>, successMessage: string) => {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ tone: 'success', message: successMessage });
      await loadAdminData(session.accessToken);
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Admin operation failed.',
      });
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row" style={{ backgroundColor: dcColors.softGrey }}>
      <aside className="w-full lg:w-72 text-white p-5 flex flex-col justify-between shrink-0" style={{ backgroundColor: dcColors.navy }}>
        <div className="space-y-5">
          <div>
            <div className="text-lg font-bold">DeliveryCaptain Ops</div>
            <div className="text-xs text-white/75">Seller &amp; Catalogue Operations</div>
          </div>
          <nav aria-label="Operations navigation" className="space-y-1 text-sm">
            {visibleNav.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setFeedback(null);
                }}
                className={`w-full text-left px-3.5 py-2.5 rounded-[10px] font-medium cursor-pointer ${
                  activeTab === item.id ? 'bg-[#FF7043] text-white' : 'text-white/80 hover:bg-white/10'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
        <button
          type="button"
          onClick={() => setSession(null)}
          className="mt-6 min-h-[44px] px-4 rounded-[10px] border border-white/25 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
        >
          Sign Out ({session.user.roles.join(', ')})
        </button>
      </aside>

      <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full space-y-5">
        {feedback && (
          <div
            role="alert"
            className="p-3.5 rounded-xl text-sm font-medium border"
            style={{
              backgroundColor: feedback.tone === 'error' ? dcColors.dangerSoft : dcColors.successSoft,
              color: feedback.tone === 'error' ? dcColors.danger : dcColors.success,
              borderColor: dcColors.border,
            }}
          >
            {feedback.message}
          </div>
        )}

        {activeTab === 'dashboard' && (
          <AdminSuperDashboardPanel
            token={session.accessToken}
            mfaVerified={session.user.mfaVerified}
          />
        )}

        {activeTab === 'customers' && (
          <AdminCustomersPanel
            token={session.accessToken}
            mfaVerified={session.user.mfaVerified}
          />
        )}

        {activeTab === 'sellers' && (
          <AdminSellersPanel
            sellers={sellers}
            mfaVerified={session.user.mfaVerified}
            onFilter={async (onboardingStatus, search) => {
              const res = await opsApi.listSellers(session.accessToken, { onboardingStatus, search });
              setSellers(res.items);
            }}
            onDecision={(sellerId, action, reason) =>
              runAdminAction(async () => {
                await opsApi.sellerDecision(session.accessToken, sellerId, action, reason);
              }, `Seller ${action} completed and logged in audit trail.`)
            }
          />
        )}

        {activeTab === 'orders' && (
          <AdminOrdersPanel
            orders={orders}
            onFilter={async (filters) => {
              const res = await opsApi.listOrders(session.accessToken, filters);
              setOrders(res.items);
            }}
            onSimulateCarrierEvent={(orderGroupId, shipmentId, status) =>
              runAdminAction(async () => {
                await opsApi.simulateCarrierEvent(session.accessToken, orderGroupId, shipmentId, status);
              }, `Mock carrier event ${status} recorded (COD remittance remains unverified until bank reconciliation).`)
            }
          />
        )}

        {activeTab === 'riders' && (
          <AdminRidersPanel
            riders={riders}
            mfaVerified={session.user.mfaVerified}
            onDecision={(riderId, action, reason) =>
              runAdminAction(async () => {
                await opsApi.riderDecision(session.accessToken, riderId, action, reason);
              }, `Rider ${action} completed and logged in audit trail.`)
            }
          />
        )}

        {activeTab === 'dispatch' && (
          <AdminDispatchBoardPanel
            unassignedJobs={unassignedJobs}
            activeJobs={activeJobs}
            failedJobs={failedJobs}
            returnJobs={returnJobs}
            riders={riders}
            onAutoAssign={(jobId) =>
              runAdminAction(async () => {
                await opsApi.assignJob(session.accessToken, jobId, { mode: 'AUTO' });
              }, 'Auto-dispatch executed.')
            }
            onManualAssign={(jobId, riderProfileId) =>
              runAdminAction(async () => {
                await opsApi.assignJob(session.accessToken, jobId, {
                  mode: 'MANUAL',
                  riderProfileId,
                });
              }, 'Rider assigned manually.')
            }
          />
        )}

        {activeTab === 'couriers' && (
          <AdminCourierWorkspace
            token={session.accessToken}
            mfaVerified={session.user.mfaVerified}
          />
        )}

        {activeTab === 'hubs' && (
          <AdminHubOperationsWorkspace
            token={session.accessToken}
            mfaVerified={session.user.mfaVerified}
          />
        )}

        {activeTab === 'finance' && (
          <AdminFinanceWorkspace
            token={session.accessToken}
            mfaVerified={session.user.mfaVerified}
            currentAdminId={session.user.id}
          />
        )}

        {activeTab === 'categories' && (
          <AdminCategoriesPanel
            categories={categories}
            onCreate={(payload) =>
              runActionOrError(
                () => opsApi.createCategory(session.accessToken, payload),
                'Global marketplace category created.',
                runAdminAction,
              )
            }
          />
        )}

        {activeTab === 'products' && (
          <AdminProductsReviewPanel
            products={products}
            onReview={(productId, action, reason) =>
              runAdminAction(async () => {
                await opsApi.reviewProduct(session.accessToken, productId, action, reason);
              }, `Product ${action} completed and logged.`)
            }
          />
        )}

        {activeTab === 'support' && <AdminSupportCasesPanel token={session.accessToken} />}

        {activeTab === 'notifications' && (
          <AdminNotificationsMonitorPanel token={session.accessToken} />
        )}

        {activeTab === 'reports' && (
          <AdminReportsAnalyticsWorkspace
            token={session.accessToken}
            permissions={session.user.permissions}
          />
        )}

        {activeTab === 'rbac' && (
          <AdminUsersRbacPanel
            token={session.accessToken}
            mfaVerified={session.user.mfaVerified}
          />
        )}

        {activeTab === 'audit' && <AdminAuditLogsPanel token={session.accessToken} />}
      </main>
    </div>
  );
}

async function runActionOrError(
  op: () => Promise<unknown>,
  message: string,
  runner: (fn: () => Promise<void>, msg: string) => Promise<void>,
) {
  await runner(async () => {
    await op();
  }, message);
}
