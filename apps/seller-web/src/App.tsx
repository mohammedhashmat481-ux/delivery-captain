import React, { useCallback, useEffect, useState } from 'react';
import { BusinessCategory, SellerBusinessType, SellerDocumentType } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import {
  ApiClientError,
  CategoryItem,
  InventoryItem,
  InventoryMovementItem,
  ProductItem,
  sellerApi,
  SellerBranchItem,
  SellerCourierCodItem,
  SellerDashboardData,
  SellerDeliveryJobRecord,
  SellerDocumentItem,
  SellerFinanceAdjustmentItem,
  SellerFinancePayableItem,
  SellerFinanceSettlementItem,
  SellerFinanceSummary,
  SellerHubConsignmentItem,
  SellerOrderRecord,
  SellerPickupItem,
  SellerProfileData,
  SellerSession,
  SellerShipmentItem,
  SellerShippingExceptionItem,
  SellerShippingQuoteItem,
  SellerStaffItem,
} from './api/sellerApi';
import { OrdersPanel } from './components/OrdersPanel';
import { SellerDeliveryPanel } from './components/SellerDeliveryPanel';
import { SellerFinancePanel } from './components/SellerFinancePanel';
import { SellerHubPanel } from './components/SellerHubPanel';
import { SellerShippingPanel } from './components/SellerShippingPanel';
import {
  BranchesPanel,
  BusinessProfilePanel,
  CataloguePanel,
  DashboardPanel,
  InventoryPanel,
  StaffPanel,
  StatusBadge,
  VariantsPanel,
  VerificationPanel,
} from './components/SellerPanels';

type SellerSection =
  | 'dashboard'
  | 'orders'
  | 'deliveries'
  | 'shipping'
  | 'hub'
  | 'finance'
  | 'business'
  | 'verification'
  | 'branches'
  | 'staff'
  | 'catalogue'
  | 'categories'
  | 'variants'
  | 'inventory'
  | 'account';

const NAV_ITEMS: Array<{ id: SellerSection; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'orders', label: 'Orders & Fulfilment' },
  { id: 'deliveries', label: 'Delivery Tracking' },
  { id: 'shipping', label: 'Third-Party Shipping' },
  { id: 'hub', label: 'Hub Consignments' },
  { id: 'finance', label: 'Finance & Settlements' },
  { id: 'business', label: 'My Business' },
  { id: 'verification', label: 'Verification' },
  { id: 'branches', label: 'Stores & Branches' },
  { id: 'staff', label: 'Staff & Permissions' },
  { id: 'catalogue', label: 'Product Catalogue' },
  { id: 'categories', label: 'Categories' },
  { id: 'variants', label: 'Product Variants' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'account', label: 'Account Settings' },
];

