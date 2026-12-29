import React, { useState } from 'react';
import { FulfilmentMode, SellerOrderStatus } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import { formatPaiseToInr, SellerOrderRecord } from '../api/sellerApi';
import { StatusBadge } from './SellerPanels';

type OrderTabFilter = 'ALL' | 'NEW' | 'ACTIVE' | 'HISTORY' | 'CANCELLED';

function orderStatusTone(
  status: SellerOrderStatus,
): 'navy' | 'success' | 'warning' | 'danger' | 'coral' {
  switch (status) {
    case SellerOrderStatus.PENDING_ACCEPTANCE:
      return 'coral';
    case SellerOrderStatus.ACCEPTED:
    case SellerOrderStatus.PREPARING:
    case SellerOrderStatus.PACKED:
      return 'warning';
    case SellerOrderStatus.READY_FOR_PICKUP:
    case SellerOrderStatus.DISPATCHED:
    case SellerOrderStatus.DELIVERED:
      return 'success';
    case SellerOrderStatus.REJECTED:
    case SellerOrderStatus.CANCELLED:
    case SellerOrderStatus.RETURNED:
      return 'danger';
    default:
      return 'navy';
  }
}

function formatModeLabel(mode: FulfilmentMode | null): string {
  switch (mode) {
    case FulfilmentMode.INSTANT_DELIVERY:
      return 'Mode A • Instant Delivery';
    case FulfilmentMode.LOCAL_STORE_DELIVERY:
      return 'Mode B • Local Store Delivery';
    case FulfilmentMode.THIRD_PARTY_SHIPPING:
      return 'Mode D • Third-Party Shipping';
    case FulfilmentMode.HUB_CONSOLIDATED_SHIPMENT:
      return 'Mode C • Hub (Deferred)';
    default:
      return 'Standard';
  }
}

