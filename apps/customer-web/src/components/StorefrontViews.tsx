import React, { useState } from 'react';
import { BusinessCategory, FulfilmentMode } from '@dc/shared-types';
import {
  formatPaiseInr,
  StorefrontHomeFeed,
  StorefrontProduct,
  StorefrontSeller,
} from '../api/customerApi';

function fulfilmentBadgeStyle(mode: FulfilmentMode): string {
  switch (mode) {
    case FulfilmentMode.INSTANT_DELIVERY:
      return 'bg-[#FF7043]/15 text-[#C8431B]';
    case FulfilmentMode.LOCAL_STORE_DELIVERY:
      return 'bg-[#249B65]/15 text-[#1B774D]';
    case FulfilmentMode.THIRD_PARTY_SHIPPING:
      return 'bg-[#173B57]/10 text-[#173B57]';
    default:
      return 'bg-slate-100 text-slate-700';
  }
}

export function ProductCard({
  product,
  onOpenProduct,
  onQuickAdd,
}: {
  product: StorefrontProduct;
  onOpenProduct: (product: StorefrontProduct) => void;
  onQuickAdd: (product: StorefrontProduct) => void;
}) {
  return (
    <article className="flex flex-col justify-between rounded-2xl border border-[#DCE3EB] bg-white p-4 shadow-xs transition hover:border-[#173B57]/40">
      <div>
        <div className="mb-3 flex h-32 items-center justify-center rounded-xl bg-[#F5F7FA] px-3 text-center">
          {product.primaryImageKey ? (
            <span className="text-xs font-medium text-[#173B57]">
              Image: {product.primaryImageKey.split('/').pop()}
            </span>
          ) : (
            <span className="text-xs font-medium text-slate-500">{product.categoryName}</span>
          )}
        </div>
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${fulfilmentBadgeStyle(product.fulfilmentMode)}`}
          >
            {product.fulfilmentLabel}
          </span>
          {!product.isPurchasable ? (
            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">
              Unavailable
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => onOpenProduct(product)}
          className="text-left text-base font-bold text-[#173B57] hover:underline"
        >
          {product.name}
        </button>
        <p className="mt-0.5 text-xs text-slate-600">
          {product.sellerName} · {product.branchName} ({product.branchCity})
        </p>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-[#DCE3EB]/60 pt-3">
        <div>
          <p className="text-base font-bold text-[#173B57]">
            {formatPaiseInr(product.baseSellingPriceMinor)}
          </p>
          {product.comparisonPriceMinor ? (
            <p className="text-xs text-slate-400 line-through">
              {formatPaiseInr(product.comparisonPriceMinor)}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          disabled={!product.isPurchasable}
          onClick={() => onQuickAdd(product)}
          className="rounded-xl bg-[#FF7043] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#e65e33] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
        >
          {product.isPurchasable ? 'Add to Cart' : 'Out of Stock'}
        </button>
      </div>
    </article>
  );
}

export function CustomerHomeView({
  feed,
  loading,
  error,
  city,
  pincode,
  onLocationChange,
  onSearchSubmit,
  onSelectVertical,
  onOpenSeller,
  onOpenProduct,
  onQuickAdd,
}: {
  feed: StorefrontHomeFeed | null;
  loading: boolean;
  error: string | null;
  city: string;
  pincode: string;
  onLocationChange: (city: string, pincode: string) => void;
  onSearchSubmit: (query: string) => void;
  onSelectVertical: (vertical: BusinessCategory) => void;
  onOpenSeller: (sellerId: string) => void;
  onOpenProduct: (product: StorefrontProduct) => void;
  onQuickAdd: (product: StorefrontProduct) => void;
}) {
  const [searchInput, setSearchInput] = useState('');
  const [cityDraft, setCityDraft] = useState(city);
  const [pinDraft, setPinDraft] = useState(pincode);

  return (
    <div className="space-y-6">
      {/* Hero + Delivery Location + Search */}
      <section className="rounded-2xl bg-[#173B57] p-6 text-white shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#FF7043]">
          DeliveryCaptain Marketplace
        </p>
        <h1 className="mt-1 text-2xl font-bold sm:text-3xl">
          Food, groceries, daily essentials &amp; retail — one simple checkout.
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-200">
          Shop from multiple local restaurants, neighbourhood stores, and retail sellers in a single
          cart with honest, delivery-by-delivery tracking.
        </p>

        <div className="mt-5 grid gap-3 md:grid-cols-12">
          <form
            className="flex gap-2 md:col-span-7"
            onSubmit={(e) => {
              e.preventDefault();
              onSearchSubmit(searchInput);
            }}
          >
            <input
              type="search"
              aria-label="Search products and sellers"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search food, milk, vegetables, fashion, electronics..."
              className="w-full rounded-xl bg-white px-4 py-2.5 text-sm text-[#122333] placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              className="shrink-0 rounded-xl bg-[#FF7043] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#e65e33]"
            >
              Search
            </button>
          </form>

          <form
            className="flex gap-2 md:col-span-5"
            onSubmit={(e) => {
              e.preventDefault();
              onLocationChange(cityDraft.trim(), pinDraft.trim());
            }}
          >
            <input
              type="text"
              aria-label="Delivery city"
              value={cityDraft}
              onChange={(e) => setCityDraft(e.target.value)}
              placeholder="City (e.g. Ballari)"
              className="w-full rounded-xl bg-white/95 px-3 py-2.5 text-sm text-[#122333]"
            />
            <input
              type="text"
              aria-label="Delivery PIN code"
              value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value)}
              placeholder="PIN"
              maxLength={6}
              className="w-28 rounded-xl bg-white/95 px-3 py-2.5 text-sm text-[#122333]"
            />
            <button
              type="submit"
              className="shrink-0 rounded-xl border border-white/40 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
            >
              Set Area
            </button>
          </form>
        </div>
      </section>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-2xl border border-[#DCE3EB] bg-white p-8 text-center text-sm text-slate-600">
          Loading DeliveryCaptain storefront...
        </div>
      ) : null}

      {feed ? (
        <>
          {/* Backend-Driven Categories */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#173B57]">Shop by Category</h2>
              <span className="text-xs text-slate-500">{feed.categories.length} active categories</span>
            </div>
            {feed.categories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DCE3EB] bg-white p-6 text-center text-sm text-slate-500">
                No active categories published by the backend yet.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                {feed.categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => onSelectVertical(cat.marketplaceVertical)}
                    className="rounded-xl border border-[#DCE3EB] bg-white p-3.5 text-left transition hover:border-[#FF7043]"
                  >
                    <p className="text-sm font-bold text-[#173B57]">{cat.name}</p>
                    <p className="mt-1 text-[11px] uppercase tracking-wide text-slate-500">
                      {cat.marketplaceVertical.replace(/_/g, ' ')}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Featured Sellers */}
          <section>
            <h2 className="mb-3 text-lg font-bold text-[#173B57]">Featured Sellers &amp; Stores</h2>
            {feed.featuredSellers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DCE3EB] bg-white p-6 text-center text-sm text-slate-500">
                No verified sellers currently serving this location. Try updating your city or PIN
                code.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {feed.featuredSellers.map((seller) => (
                  <button
                    key={seller.id}
                    type="button"
                    onClick={() => onOpenSeller(seller.id)}
                    className="rounded-2xl border border-[#DCE3EB] bg-white p-4 text-left transition hover:border-[#173B57]"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-[#173B57]">{seller.displayName}</h3>
                      <span className="rounded-full bg-[#249B65]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#1B774D]">
                        {seller.businessCategory.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {seller.businessDescription || 'Verified DeliveryCaptain partner'}
                    </p>
                    <p className="mt-2 text-xs font-medium text-slate-500">
                      {seller.city || 'Multi-city'} · {seller.branches.length} active branch
                      {seller.branches.length === 1 ? '' : 'es'}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Vertical Storefront Sections */}
          {feed.sections.map((section) => (
            <section key={section.vertical}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-bold text-[#173B57]">{section.title}</h2>
                <button
                  type="button"
                  onClick={() => onSelectVertical(section.vertical)}
                  className="text-xs font-semibold text-[#C8431B] hover:underline"
                >
                  Explore all
                </button>
              </div>
              {section.products.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DCE3EB] bg-white p-5 text-sm text-slate-500">
                  No products listed under {section.title} for your current area yet.
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {section.products.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onOpenProduct={onOpenProduct}
                      onQuickAdd={onQuickAdd}
                    />
                  ))}
                </div>
              )}
            </section>
          ))}
        </>
      ) : null}
    </div>
  );
}

export function CatalogBrowseView({
  products,
  loading,
  searchQuery,
  selectedVertical,
  sortBy,
  sortOrder,
  inStockOnly,
  onFiltersChange,
  onOpenProduct,
  onQuickAdd,
}: {
  products: StorefrontProduct[];
  loading: boolean;
  searchQuery: string;
  selectedVertical: BusinessCategory | '';
  sortBy: 'name' | 'price';
  sortOrder: 'asc' | 'desc';
  inStockOnly: boolean;
  onFiltersChange: (next: {
    searchQuery: string;
    selectedVertical: BusinessCategory | '';
    sortBy: 'name' | 'price';
    sortOrder: 'asc' | 'desc';
    inStockOnly: boolean;
  }) => void;
  onOpenProduct: (product: StorefrontProduct) => void;
  onQuickAdd: (product: StorefrontProduct) => void;
}) {
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-[#DCE3EB] bg-white p-4">
        <div className="grid gap-3 md:grid-cols-4">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) =>
              onFiltersChange({
                searchQuery: e.target.value,
                selectedVertical,
                sortBy,
                sortOrder,
                inStockOnly,
              })
            }
            placeholder="Filter by product, brand, seller..."
            className="rounded-xl border border-[#DCE3EB] px-3.5 py-2 text-sm"
          />
          <select
            aria-label="Category vertical filter"
            value={selectedVertical}
            onChange={(e) =>
              onFiltersChange({
                searchQuery,
                selectedVertical: e.target.value as BusinessCategory | '',
                sortBy,
                sortOrder,
                inStockOnly,
              })
            }
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          >
            <option value="">All Categories</option>
            {Object.values(BusinessCategory).map((v) => (
              <option key={v} value={v}>
                {v.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort products"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [sb, so] = e.target.value.split(':') as ['name' | 'price', 'asc' | 'desc'];
              onFiltersChange({
                searchQuery,
                selectedVertical,
                sortBy: sb,
                sortOrder: so,
                inStockOnly,
              });
            }}
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          >
            <option value="name:asc">Name (A–Z)</option>
            <option value="price:asc">Price (Low to High)</option>
            <option value="price:desc">Price (High to Low)</option>
          </select>
          <label className="flex items-center gap-2 rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm text-[#173B57]">
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) =>
                onFiltersChange({
                  searchQuery,
                  selectedVertical,
                  sortBy,
                  sortOrder,
                  inStockOnly: e.target.checked,
                })
              }
            />
            In-stock only
          </label>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[#DCE3EB] bg-white p-8 text-center text-sm text-slate-500">
          Searching catalogue...
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCE3EB] bg-white p-8 text-center text-sm text-slate-600">
          No matching products found. Try clearing filters or searching another category.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {products.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              onOpenProduct={onOpenProduct}
              onQuickAdd={onQuickAdd}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function ProductDetailView({
  product,
  sellerBranches,
  onBack,
  onAddToCart,
}: {
  product: StorefrontProduct;
  sellerBranches: StorefrontSeller['branches'];
  onBack: () => void;
  onAddToCart: (input: {
    sellerId: string;
    branchId: string;
    productId: string;
    variantId: string;
    quantity: string;
  }) => Promise<void>;
}) {
  const [selectedVariantId, setSelectedVariantId] = useState(product.variants[0]?.id ?? '');
  const [selectedBranchId, setSelectedBranchId] = useState(product.branchId);
  const [quantity, setQuantity] = useState('1');
  const [submitting, setSubmitting] = useState(false);

  const activeVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const canAdd = Boolean(activeVariant?.isInStock && product.isAvailable && product.branchIsOpen);

  return (
    <section className="rounded-2xl border border-[#DCE3EB] bg-white p-6 shadow-xs">
      <button
        type="button"
        onClick={onBack}
        className="mb-4 rounded-lg border border-[#DCE3EB] px-3 py-1.5 text-xs font-semibold text-[#173B57] hover:bg-[#F5F7FA]"
      >
        ← Back to Browse
      </button>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl bg-[#F5F7FA] p-6 text-center">
          <p className="text-sm font-semibold text-[#173B57]">{product.name}</p>
          <p className="mt-1 text-xs text-slate-500">
            {product.images.length > 0
              ? `${product.images.length} verified product image(s)`
              : 'No product gallery images uploaded yet'}
          </p>
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${fulfilmentBadgeStyle(product.fulfilmentMode)}`}
            >
              {product.fulfilmentLabel}
            </span>
            <span className="rounded-full bg-[#F5F7FA] px-2.5 py-1 text-xs font-medium text-[#173B57]">
              {product.categoryName}
            </span>
          </div>

          <div>
            <h1 className="text-2xl font-bold text-[#173B57]">{product.name}</h1>
            <p className="mt-1 text-sm text-slate-600">
              Sold by <strong>{product.sellerName}</strong> · Branch: {product.branchName} (
              {product.branchCity})
            </p>
          </div>

          {product.description ? (
            <p className="text-sm leading-relaxed text-slate-700">{product.description}</p>
          ) : null}

          <div className="rounded-xl bg-[#F5F7FA] p-4">
            <p className="text-2xl font-bold text-[#173B57]">
              {formatPaiseInr(activeVariant?.sellingPriceMinor ?? product.baseSellingPriceMinor)}
            </p>
            <p className="mt-1 text-xs font-medium text-[#249B65]">
              {canAdd
                ? `In stock (${activeVariant?.availableQuantity ?? '0'} ${activeVariant?.unitType ?? 'units'} available)`
                : 'Currently unavailable for checkout'}
            </p>
          </div>

          {product.variants.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Select Variant
              </p>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVariantId(v.id)}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                      v.id === activeVariant?.id
                        ? 'border-[#173B57] bg-[#173B57] text-white'
                        : 'border-[#DCE3EB] bg-white text-[#173B57]'
                    }`}
                  >
                    {v.name} · {formatPaiseInr(v.sellingPriceMinor)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {sellerBranches.length > 1 ? (
            <label className="block text-xs font-semibold text-[#173B57]">
              Dispatching Branch
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="mt-1 block w-full rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm font-normal"
              >
                {sellerBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.city} ({b.isOpen ? 'Open' : 'Closed'})
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <div className="flex items-center gap-3 pt-2">
            <label className="flex items-center gap-2 text-sm font-medium text-[#173B57]">
              Qty
              <input
                type="number"
                min={1}
                max={20}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-20 rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
              />
            </label>
            <button
              type="button"
              disabled={!canAdd || submitting || !activeVariant}
              onClick={async () => {
                if (!activeVariant) return;
                setSubmitting(true);
                try {
                  await onAddToCart({
                    sellerId: product.sellerId,
                    branchId: selectedBranchId,
                    productId: product.id,
                    variantId: activeVariant.id,
                    quantity,
                  });
                } finally {
                  setSubmitting(false);
                }
              }}
              className="flex-1 rounded-xl bg-[#FF7043] px-5 py-3 text-sm font-semibold text-white hover:bg-[#e65e33] disabled:bg-slate-200 disabled:text-slate-500"
            >
              {submitting ? 'Adding...' : canAdd ? 'Add to Unified Cart' : 'Unavailable'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
