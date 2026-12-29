import React, { useState } from 'react';
import { RiderOnboardingStatus } from '@dc/shared-types';
import { dcColors } from '@dc/ui-tokens';
import { AdminDeliveryJobItem, AdminRiderItem } from '../api/opsApi';

export function AdminRidersPanel({
  riders,
  mfaVerified,
  onDecision,
}: {
  riders: AdminRiderItem[];
  mfaVerified: boolean;
  onDecision: (
    riderId: string,
    action: 'approve' | 'reject' | 'request-information' | 'suspend' | 'reactivate',
    reason?: string,
  ) => Promise<void>;
}) {
  const [reason, setReason] = useState('');

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
          Rider Applications, Directory &amp; Availability
        </h2>
        <p className="text-sm text-[#526475]">
          Review rider onboarding applications, inspect private KYC submissions, and manage rider approval or suspension (MFA enforced).
        </p>
      </div>

      {!mfaVerified && (
        <div className="p-3.5 rounded-xl bg-[#FEF3C7] text-[#92400E] text-xs font-semibold">
          MFA Required: Sensitive rider approval/suspension actions require an MFA-verified Operations Admin session.
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#DCE3EB] p-4">
        <label htmlFor="rider-admin-reason" className="block text-xs font-semibold text-[#173B57] mb-1">
          Administrative Decision Reason (Mandatory for Reject / Request Info / Suspend)
        </label>
        <input
          id="rider-admin-reason"
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Enter reason (5+ characters)..."
          className="w-full min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-sm"
        />
      </div>

      {riders.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-8 text-center text-sm text-[#526475]">
          No rider applications or profiles found yet.
        </div>
      ) : (
        <div className="space-y-3">
          {riders.map((r) => (
            <div
              key={r.id}
              className="bg-white rounded-xl border border-[#DCE3EB] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="font-bold text-sm text-[#173B57]">
                  {r.fullName ?? 'Unnamed Rider'} ({r.riderCode})
                </div>
                <div className="text-xs text-[#526475]">
                  {r.vehicleType} • City: {r.serviceCity} • Capacity: {r.maxConcurrentJobs} • KYC Docs: {r.documents.length}
                </div>
                <div className="text-xs font-semibold">
                  Onboarding: <span className="text-[#173B57]">{r.onboardingStatus}</span> • Duty:{' '}
                  <span style={{ color: dcColors.success }}>{r.dutyStatus}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {(r.onboardingStatus === RiderOnboardingStatus.APPLICATION_SUBMITTED ||
                  r.onboardingStatus === RiderOnboardingStatus.UNDER_REVIEW ||
                  r.onboardingStatus === RiderOnboardingStatus.ADDITIONAL_INFORMATION_REQUIRED) && (
                  <>
                    <button
                      type="button"
                      onClick={() => void onDecision(r.id, 'approve')}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: dcColors.success }}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDecision(r.id, 'request-information', reason || 'Additional KYC required')}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#D97706] text-white cursor-pointer"
                    >
                      Request Info
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDecision(r.id, 'reject', reason || 'Verification failed')}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#C62828] text-white cursor-pointer"
                    >
                      Reject
                    </button>
                  </>
                )}
                {r.onboardingStatus === RiderOnboardingStatus.APPROVED && (
                  <button
                    type="button"
                    onClick={() => void onDecision(r.id, 'suspend', reason || 'Policy suspension')}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#C62828] text-white cursor-pointer"
                  >
                    Suspend
                  </button>
                )}
                {r.onboardingStatus === RiderOnboardingStatus.SUSPENDED && (
                  <button
                    type="button"
                    onClick={() => void onDecision(r.id, 'reactivate', reason || 'Reviewed and reactivated')}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: dcColors.navy }}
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
  );
}

export function AdminDispatchBoardPanel({
  unassignedJobs,
  activeJobs,
  failedJobs,
  returnJobs,
  riders,
  onAutoAssign,
  onManualAssign,
}: {
  unassignedJobs: AdminDeliveryJobItem[];
  activeJobs: AdminDeliveryJobItem[];
  failedJobs: AdminDeliveryJobItem[];
  returnJobs: AdminDeliveryJobItem[];
  riders: AdminRiderItem[];
  onAutoAssign: (jobId: string) => Promise<void>;
  onManualAssign: (jobId: string, riderProfileId: string) => Promise<void>;
}) {
  const [selectedRiderByJob, setSelectedRiderByJob] = useState<Record<string, string>>({});
  const [subTab, setSubTab] = useState<'UNASSIGNED' | 'ACTIVE' | 'FAILED' | 'RETURNS'>('UNASSIGNED');

  const currentList =
    subTab === 'UNASSIGNED'
      ? unassignedJobs
      : subTab === 'ACTIVE'
        ? activeJobs
        : subTab === 'FAILED'
          ? failedJobs
          : returnJobs;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
          Local Dispatch Board &amp; Delivery Monitor
        </h2>
        <p className="text-sm text-[#526475]">
          Dispatch unassigned Mode A/B local delivery jobs via deterministic Auto-Dispatch or manual rider selection, and monitor active, failed, and return-to-seller queues.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['UNASSIGNED', `Unassigned (${unassignedJobs.length})`],
            ['ACTIVE', `Active (${activeJobs.length})`],
            ['FAILED', `Failed (${failedJobs.length})`],
            ['RETURNS', `Returns (${returnJobs.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer"
            style={{
              backgroundColor: subTab === id ? dcColors.navy : '#FFFFFF',
              color: subTab === id ? '#FFFFFF' : dcColors.navy,
              borderColor: dcColors.border,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {currentList.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-8 text-center text-sm text-[#526475]">
          No delivery jobs in this queue.
        </div>
      ) : (
        <div className="space-y-3">
          {currentList.map((job) => (
            <div
              key={job.id}
              className="bg-white rounded-xl border border-[#DCE3EB] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="font-bold text-sm text-[#173B57]">
                  Job {job.id.slice(0, 8)} • {job.jobType} •{' '}
                  <span style={{ color: dcColors.coralAccessibleText }}>{job.status}</span>
                </div>
                <div className="text-xs text-[#526475]">
                  OrderGroup: <code>{job.orderGroupId.slice(0, 8)}</code> • Attempts: {job.attempts.length}
                  {job.failureReason ? ` • Failure: ${job.failureReason}` : ''}
                </div>
              </div>
              {subTab === 'UNASSIGNED' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onAutoAssign(job.id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: dcColors.coral }}
                  >
                    Auto-Assign
                  </button>
                  <select
                    aria-label={`Select rider for job ${job.id}`}
                    value={selectedRiderByJob[job.id] ?? ''}
                    onChange={(e) =>
                      setSelectedRiderByJob((prev) => ({ ...prev, [job.id]: e.target.value }))
                    }
                    className="min-h-[32px] px-2 rounded-lg border border-[#DCE3EB] text-xs bg-white"
                  >
                    <option value="">Choose Rider...</option>
                    {riders.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.riderCode} ({r.dutyStatus})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedRiderByJob[job.id]}
                    onClick={() =>
                      selectedRiderByJob[job.id] &&
                      void onManualAssign(job.id, selectedRiderByJob[job.id]!)
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                    style={{ backgroundColor: dcColors.navy }}
                  >
                    Assign Manual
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