export function OrdersPanel({
  orders,
  onAccept,
  onReject,
  onMarkPreparing,
  onMarkPacked,
  onMarkReady,
  onUpdatePrep,
  onCancel,
}: {
  orders: SellerOrderRecord[];
  onAccept: (sellerOrderId: string, prepEstimateMinutes?: number) => Promise<void>;
  onReject: (sellerOrderId: string, reason: string) => Promise<void>;
  onMarkPreparing: (sellerOrderId: string, prepEstimateMinutes?: number) => Promise<void>;
  onMarkPacked: (sellerOrderId: string) => Promise<void>;
  onMarkReady: (sellerOrderId: string) => Promise<void>;
  onUpdatePrep: (sellerOrderId: string, prepEstimateMinutes: number) => Promise<void>;
  onCancel: (sellerOrderId: string, reason: string) => Promise<void>;
}) {
  const [filterTab, setFilterTab] = useState<OrderTabFilter>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(orders[0]?.id ?? null);
  const [prepInput, setPrepInput] = useState('20');
  const [reasonInput, setReasonInput] = useState('');

  const pendingCount = orders.filter((o) => o.status === SellerOrderStatus.PENDING_ACCEPTANCE).length;
  const activeCount = orders.filter((o) =>
    [
      SellerOrderStatus.ACCEPTED,
      SellerOrderStatus.PREPARING,
      SellerOrderStatus.PACKED,
      SellerOrderStatus.READY_FOR_PICKUP,
      SellerOrderStatus.DISPATCHED,
    ].includes(o.status),
  ).length;
  const completedCount = orders.filter((o) => o.status === SellerOrderStatus.DELIVERED).length;
  const cancelledCount = orders.filter((o) =>
    [SellerOrderStatus.REJECTED, SellerOrderStatus.CANCELLED, SellerOrderStatus.RETURNED].includes(
      o.status,
    ),
  ).length;

  const filteredOrders = orders.filter((o) => {
    if (filterTab === 'NEW') return o.status === SellerOrderStatus.PENDING_ACCEPTANCE;
    if (filterTab === 'ACTIVE') {
      return [
        SellerOrderStatus.ACCEPTED,
        SellerOrderStatus.PREPARING,
        SellerOrderStatus.PACKED,
        SellerOrderStatus.READY_FOR_PICKUP,
        SellerOrderStatus.DISPATCHED,
      ].includes(o.status);
    }
    if (filterTab === 'HISTORY') return o.status === SellerOrderStatus.DELIVERED;
    if (filterTab === 'CANCELLED') {
      return [SellerOrderStatus.REJECTED, SellerOrderStatus.CANCELLED, SellerOrderStatus.RETURNED].includes(
        o.status,
      );
    }
    return true;
  });

  const selectedOrder =
    filteredOrders.find((o) => o.id === selectedId) ?? filteredOrders[0] ?? null;

  const parsePrep = () => {
    const parsed = Number.parseInt(prepInput, 10);
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : undefined;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
            Orders &amp; Fulfilment
          </h2>
          <p className="text-sm text-[#526475]">
            Accept incoming orders, update preparation and packing milestones, and track pickup readiness.
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-4">
          <div className="text-xs font-semibold uppercase text-[#526475]">New Orders</div>
          <div className="text-2xl font-bold mt-1" style={{ color: dcColors.coralAccessibleText }}>
            {pendingCount}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-4">
          <div className="text-xs font-semibold uppercase text-[#526475]">In Fulfilment</div>
          <div className="text-2xl font-bold mt-1" style={{ color: dcColors.navy }}>
            {activeCount}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-4">
          <div className="text-xs font-semibold uppercase text-[#526475]">Delivered</div>
          <div className="text-2xl font-bold mt-1" style={{ color: dcColors.success }}>
            {completedCount}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-4">
          <div className="text-xs font-semibold uppercase text-[#526475]">Rejected / Cancelled</div>
          <div className="text-2xl font-bold mt-1 text-[#C62828]">{cancelledCount}</div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['ALL', `All (${orders.length})`],
            ['NEW', `New (${pendingCount})`],
            ['ACTIVE', `Preparing / Ready (${activeCount})`],
            ['HISTORY', `Completed (${completedCount})`],
            ['CANCELLED', `Cancelled / Rejected (${cancelledCount})`],
          ] as Array<[OrderTabFilter, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilterTab(id)}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer border"
            style={{
              backgroundColor: filterTab === id ? dcColors.navy : '#FFFFFF',
              color: filterTab === id ? '#FFFFFF' : dcColors.navy,
              borderColor: dcColors.border,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {filteredOrders.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-8 text-center text-sm text-[#526475]">
          No seller orders match this filter yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Order List */}
          <div className="lg:col-span-2 space-y-2.5">
            {filteredOrders.map((order) => {
              const isSelected = selectedOrder?.id === order.id;
              return (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(order.id);
                    setReasonInput('');
                  }}
                  className="w-full text-left bg-white rounded-xl border p-4 space-y-2 cursor-pointer transition"
                  style={{
                    borderColor: isSelected ? dcColors.coral : dcColors.border,
                    boxShadow: isSelected ? '0 0 0 1px #FF7043' : 'none',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#173B57]">{order.sellerOrderCode}</span>
                    <StatusBadge label={order.status} tone={orderStatusTone(order.status)} />
                  </div>
                  <div className="text-xs text-[#526475]">
                    {formatModeLabel(order.fulfilmentMode)} • {order.items.length} item(s)
                  </div>
                  <div className="flex items-center justify-between text-xs font-semibold pt-1">
                    <span className="text-[#173B57]">
                      Items: {formatPaiseToInr(order.itemSubtotalMinor)}
                    </span>
                    <span className="text-[#249B65]">
                      Est. Net: {formatPaiseToInr(order.sellerNetExpectedMinor)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Order Detail & Workflow Actions */}
          {selectedOrder && (
            <div className="lg:col-span-3 bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE3EB] pb-3">
                <div>
                  <div className="text-lg font-bold text-[#173B57]">
                    {selectedOrder.sellerOrderCode}
                  </div>
                  <div className="text-xs text-[#526475] mt-0.5">
                    {formatModeLabel(selectedOrder.fulfilmentMode)} • Category:{' '}
                    {selectedOrder.businessCategory}
                  </div>
                </div>
                <StatusBadge
                  label={selectedOrder.status}
                  tone={orderStatusTone(selectedOrder.status)}
                />
              </div>

              {/* Line Items */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-[#526475]">Order Items</div>
                <div className="divide-y divide-[#EEF2F6] border border-[#DCE3EB] rounded-lg">
                  {selectedOrder.items.map((item) => (
                    <div
                      key={item.id}
                      className="px-3.5 py-2.5 flex items-center justify-between text-sm"
                    >
                      <div>
                        <div className="font-semibold text-[#173B57]">
                          {item.productName} ({item.variantName})
                        </div>
                        <div className="text-xs text-[#526475]">
                          SKU: {item.sku} • Qty: {item.quantity} {item.unitType} ×{' '}
                          {formatPaiseToInr(item.unitPriceMinor)}
                        </div>
                      </div>
                      <div className="font-semibold text-[#173B57]">
                        {formatPaiseToInr(item.lineSubtotalMinor)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Fulfilment & Logistics Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F5F7FA] p-3.5 rounded-lg">
                <div>
                  <span className="text-[#526475]">Subtotal / Commission:</span>
                  <div className="font-semibold text-[#173B57] mt-0.5">
                    {formatPaiseToInr(selectedOrder.itemSubtotalMinor)} /{' '}
                    {formatPaiseToInr(selectedOrder.commissionMinor)}
                  </div>
                </div>
                <div>
                  <span className="text-[#526475]">Expected Seller Net:</span>
                  <div className="font-semibold text-[#249B65] mt-0.5">
                    {formatPaiseToInr(selectedOrder.sellerNetExpectedMinor)}
                  </div>
                </div>
                {selectedOrder.deliveryJobs[0] && (
                  <div>
                    <span className="text-[#526475]">Local Delivery Job:</span>
                    <div className="font-semibold text-[#173B57] mt-0.5">
                      {selectedOrder.deliveryJobs[0].status} • COD Due:{' '}
                      {formatPaiseToInr(selectedOrder.deliveryJobs[0].codAmountDueMinor)}
                    </div>
                  </div>
                )}
                {selectedOrder.carrierShipments[0] && (
                  <div>
                    <span className="text-[#526475]">Carrier Shipment (Local Mock):</span>
                    <div className="font-semibold text-[#173B57] mt-0.5">
                      AWB {selectedOrder.carrierShipments[0].awbNumber} (
                      {selectedOrder.carrierShipments[0].status})
                    </div>
                  </div>
                )}
                {selectedOrder.prepEstimateMinutes !== null && (
                  <div>
                    <span className="text-[#526475]">Prep Estimate:</span>
                    <div className="font-semibold text-[#173B57] mt-0.5">
                      {selectedOrder.prepEstimateMinutes} mins
                    </div>
                  </div>
                )}
              </div>

              {(selectedOrder.rejectionReason || selectedOrder.cancellationReason) && (
                <div className="p-3 rounded-lg bg-[#FDECEC] text-[#C62828] text-xs font-medium">
                  Reason: {selectedOrder.rejectionReason ?? selectedOrder.cancellationReason}
                </div>
              )}

              {/* Workflow Controls */}
              {![
                SellerOrderStatus.DELIVERED,
                SellerOrderStatus.REJECTED,
                SellerOrderStatus.CANCELLED,
                SellerOrderStatus.RETURNED,
              ].includes(selectedOrder.status) && (
                <div className="space-y-3 pt-2 border-t border-[#DCE3EB]">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-36">
                      <label
                        htmlFor="prep-mins"
                        className="block text-xs font-semibold text-[#173B57] mb-1"
                      >
                        Prep Estimate (mins)
                      </label>
                      <input
                        id="prep-mins"
                        type="number"
                        min={1}
                        max={240}
                        value={prepInput}
                        onChange={(e) => setPrepInput(e.target.value)}
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-[#DCE3EB] text-sm"
                      />
                    </div>

                    {selectedOrder.status === SellerOrderStatus.PENDING_ACCEPTANCE && (
                      <button
                        type="button"
                        onClick={() => void onAccept(selectedOrder.id, parsePrep())}
                        className="min-h-[38px] px-4 rounded-lg text-xs font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: dcColors.success }}
                      >
                        Accept Order
                      </button>
                    )}

                    {selectedOrder.status === SellerOrderStatus.ACCEPTED && (
                      <button
                        type="button"
                        onClick={() => void onMarkPreparing(selectedOrder.id, parsePrep())}
                        className="min-h-[38px] px-4 rounded-lg text-xs font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: dcColors.navy }}
                      >
                        Start Preparing
                      </button>
                    )}

                    {(selectedOrder.status === SellerOrderStatus.ACCEPTED ||
                      selectedOrder.status === SellerOrderStatus.PREPARING) && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const mins = parsePrep();
                            if (mins) void onUpdatePrep(selectedOrder.id, mins);
                          }}
                          className="min-h-[38px] px-3.5 rounded-lg text-xs font-semibold border border-[#DCE3EB] text-[#173B57] cursor-pointer"
                        >
                          Update Prep Time
                        </button>
                        <button
                          type="button"
                          onClick={() => void onMarkPacked(selectedOrder.id)}
                          className="min-h-[38px] px-4 rounded-lg text-xs font-semibold text-white cursor-pointer"
                          style={{ backgroundColor: dcColors.navy }}
                        >
                          Mark Packed
                        </button>
                      </>
                    )}

                    {(selectedOrder.status === SellerOrderStatus.ACCEPTED ||
                      selectedOrder.status === SellerOrderStatus.PREPARING ||
                      selectedOrder.status === SellerOrderStatus.PACKED) && (
                      <button
                        type="button"
                        onClick={() => void onMarkReady(selectedOrder.id)}
                        className="min-h-[38px] px-4 rounded-lg text-xs font-semibold text-white cursor-pointer"
                        style={{ backgroundColor: dcColors.coral }}
                      >
                        Ready for Pickup
                      </button>
                    )}
                  </div>

                  {/* Reject / Cancel with mandatory reason */}
                  <div className="flex flex-wrap items-end gap-2 pt-2">
                    <div className="flex-1 min-w-[200px]">
                      <label
                        htmlFor="order-reason"
                        className="block text-xs font-semibold text-[#173B57] mb-1"
                      >
                        Rejection / Cancellation Reason
                      </label>
                      <input
                        id="order-reason"
                        type="text"
                        value={reasonInput}
                        onChange={(e) => setReasonInput(e.target.value)}
                        placeholder="e.g., Item out of stock at branch"
                        className="w-full min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-sm"
                      />
                    </div>
                    {selectedOrder.status === SellerOrderStatus.PENDING_ACCEPTANCE ? (
                      <button
                        type="button"
                        disabled={reasonInput.trim().length < 3}
                        onClick={() => void onReject(selectedOrder.id, reasonInput.trim())}
                        className="min-h-[38px] px-4 rounded-lg text-xs font-semibold text-white bg-[#C62828] disabled:opacity-50 cursor-pointer"
                      >
                        Reject Order
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={reasonInput.trim().length < 3}
                        onClick={() => void onCancel(selectedOrder.id, reasonInput.trim())}
                        className="min-h-[38px] px-4 rounded-lg text-xs font-semibold text-white bg-[#C62828] disabled:opacity-50 cursor-pointer"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
