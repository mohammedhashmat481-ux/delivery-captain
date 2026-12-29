import React, { useState } from 'react';
import { BusinessCategory, ProductStatus, SellerOnboardingStatus } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import { AdminCategoryItem, AdminProductItem, AdminSellerItem } from '../api/opsApi';

export function AdminSellersPanel({
  sellers,
  mfaVerified,
  onFilter,
  onDecision,
}: {
  sellers: AdminSellerItem[];
  mfaVerified: boolean;
  onFilter: (status: string, search: string) => Promise<void>;
  onDecision: (
    sellerId: string,
    action: 'approve' | 'reject' | 'request-information' | 'suspend' | 'reactivate',
    reason?: string,
  ) => Promise<void>;
}) {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState('');

  return (
    <div className="space-y-4">
      {!mfaVerified && (
        <div className="p-3.5 rounded-xl bg-[#FEF3C7] border border-[#FCD34D] text-[#92400E] text-xs font-semibold">
          MFA Notice: Seller Approve, Reject, Suspend, and Reactivate actions require a TOTP MFA-verified admin session.
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
        <div className="flex flex-wrap gap-3 items-center">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search seller name, email, or code..."
            className="flex-1 min-w-[200px] min-h-[40px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm"
          />
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="min-h-[40px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white"
          >
            <option value="">All Onboarding Statuses</option>
            {Object.values(SellerOnboardingStatus).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onFilter(status, search)}
            className="min-h-[40px] px-4 rounded-[10px] font-semibold text-white text-xs cursor-pointer"
            style={{ backgroundColor: dcColors.navy }}
          >
            Search
          </button>
        </div>

        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Administrative decision reason (required for Reject / Request Info / Suspend)"
          className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm"
        />

        {sellers.length === 0 ? (
          <p className="text-sm text-[#526475]">No sellers found.</p>
        ) : (
          <div className="divide-y divide-[#DCE3EB]">
            {sellers.map((s) => (
              <div key={s.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div>
                  <div className="font-semibold text-[#173B57]">{s.displayName} ({s.code})</div>
                  <div className="text-xs text-[#526475]">
                    {s.businessCategory} • {s.contactEmail ?? '—'} • Status: <strong>{s.onboardingStatus}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(s.onboardingStatus === 'SUBMITTED' ||
                    s.onboardingStatus === 'UNDER_REVIEW' ||
                    s.onboardingStatus === 'ADDITIONAL_INFORMATION_REQUIRED') && (
                    <>
                      <button
                        type="button"
                        onClick={() => onDecision(s.id, 'approve', reason || undefined)}
                        className="min-h-[34px] px-3 rounded-lg text-xs font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: dcColors.success }}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecision(s.id, 'request-information', reason || 'Please provide additional business proof')}
                        className="min-h-[34px] px-3 rounded-lg text-xs font-semibold text-[#92400E] bg-[#FEF3C7] cursor-pointer"
                      >
                        Request Info
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecision(s.id, 'reject', reason || 'Verification criteria not met')}
                        className="min-h-[34px] px-3 rounded-lg text-xs font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: dcColors.danger }}
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {s.onboardingStatus === 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() => onDecision(s.id, 'suspend', reason || 'Policy compliance review')}
                      className="min-h-[34px] px-3 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: dcColors.danger }}
                    >
                      Suspend
                    </button>
                  )}
                  {s.onboardingStatus === 'SUSPENDED' && (
                    <button
                      type="button"
                      onClick={() => onDecision(s.id, 'reactivate', reason || 'Compliance resolved')}
                      className="min-h-[34px] px-3 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: dcColors.success }}
                    >
                      Reactivate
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

export function AdminCategoriesPanel({
  categories,
  onCreate,
}: {
  categories: AdminCategoryItem[];
  onCreate: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [vertical, setVertical] = useState<BusinessCategory>(BusinessCategory.FOOD);
  const [parentId, setParentId] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreate({
      name,
      slug,
      marketplaceVertical: vertical,
      parentId: parentId || null,
      displayOrder: categories.length + 1,
      isActive: true,
      requiresProductApproval: true,
      attributes: [],
    });
    setName('');
    setSlug('');
  };

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="bg-white rounded-xl border border-[#DCE3EB] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Category Name" required className="min-h-[42px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="slug (e.g. biryani-bowls)" required className="min-h-[42px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm" />
        <select value={vertical} onChange={(e) => setVertical(e.target.value as BusinessCategory)} className="min-h-[42px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          {Object.values(BusinessCategory).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select value={parentId} onChange={(e) => setParentId(e.target.value)} className="min-h-[42px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm bg-white">
          <option value="">Top-Level Category</option>
          {categories.filter((c) => !c.parentId).map((c) => (
            <option key={c.id} value={c.id}>Parent: {c.name}</option>
          ))}
        </select>
        <div className="sm:col-span-2 lg:col-span-4">
          <button type="submit" className="min-h-[42px] px-5 rounded-[10px] font-semibold text-white text-sm cursor-pointer" style={{ backgroundColor: dcColors.coral }}>
            Create Global Category
          </button>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5">
        <h3 className="text-sm font-bold text-[#173B57] mb-3">Global Marketplace Categories ({categories.length})</h3>
        <div className="divide-y divide-[#DCE3EB] text-sm">
          {categories.map((c) => (
            <div key={c.id} className="py-2.5 flex justify-between">
              <span className="font-semibold text-[#173B57]">{c.name} <span className="text-xs font-normal text-[#526475]">({c.slug})</span></span>
              <span className="text-xs text-[#526475]">{c.marketplaceVertical}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AdminProductsReviewPanel({
  products,
  onReview,
}: {
  products: AdminProductItem[];
  onReview: (productId: string, action: 'approve' | 'reject', reason?: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');

  return (
    <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
      <h2 className="text-lg font-bold text-[#173B57]">Product Review & Catalogue Monitoring ({products.length})</h2>
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Rejection reason (required when rejecting a product)"
        className="w-full min-h-[40px] px-3 rounded-[10px] border border-[#DCE3EB] text-sm"
      />
      {products.length === 0 ? (
        <p className="text-sm text-[#526475]">No products queued for review.</p>
      ) : (
        <div className="divide-y divide-[#DCE3EB] text-sm">
          {products.map((p) => (
            <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-[#173B57]">{p.name} ({p.sku})</div>
                <div className="text-xs text-[#526475]">Seller: {p.sellerId} • Status: <strong>{p.status}</strong></div>
              </div>
              {p.status === ProductStatus.PENDING_REVIEW && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onReview(p.id, 'approve')}
                    className="min-h-[34px] px-3 rounded-lg text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: dcColors.success }}
                  >
                    Approve & Activate
                  </button>
                  <button
                    type="button"
                    onClick={() => onReview(p.id, 'reject', reason || 'Catalogue listing guidelines not met')}
                    className="min-h-[34px] px-3 rounded-lg text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: dcColors.danger }}
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
