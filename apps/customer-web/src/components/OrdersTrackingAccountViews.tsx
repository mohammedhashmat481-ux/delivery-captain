import React, { useState } from 'react';
import {
  CustomerAddress,
  CustomerNotificationItem,
  CustomerOrderSummary,
  CustomerProfile,
  formatPaiseInr,
  UnifiedOrderTrackingResponse,
} from '../api/customerApi';
import { AddressBookPanel } from './CartCheckoutViews';

export function OrderHistoryView({
  orders,
  loading,
  onSelectOrder,
}: {
  orders: CustomerOrderSummary[];
  loading: boolean;
  onSelectOrder: (orderGroupId: string) => void;
}) {
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'>('ALL');

  const filtered = orders.filter((o) => {
    if (filter === 'ALL') return true;
    if (filter === 'COMPLETED') return o.status === 'DELIVERED';
    if (filter === 'CANCELLED') return o.status === 'CANCELLED' || o.status === 'PARTIALLY_CANCELLED';
    return o.status !== 'DELIVERED' && o.status !== 'CANCELLED';
  });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-[#173B57]">My Orders</h2>
        <div className="flex gap-1.5 text-xs font-semibold">
          {(['ALL', 'ACTIVE', 'COMPLETED', 'CANCELLED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-lg px-3 py-1.5 ${
                filter === tab
                  ? 'bg-[#173B57] text-white'
                  : 'border border-[#DCE3EB] bg-white text-[#173B57]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[#DCE3EB] bg-white p-8 text-center text-sm text-slate-500">
          Loading order history...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCE3EB] bg-white p-8 text-center text-sm text-slate-600">
          No orders in this category yet.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => (
            <div
              key={order.id}
              className="rounded-2xl border border-[#DCE3EB] bg-white p-5 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-base font-bold text-[#173B57]">{order.orderGroupCode}</p>
                  <p className="text-xs text-slate-500">
                    {order.separateDeliveriesCount} separate delivery group(s) · {order.paymentMethod}{' '}
                    · {order.deliveryCity} ({order.deliveryPincode})
                  </p>
                </div>
                <div className="text-right">
                  <span className="rounded-full bg-[#173B57]/10 px-2.5 py-1 text-xs font-bold text-[#173B57]">
                    {order.status}
                  </span>
                  <p className="mt-1 text-base font-bold text-[#173B57]">
                    {formatPaiseInr(order.grandTotalMinor)}
                  </p>
                </div>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {order.deliveries.map((d) => (
                  <div
                    key={d.sellerOrderId}
                    className="rounded-xl bg-[#F5F7FA] px-3 py-2 text-xs text-slate-700"
                  >
                    <p className="font-semibold text-[#173B57]">
                      {d.sellerOrderCode} · {d.fulfilmentMode.replace(/_/g, ' ')}
                    </p>
                    <p>
                      Status: <strong>{d.status}</strong> · COD due:{' '}
                      {formatPaiseInr(d.codPayableOnDeliveryMinor)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => onSelectOrder(order.id)}
                  className="rounded-xl bg-[#FF7043] px-4 py-2 text-xs font-semibold text-white hover:bg-[#e65e33]"
                >
                  Track Deliveries &amp; Details
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function UnifiedTrackingView({
  tracking,
  loading,
  onBack,
  onRefresh,
  onCancelDelivery,
}: {
  tracking: UnifiedOrderTrackingResponse | null;
  loading: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onCancelDelivery: (orderGroupId: string, sellerOrderId: string) => Promise<void>;
}) {
  if (loading || !tracking) {
    return (
      <div className="rounded-2xl border border-[#DCE3EB] bg-white p-8 text-center text-sm text-slate-500">
        Loading unified delivery tracking...
      </div>
    );
  }

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg border border-[#DCE3EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#173B57]"
        >
          ← Back to Orders
        </button>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-lg bg-[#173B57] px-3.5 py-1.5 text-xs font-semibold text-white"
        >
          Refresh Status
        </button>
      </div>

      <div className="rounded-2xl border border-[#DCE3EB] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#C8431B]">
              Unified Multi-Delivery Tracking
            </p>
            <h2 className="text-2xl font-bold text-[#173B57]">{tracking.orderGroupCode}</h2>
            <p className="mt-1 text-xs text-slate-600">{tracking.honestDeliveryNotice}</p>
          </div>
          <div className="text-right">
            <span className="rounded-full bg-[#249B65]/15 px-3 py-1 text-xs font-bold text-[#1B774D]">
              {tracking.overallStatus}
            </span>
            <p className="mt-1 text-sm font-bold text-[#173B57]">
              Total: {formatPaiseInr(tracking.grandTotalMinor)} ({tracking.paymentMethod})
            </p>
          </div>
        </div>

        {!tracking.liveLocationSupported ? (
          <div className="mt-3 rounded-xl bg-[#F5F7FA] px-3.5 py-2.5 text-xs text-slate-600">
            Status-based tracking active (auto-refresh recommended every{' '}
            {Math.round(tracking.pollingRecommendedIntervalMs / 1000)}s). Live GPS rider map
            streaming is not enabled in local development.
          </div>
        ) : null}
      </div>

      {/* Individual Seller Delivery Cards */}
      <div className="space-y-4">
        {tracking.deliveries.map((d, idx) => (
          <article
            key={d.sellerOrderId}
            className="rounded-2xl border border-[#DCE3EB] bg-white p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EB]/60 pb-3">
              <div>
                <p className="text-xs font-semibold text-[#C8431B]">
                  Delivery {idx + 1} of {tracking.separateDeliveriesCount} ·{' '}
                  {d.fulfilmentMode.replace(/_/g, ' ')}
                </p>
                <h3 className="text-base font-bold text-[#173B57]">
                  {d.sellerName} ({d.sellerOrderCode})
                </h3>
              </div>
              <div className="text-right">
                <span className="rounded-full bg-[#173B57] px-2.5 py-1 text-xs font-semibold text-white">
                  {d.sellerOrderStatus}
                </span>
                <p className="mt-1 text-xs font-semibold text-slate-700">
                  COD on this delivery: {formatPaiseInr(d.codPayableOnDeliveryMinor)}
                </p>
              </div>
            </div>

            {d.localDelivery ? (
              <div className="mt-3 rounded-xl bg-[#249B65]/10 p-3.5 text-xs text-[#173B57]">
                <p className="font-bold">
                  Local Rider Delivery Status: {d.localDelivery.status}
                </p>
                <p className="mt-0.5">
                  Rider assigned: {d.localDelivery.riderAssigned ? 'Yes' : 'Awaiting dispatch'}
                </p>
                <p className="mt-0.5 text-slate-600">{d.localDelivery.trackingNotice}</p>
              </div>
            ) : null}

            {d.courierShipment ? (
              <div className="mt-3 rounded-xl bg-[#173B57]/5 p-3.5 text-xs text-[#173B57]">
                <p className="font-bold">
                  Third-Party Courier: {d.courierShipment.carrierCode} · AWB:{' '}
                  {d.courierShipment.awbNumber}
                </p>
                <p className="mt-0.5">
                  Shipment Status: <strong>{d.courierShipment.normalizedStatus}</strong>
                  {d.courierShipment.isMockShipment ? ' (Local Mock Carrier)' : ''}
                </p>
                {d.courierShipment.timeline.length > 0 ? (
                  <ul className="mt-2 space-y-1 border-t border-[#DCE3EB] pt-2">
                    {d.courierShipment.timeline.map((ev) => (
                      <li key={ev.id}>
                        <strong>{ev.normalizedStatus}</strong>
                        {ev.locationText ? ` · ${ev.locationText}` : ''}
                        {ev.description ? ` — ${ev.description}` : ''}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            <div className="mt-3 space-y-1 text-xs text-slate-700">
              <p className="font-semibold text-[#173B57]">Items in this delivery:</p>
              {d.items.map((item) => (
                <p key={`${item.productId}-${item.variantId}`}>
                  {item.productName} ({item.variantName}) × {item.quantity} —{' '}
                  {formatPaiseInr(item.lineSubtotalMinor)}
                </p>
              ))}
            </div>

            {d.sellerOrderStatus === 'PENDING_ACCEPTANCE' || d.sellerOrderStatus === 'ACCEPTED' ? (
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => onCancelDelivery(tracking.orderGroupId, d.sellerOrderId)}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  Cancel This Delivery
                </button>
              </div>
            ) : null}
          </article>
        ))}
      </div>

      {tracking.refunds.length > 0 ? (
        <div className="rounded-2xl border border-[#DCE3EB] bg-white p-5">
          <h3 className="text-base font-bold text-[#173B57]">Refund Status</h3>
          <div className="mt-2 space-y-2 text-xs">
            {tracking.refunds.map((r) => (
              <div key={r.id} className="flex justify-between rounded-xl bg-[#F5F7FA] p-3">
                <span>
                  {r.reason} · Status: <strong>{r.status}</strong>
                </span>
                <strong>{formatPaiseInr(r.amountMinor)}</strong>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function NotificationsView({
  notifications,
  unreadCount,
  onMarkRead,
  onMarkAllRead,
  onOpenOrder,
}: {
  notifications: CustomerNotificationItem[];
  unreadCount: number;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenOrder: (orderGroupId: string) => void;
}) {
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-[#173B57]">Notifications</h2>
          <p className="text-xs text-slate-500">{unreadCount} unread notification(s)</p>
        </div>
        {unreadCount > 0 ? (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="rounded-lg border border-[#173B57] px-3 py-1.5 text-xs font-semibold text-[#173B57]"
          >
            Mark All Read
          </button>
        ) : null}
      </div>

      {notifications.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCE3EB] bg-white p-8 text-center text-sm text-slate-500">
          You have no notifications yet. Order, delivery, and refund updates will appear here.
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`rounded-2xl border p-4 ${
                n.isRead ? 'border-[#DCE3EB] bg-white' : 'border-[#FF7043]/50 bg-[#FF7043]/5'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[#C8431B]">
                    {n.category.replace(/_/g, ' ')}
                  </span>
                  <h3 className="text-sm font-bold text-[#173B57]">{n.title}</h3>
                  <p className="mt-1 text-xs text-slate-700">{n.body}</p>
                </div>
                <div className="flex gap-2">
                  {n.orderGroupId ? (
                    <button
                      type="button"
                      onClick={() => onOpenOrder(n.orderGroupId!)}
                      className="rounded-lg bg-[#173B57] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      View Order
                    </button>
                  ) : null}
                  {!n.isRead ? (
                    <button
                      type="button"
                      onClick={() => onMarkRead(n.id)}
                      className="rounded-lg border border-[#DCE3EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#173B57]"
                    >
                      Mark Read
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function CustomerAccountView({
  profile,
  addresses,
  onSaveProfile,
  onCreateAddress,
  onSetDefaultAddress,
  onDeleteAddress,
  onLogout,
}: {
  profile: CustomerProfile | null;
  addresses: CustomerAddress[];
  onSaveProfile: (patch: {
    fullName: string;
    defaultCity: string | null;
    defaultPincode: string | null;
    pushNotificationsEnabled: boolean;
  }) => Promise<void>;
  onCreateAddress: (input: Omit<CustomerAddress, 'id'>) => Promise<void>;
  onSetDefaultAddress: (id: string) => Promise<void>;
  onDeleteAddress: (id: string) => Promise<void>;
  onLogout: () => void;
}) {
  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [defaultCity, setDefaultCity] = useState(profile?.defaultCity ?? '');
  const [defaultPincode, setDefaultPincode] = useState(profile?.defaultPincode ?? '');
  const [pushEnabled, setPushEnabled] = useState(profile?.pushNotificationsEnabled ?? true);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  return (
    <section className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-[#173B57]">My Account &amp; Support</h2>
        <button
          type="button"
          onClick={onLogout}
          className="rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
        >
          Sign Out
        </button>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await onSaveProfile({
            fullName: fullName.trim(),
            defaultCity: defaultCity.trim() || null,
            defaultPincode: defaultPincode.trim() || null,
            pushNotificationsEnabled: pushEnabled,
          });
          setSavedNotice('Profile saved.');
        }}
        className="space-y-3 rounded-2xl border border-[#DCE3EB] bg-white p-5"
      >
        <h3 className="text-base font-bold text-[#173B57]">Profile Information</h3>
        {savedNotice ? <p className="text-xs font-semibold text-[#249B65]">{savedNotice}</p> : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full Name"
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          />
          <input
            value={defaultCity}
            onChange={(e) => setDefaultCity(e.target.value)}
            placeholder="Default City"
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          />
          <input
            value={defaultPincode}
            onChange={(e) => setDefaultPincode(e.target.value)}
            placeholder="Default PIN"
            maxLength={6}
            className="rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
          />
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-[#173B57]">
          <input
            type="checkbox"
            checked={pushEnabled}
            onChange={(e) => setPushEnabled(e.target.checked)}
          />
          Enable order &amp; delivery notifications
        </label>
        <button
          type="submit"
          className="rounded-xl bg-[#173B57] px-4 py-2 text-xs font-semibold text-white"
        >
          Save Profile
        </button>
      </form>

      <AddressBookPanel
        addresses={addresses}
        onCreateAddress={onCreateAddress}
        onSetDefault={onSetDefaultAddress}
        onDeleteAddress={onDeleteAddress}
      />

      <div className="rounded-2xl border border-[#DCE3EB] bg-white p-5 text-xs text-slate-600">
        <h3 className="text-sm font-bold text-[#173B57]">Help, Support &amp; Policies</h3>
        <p className="mt-1">
          Dedicated live support ticketing backend is planned for a future phase. For order issues,
          reference your Order Group Code from Order History when contacting DeliveryCaptain
          Operations.
        </p>
        <p className="mt-2 font-medium text-[#173B57]">
          DeliveryCaptain Terms of Use · Location &amp; Data Privacy Policy (local documentation)
        </p>
      </div>
    </section>
  );
}
