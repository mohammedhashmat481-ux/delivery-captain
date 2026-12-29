import React, { useCallback, useEffect, useState } from 'react';
import { dcColors } from '@dc/ui-tokens';
import {
  AdminCourierCodAccountItem,
  AdminCourierCodReconciliation,
  AdminCourierExceptionItem,
  AdminCourierIntegrationLogItem,
  AdminCourierPickupItem,
  AdminCourierProviderItem,
  AdminCourierQuoteItem,
  AdminCourierRemittanceItem,
  AdminCourierShipmentDetail,
  AdminCourierShipmentItem,
  AdminCourierWebhookItem,
  opsApi,
} from '../api/opsApi';

export type CourierScreenId =
  | 'PROVIDER_DIRECTORY'
  | 'PROVIDER_CONFIG'
  | 'SERVICEABILITY_QUOTES'
  | 'SHIPMENT_OVERVIEW'
  | 'SHIPMENT_DETAILS'
  | 'PICKUP_MANAGEMENT'
  | 'TRACKING_TIMELINE'
  | 'WEBHOOK_MONITOR'
  | 'FAILED_WEBHOOKS'
  | 'COURIER_COD_REMITTANCE'
  | 'COURIER_COD_RECONCILIATION'
  | 'SHIPMENT_EXCEPTIONS'
  | 'RTO_MANAGEMENT'
  | 'INTEGRATION_HEALTH';

export const COURIER_SCREENS: Array<{ id: CourierScreenId; label: string }> = [
  { id: 'PROVIDER_DIRECTORY', label: '1. Provider Directory' },
  { id: 'PROVIDER_CONFIG', label: '2. Provider Config' },
  { id: 'SERVICEABILITY_QUOTES', label: '3. Serviceability & Quotes' },
  { id: 'SHIPMENT_OVERVIEW', label: '4. Shipment Overview' },
  { id: 'SHIPMENT_DETAILS', label: '5. Shipment Details' },
  { id: 'PICKUP_MANAGEMENT', label: '6. Pickup Management' },
  { id: 'TRACKING_TIMELINE', label: '7. Tracking Timeline' },
  { id: 'WEBHOOK_MONITOR', label: '8. Webhook Monitor' },
  { id: 'FAILED_WEBHOOKS', label: '9. Failed Webhooks' },
  { id: 'COURIER_COD_REMITTANCE', label: '10. Courier COD Remittance' },
  { id: 'COURIER_COD_RECONCILIATION', label: '11. Courier COD Reconciliation' },
  { id: 'SHIPMENT_EXCEPTIONS', label: '12. Shipment Exceptions' },
  { id: 'RTO_MANAGEMENT', label: '13. RTO Management' },
  { id: 'INTEGRATION_HEALTH', label: '14. Integration Health' },
];

function formatInr(minorStr: string | null | undefined): string {
  if (!minorStr) return '₹0.00';
  const v = BigInt(minorStr);
  const sign = v < 0n ? '-' : '';
  const abs = v < 0n ? -v : v;
  return `${sign}₹${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, '0')}`;
}

