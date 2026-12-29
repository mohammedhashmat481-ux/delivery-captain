import React, { useState } from 'react';
import { OrderGroupStatus, PaymentMethodType } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import { AdminOrderGroupItem } from '../api/opsApi';

function formatInr(paiseRaw: string): string {
  const val = BigInt(paiseRaw || '0');
  const whole = val / 100n;
  const frac = (val % 100n).toString().padStart(2, '0');
  return `₹${whole.toString()}.${frac}`;
}

export function AdminOrdersPanel({
  orders,
  onFilter,
  onSimulateCarrierEvent,
}: {
  orders: AdminOrderGroupItem[];
  onFilter: (filters: { status?: string; paymentMethod?: string; search?: string }) => Promise<void>;
  onSimulateCarrierEvent: (
    orderGroupId: string,
    shipmentId: string,
    status: 'PICKED_UP' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED',
  ) => Promise<void>;
}) {
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(orders[0]?.id ?? null);

  const selected = orders.find((o) => o.id === selectedId) ?? orders[0] ?? null;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
          Global Orders, Fulfilment &amp; Per-Delivery COD Monitor
        </h2>
        <p className="text-sm text-[#526475]">
          Inspect multi-seller parent orders, fulfilment mode splits, local delivery jobs, mock carrier shipments, and independent COD obligations.
        </p>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-[#DCE3EB] p-4 flex flex-wrap gap-3 items-end">
        <div className="min-w-[180px] flex-1">
          <label htmlFor="admin-ord-search" className="block text-xs font-semibold text-[#173B57] mb-1">
            Search Order Code / City / PIN
          </label>
          <input
            id="admin-ord-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="DC-ORD-..."
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-sm"
          />
        </div>
        <div>
          <label htmlFor="admin-ord-status" className="block text-xs font-semibold text-[#173B57] mb-1">
            Order Group Status
          </label>
          <select
            id="admin-ord-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-sm bg-white"
          >
            <option value="">All Statuses</option>
            {Object.values(OrderGroupStatus).map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="admin-ord-pay" className="block text-xs font-semibold text-[#173B57] mb-1">
            Payment Method
          </label>
          <select
            id="admin-ord-pay"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-sm bg-white"
          >
            <option value="">All Methods</option>
            {Object.values(PaymentMethodType).map((pm) => (
              <option key={pm} value={pm}>
                {pm}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() =>
            void onFilter({
              ...(statusFilter ? { status: statusFilter } : {}),
              ...(paymentFilter ? { paymentMethod: paymentFilter } : {}),
              ...(search.trim() ? { search: search.trim() } : {}),
            })
          }
          className="min-h-[38px] px-4 rounded-lg text-xs font-semibold text-white cursor-pointer"
          style={{ backgroundColor: dcColors.navy }}
        >
          Apply Filters
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-8 text-center text-sm text-[#526475]">
          No parent orders recorded yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-2 space-y-2.5">
            {orders.map((ord) => {
              const isSelected = selected?.id === ord.id;
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => setSelectedId(ord.id)}
                  className="w-full text-left bg-white rounded-xl border p-4 space-y-1.5 cursor-pointer"
                  style={{
                    borderColor: isSelected ? dcColors.coral : dcColors.border,
                    boxShadow: isSelected ? '0 0 0 1px #FF7043' : 'none',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#173B57]">{ord.orderGroupCode}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#E8EEF3] text-[#173B57]">
                      {ord.status}
                    </span>
                  </div>
                  <div className="text-xs text-[#526475]">
                    {ord.sellerOrderCount} seller order(s) • {ord.paymentMethod} • {ord.deliveryCity} ({ord.deliveryPincode})
                  </div>
                  <div className="text-xs font-semibold text-[#173B57]">
                    Total: {formatInr(ord.grandTotalMinor)} • COD Obligations: {ord.codObligations.length}
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="lg:col-span-3 bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EB] pb-3">
                <div>
                  <div className="text-lg font-bold text-[#173B57]">{selected.orderGroupCode}</div>
                  <div className="text-xs text-[#526475]">
                    Customer: {selected.customerRefId} • {selected.deliveryCity} ({selected.deliveryPincode}) • {selected.paymentMethod}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold text-[#173B57]">
                    {formatInr(selected.grandTotalMinor)}
                  </div>
                  <div className="text-xs text-[#526475]">
                    Items {formatInr(selected.itemsSubtotalMinor)} + Delivery{' '}
                    {formatInr(selected.deliveryFeeTotalMinor)}
                  </div>
                </div>
              </div>

              {/* Seller Order & Fulfilment Breakdown */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase text-[#526475]">
                  Child Seller Orders &amp; Fulfilment Splits ({selected.sellerOrders.length})
                </div>
                {selected.sellerOrders.map((so) => (
                  <div
                    key={so.id}
                    className="p-3.5 rounded-lg border border-[#DCE3EB] bg-[#F5F7FA] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-[#173B57]">
                        {so.sellerOrderCode} ({so.businessCategory})
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-[#DCE3EB] text-[#173B57]">
                        {so.status}
                      </span>
                    </div>
                    <div className="text-xs text-[#526475]">
                      Seller: <code>{so.sellerId}</code> • Mode: <strong>{so.fulfilmentMode}</strong> • Subtotal:{' '}
                      {formatInr(so.itemSubtotalMinor)}
                    </div>

                    {so.deliveryJobs.map((dj) => (
                      <div key={dj.id} className="text-xs bg-white p-2 rounded border border-[#DCE3EB]">
                        Local Delivery Job <code>{dj.id.slice(0, 8)}</code> • Status:{' '}
                        <strong>{dj.status}</strong> • Rider: {dj.riderAssigned ? 'Assigned' : 'Unassigned (Phase 5)'} • COD Due:{' '}
                        {formatInr(dj.codAmountDueMinor)}
                      </div>
                    ))}

                    {so.carrierShipments.map((cs) => (
                      <div key={cs.id} className="text-xs bg-white p-2.5 rounded border border-[#DCE3EB] space-y-2">
                        <div>
                          Mock Carrier Shipment ({cs.carrierCode}) • AWB: <strong>{cs.awbNumber}</strong> • Status:{' '}
                          <strong>{cs.status}</strong> • COD: {formatInr(cs.codAmountMinor)}
                        </div>
                        {cs.isMockShipment && cs.status !== 'DELIVERED' && cs.status !== 'CANCELLED' && (
                          <div className="flex flex-wrap gap-1.5">
                            {(['PICKED_UP', 'IN_TRANSIT', 'DELIVERED'] as const).map((ev) => (
                              <button
                                key={ev}
                                type="button"
                                onClick={() => void onSimulateCarrierEvent(selected.id, cs.id, ev)}
                                className="px-2.5 py-1 rounded text-[11px] font-semibold bg-[#173B57] text-white cursor-pointer"
                              >
                                Mock {ev}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {/* Independent Per-Delivery COD Obligations */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-[#526475]">
                  Per-Delivery COD Obligations ({selected.codObligations.length})
                </div>
                {selected.codObligations.length === 0 ? (
                  <div className="text-xs text-[#526475]">No COD obligations (non-COD order).</div>
                ) : (
                  <div className="space-y-1.5">
                    {selected.codObligations.map((ob, idx) => (
                      <div
                        key={`${ob.sellerOrderId}-${idx}`}
                        className="flex flex-wrap items-center justify-between text-xs p-2.5 rounded-lg border border-[#DCE3EB]"
                      >
                        <span className="font-semibold text-[#173B57]">
                          {ob.type} • SellerOrder {ob.sellerOrderId.slice(0, 8)}
                        </span>
                        <span className="text-[#526475]">
                          {formatInr(ob.expectedAmountMinor)} • <strong>{ob.status}</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
