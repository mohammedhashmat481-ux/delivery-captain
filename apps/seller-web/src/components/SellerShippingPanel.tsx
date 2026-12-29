import React, { useState } from 'react';
import { dcColors } from '@dc/ui-tokens';
import {
  formatPaiseToInr,
  SellerCourierCodItem,
  SellerPickupItem,
  SellerShipmentItem,
  SellerShippingExceptionItem,
  SellerShippingQuoteItem,
} from '../api/sellerApi';

interface Props {
  shipments: SellerShipmentItem[];
  pickups: SellerPickupItem[];
  exceptions: SellerShippingExceptionItem[];
  courierCodAccounts: SellerCourierCodItem[];
  quotes: SellerShippingQuoteItem[];
  onCheckQuotes: (payload: {
    pickupPincode: string;
    dropPincode: string;
    weightGrams: number;
    isCod: boolean;
  }) => Promise<void>;
  onPrepareParcel: (payload: {
    sellerOrderId: string;
    weightGrams: number;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    declaredValueMinor: string;
    itemDescription: string;
    confirmPacked: boolean;
  }) => Promise<void>;
  onDownloadLabel: (shipmentId: string) => Promise<void>;
  onRequestPickup: (shipmentId: string) => Promise<void>;
}

/**
 * Seller Third-Party Shipping Portal (Mode D).
 * Strictly tenant-isolated on the server. Sellers NEVER manage provider credentials
 * or mutate courier COD remittance/ledger records.
 */
export function SellerShippingPanel({
  shipments,
  pickups,
  exceptions,
  courierCodAccounts,
  quotes,
  onCheckQuotes,
  onPrepareParcel,
  onDownloadLabel,
  onRequestPickup,
}: Props) {
  const [dropPin, setDropPin] = useState('560001');
  const [weightGrams, setWeightGrams] = useState('600');
  const [parcelOrderId, setParcelOrderId] = useState('');
  const [parcelDesc, setParcelDesc] = useState('Retail parcel');

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5">
        <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
          Third-Party Shipping &amp; Courier Tracking
        </h2>
        <p className="text-xs text-[#526475] mt-1">
          Prepare parcels, check mock courier serviceability, view private shipping labels, schedule pickups, and track RTO/Courier COD status.
        </p>
      </div>

      {/* Parcel Preparation & Serviceability Estimator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">Confirm Parcel Dimensions &amp; Packing</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Seller Order ID"
              value={parcelOrderId}
              onChange={(e) => setParcelOrderId(e.target.value)}
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs"
            />
            <input
              type="text"
              placeholder="Weight (grams)"
              value={weightGrams}
              onChange={(e) => setWeightGrams(e.target.value.replace(/\D/g, ''))}
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs"
            />
          </div>
          <input
            type="text"
            placeholder="Item description"
            value={parcelDesc}
            onChange={(e) => setParcelDesc(e.target.value)}
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs"
          />
          <button
            type="button"
            disabled={!parcelOrderId}
            onClick={() =>
              void onPrepareParcel({
                sellerOrderId: parcelOrderId.trim(),
                weightGrams: Number(weightGrams || '500'),
                lengthCm: 25,
                widthCm: 18,
                heightCm: 10,
                declaredValueMinor: '100000',
                itemDescription: parcelDesc.trim() || 'Retail parcel',
                confirmPacked: true,
              })
            }
            className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: dcColors.navy }}
          >
            Confirm Parcel Packed
          </button>
        </div>

        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">Check Courier Serviceability (Mock Quotes)</h3>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Drop Pincode"
              value={dropPin}
              onChange={(e) => setDropPin(e.target.value)}
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs flex-1"
            />
            <button
              type="button"
              onClick={() =>
                void onCheckQuotes({
                  pickupPincode: '583101',
                  dropPincode: dropPin.trim(),
                  weightGrams: Number(weightGrams || '500'),
                  isCod: true,
                })
              }
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: dcColors.coral }}
            >
              Get Mock Quotes
            </button>
          </div>
          {quotes.map((q) => (
            <div key={q.id} className="p-2.5 rounded-lg bg-[#F5F7FA] text-xs flex justify-between">
              <span>{q.providerCode} ({q.serviceCode})</span>
              <span className="font-bold">
                {q.serviceable ? `${formatPaiseToInr(q.estimatedChargeMinor)} (Mock)` : 'Not Serviceable'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Assigned Courier Shipments */}
      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
        <h3 className="text-base font-bold text-[#173B57]">My Third-Party Shipments ({shipments.length})</h3>
        {shipments.length === 0 ? (
          <p className="text-sm text-[#526475]">No third-party courier shipments assigned yet.</p>
        ) : (
          <div className="space-y-2.5">
            {shipments.map((s) => (
              <div key={s.id} className="p-3.5 rounded-xl border border-[#DCE3EB] flex flex-wrap justify-between items-center gap-2 text-xs">
                <div>
                  <strong className="text-[#173B57]">{s.awbNumber}</strong> • {s.carrierCode} • Status: <strong>{s.normalizedStatus}</strong> • COD: {s.isCod ? formatPaiseToInr(s.codAmountMinor) : 'Prepaid'}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void onDownloadLabel(s.id)}
                    className="px-3 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                    style={{ backgroundColor: dcColors.navy }}
                  >
                    Private Label (PDF)
                  </button>
                  <button
                    type="button"
                    onClick={() => void onRequestPickup(s.id)}
                    className="px-3 py-1.5 rounded-lg text-white font-semibold cursor-pointer"
                    style={{ backgroundColor: dcColors.success }}
                  >
                    Request Pickup
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pickups, Exceptions & Read-Only Courier COD Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-2">
          <h3 className="text-base font-bold text-[#173B57]">Pickups ({pickups.length}) &amp; Exceptions ({exceptions.length})</h3>
          {pickups.map((p) => (
            <div key={p.id} className="p-2.5 rounded bg-[#F5F7FA] text-xs flex justify-between">
              <span>Pickup {p.providerPickupRef || p.id.slice(0, 8)}</span>
              <strong>{p.status}</strong>
            </div>
          ))}
          {exceptions.map((e) => (
            <div key={e.id} className="p-2.5 rounded bg-[#FFF8F8] text-xs flex justify-between">
              <span>{e.exceptionType}: {e.reason}</span>
              <strong>{e.resolutionStatus}</strong>
            </div>
          ))}
        </div>

        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-2">
          <h3 className="text-base font-bold text-[#173B57]">Courier COD Remittance Status (Read-Only)</h3>
          {courierCodAccounts.length === 0 ? (
            <p className="text-xs text-[#526475]">No courier COD shipments recorded yet.</p>
          ) : (
            courierCodAccounts.map((a) => (
              <div key={a.id} className="p-2.5 rounded bg-[#F5F7FA] text-xs flex justify-between">
                <span>{a.awbNumber} • Expected {formatPaiseToInr(a.expectedCodMinor)} • Verified {formatPaiseToInr(a.totalRemittedGrossMinor)}</span>
                <strong>{a.status}</strong>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
