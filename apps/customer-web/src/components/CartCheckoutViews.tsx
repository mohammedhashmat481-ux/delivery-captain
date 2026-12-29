import React, { useState } from 'react';
import { PaymentMethodType } from '@dc/shared-types';
import {
  CheckoutPreviewResult,
  CustomerAddress,
  CustomerCartState,
  CustomerOrderSummary,
  formatPaiseInr,
} from '../api/customerApi';

export function CartView({
  cart,
  loading,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onProceedCheckout,
}: {
  cart: CustomerCartState | null;
  loading: boolean;
  onUpdateQty: (cartItemId: string, quantity: string) => void;
  onRemoveItem: (cartItemId: string) => void;
  onClearCart: () => void;
  onProceedCheckout: () => void;
}) {
  if (loading) {
    return (
      <div className="rounded-2xl border border-[#DCE3EB] bg-white p-8 text-center text-sm text-slate-500">
        Refreshing live cart pricing and availability...
      </div>
    );
  }

  if (!cart || cart.itemCount === 0) {
    return (
      <section className="rounded-2xl border border-dashed border-[#DCE3EB] bg-white p-10 text-center">
        <h2 className="text-lg font-bold text-[#173B57]">Your DeliveryCaptain cart is empty</h2>
        <p className="mt-1 text-sm text-slate-600">
          Add food, groceries, or retail items from one or multiple sellers to check out together.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-[#173B57]">Unified Multi-Seller Cart</h2>
          <p className="text-xs text-slate-600">
            {cart.itemCount} item(s) across {cart.sellerGroupCount} seller delivery group(s)
          </p>
        </div>
        <button
          type="button"
          onClick={onClearCart}
          className="rounded-lg border border-[#DCE3EB] px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-white"
        >
          Clear Cart
        </button>
      </div>

      {cart.multiDeliveryNotice ? (
        <div className="rounded-xl border border-[#173B57]/20 bg-[#173B57]/5 px-4 py-3 text-sm text-[#173B57]">
          {cart.multiDeliveryNotice}
        </div>
      ) : null}

      {cart.unavailableItemCount > 0 ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {cart.unavailableItemCount} item(s) became unavailable or exceed live stock. Remove or
          adjust them before checkout.
        </div>
      ) : null}

      <div className="space-y-4">
        {cart.sellerGroups.map((group) => (
          <div
            key={`${group.sellerId}-${group.branchId}`}
            className="rounded-2xl border border-[#DCE3EB] bg-white p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EB]/60 pb-3">
              <div>
                <h3 className="text-base font-bold text-[#173B57]">{group.sellerName}</h3>
                <p className="text-xs text-slate-500">
                  Branch: {group.branchName} · Mode: {group.fulfilmentMode.replace(/_/g, ' ')}
                </p>
              </div>
              <p className="text-sm font-bold text-[#173B57]">
                Subtotal: {formatPaiseInr(group.subtotalMinor)}
              </p>
            </div>

            <div className="divide-y divide-[#DCE3EB]/60">
              {group.items.map((item) => (
                <div
                  key={item.cartItemId}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#173B57]">
                      {item.productName} ({item.variantName})
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatPaiseInr(item.unitPriceMinor)} / {item.unitType}
                    </p>
                    {!item.isAvailable && item.unavailableReason ? (
                      <p className="mt-1 text-xs font-semibold text-red-600">
                        {item.unavailableReason}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Decrease quantity for ${item.productName}`}
                      onClick={() =>
                        onUpdateQty(item.cartItemId, String(Math.max(0, Number(item.quantity) - 1)))
                      }
                      className="h-8 w-8 rounded-lg border border-[#DCE3EB] text-sm font-bold text-[#173B57]"
                    >
                      −
                    </button>
                    <span className="min-w-8 text-center text-sm font-semibold">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase quantity for ${item.productName}`}
                      onClick={() =>
                        onUpdateQty(item.cartItemId, String(Number(item.quantity) + 1))
                      }
                      className="h-8 w-8 rounded-lg border border-[#DCE3EB] text-sm font-bold text-[#173B57]"
                    >
                      +
                    </button>
                    <span className="w-24 text-right text-sm font-bold text-[#173B57]">
                      {formatPaiseInr(item.lineSubtotalMinor)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.cartItemId)}
                      className="rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#DCE3EB] bg-white p-5">
        <div>
          <p className="text-xs text-slate-500">Items Subtotal (Backend Verified)</p>
          <p className="text-2xl font-bold text-[#173B57]">
            {formatPaiseInr(cart.itemsSubtotalMinor)}
          </p>
          <p className="text-xs text-slate-500">
            Delivery fees &amp; taxes calculated by DeliveryCaptain at checkout preview.
          </p>
        </div>
        <button
          type="button"
          disabled={!cart.canCheckout}
          onClick={onProceedCheckout}
          className="rounded-xl bg-[#FF7043] px-6 py-3 text-sm font-semibold text-white hover:bg-[#e65e33] disabled:bg-slate-200 disabled:text-slate-500"
        >
          Proceed to Unified Checkout
        </button>
      </div>
    </section>
  );
}

export function AddressBookPanel({
  addresses,
  selectedAddressId,
  onSelectAddress,
  onCreateAddress,
  onSetDefault,
  onDeleteAddress,
}: {
  addresses: CustomerAddress[];
  selectedAddressId?: string;
  onSelectAddress?: (address: CustomerAddress) => void;
  onCreateAddress: (input: Omit<CustomerAddress, 'id'>) => Promise<void>;
  onSetDefault: (addressId: string) => Promise<void>;
  onDeleteAddress: (addressId: string) => Promise<void>;
}) {
  const [showForm, setShowForm] = useState(addresses.length === 0);
  const [label, setLabel] = useState('Home');
  const [recipientName, setRecipientName] = useState('');
  const [phoneE164, setPhoneE164] = useState('+91');
  const [addressLine1, setAddressLine1] = useState('');
  const [landmark, setLandmark] = useState('');
  const [city, setCity] = useState('Ballari');
  const [stateCode, setStateCode] = useState('KA');
  const [pincode, setPincode] = useState('583101');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [saving, setSaving] = useState(false);

  async function submitNew(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onCreateAddress({
        label,
        recipientName,
        phoneE164,
        addressLine1,
        addressLine2: null,
        landmark: landmark || null,
        city,
        stateCode,
        pincode,
        countryCode: 'IN',
        deliveryInstructions: deliveryInstructions || null,
        isDefault: addresses.length === 0,
      });
      setAddressLine1('');
      setLandmark('');
      setDeliveryInstructions('');
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 rounded-2xl border border-[#DCE3EB] bg-white p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold text-[#173B57]">Saved Delivery Addresses</h3>
          <p className="text-xs text-slate-500">
            Manual address entry enabled (live map pin selection deferred until map SDK credentials
            are configured).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="rounded-lg border border-[#173B57] px-3 py-1.5 text-xs font-semibold text-[#173B57]"
        >
          {showForm ? 'Cancel' : '+ Add Address'}
        </button>
      </div>

      {addresses.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {addresses.map((addr) => (
            <div
              key={addr.id}
              className={`rounded-xl border p-3.5 ${
                selectedAddressId === addr.id
                  ? 'border-[#FF7043] bg-[#FF7043]/5'
                  : 'border-[#DCE3EB] bg-[#F5F7FA]/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-[#173B57]">{addr.label}</span>
                {addr.isDefault ? (
                  <span className="rounded-full bg-[#249B65]/15 px-2 py-0.5 text-[11px] font-semibold text-[#1B774D]">
                    Default
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm font-semibold text-[#173B57]">{addr.recipientName}</p>
              <p className="text-xs text-slate-600">
                {addr.addressLine1}
                {addr.landmark ? `, ${addr.landmark}` : ''}, {addr.city} – {addr.pincode}
              </p>
              <p className="text-xs text-slate-500">{addr.phoneE164}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {onSelectAddress ? (
                  <button
                    type="button"
                    onClick={() => onSelectAddress(addr)}
                    className="rounded-lg bg-[#173B57] px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    {selectedAddressId === addr.id ? 'Selected' : 'Deliver Here'}
                  </button>
                ) : null}
                {!addr.isDefault ? (
                  <button
                    type="button"
                    onClick={() => onSetDefault(addr.id)}
                    className="rounded-lg border border-[#DCE3EB] bg-white px-2.5 py-1 text-xs font-medium text-[#173B57]"
                  >
                    Set Default
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onDeleteAddress(addr.id)}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {showForm ? (
        <form onSubmit={submitNew} className="grid gap-3 border-t border-[#DCE3EB] pt-4 sm:grid-cols-2">
          <input
            required
            placeholder="Label (Home, Work)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Recipient Name"
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Phone (+919876543210)"
            value={phoneE164}
            onChange={(e) => setPhoneE164(e.target.value)}
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Address Line 1"
            value={addressLine1}
            onChange={(e) => setAddressLine1(e.target.value)}
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          />
          <input
            placeholder="Landmark (Optional)"
            value={landmark}
            onChange={(e) => setLandmark(e.target.value)}
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              required
              placeholder="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="rounded-xl border border-[#DCE3EB] px-2.5 py-2 text-sm"
            />
            <input
              required
              placeholder="State"
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              className="rounded-xl border border-[#DCE3EB] px-2.5 py-2 text-sm"
            />
            <input
              required
              placeholder="PIN"
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value)}
              className="rounded-xl border border-[#DCE3EB] px-2.5 py-2 text-sm"
            />
          </div>
          <input
            placeholder="Delivery instructions (e.g. Ring bell once)"
            value={deliveryInstructions}
            onChange={(e) => setDeliveryInstructions(e.target.value)}
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm sm:col-span-2"
          />
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#173B57] px-4 py-2.5 text-sm font-semibold text-white sm:col-span-2"
          >
            {saving ? 'Saving Address...' : 'Save Delivery Address'}
          </button>
        </form>
      ) : null}
    </div>
  );
}

export function UnifiedCheckoutView({
  cart,
  addresses,
  selectedAddress,
  paymentMethod,
  preview,
  submitting,
  confirmedOrder,
  onSelectAddress,
  onPaymentMethodChange,
  onCreateAddress,
  onSetDefaultAddress,
  onDeleteAddress,
  onRefreshPreview,
  onPlaceOrder,
  onTrackOrder,
}: {
  cart: CustomerCartState | null;
  addresses: CustomerAddress[];
  selectedAddress: CustomerAddress | null;
  paymentMethod: PaymentMethodType;
  preview: CheckoutPreviewResult | null;
  submitting: boolean;
  confirmedOrder: CustomerOrderSummary | null;
  onSelectAddress: (addr: CustomerAddress) => void;
  onPaymentMethodChange: (method: PaymentMethodType) => void;
  onCreateAddress: (input: Omit<CustomerAddress, 'id'>) => Promise<void>;
  onSetDefaultAddress: (id: string) => Promise<void>;
  onDeleteAddress: (id: string) => Promise<void>;
  onRefreshPreview: () => void;
  onPlaceOrder: () => void;
  onTrackOrder: (orderGroupId: string) => void;
}) {
  if (confirmedOrder) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-[#249B65]/40 bg-white p-6 shadow-xs">
        <span className="rounded-full bg-[#249B65]/15 px-3 py-1 text-xs font-bold text-[#1B774D]">
          ORDER CONFIRMED BY SERVER
        </span>
        <h2 className="mt-3 text-2xl font-bold text-[#173B57]">
          Order {confirmedOrder.orderGroupCode}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Grand Total: <strong>{formatPaiseInr(confirmedOrder.grandTotalMinor)}</strong> · Payment:{' '}
          <strong>{confirmedOrder.paymentMethod}</strong> · Separate Deliveries:{' '}
          <strong>{confirmedOrder.separateDeliveriesCount}</strong>
        </p>
        <div className="mt-4 space-y-2">
          {confirmedOrder.deliveries.map((d) => (
            <div
              key={d.sellerOrderId}
              className="flex flex-wrap items-center justify-between rounded-xl bg-[#F5F7FA] px-4 py-3 text-xs"
            >
              <div>
                <p className="font-bold text-[#173B57]">{d.sellerOrderCode}</p>
                <p className="text-slate-600">
                  {d.fulfilmentMode.replace(/_/g, ' ')} · Status: {d.status}
                </p>
              </div>
              <div className="text-right">
                <p className="font-semibold text-[#173B57]">
                  COD on delivery: {formatPaiseInr(d.codPayableOnDeliveryMinor)}
                </p>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => onTrackOrder(confirmedOrder.id)}
          className="mt-5 w-full rounded-xl bg-[#173B57] px-5 py-3 text-sm font-semibold text-white"
        >
          Track All Deliveries
        </button>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <h2 className="text-xl font-bold text-[#173B57]">Unified Multi-Seller Checkout</h2>

      <AddressBookPanel
        addresses={addresses}
        selectedAddressId={selectedAddress?.id}
        onSelectAddress={onSelectAddress}
        onCreateAddress={onCreateAddress}
        onSetDefault={onSetDefaultAddress}
        onDeleteAddress={onDeleteAddress}
      />

      {/* Payment Method */}
      <div className="rounded-2xl border border-[#DCE3EB] bg-white p-5">
        <h3 className="text-base font-bold text-[#173B57]">Payment Method</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onPaymentMethodChange(PaymentMethodType.COD)}
            className={`rounded-xl border p-4 text-left ${
              paymentMethod === PaymentMethodType.COD
                ? 'border-[#173B57] bg-[#173B57]/5'
                : 'border-[#DCE3EB]'
            }`}
          >
            <p className="text-sm font-bold text-[#173B57]">Cash on Delivery (COD)</p>
            <p className="mt-1 text-xs text-slate-600">
              Pay the exact per-delivery amount shown when each physical delivery arrives.
            </p>
          </button>
          <button
            type="button"
            onClick={() => onPaymentMethodChange(PaymentMethodType.ONLINE)}
            className={`rounded-xl border p-4 text-left ${
              paymentMethod === PaymentMethodType.ONLINE
                ? 'border-[#173B57] bg-[#173B57]/5'
                : 'border-[#DCE3EB]'
            }`}
          >
            <p className="text-sm font-bold text-[#173B57]">
              Online Payment (Local Dev Mock Only)
            </p>
            <p className="mt-1 text-xs text-amber-700">
              Live payment gateway is not connected in local development. No real card or UPI charge
              is processed.
            </p>
          </button>
        </div>
      </div>

      {/* Authoritative Server Preview */}
      <div className="rounded-2xl border border-[#DCE3EB] bg-white p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-[#173B57]">Server-Verified Order Summary</h3>
          <button
            type="button"
            onClick={onRefreshPreview}
            className="rounded-lg border border-[#DCE3EB] px-3 py-1.5 text-xs font-semibold text-[#173B57]"
          >
            Calculate Summary
          </button>
        </div>

        {preview ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl bg-[#F5F7FA] p-3 text-xs text-[#173B57]">
              {preview.honestDeliveryNotice}
            </div>
            {preview.fulfilmentGroups.map((fg) => (
              <div
                key={`${fg.sellerId}-${fg.branchId}`}
                className="flex flex-wrap items-center justify-between rounded-xl border border-[#DCE3EB] p-3 text-xs"
              >
                <div>
                  <p className="font-bold text-[#173B57]">
                    {fg.sellerName} ({fg.branchName})
                  </p>
                  <p className="text-slate-600">
                    {fg.fulfilmentMode.replace(/_/g, ' ')} · ETA: {fg.etaLabel}
                  </p>
                </div>
                <div className="text-right">
                  <p>Items: {formatPaiseInr(fg.itemSubtotalMinor)}</p>
                  <p>Delivery: {formatPaiseInr(fg.deliveryFeeMinor)}</p>
                  {paymentMethod === PaymentMethodType.COD ? (
                    <p className="font-bold text-[#173B57]">
                      Pay on this delivery: {formatPaiseInr(fg.codPayableOnDeliveryMinor)}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}

            <div className="space-y-1 border-t border-[#DCE3EB] pt-3 text-sm">
              <div className="flex justify-between">
                <span>Items Subtotal</span>
                <span>{formatPaiseInr(preview.totals.itemsSubtotalMinor)}</span>
              </div>
              <div className="flex justify-between">
                <span>Total Delivery Charges</span>
                <span>{formatPaiseInr(preview.totals.deliveryFeeTotalMinor)}</span>
              </div>
              <div className="flex justify-between">
                <span>Taxes &amp; Fees</span>
                <span>{formatPaiseInr(preview.totals.taxTotalMinor)}</span>
              </div>
              <div className="flex justify-between pt-2 text-base font-bold text-[#173B57]">
                <span>Final Payable Total</span>
                <span>{formatPaiseInr(preview.totals.grandTotalMinor)}</span>
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-600">
            Select a delivery address and click &ldquo;Calculate Summary&rdquo; to load authoritative
            backend delivery fees and ETAs.
          </p>
        )}

        <button
          type="button"
          disabled={submitting || !selectedAddress || !cart?.canCheckout || !preview}
          onClick={onPlaceOrder}
          className="mt-5 w-full rounded-xl bg-[#FF7043] px-5 py-3.5 text-sm font-semibold text-white hover:bg-[#e65e33] disabled:bg-slate-200 disabled:text-slate-500"
        >
          {submitting ? 'Confirming Order with Server...' : 'Place Unified Order'}
        </button>
      </div>
    </section>
  );
}
