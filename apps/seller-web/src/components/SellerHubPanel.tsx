import React from 'react';

export interface SellerHubConsignmentRecord {
  id: string;
  consignmentCode: string;
  orderGroupId: string;
  sellerOrderId: string;
  category: string;
  status: string;
  custodyState: string;
  pickupInstructions: string | null;
  items: Array<{
    id: string;
    productName: string;
    expectedQty: number;
    receivedQty: number;
    acceptedQty: number;
    damagedQty: number;
    missingQty: number;
  }>;
}

export function SellerHubPanel({
  consignments,
  onMarkReady,
}: {
  consignments: SellerHubConsignmentRecord[];
  onMarkReady: (consignmentId: string) => void;
}) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-[#173B57]">Hub Inbound Consignments (Mode C)</h2>
        <p className="text-xs text-[#526475]">
          Prepare eligible seller orders for hub pickup and monitor receiving QC results. Hub
          custody records are read-only and controlled exclusively by DeliveryCaptain hub staff.
        </p>
      </div>

      {consignments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#DCE3EB] bg-white p-8 text-center text-sm text-[#526475]">
          No orders are currently assigned to Mode C hub fulfilment.
        </div>
      ) : (
        <div className="space-y-3">
          {consignments.map((c) => (
            <div key={c.id} className="rounded-xl border border-[#DCE3EB] bg-white p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong className="text-sm text-[#173B57]">{c.consignmentCode}</strong>
                  <p className="text-[#526475]">
                    Order: {c.sellerOrderId} · Category: {c.category} · Custody: {c.custodyState}
                  </p>
                </div>
                <span className="rounded-full bg-[#EBF1F6] px-2.5 py-1 font-bold text-[#173B57]">
                  {c.status}
                </span>
              </div>
              {c.pickupInstructions ? (
                <p className="text-[#526475]">Pickup instructions: {c.pickupInstructions}</p>
              ) : null}
              <div className="space-y-1">
                {c.items.map((item) => (
                  <p key={item.id}>
                    {item.productName} — Expected: {item.expectedQty}, Accepted: {item.acceptedQty},
                    Damaged: {item.damagedQty}, Missing: {item.missingQty}
                  </p>
                ))}
              </div>
              {c.status === 'CREATED' || c.status === 'AWAITING_SELLER_PREPARATION' ? (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => onMarkReady(c.id)}
                    className="rounded-lg bg-[#FF7043] px-3.5 py-1.5 font-semibold text-white cursor-pointer"
                  >
                    Mark Ready for Hub Pickup
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