export function AdminCourierWorkspace({
  token,
  mfaVerified,
}: {
  token: string;
  mfaVerified: boolean;
}) {
  const [screen, setScreen] = useState<CourierScreenId>('PROVIDER_DIRECTORY');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const [providers, setProviders] = useState<AdminCourierProviderItem[]>([]);
  const [quotes, setQuotes] = useState<AdminCourierQuoteItem[]>([]);
  const [shipments, setShipments] = useState<AdminCourierShipmentItem[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<AdminCourierShipmentDetail | null>(null);
  const [pickups, setPickups] = useState<AdminCourierPickupItem[]>([]);
  const [webhooks, setWebhooks] = useState<AdminCourierWebhookItem[]>([]);
  const [exceptions, setExceptions] = useState<AdminCourierExceptionItem[]>([]);
  const [logs, setLogs] = useState<AdminCourierIntegrationLogItem[]>([]);
  const [codAccounts, setCodAccounts] = useState<AdminCourierCodAccountItem[]>([]);
  const [remittances, setRemittances] = useState<AdminCourierRemittanceItem[]>([]);
  const [codRecon, setCodRecon] = useState<AdminCourierCodReconciliation | null>(null);

  const [search, setSearch] = useState('');
  const [quoteDropPin, setQuoteDropPin] = useState('560001');
  const [quoteWeight, setQuoteWeight] = useState('750');
  const [utrInput, setUtrInput] = useState('');
  const [newProvCode, setNewProvCode] = useState('');
  const [newProvName, setNewProvName] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, qRes, sRes, pkRes, wRes, exRes, lRes, caRes, rRes, rcRes] =
        await Promise.allSettled([
          opsApi.listCourierProviders(token),
          opsApi.listCourierQuotes(token),
          opsApi.listCourierShipments(token, { search: search || undefined }),
          opsApi.listCourierPickups(token),
          opsApi.listCourierWebhooks(token),
          opsApi.listCourierExceptions(token),
          opsApi.listCourierIntegrationLogs(token),
          opsApi.listCourierCodAccounts(token),
          opsApi.listCourierRemittances(token),
          opsApi.getCourierCodReconciliation(token),
        ]);
      if (pRes.status === 'fulfilled') setProviders(pRes.value.items);
      if (qRes.status === 'fulfilled') setQuotes(qRes.value.items);
      if (sRes.status === 'fulfilled') setShipments(sRes.value.items);
      if (pkRes.status === 'fulfilled') setPickups(pkRes.value.items);
      if (wRes.status === 'fulfilled') setWebhooks(wRes.value.items);
      if (exRes.status === 'fulfilled') setExceptions(exRes.value.items);
      if (lRes.status === 'fulfilled') setLogs(lRes.value.items);
      if (caRes.status === 'fulfilled') setCodAccounts(caRes.value.items);
      if (rRes.status === 'fulfilled') setRemittances(rRes.value.items);
      if (rcRes.status === 'fulfilled') setCodRecon(rcRes.value);
    } finally {
      setLoading(false);
    }
  }, [token, search]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const runAction = async (fn: () => Promise<void>, okText: string) => {
    setBanner(null);
    try {
      await fn();
      setBanner({ tone: 'success', text: okText });
      await loadAll();
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Action failed.' });
    }
  };

  const failedWebhooks = webhooks.filter((w) => w.status === 'FAILED' || w.status === 'DEAD_LETTERED');
  const rtoShipments = shipments.filter((s) =>
    ['RTO_INITIATED', 'RTO_IN_TRANSIT', 'RETURNED_TO_SELLER'].includes(s.normalizedStatus),
  );

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold" style={{ color: dcColors.navy }}>
              Third-Party Couriers, Shipments, Webhooks &amp; COD Remittance
            </h2>
            <p className="text-xs text-[#526475]">
              Mode D Multi-Carrier Operations (LOCAL_DEV_MOCK_ONLY — no real courier bookings or live bank transfers).
            </p>
          </div>
          <span
            className="px-3 py-1 rounded-full text-xs font-semibold"
            style={{
              backgroundColor: mfaVerified ? dcColors.successSoft : '#FEF3C7',
              color: mfaVerified ? dcColors.success : '#B45309',
            }}
          >
            {mfaVerified ? 'MFA Verified' : 'MFA Required for Sensitive Actions'}
          </span>
        </div>

        <nav aria-label="Courier logistics sub-navigation" className="flex flex-wrap gap-1.5 pt-2 border-t border-[#E6ECF2]">
          {COURIER_SCREENS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setScreen(item.id);
                setBanner(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border ${
                screen === item.id
                  ? 'text-white border-transparent'
                  : 'bg-[#F5F7FA] text-[#173B57] border-[#DCE3EB]'
              }`}
              style={screen === item.id ? { backgroundColor: dcColors.coral } : undefined}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>

      {banner && (
        <div
          role="alert"
          className="p-3.5 rounded-xl text-sm font-medium border"
          style={{
            backgroundColor: banner.tone === 'error' ? dcColors.dangerSoft : dcColors.successSoft,
            color: banner.tone === 'error' ? dcColors.danger : dcColors.success,
            borderColor: dcColors.border,
          }}
        >
          {banner.text}
        </div>
      )}

      {/* 1. PROVIDER DIRECTORY */}
      {screen === 'PROVIDER_DIRECTORY' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">Registered Courier Providers ({providers.length})</h3>
          {providers.length === 0 ? (
            <p className="text-sm text-[#526475]">{loading ? 'Loading...' : 'No providers configured.'}</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {providers.map((p) => (
                <div key={p.id} className="p-4 rounded-xl border border-[#DCE3EB] space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-sm text-[#173B57]">{p.name} ({p.code})</span>
                    <span className="px-2 py-0.5 rounded-full font-semibold" style={{ backgroundColor: p.isActive ? dcColors.successSoft : dcColors.dangerSoft, color: p.isActive ? dcColors.success : dcColors.danger }}>
                      {p.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </div>
                  <div className="text-[#526475]">
                    Adapter: {p.adapterType} • Config v{p.configVersion} • Max {p.maxWeightGrams}g • COD: {p.supportsCod ? 'Yes' : 'No'} • Secret Ref: <code>{p.credentialRef}</code>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        await opsApi.runCourierHealthCheck(token, p.code);
                      }, `Health check succeeded for ${p.code} (MOCK).`)
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: dcColors.navy }}
                  >
                    Run Health Check ({p.circuitState})
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. PROVIDER CONFIG */}
      {screen === 'PROVIDER_CONFIG' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">Register Courier Provider (Secrets Stored by Reference Only)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Provider Code (e.g. MOCK_FAST_AIR)"
              value={newProvCode}
              onChange={(e) => setNewProvCode(e.target.value.toUpperCase())}
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs"
            />
            <input
              type="text"
              placeholder="Display Name"
              value={newProvName}
              onChange={(e) => setNewProvName(e.target.value)}
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs"
            />
          </div>
          <button
            type="button"
            disabled={!newProvCode || !newProvName}
            onClick={() =>
              void runAction(async () => {
                await opsApi.createCourierProvider(token, {
                  code: newProvCode.trim(),
                  name: newProvName.trim(),
                  adapterType: 'MOCK_EXPRESS_AIR',
                });
                setNewProvCode('');
                setNewProvName('');
              }, 'Mock courier provider registered.')
            }
            className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: dcColors.navy }}
          >
            Save Provider Configuration
          </button>
        </div>
      )}

      {/* 3. SERVICEABILITY & QUOTES */}
      {screen === 'SERVICEABILITY_QUOTES' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <h3 className="text-base font-bold text-[#173B57]">Serviceability &amp; Mock Rate Quotes ({quotes.length})</h3>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={quoteDropPin}
              onChange={(e) => setQuoteDropPin(e.target.value)}
              placeholder="Drop Pincode (6 digits)"
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs w-44"
            />
            <input
              type="text"
              value={quoteWeight}
              onChange={(e) => setQuoteWeight(e.target.value.replace(/\D/g, ''))}
              placeholder="Weight (grams)"
              className="min-h-[38px] px-3 rounded-lg border border-[#DCE3EB] text-xs w-36"
            />
            <button
              type="button"
              onClick={() =>
                void runAction(async () => {
                  await opsApi.requestCourierQuotes(token, {
                    pickupPincode: '583101',
                    dropPincode: quoteDropPin,
                    weightGrams: Number(quoteWeight || '500'),
                    lengthCm: 20,
                    widthCm: 15,
                    heightCm: 10,
                    declaredValueMinor: '100000',
                    isCod: true,
                    codAmountMinor: '100000',
                  });
                }, 'Mock serviceability & rate quotes calculated.')
              }
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
              style={{ backgroundColor: dcColors.navy }}
            >
              Check Serviceability &amp; Rates
            </button>
          </div>
          {quotes.map((q) => (
            <div key={q.id} className="p-3 rounded-lg border border-[#DCE3EB] text-xs flex justify-between">
              <span>
                <strong>{q.providerCode}</strong> ({q.serviceCode}) • {q.pickupPincode} → {q.dropPincode} • {q.weightGrams}g • {q.isMockQuote ? 'MOCK QUOTE' : 'LIVE'}
              </span>
              <span className="font-bold">
                {q.serviceable ? `${formatInr(q.estimatedChargeMinor)} (${q.estimatedDaysMin}-${q.estimatedDaysMax}d)` : `NOT SERVICEABLE: ${q.failureReason}`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 4. SHIPMENT OVERVIEW */}
      {screen === 'SHIPMENT_OVERVIEW' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h3 className="text-base font-bold text-[#173B57]">Third-Party Shipments ({shipments.length})</h3>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search AWB / Order ID..."
              className="min-h-[36px] px-3 rounded-lg border border-[#DCE3EB] text-xs w-60"
            />
          </div>
          {shipments.length === 0 ? (
            <p className="text-sm text-[#526475]">No courier shipments booked yet.</p>
          ) : (
            <div className="space-y-2">
              {shipments.map((s) => (
                <div key={s.id} className="p-3 rounded-lg border border-[#DCE3EB] flex flex-wrap justify-between items-center gap-2 text-xs">
                  <div>
                    <strong className="text-[#173B57]">{s.awbNumber}</strong> • {s.carrierCode} • Status: <strong>{s.normalizedStatus}</strong> • COD: {s.isCod ? formatInr(s.codAmountMinor) : 'Prepaid'}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(async () => {
                          const det = await opsApi.getCourierShipmentDetail(token, s.id);
                          setSelectedDetail(det);
                          setScreen('SHIPMENT_DETAILS');
                        }, `Loaded details for ${s.awbNumber}.`)
                      }
                      className="px-3 py-1 rounded text-white font-semibold cursor-pointer"
                      style={{ backgroundColor: dcColors.navy }}
                    >
                      Inspect
                    </button>
                    {s.bookingState === 'BOOKING_TIMEOUT_RECOVERY' && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            await opsApi.recoverCourierShipment(token, s.id);
                          }, 'Shipment booking recovered without duplicate booking.')
                        }
                        className="px-3 py-1 rounded text-white font-semibold cursor-pointer"
                        style={{ backgroundColor: dcColors.coral }}
                      >
                        Recover Timeout
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. SHIPMENT DETAILS & 7. TRACKING TIMELINE */}
      {(screen === 'SHIPMENT_DETAILS' || screen === 'TRACKING_TIMELINE') && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">
            {screen === 'SHIPMENT_DETAILS' ? 'Shipment Details' : 'Normalized Tracking Timeline'}
          </h3>
          {!selectedDetail ? (
            <p className="text-sm text-[#526475]">Select a shipment from Shipment Overview to inspect its full details and tracking timeline.</p>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-[#F5F7FA]">
                <strong>AWB:</strong> {selectedDetail.shipment.awbNumber} • <strong>Provider:</strong> {selectedDetail.shipment.carrierCode} • <strong>Status:</strong> {selectedDetail.shipment.normalizedStatus} • <strong>Booking State:</strong> {selectedDetail.shipment.bookingState}
              </div>
              <div className="space-y-2">
                {selectedDetail.trackingEvents.length === 0 ? (
                  <p className="text-[#526475]">No tracking events recorded yet.</p>
                ) : (
                  selectedDetail.trackingEvents.map((e) => (
                    <div key={e.id} className="p-2.5 rounded border border-[#DCE3EB] flex justify-between">
                      <span><strong>{e.normalizedStatus}</strong> (raw: {e.originalProviderStatus}) • {e.locationText || 'N/A'}</span>
                      <span>{e.processingOutcome} • {e.eventTimestamp}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. PICKUP MANAGEMENT */}
      {screen === 'PICKUP_MANAGEMENT' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">Courier Pickups ({pickups.length})</h3>
          {pickups.length === 0 ? (
            <p className="text-sm text-[#526475]">No courier pickups scheduled yet.</p>
          ) : (
            pickups.map((pk) => (
              <div key={pk.id} className="p-3 rounded-lg border border-[#DCE3EB] flex justify-between items-center text-xs">
                <span>{pk.providerPickupRef || 'UNASSIGNED'} • {pk.providerCode} • Status: <strong>{pk.status}</strong></span>
                {pk.status === 'PICKUP_SCHEDULED' && (
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        await opsApi.cancelCourierPickup(token, pk.id, 'Cancelled by Ops Admin');
                      }, 'Pickup cancelled.')
                    }
                    className="px-2.5 py-1 rounded bg-[#C62828] text-white font-semibold cursor-pointer"
                  >
                    Cancel Pickup
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* 8. WEBHOOK MONITOR & 9. FAILED WEBHOOKS */}
      {(screen === 'WEBHOOK_MONITOR' || screen === 'FAILED_WEBHOOKS') && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">
            {screen === 'FAILED_WEBHOOKS'
              ? `Failed & Dead-Lettered Webhooks (${failedWebhooks.length})`
              : `All Courier Webhook Events (${webhooks.length})`}
          </h3>
          {(screen === 'FAILED_WEBHOOKS' ? failedWebhooks : webhooks).map((w) => (
            <div key={w.id} className="p-3 rounded-lg border border-[#DCE3EB] flex flex-wrap justify-between items-center gap-2 text-xs">
              <div>
                <strong>{w.providerCode}</strong> • {w.providerEventId} • {w.eventType} • Status: <strong>{w.status}</strong> (attempts: {w.attempts}) {w.lastError ? `— ${w.lastError}` : ''}
              </div>
              {(w.status === 'FAILED' || w.status === 'DEAD_LETTERED') && (
                <button
                  type="button"
                  onClick={() =>
                    void runAction(async () => {
                      await opsApi.retryCourierWebhook(token, w.id);
                    }, 'Webhook event retried.')
                  }
                  className="px-3 py-1 rounded text-white font-semibold cursor-pointer"
                  style={{ backgroundColor: dcColors.coral }}
                >
                  Retry Event (MFA)
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 10. COURIER COD REMITTANCE */}
      {screen === 'COURIER_COD_REMITTANCE' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h3 className="text-base font-bold text-[#173B57]">Courier COD Remittances ({remittances.length})</h3>
            <input
              type="text"
              value={utrInput}
              onChange={(e) => setUtrInput(e.target.value)}
              placeholder="Bank UTR Reference for Verification"
              className="min-h-[36px] px-3 rounded-lg border border-[#DCE3EB] text-xs w-64"
            />
          </div>
          {remittances.length === 0 ? (
            <p className="text-sm text-[#526475]">No courier remittances reported yet.</p>
          ) : (
            remittances.map((r) => (
              <div key={r.id} className="p-3 rounded-lg border border-[#DCE3EB] flex flex-wrap justify-between items-center gap-2 text-xs">
                <div>
                  <strong>{r.providerRemittanceRef}</strong> • Gross: {formatInr(r.remittedGrossMinor)} • Deductions: {formatInr(r.deductionsMinor)} • Bank Credit: {formatInr(r.bankCreditMinor)} • Status: <strong>{r.remittanceStatus}</strong>
                </div>
                <div className="flex gap-2">
                  {r.remittanceStatus === 'REPORTED' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            await opsApi.verifyCourierRemittance(token, r.id, {
                              bankUtr: utrInput.trim() || `UTR-COURIER-${Date.now()}`,
                              releaseReserveOnFullReconcile: false,
                            });
                          }, 'Courier remittance verified and posted to Phase 6 ledger.')
                        }
                        className="px-3 py-1 rounded text-white font-semibold cursor-pointer"
                        style={{ backgroundColor: dcColors.success }}
                      >
                        Verify Remittance (MFA)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            await opsApi.disputeCourierRemittance(token, r.id, 'Short/missing bank credit');
                          }, 'Remittance marked DISPUTED.')
                        }
                        className="px-3 py-1 rounded bg-[#C62828] text-white font-semibold cursor-pointer"
                      >
                        Dispute
                      </button>
                    </>
                  )}
                  {r.remittanceStatus === 'VERIFIED' && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(async () => {
                          await opsApi.reverseCourierRemittance(token, r.id, {
                            reason: 'Controlled bank remittance reversal',
                            idempotencyKey: `ui-crev-${r.id}`,
                          });
                        }, 'Courier remittance reversed via immutable Phase 6 reversal entry.')
                      }
                      className="px-3 py-1 rounded bg-[#C62828] text-white font-semibold cursor-pointer"
                    >
                      Reverse
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 11. COURIER COD RECONCILIATION */}
      {screen === 'COURIER_COD_RECONCILIATION' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-4">
          <h3 className="text-base font-bold text-[#173B57]">Courier COD Reconciliation ({codAccounts.length} Shipments)</h3>
          {!codRecon ? (
            <p className="text-sm text-[#526475]">Courier COD reconciliation data unavailable.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <StatTile label="Courier-Reported COD Collected" value={formatInr(codRecon.courierReportedCollectedMinor)} />
              <StatTile label="Remittance Reported (Pending Verify)" value={formatInr(codRecon.remittanceReportedPendingMinor)} />
              <StatTile label="Remittance Verified (Bank Reconciled)" value={formatInr(codRecon.remittanceVerifiedMinor)} tone="success" />
              <StatTile label="Remittance Disputed" value={formatInr(codRecon.remittanceDisputedMinor)} tone="danger" />
              <StatTile label="Outstanding Courier COD Balance" value={formatInr(codRecon.outstandingTotalMinor)} />
              <StatTile label="Global Phase 6 Ledger Invariant" value={codRecon.ledgerBalanced ? 'BALANCED (₹0.00 drift)' : `DRIFT ${codRecon.ledgerNetDriftMinor}`} tone={codRecon.ledgerBalanced ? 'success' : 'danger'} />
            </div>
          )}
        </div>
      )}

      {/* 12. SHIPMENT EXCEPTIONS */}
      {screen === 'SHIPMENT_EXCEPTIONS' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">Courier Shipment Exceptions ({exceptions.length})</h3>
          {exceptions.map((ex) => (
            <div key={ex.id} className="p-3 rounded-lg border border-[#DCE3EB] flex justify-between items-center text-xs">
              <span><strong>{ex.exceptionType}</strong> ({ex.providerCode}) — {ex.reason} • {ex.resolutionStatus}</span>
              {ex.resolutionStatus !== 'RESOLVED' && (
                <button
                  type="button"
                  onClick={() =>
                    void runAction(async () => {
                      await opsApi.resolveCourierException(token, ex.id, {
                        resolutionStatus: 'RESOLVED',
                        resolutionNote: 'Resolved by Operations Desk',
                      });
                    }, 'Exception marked resolved.')
                  }
                  className="px-3 py-1 rounded text-white font-semibold cursor-pointer"
                  style={{ backgroundColor: dcColors.success }}
                >
                  Resolve
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 13. RTO MANAGEMENT */}
      {screen === 'RTO_MANAGEMENT' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">RTO Shipments ({rtoShipments.length})</h3>
          <p className="text-xs text-[#526475]">
            RTO does NOT automatically trigger a customer refund. Any refund must be submitted separately through the Phase 6 Refund workflow.
          </p>
          {rtoShipments.map((s) => (
            <div key={s.id} className="p-3 rounded-lg border border-[#DCE3EB] text-xs flex justify-between">
              <span><strong>{s.awbNumber}</strong> • Seller {s.sellerId} • {s.carrierCode}</span>
              <strong>{s.normalizedStatus}</strong>
            </div>
          ))}
        </div>
      )}

      {/* 14. INTEGRATION HEALTH */}
      {screen === 'INTEGRATION_HEALTH' && (
        <div className="bg-white rounded-xl border border-[#DCE3EB] p-5 space-y-3">
          <h3 className="text-base font-bold text-[#173B57]">Courier Integration Health &amp; Recent Calls ({logs.length})</h3>
          {logs.map((l) => (
            <div key={l.id} className="p-2.5 rounded-lg border border-[#DCE3EB] text-xs flex justify-between">
              <span><strong>{l.providerCode}</strong> • {l.operation} • corr: <code>{l.correlationId}</code></span>
              <span style={{ color: l.success ? dcColors.success : dcColors.danger }}>
                {l.success ? `OK (${l.latencyMs}ms)` : `ERR ${l.errorCode || ''}: ${l.errorMessage || ''}`}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  tone = 'navy',
}: {
  label: string;
  value: string;
  tone?: 'navy' | 'success' | 'danger';
}) {
  const color =
    tone === 'success' ? dcColors.success : tone === 'danger' ? dcColors.danger : dcColors.navy;
  return (
    <div className="p-4 rounded-xl border border-[#DCE3EB] bg-[#F5F7FA]">
      <div className="text-[#526475] font-semibold">{label}</div>
      <div className="text-lg font-bold mt-1 tabular-nums" style={{ color }}>
        {value}
      </div>
    </div>
  );
}
