import React, { useState } from 'react';
import {
  FulfilmentMode,
  InventoryMovementType,
  InventoryUnitType,
  ProductStatus,
  SellerDocumentType,
  SellerStaffRole,
} from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import {
  CategoryItem,
  formatPaiseToInr,
  InventoryItem,
  InventoryMovementItem,
  ProductItem,
  rupeesToPaiseString,
  SellerBranchItem,
  SellerDashboardData,
  SellerDocumentItem,
  SellerProfileData,
  SellerStaffItem,
} from '../api/sellerApi';

export function StatusBadge({ label, tone }: { label: string; tone?: 'navy' | 'success' | 'warning' | 'danger' | 'coral' }) {
  const styles =
    tone === 'success'
      ? { bg: dcColors.successSoft, color: dcColors.success }
      : tone === 'warning'
        ? { bg: dcColors.warningSoft, color: '#92400E' }
        : tone === 'danger'
          ? { bg: dcColors.dangerSoft, color: dcColors.danger }
          : tone === 'coral'
            ? { bg: dcColors.coralSoft, color: dcColors.coralAccessibleText }
            : { bg: dcColors.navySoft, color: dcColors.navy };
  return (
    <span
      className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold"
      style={{ backgroundColor: styles.bg, color: styles.color }}
    >
      {label}
    </span>
  );
}