export function App({ initialSession = null }: { initialSession?: SellerSession | null } = {}) {
  const [session, setSession] = useState<SellerSession | null>(initialSession);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [section, setSection] = useState<SellerSection>('dashboard');

  // Auth form state
  const [identifier, setIdentifier] = useState('seller.a@deliverycaptain.local');
  const [password, setPassword] = useState('');
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regOwnerName, setRegOwnerName] = useState('');
  const [regPhone, setRegPhone] = useState('+919876543210');
  const [regAddress, setRegAddress] = useState('');
  const [regCity, setRegCity] = useState('Ballari');
  const [regPincode, setRegPincode] = useState('583101');
  const [regBusinessType, setRegBusinessType] = useState<SellerBusinessType>(
    SellerBusinessType.KIRANA_LOCAL_STORE,
  );
  const [regCategory, setRegCategory] = useState<BusinessCategory>(BusinessCategory.GROCERY);

  // Operational state
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [dashboard, setDashboard] = useState<SellerDashboardData | null>(null);
  const [profile, setProfile] = useState<SellerProfileData | null>(null);
  const [documents, setDocuments] = useState<SellerDocumentItem[]>([]);
  const [docReqs, setDocReqs] = useState<{ required: SellerDocumentType[]; optional: SellerDocumentType[] }>({
    required: [],
    optional: [],
  });
  const [branches, setBranches] = useState<SellerBranchItem[]>([]);
  const [staff, setStaff] = useState<SellerStaffItem[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<InventoryMovementItem[]>([]);
  const [orders, setOrders] = useState<SellerOrderRecord[]>([]);
  const [deliveryJobs, setDeliveryJobs] = useState<SellerDeliveryJobRecord[]>([]);
  const [financeSummary, setFinanceSummary] = useState<SellerFinanceSummary | null>(null);
  const [financePayables, setFinancePayables] = useState<SellerFinancePayableItem[]>([]);
  const [financeAdjustments, setFinanceAdjustments] = useState<SellerFinanceAdjustmentItem[]>([]);
  const [financeSettlements, setFinanceSettlements] = useState<SellerFinanceSettlementItem[]>([]);
  const [shipments, setShipments] = useState<SellerShipmentItem[]>([]);
  const [pickups, setPickups] = useState<SellerPickupItem[]>([]);
  const [shippingExceptions, setShippingExceptions] = useState<SellerShippingExceptionItem[]>([]);
  const [courierCodAccounts, setCourierCodAccounts] = useState<SellerCourierCodItem[]>([]);
  const [shippingQuotes, setShippingQuotes] = useState<SellerShippingQuoteItem[]>([]);
  const [hubConsignments, setHubConsignments] = useState<SellerHubConsignmentItem[]>([]);

  const handleApiError = (err: unknown) => {
    const msg = err instanceof ApiClientError || err instanceof Error ? err.message : 'Operation failed.';
    setFeedback({ tone: 'error', message: msg });
  };

  const refreshAll = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [dash, prof, cats] = await Promise.all([
        sellerApi.getDashboard(token),
        sellerApi.getProfile(token),
        sellerApi.listCategories(),
      ]);
      setDashboard(dash);
      setProfile(prof.profile);
      setDocuments(prof.documents);
      setDocReqs(prof.documentRequirements);
      setCategories(cats.categories);

      const [br, st, pr, inv, mov, ord, dlv, fSum, fPay, fSet, shp, pk, sEx, sCod, hubRes] =
        await Promise.allSettled([
          sellerApi.listBranches(token),
          sellerApi.listStaff(token),
          sellerApi.listProducts(token),
          sellerApi.listInventory(token),
          sellerApi.listMovements(token),
          sellerApi.listOrders(token),
          sellerApi.listDeliveryJobs(token),
          sellerApi.getFinanceSummary(token),
          sellerApi.listFinancePayables(token),
          sellerApi.listFinanceSettlements(token),
          sellerApi.listShipments(token),
          sellerApi.listPickups(token),
          sellerApi.listShippingExceptions(token),
          sellerApi.listSellerCourierCod(token),
          sellerApi.listHubConsignments(token),
        ]);
      if (br.status === 'fulfilled') setBranches(br.value.branches);
      if (st.status === 'fulfilled') setStaff(st.value.staff);
      if (pr.status === 'fulfilled') setProducts(pr.value.products);
      if (inv.status === 'fulfilled') setInventory(inv.value.inventory);
      if (mov.status === 'fulfilled') setMovements(mov.value.movements);
      if (ord.status === 'fulfilled') setOrders(ord.value.items);
      if (dlv.status === 'fulfilled') setDeliveryJobs(dlv.value.items);
      if (fSum.status === 'fulfilled') setFinanceSummary(fSum.value);
      if (fPay.status === 'fulfilled') {
        setFinancePayables(fPay.value.items);
        setFinanceAdjustments(fPay.value.adjustments);
      }
      if (fSet.status === 'fulfilled') setFinanceSettlements(fSet.value.items);
      if (shp.status === 'fulfilled') setShipments(shp.value.items);
      if (pk.status === 'fulfilled') setPickups(pk.value.items);
      if (sEx.status === 'fulfilled') setShippingExceptions(sEx.value.items);
      if (sCod.status === 'fulfilled') setCourierCodAccounts(sCod.value.items);
      if (hubRes.status === 'fulfilled') setHubConsignments(hubRes.value.consignments);
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.accessToken) {
      void refreshAll(session.accessToken);
    }
  }, [session?.accessToken, refreshAll]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setLoading(true);
    try {
      const data = await sellerApi.login(identifier, password);
      setSession(data);
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setLoading(true);
    try {
      await sellerApi.registerSeller({
        businessName: regBusinessName,
        ownerName: regOwnerName,
        primaryPhoneE164: regPhone,
        email: identifier,
        password,
        businessType: regBusinessType,
        primaryCategory: regCategory,
        preferredCategories: [regCategory],
        businessAddressLine1: regAddress,
        city: regCity,
        stateCode: 'KA',
        pincode: regPincode,
        countryCode: 'IN',
        submitImmediately: false,
      });
      setFeedback({ tone: 'success', message: 'Seller application registered! You can now sign in.' });
      setAuthMode('login');
    } catch (err) {
      handleApiError(err);
    } finally {
      setLoading(false);
    }
  };

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: dcColors.softGrey }}>
        <div className="w-full max-w-lg bg-white rounded-xl border border-[#DCE3EB] p-7 shadow-xs space-y-5">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold" style={{ color: dcColors.navy }}>
              DeliveryCaptain Seller Panel
            </h1>
            <p className="text-sm text-[#526475]">
              {authMode === 'login'
                ? 'Sign in to manage your store, catalogue, and branch inventory.'
                : 'Register your business on DeliveryCaptain (GST optional).'}
            </p>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className="flex-1 min-h-[40px] rounded-lg text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: authMode === 'login' ? dcColors.navy : dcColors.softGrey,
                color: authMode === 'login' ? dcColors.white : dcColors.navy,
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className="flex-1 min-h-[40px] rounded-lg text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: authMode === 'register' ? dcColors.navy : dcColors.softGrey,
                color: authMode === 'register' ? dcColors.white : dcColors.navy,
              }}
            >
              New Seller Registration
            </button>
          </div>

          {feedback && (
            <div
              role="alert"
              className="p-3 rounded-lg text-sm font-medium"
              style={{
                backgroundColor: feedback.tone === 'error' ? dcColors.dangerSoft : dcColors.successSoft,
                color: feedback.tone === 'error' ? dcColors.danger : dcColors.success,
              }}
            >
              {feedback.message}
            </div>
          )}

          {authMode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[#173B57] mb-1" htmlFor="seller-id">
                  Email or Phone
                </label>
                <input
                  id="seller-id"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 rounded-[10px] border border-[#DCE3EB] text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-[#173B57] mb-1" htmlFor="seller-pw">
                  Password
                </label>
                <input
                  id="seller-pw"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 rounded-[10px] border border-[#DCE3EB] text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] rounded-[10px] font-semibold text-white text-sm cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: dcColors.coral }}
              >
                {loading ? 'Signing In...' : 'Sign In to Seller Panel'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <input value={regBusinessName} onChange={(e) => setRegBusinessName(e.target.value)} placeholder="Business Name" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
              <input value={regOwnerName} onChange={(e) => setRegOwnerName(e.target.value)} placeholder="Owner Name" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
              <input type="email" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="Business Email" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
              <input value={regPhone} onChange={(e) => setRegPhone(e.target.value)} placeholder="Phone (+91...)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Strong Password (10+ chars)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm sm:col-span-2" />
              <select value={regBusinessType} onChange={(e) => setRegBusinessType(e.target.value as SellerBusinessType)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
                {Object.values(SellerBusinessType).map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <select value={regCategory} onChange={(e) => setRegCategory(e.target.value as BusinessCategory)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
                {Object.values(BusinessCategory).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <input value={regAddress} onChange={(e) => setRegAddress(e.target.value)} placeholder="Business Address" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm sm:col-span-2" />
              <input value={regCity} onChange={(e) => setRegCity(e.target.value)} placeholder="City" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
              <input value={regPincode} onChange={(e) => setRegPincode(e.target.value)} placeholder="PIN Code" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
              <button
                type="submit"
                disabled={loading}
                className="sm:col-span-2 min-h-[44px] rounded-[10px] font-semibold text-white text-sm cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: dcColors.coral }}
              >
                {loading ? 'Submitting...' : 'Create Seller Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const runAction = async (fn: () => Promise<void>, successMessage: string) => {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ tone: 'success', message: successMessage });
      await refreshAll(session.accessToken);
    } catch (err) {
      handleApiError(err);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row" style={{ backgroundColor: dcColors.softGrey }}>
      <aside className="w-full lg:w-64 text-white p-5 flex flex-col justify-between shrink-0" style={{ backgroundColor: dcColors.navy }}>
        <div className="space-y-5">
          <div>
            <div className="text-lg font-bold tracking-tight">DeliveryCaptain</div>
            <div className="text-xs text-white/75">Seller Management Panel</div>
          </div>
          <nav aria-label="Seller navigation" className="space-y-1 text-sm">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setFeedback(null);
                }}
                className={`w-full text-left px-3.5 py-2.5 rounded-[10px] font-medium cursor-pointer transition-colors ${
                  section === item.id ? 'bg-[#FF7043] text-white' : 'text-white/80 hover:bg-white/10'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
        <button
          type="button"
          onClick={() => {
            if (session?.refreshToken) {
              void fetch(
                `${((typeof import.meta !== 'undefined' && import.meta.env?.VITE_DC_API_URL) || '/api/dc/v1').replace(/\/+$/, '')}/auth/logout`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ refreshToken: session.refreshToken }),
                },
              ).catch(() => undefined);
            }
            setSession(null);
          }}
          className="mt-6 min-h-[44px] px-4 rounded-[10px] border border-white/25 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
        >
          Sign Out ({session.user.fullName})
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

        {section === 'dashboard' && <DashboardPanel dashboard={dashboard} loading={loading} />}
        {section === 'orders' && (
          <OrdersPanel
            orders={orders}
            onAccept={(orderId, mins) =>
              runAction(async () => {
                await sellerApi.acceptOrder(session.accessToken, orderId, mins);
              }, 'Order accepted and inventory reservation confirmed.')
            }
            onReject={(orderId, reason) =>
              runAction(async () => {
                await sellerApi.rejectOrder(session.accessToken, orderId, reason);
              }, 'Order rejected and inventory reservation released.')
            }
            onMarkPreparing={(orderId, mins) =>
              runAction(async () => {
                await sellerApi.markOrderPreparing(session.accessToken, orderId, mins);
              }, 'Order marked as PREPARING.')
            }
            onMarkPacked={(orderId) =>
              runAction(async () => {
                await sellerApi.markOrderPacked(session.accessToken, orderId);
              }, 'Order marked as PACKED.')
            }
            onMarkReady={(orderId) =>
              runAction(async () => {
                await sellerApi.markOrderReady(session.accessToken, orderId);
              }, 'Order marked READY FOR PICKUP.')
            }
            onUpdatePrep={(orderId, mins) =>
              runAction(async () => {
                await sellerApi.updatePrepEstimate(session.accessToken, orderId, mins);
              }, 'Preparation time estimate updated.')
            }
            onCancel={(orderId, reason) =>
              runAction(async () => {
                await sellerApi.cancelOrder(session.accessToken, orderId, reason);
              }, 'Order cancelled and inventory restored.')
            }
          />
        )}
        {section === 'deliveries' && <SellerDeliveryPanel deliveryJobs={deliveryJobs} />}
        {section === 'hub' && (
          <SellerHubPanel
            consignments={hubConsignments}
            onMarkReady={(consignmentId) =>
              void runAction(async () => {
                await sellerApi.markHubConsignmentReady(session.accessToken, consignmentId);
              }, 'Hub consignment marked READY FOR PICKUP.')
            }
          />
        )}
        {section === 'business' && (
          <BusinessProfilePanel
            profile={profile}
            onSave={(payload) =>
              runAction(async () => {
                await sellerApi.updateProfile(session.accessToken, payload);
              }, 'Business profile updated.')
            }
          />
        )}
        {section === 'verification' && (
          <VerificationPanel
            profile={profile}
            documents={documents}
            requiredDocs={docReqs.required}
            optionalDocs={docReqs.optional}
            onUploadDoc={(payload) =>
              runAction(async () => {
                await sellerApi.submitDocument(session.accessToken, payload);
              }, 'Verification document recorded in private KYC storage.')
            }
            onSubmitReview={() =>
              runAction(async () => {
                await sellerApi.submitOnboarding(session.accessToken);
              }, 'Application submitted to DeliveryCaptain Operations for review.')
            }
          />
        )}
        {section === 'branches' && (
          <BranchesPanel
            branches={branches}
            onCreate={(payload) =>
              runAction(async () => {
                await sellerApi.createBranch(session.accessToken, payload);
              }, 'Store branch created.')
            }
            onToggle={(branchId, activate) =>
              runAction(async () => {
                await sellerApi.toggleBranch(session.accessToken, branchId, activate);
              }, activate ? 'Branch activated.' : 'Branch deactivated.')
            }
          />
        )}
        {section === 'staff' && (
          <StaffPanel
            staff={staff}
            branches={branches}
            onCreate={(payload) =>
              runAction(async () => {
                await sellerApi.createStaff(session.accessToken, payload);
              }, 'Staff member added.')
            }
            onDeactivate={(staffId) =>
              runAction(async () => {
                await sellerApi.deactivateStaff(session.accessToken, staffId);
              }, 'Staff member deactivated.')
            }
          />
        )}
        {section === 'shipping' && (
          <SellerShippingPanel
            shipments={shipments}
            pickups={pickups}
            exceptions={shippingExceptions}
            courierCodAccounts={courierCodAccounts}
            quotes={shippingQuotes}
            onCheckQuotes={async (payload) => {
              try {
                const res = await sellerApi.requestShippingQuotes(session.accessToken, {
                  ...payload,
                  lengthCm: 25,
                  widthCm: 18,
                  heightCm: 10,
                  declaredValueMinor: '100000',
                  codAmountMinor: payload.isCod ? '100000' : '0',
                });
                setShippingQuotes(res.quotes);
              } catch (err) {
                handleApiError(err);
              }
            }}
            onPrepareParcel={(payload) =>
              runAction(async () => {
                await sellerApi.upsertParcel(session.accessToken, {
                  ...payload,
                  packageCount: 1,
                  shipmentCategory: 'GENERAL_RETAIL',
                });
              }, 'Parcel details saved and packing confirmed.')
            }
            onDownloadLabel={(shipmentId) =>
              runAction(async () => {
                const lbl = await sellerApi.getShipmentLabel(session.accessToken, shipmentId);
                setFeedback({
                  tone: 'success',
                  message: `Private label authorized (${lbl.bucket}/${lbl.objectKey}).`,
                });
              }, 'Private shipping label link generated.')
            }
            onRequestPickup={(shipmentId) =>
              runAction(async () => {
                const start = new Date(Date.now() + 3600_000).toISOString();
                const end = new Date(Date.now() + 7200_000).toISOString();
                await sellerApi.schedulePickup(session.accessToken, shipmentId, {
                  scheduledWindowStart: start,
                  scheduledWindowEnd: end,
                  idempotencyKey: `seller-pkp-${shipmentId}-${Date.now()}`,
                });
              }, 'Mock courier pickup requested.')
            }
          />
        )}
        {section === 'finance' && (
          <SellerFinancePanel
            summary={financeSummary}
            payables={financePayables}
            adjustments={financeAdjustments}
            settlements={financeSettlements}
            onDownloadStatement={async () => {
              try {
                const csv = await sellerApi.downloadFinanceStatementCsv(session.accessToken);
                if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'deliverycaptain-seller-statement.csv';
                  a.click();
                  URL.revokeObjectURL(url);
                }
                setFeedback({ tone: 'success', message: 'Seller statement CSV downloaded.' });
              } catch (err) {
                handleApiError(err);
              }
            }}
          />
        )}
        {section === 'catalogue' && (
          <CataloguePanel
            products={products}
            categories={categories}
            onCreate={(payload) =>
              runAction(async () => {
                await sellerApi.createProduct(session.accessToken, payload);
              }, 'Product created in DRAFT status.')
            }
            onSubmitForReview={(productId) =>
              runAction(async () => {
                await sellerApi.submitProduct(session.accessToken, productId);
              }, 'Product submitted for catalogue review.')
            }
            onArchive={(productId) =>
              runAction(async () => {
                await sellerApi.archiveProduct(session.accessToken, productId);
              }, 'Product archived.')
            }
            onSearch={async (search, status) => {
              try {
                const res = await sellerApi.listProducts(session.accessToken, { search, status });
                setProducts(res.products);
              } catch (err) {
                handleApiError(err);
              }
            }}
          />
        )}
        {section === 'categories' && (
          <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 space-y-3">
            <h2 className="text-lg font-bold text-[#173B57]">Marketplace Categories ({categories.length})</h2>
            <p className="text-sm text-[#526475]">Managed globally by DeliveryCaptain Operations. Select permitted categories when creating products.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {categories.map((c) => (
                <div key={c.id} className="p-4 rounded-xl border border-[#DCE3EB] bg-[#F5F7FA]">
                  <div className="font-semibold text-[#173B57]">{c.name}</div>
                  <div className="text-xs text-[#526475] mt-1">{c.marketplaceVertical} • slug: {c.slug}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        {section === 'variants' && (
          <VariantsPanel
            products={products}
            onAddVariant={(productId, payload) =>
              runAction(async () => {
                await sellerApi.createVariant(session.accessToken, productId, payload);
              }, 'Product variant added.')
            }
          />
        )}
        {section === 'inventory' && (
          <InventoryPanel
            branches={branches}
            products={products}
            inventory={inventory}
            movements={movements}
            onAdjust={(payload) =>
              runAction(async () => {
                await sellerApi.adjustInventory(session.accessToken, payload);
              }, 'Inventory adjustment recorded.')
            }
          />
        )}
        {section === 'account' && (
          <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 space-y-3">
            <h2 className="text-lg font-bold text-[#173B57]">Account Settings</h2>
            <div className="text-sm text-[#526475] space-y-1">
              <div><strong>User:</strong> {session.user.fullName}</div>
              <div><strong>Email:</strong> {session.user.email ?? '—'}</div>
              <div><strong>Seller Tenant:</strong> <code>{session.user.sellerId ?? 'unassigned'}</code></div>
              <div><strong>Roles:</strong> {session.user.roles.join(', ')}</div>
            </div>
            <StatusBadge label={profile?.onboardingStatus ?? 'ACTIVE'} tone="navy" />
          </div>
        )}
      </main>
    </div>
  );
}
