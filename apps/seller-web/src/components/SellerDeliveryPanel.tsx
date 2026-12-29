import React from 'react';
import { dcColors } from '@dc/ui-tokens';
import { SellerDeliveryJobRecord } from '../api/sellerApi';
import { StatusBadge } from './SellerPanels';

export function SellerDeliveryPanel({
  deliveryJobs,
}: {
  deliveryJobs: SellerDeliveryJobRecord[];
}) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
          Local Delivery Visibility (Read-Only)
        </h2>
        <p className="text-sm text-[#526475]">
          Track rider assignment status, pickup confirmation, delivery completion, and any failed delivery or return-to-store updates for your branch orders.
        </p>
      </div>

      {deliveryJobs.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-8 text-center text-sm text-[#526475]">
          No local delivery jobs recorded for your store yet.
        </div>
      ) : (
        <div className="space-y-3">
          {deliveryJobs.map((job) => (
            <div
              key={job.id}
              className="bg-white rounded-xl border border-[#DCE3EB] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="font-bold text-sm text-[#173B57]">
                  Job {job.id.slice(0, 8)} • {job.jobType}
                </div>
                <div className="text-xs text-[#526475]">
                  Rider:{' '}
                  {job.riderSummary
                    ? `${job.riderSummary.displayName ?? job.riderSummary.riderCode} (${job.riderSummary.vehicleType})`
                    : 'Awaiting Rider Assignment'}
                  {' • '}
                  Pickup: {job.pickupConfirmed ? 'Confirmed' : 'Pending'}
                </div>
                {job.failureReason && (
                  <div className="text-xs text-[#C62828] font-semibold">
                    Failed Delivery ({job.failureReason}): {job.failureNote ?? '—'}
                  </div>
                )}
                {job.returnedToSellerAt && (
                  <div className="text-xs text-[#173B57] font-semibold">
                    Returned to Seller: {job.returnedToSellerAt}
                  </div>
                )}
              </div>
              <StatusBadge
                label={job.status}
                tone={
                  job.status === 'DELIVERED'
                    ? 'success'
                    : job.status === 'DELIVERY_FAILED' || job.status === 'CANCELLED'
                      ? 'danger'
                      : 'navy'
                }
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