export function DashboardPanel({
  dashboard,
  loading,
}: {
  dashboard: SellerDashboardData | null;
  loading: boolean;
}) {
  if (loading) {
    return <div className="p-6 bg-white rounded-xl border border-[#DCE3EB] text-sm text-[#526475]">Loading seller dashboard...</div>;
  }
  if (!dashboard) {
    return <div className="p-6 bg-white rounded-xl border border-[#DCE3EB] text-sm text-[#526475]">No dashboard data loaded yet.</div>;
  }

  const cards = [
    { label: 'Seller Approval Status', value: dashboard.onboardingStatus, color: dcColors.navy },
    { label: 'Active Branches', value: `${dashboard.metrics.activeBranches} / ${dashboard.metrics.totalBranches}`, color: dcColors.navy },
    { label: 'Total Products', value: String(dashboard.metrics.totalProducts), color: dcColors.navy },
    { label: 'Active Products', value: String(dashboard.metrics.activeProducts), color: dcColors.success },
    { label: 'Pending Approvals', value: String(dashboard.metrics.pendingProductApprovals), color: dcColors.coralAccessibleText },
    { label: 'Low Stock / Out of Stock', value: `${dashboard.metrics.lowStockItems} / ${dashboard.metrics.outOfStockItems}`, color: dashboard.metrics.outOfStockItems > 0 ? dcColors.danger : dcColors.warning },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-[#173B57]">{dashboard.displayName}</h2>
        <p className="text-sm text-[#526475]">Real-time store, catalogue, and stock overview.</p>
      </div>

      {dashboard.notifications.length > 0 && (
        <div className="space-y-2">
          {dashboard.notifications.map((n, idx) => (
            <div
              key={idx}
              role="status"
              className="p-3.5 rounded-xl border text-sm font-medium"
              style={{
                backgroundColor:
                  n.tone === 'success'
                    ? dcColors.successSoft
                    : n.tone === 'danger'
                      ? dcColors.dangerSoft
                      : n.tone === 'warning'
                        ? dcColors.warningSoft
                        : dcColors.navySoft,
                color:
                  n.tone === 'success'
                    ? dcColors.success
                    : n.tone === 'danger'
                      ? dcColors.danger
                      : n.tone === 'warning'
                        ? '#92400E'
                        : dcColors.navy,
                borderColor: dcColors.border,
              }}
            >
              {n.message}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((c) => (
          <div key={c.label} className="bg-white rounded-xl border border-[#DCE3EB] p-5">
            <div className="text-xs font-bold uppercase tracking-wide text-[#526475]">{c.label}</div>
            <div className="text-2xl font-bold mt-2" style={{ color: c.color }}>
              {c.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function BusinessProfilePanel({
  profile,
  onSave,
}: {
  profile: SellerProfileData | null;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [businessDescription, setBusinessDescription] = useState(profile?.businessDescription ?? '');
  const [city, setCity] = useState(profile?.city ?? '');
  const [pincode, setPincode] = useState(profile?.pincode ?? '');
  const [saving, setSaving] = useState(false);

  if (!profile) {
    return <div className="p-6 bg-white rounded-xl border border-[#DCE3EB] text-sm text-[#526475]">Loading business profile...</div>;
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ displayName, businessDescription, city, pincode });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#173B57]">My Business Profile</h2>
          <p className="text-sm text-[#526475]">Code: {profile.code} • Legal Name: {profile.legalName}</p>
        </div>
        <StatusBadge
          label={profile.onboardingStatus}
          tone={profile.onboardingStatus === 'APPROVED' ? 'success' : 'warning'}
        />
      </div>

      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-semibold text-[#173B57] mb-1">Display Name</label>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm"
            required
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[#173B57] mb-1">City</label>
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[#173B57] mb-1">PIN Code</label>
          <input
            value={pincode}
            onChange={(e) => setPincode(e.target.value)}
            className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[#173B57] mb-1">GSTIN (Optional — Locked After Approval)</label>
          <input
            value={profile.gstinNumber ?? 'Not provided (Optional)'}
            disabled
            className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] bg-[#F5F7FA] text-sm text-[#526475]"
          />
        </div>
        <div className="md:col-span-2">
          <label className="block text-sm font-semibold text-[#173B57] mb-1">Business Description</label>
          <textarea
            value={businessDescription}
            onChange={(e) => setBusinessDescription(e.target.value)}
            rows={3}
            className="w-full p-3 rounded-[10px] border border-[#DCE3EB] text-sm"
          />
        </div>
        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: dcColors.navy }}
          >
            {saving ? 'Saving...' : 'Save Business Details'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function VerificationPanel({
  profile,
  documents,
  requiredDocs,
  optionalDocs,
  onUploadDoc,
  onSubmitReview,
}: {
  profile: SellerProfileData | null;
  documents: SellerDocumentItem[];
  requiredDocs: SellerDocumentType[];
  optionalDocs: SellerDocumentType[];
  onUploadDoc: (payload: Record<string, unknown>) => Promise<void>;
  onSubmitReview: () => Promise<void>;
}) {
  const [docType, setDocType] = useState<SellerDocumentType>(SellerDocumentType.PAN_CARD);
  const [docNumber, setDocNumber] = useState('');
  const [mimeType, setMimeType] = useState<'application/pdf' | 'image/jpeg' | 'image/png'>('application/pdf');
  const [submitting, setSubmitting] = useState(false);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onUploadDoc({
        documentType: docType,
        ...(docNumber.trim() ? { documentNumberMasked: docNumber.trim() } : {}),
        mimeType,
        fileSizeBytes: 245_000,
      });
      setDocNumber('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[#173B57]">Business Verification & Documents</h2>
          <StatusBadge label={profile?.onboardingStatus ?? 'LOADING'} tone={profile?.onboardingStatus === 'APPROVED' ? 'success' : 'warning'} />
        </div>
        <p className="text-sm text-[#526475]">
          Required: <strong>{requiredDocs.join(', ') || 'None'}</strong> • Optional (e.g. GST not mandatory for all sellers):{' '}
          <strong>{optionalDocs.join(', ') || 'None'}</strong>
        </p>
        {profile?.rejectionReason && (
          <div className="p-3 rounded-lg bg-[#FDECEC] text-[#C62828] text-sm">
            Rejection feedback: {profile.rejectionReason}
          </div>
        )}
        {profile?.additionalInfoRequiredNote && (
          <div className="p-3 rounded-lg bg-[#FEF3C7] text-[#92400E] text-sm">
            Action requested: {profile.additionalInfoRequiredNote}
          </div>
        )}
        {(profile?.onboardingStatus === 'DRAFT' ||
          profile?.onboardingStatus === 'ADDITIONAL_INFORMATION_REQUIRED' ||
          profile?.onboardingStatus === 'REJECTED') && (
          <button
            type="button"
            onClick={onSubmitReview}
            className="min-h-[44px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer"
            style={{ backgroundColor: dcColors.coral }}
          >
            Submit Application for Operations Review
          </button>
        )}
      </div>

      <form onSubmit={handleUpload} className="bg-white rounded-xl border border-[#DCE3EB] p-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-semibold text-[#173B57] mb-1">Document Type</label>
          <select
            value={docType}
            onChange={(e) => setDocType(e.target.value as SellerDocumentType)}
            className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white"
          >
            {Object.values(SellerDocumentType).map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold text-[#173B57] mb-1">Masked Reference (Optional)</label>
          <input
            value={docNumber}
            onChange={(e) => setDocNumber(e.target.value)}
            placeholder="e.g. XXXX-1234"
            className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[#173B57] mb-1">File Format</label>
          <select
            value={mimeType}
            onChange={(e) => setMimeType(e.target.value as 'application/pdf' | 'image/jpeg' | 'image/png')}
            className="w-full min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white"
          >
            <option value="application/pdf">PDF (Private KYC)</option>
            <option value="image/jpeg">JPEG Image</option>
            <option value="image/png">PNG Image</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer"
            style={{ backgroundColor: dcColors.navy }}
          >
            {submitting ? 'Submitting...' : 'Submit Private Verification Document'}
          </button>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-6">
        <h3 className="text-sm font-bold text-[#173B57] mb-3">Submitted Documents ({documents.length})</h3>
        {documents.length === 0 ? (
          <p className="text-sm text-[#526475]">No documents uploaded yet.</p>
        ) : (
          <div className="divide-y divide-[#DCE3EB]">
            {documents.map((d) => (
              <div key={d.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <div className="font-semibold text-[#173B57]">{d.documentType}</div>
                  <div className="text-xs text-[#526475]">Bucket: {d.storageBucket} (Private) • {d.mimeType}</div>
                </div>
                <StatusBadge label={d.status} tone={d.status === 'VERIFIED' ? 'success' : 'navy'} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function BranchesPanel({
  branches,
  onCreate,
  onToggle,
}: {
  branches: SellerBranchItem[];
  onCreate: (payload: Record<string, unknown>) => Promise<void>;
  onToggle: (branchId: string, activate: boolean) => Promise<void>;
}) {
  const [branchCode, setBranchCode] = useState('');
  const [name, setName] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('Ballari');
  const [pincode, setPincode] = useState('583101');
  const [mode, setMode] = useState<FulfilmentMode>(FulfilmentMode.LOCAL_STORE_DELIVERY);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onCreate({
        branchCode,
        name,
        addressLine1,
        city,
        stateCode: 'KA',
        pincode,
        countryCode: 'IN',
        latitude: 15.1394,
        longitude: 76.9214,
        servicePincodes: [pincode],
        supportedFulfilmentModes: [mode],
      });
      setBranchCode('');
      setName('');
      setAddressLine1('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-[#DCE3EB] p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="sm:col-span-2 lg:col-span-3">
          <h2 className="text-lg font-bold text-[#173B57]">Add Store / Branch</h2>
        </div>
        <input value={branchCode} onChange={(e) => setBranchCode(e.target.value)} placeholder="Branch Code (e.g. BLR-MAIN)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Branch Name" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={addressLine1} onChange={(e) => setAddressLine1(e.target.value)} placeholder="Street Address" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="City" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="PIN Code" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <select value={mode} onChange={(e) => setMode(e.target.value as FulfilmentMode)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          <option value={FulfilmentMode.INSTANT_DELIVERY}>Instant Delivery (Food)</option>
          <option value={FulfilmentMode.LOCAL_STORE_DELIVERY}>Local Store Delivery</option>
          <option value={FulfilmentMode.THIRD_PARTY_SHIPPING}>Third-Party Courier</option>
        </select>
        <div className="sm:col-span-2 lg:col-span-3">
          <button type="submit" disabled={saving} className="min-h-[44px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer" style={{ backgroundColor: dcColors.coral }}>
            {saving ? 'Creating Branch...' : 'Create Branch'}
          </button>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 space-y-3">
        <h3 className="text-sm font-bold text-[#173B57]">Stores & Branches ({branches.length})</h3>
        {branches.length === 0 ? (
          <p className="text-sm text-[#526475]">No branches added yet. Create your first store location above.</p>
        ) : (
          <div className="divide-y divide-[#DCE3EB]">
            {branches.map((b) => (
              <div key={b.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#173B57]">{b.name} ({b.branchCode})</div>
                  <div className="text-xs text-[#526475]">{b.addressLine1}, {b.city} - {b.pincode}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge label={b.isActive ? 'ACTIVE' : 'INACTIVE'} tone={b.isActive ? 'success' : 'warning'} />
                  <button
                    type="button"
                    onClick={() => onToggle(b.id, !b.isActive)}
                    className="min-h-[36px] px-3 rounded-lg border border-[#DCE3EB] text-xs font-semibold text-[#173B57] cursor-pointer"
                  >
                    {b.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function StaffPanel({
  staff,
  branches,
  onCreate,
  onDeactivate,
}: {
  staff: SellerStaffItem[];
  branches: SellerBranchItem[];
  onCreate: (payload: Record<string, unknown>) => Promise<void>;
  onDeactivate: (staffId: string) => Promise<void>;
}) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [staffRole, setStaffRole] = useState<SellerStaffRole>(SellerStaffRole.BRANCH_MANAGER);
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreate({
      fullName,
      email,
      password,
      staffRole,
      branchIds: branchId ? [branchId] : [],
    });
    setFullName('');
    setEmail('');
    setPassword('');
  };

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="bg-white rounded-xl border border-[#DCE3EB] p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="sm:col-span-2 lg:col-span-3">
          <h2 className="text-lg font-bold text-[#173B57]">Add Seller Staff Member</h2>
        </div>
        <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Staff Full Name" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Staff Email" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Strong Password (10+ chars)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <select value={staffRole} onChange={(e) => setStaffRole(e.target.value as SellerStaffRole)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          {Object.values(SellerStaffRole).map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          <option value="">All Branches (if role permits)</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <button type="submit" className="min-h-[44px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer" style={{ backgroundColor: dcColors.navy }}>
          Add Staff Member
        </button>
      </form>

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-6">
        <h3 className="text-sm font-bold text-[#173B57] mb-3">Team Members ({staff.length})</h3>
        {staff.length === 0 ? (
          <p className="text-sm text-[#526475]">No staff members assigned yet.</p>
        ) : (
          <div className="divide-y divide-[#DCE3EB]">
            {staff.map((m) => (
              <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <div className="font-semibold text-[#173B57]">{m.fullName}</div>
                  <div className="text-xs text-[#526475]">{m.email ?? m.phoneE164} • {m.staffRole}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge label={m.isActive ? 'ACTIVE' : 'INACTIVE'} tone={m.isActive ? 'success' : 'danger'} />
                  {m.isActive && m.staffRole !== SellerStaffRole.SELLER_OWNER && (
                    <button type="button" onClick={() => onDeactivate(m.id)} className="min-h-[36px] px-3 rounded-lg border border-[#DCE3EB] text-xs font-semibold text-[#C62828] cursor-pointer">
                      Deactivate
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function CataloguePanel({
  products,
  categories,
  onCreate,
  onSubmitForReview,
  onArchive,
  onSearch,
}: {
  products: ProductItem[];
  categories: CategoryItem[];
  onCreate: (payload: Record<string, unknown>) => Promise<void>;
  onSubmitForReview: (productId: string) => Promise<void>;
  onArchive: (productId: string) => Promise<void>;
  onSearch: (search: string, status: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [priceInr, setPriceInr] = useState('199.00');
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [unitType, setUnitType] = useState<InventoryUnitType>(InventoryUnitType.PIECE);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const sellingMinor = rupeesToPaiseString(priceInr);
    await onCreate({
      categoryId: categoryId || categories[0]?.id,
      name,
      sku,
      baseSellingPriceMinor: sellingMinor,
      unitType,
      hasVariants: false,
      isAvailable: true,
    });
    setName('');
    setSku('');
  };

  return (
    <div className="space-y-5">
      <form onSubmit={handleCreate} className="bg-white rounded-xl border border-[#DCE3EB] p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="sm:col-span-2 lg:col-span-3">
          <h2 className="text-lg font-bold text-[#173B57]">Add New Product</h2>
        </div>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Product Name" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Unique SKU (e.g. BIRYANI-01)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={priceInr} onChange={(e) => setPriceInr(e.target.value)} placeholder="Price in INR (e.g. 249.00)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <select value={categoryId || categories[0]?.id || ''} onChange={(e) => setCategoryId(e.target.value)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select value={unitType} onChange={(e) => setUnitType(e.target.value as InventoryUnitType)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          {Object.values(InventoryUnitType).map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
        <button type="submit" className="min-h-[44px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer" style={{ backgroundColor: dcColors.coral }}>
          Create Product (Draft)
        </button>
      </form>

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name or SKU..."
            className="flex-1 min-w-[200px] min-h-[40px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[40px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white"
          >
            <option value="">All Statuses</option>
            {Object.values(ProductStatus).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onSearch(search, statusFilter)}
            className="min-h-[40px] px-4 rounded-[10px] font-semibold text-white text-xs cursor-pointer"
            style={{ backgroundColor: dcColors.navy }}
          >
            Filter
          </button>
        </div>

        {products.length === 0 ? (
          <p className="text-sm text-[#526475]">No products found matching your criteria.</p>
        ) : (
          <div className="divide-y divide-[#DCE3EB]">
            {products.map((p) => (
              <div key={p.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#173B57]">{p.name}</div>
                  <div className="text-xs text-[#526475]">
                    SKU: {p.sku} • Price: {formatPaiseToInr(p.baseSellingPriceMinor)} • Variants: {p.variants.length}
                  </div>
                  {p.rejectionReason && (
                    <div className="text-xs text-[#C62828] mt-1">Rejected: {p.rejectionReason}</div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge
                    label={p.status}
                    tone={p.status === 'ACTIVE' ? 'success' : p.status === 'REJECTED' ? 'danger' : 'warning'}
                  />
                  {(p.status === 'DRAFT' || p.status === 'REJECTED') && (
                    <button
                      type="button"
                      onClick={() => onSubmitForReview(p.id)}
                      className="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: dcColors.navy }}
                    >
                      Submit for Review
                    </button>
                  )}
                  {p.status !== 'ARCHIVED' && (
                    <button
                      type="button"
                      onClick={() => onArchive(p.id)}
                      className="min-h-[36px] px-3 rounded-lg border border-[#DCE3EB] text-xs font-semibold text-[#526475] cursor-pointer"
                    >
                      Archive
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function VariantsPanel({
  products,
  onAddVariant,
}: {
  products: ProductItem[];
  onAddVariant: (productId: string, payload: Record<string, unknown>) => Promise<void>;
}) {
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [priceInr, setPriceInr] = useState('299.00');
  const [unitType, setUnitType] = useState<InventoryUnitType>(InventoryUnitType.PIECE);

  const selectedProduct = products.find((p) => p.id === (productId || products[0]?.id));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    await onAddVariant(selectedProduct.id, {
      name,
      sku,
      sellingPriceMinor: rupeesToPaiseString(priceInr),
      unitType,
      attributes: { option: name },
      isAvailable: true,
      isActive: true,
      trackInventory: true,
    });
    setName('');
    setSku('');
  };

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="bg-white rounded-xl border border-[#DCE3EB] p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="sm:col-span-2 lg:col-span-3">
          <h2 className="text-lg font-bold text-[#173B57]">Product Variants & Pricing</h2>
        </div>
        <select value={selectedProduct?.id ?? ''} onChange={(e) => setProductId(e.target.value)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Variant Name (e.g. 1 kg / Large Blue)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="Variant SKU" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={priceInr} onChange={(e) => setPriceInr(e.target.value)} placeholder="Variant Price (INR)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <select value={unitType} onChange={(e) => setUnitType(e.target.value as InventoryUnitType)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          {Object.values(InventoryUnitType).map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
        <button type="submit" disabled={!selectedProduct} className="min-h-[44px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer disabled:opacity-50" style={{ backgroundColor: dcColors.navy }}>
          Add Variant
        </button>
      </form>

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-6">
        <h3 className="text-sm font-bold text-[#173B57] mb-3">
          Variants for {selectedProduct?.name ?? 'Select a Product'}
        </h3>
        {!selectedProduct || selectedProduct.variants.length === 0 ? (
          <p className="text-sm text-[#526475]">No variants available yet.</p>
        ) : (
          <div className="divide-y divide-[#DCE3EB]">
            {selectedProduct.variants.map((v) => (
              <div key={v.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <div className="font-semibold text-[#173B57]">{v.name} ({v.sku})</div>
                  <div className="text-xs text-[#526475]">Unit: {v.unitType} • Price: {formatPaiseToInr(v.sellingPriceMinor)}</div>
                </div>
                <StatusBadge label={v.isActive ? 'ACTIVE' : 'INACTIVE'} tone={v.isActive ? 'success' : 'warning'} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function InventoryPanel({
  branches,
  products,
  inventory,
  movements,
  onAdjust,
}: {
  branches: SellerBranchItem[];
  products: ProductItem[];
  inventory: InventoryItem[];
  movements: InventoryMovementItem[];
  onAdjust: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const allVariants = products.flatMap((p) => p.variants.map((v) => ({ ...v, productName: p.name })));
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [variantId, setVariantId] = useState(allVariants[0]?.id ?? '');
  const [quantityDelta, setQuantityDelta] = useState('10');
  const [reason, setReason] = useState('Initial branch stock');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetBranch = branchId || branches[0]?.id;
    const targetVariant = variantId || allVariants[0]?.id;
    if (!targetBranch || !targetVariant) return;
    await onAdjust({
      branchId: targetBranch,
      variantId: targetVariant,
      movementType: InventoryMovementType.MANUAL_ADJUSTMENT,
      quantityDelta,
      reason,
    });
  };

  return (
    <div className="space-y-5">
      <form onSubmit={submit} className="bg-white rounded-xl border border-[#DCE3EB] p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sm:col-span-2 lg:col-span-4">
          <h2 className="text-lg font-bold text-[#173B57]">Adjust Branch Inventory</h2>
          <p className="text-xs text-[#526475]">Supports exact fractional quantities (e.g. 1.5 kg, 0.75 L) or whole counts.</p>
        </div>
        <select value={branchId || branches[0]?.id || ''} onChange={(e) => setBranchId(e.target.value)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          {branches.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <select value={variantId || allVariants[0]?.id || ''} onChange={(e) => setVariantId(e.target.value)} className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          {allVariants.map((v) => (
            <option key={v.id} value={v.id}>{v.productName} — {v.name}</option>
          ))}
        </select>
        <input value={quantityDelta} onChange={(e) => setQuantityDelta(e.target.value)} placeholder="Delta (e.g. 5 or -1.5)" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Adjustment Reason" required className="min-h-[44px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <div className="sm:col-span-2 lg:col-span-4">
          <button type="submit" disabled={branches.length === 0 || allVariants.length === 0} className="min-h-[44px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer disabled:opacity-50" style={{ backgroundColor: dcColors.coral }}>
            Record Stock Adjustment
          </button>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 space-y-3">
        <h3 className="text-sm font-bold text-[#173B57]">Branch Stock Levels ({inventory.length})</h3>
        {inventory.length === 0 ? (
          <p className="text-sm text-[#526475]">No inventory records yet. Adjust stock for a branch & variant above.</p>
        ) : (
          <div className="divide-y divide-[#DCE3EB]">
            {inventory.map((inv) => (
              <div key={inv.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <div className="font-semibold text-[#173B57]">Variant {inv.variantId.slice(0, 8)} • Branch {inv.branchId.slice(0, 8)}</div>
                  <div className="text-xs text-[#526475]">Available: {inv.availableQuantity} {inv.unitType} • Reserved: {inv.reservedQuantity} • Low-stock threshold: {inv.lowStockThreshold}</div>
                </div>
                <StatusBadge
                  label={inv.stockState}
                  tone={inv.stockState === 'IN_STOCK' ? 'success' : inv.stockState === 'LOW_STOCK' ? 'warning' : 'danger'}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-6 space-y-3">
        <h3 className="text-sm font-bold text-[#173B57]">Recent Stock Movements ({movements.length})</h3>
        {movements.length === 0 ? (
          <p className="text-sm text-[#526475]">No stock movement history recorded yet.</p>
        ) : (
          <div className="divide-y divide-[#DCE3EB] text-xs">
            {movements.map((m) => (
              <div key={m.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                <span className="font-semibold text-[#173B57]">{m.movementType}: {m.quantityDelta} ({m.quantityBefore} → {m.quantityAfter})</span>
                <span className="text-[#526475]">{m.reason}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
