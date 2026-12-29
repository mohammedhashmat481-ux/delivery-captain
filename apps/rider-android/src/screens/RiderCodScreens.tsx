import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { dcColors, dcComponents, dcRadii, dcSpacing } from '@dc/ui-tokens';
import {
  RiderCodCollectionView,
  RiderCodSummaryView,
  RiderHandoverBatchView,
} from '../api/riderApi';
import { RiderScreenId } from './screenRegistry';

function formatInr(minorStr: string | null | undefined): string {
  if (!minorStr) return '₹0.00';
  const v = BigInt(minorStr);
  const sign = v < 0n ? '-' : '';
  const abs = v < 0n ? -v : v;
  return `${sign}₹${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, '0')}`;
}

export function RiderCodScreens({
  screen,
  summary,
  collections,
  handovers,
  onNavigate,
  onCollectCod,
  onSubmitHandover,
}: {
  screen: 'COD_SUMMARY' | 'COD_COLLECTION' | 'CASH_HANDOVER' | 'HANDOVER_HISTORY';
  summary: RiderCodSummaryView | null;
  collections: RiderCodCollectionView[];
  handovers: RiderHandoverBatchView[];
  onNavigate: (next: RiderScreenId) => void;
  onCollectCod: (
    deliveryJobId: string,
    payload: {
      collectedAmountMinor: string;
      exceptionType: 'NONE' | 'PARTIAL_COLLECTION' | 'CASH_NOT_COLLECTED' | 'CUSTOMER_PAYMENT_DISPUTE';
      exceptionNote?: string;
      allowPartialByPolicy?: boolean;
    },
  ) => Promise<void>;
  onSubmitHandover: (collectionIds: string[], depositReference?: string) => Promise<void>;
}) {
  const [selectedCodId, setSelectedCodId] = useState<string>('');
  const [collectedInput, setCollectedInput] = useState<string>('');
  const [exceptionType, setExceptionType] = useState<
    'NONE' | 'PARTIAL_COLLECTION' | 'CASH_NOT_COLLECTED' | 'CUSTOMER_PAYMENT_DISPUTE'
  >('NONE');
  const [exceptionNote, setExceptionNote] = useState<string>('');
  const [depositRef, setDepositRef] = useState<string>('');

  const dueCollections = collections.filter((c) => c.status === 'COD_AMOUNT_DUE');
  const handoverEligible = collections.filter(
    (c) =>
      (c.status === 'CASH_COLLECTED_BY_RIDER' || c.status === 'CASH_HANDOVER_REJECTED') &&
      BigInt(c.collectedAmountMinor) > 0n,
  );

  return (
    <View style={styles.wrap}>
      {/* Sub-navigation across the 4 Rider COD screens */}
      <View style={styles.subNav}>
        {(
          [
            ['COD_SUMMARY', 'Summary'],
            ['COD_COLLECTION', 'Collect'],
            ['CASH_HANDOVER', 'Handover'],
            ['HANDOVER_HISTORY', 'History'],
          ] as const
        ).map(([id, label]) => (
          <TouchableOpacity
            key={id}
            style={screen === id ? styles.subTabActive : styles.subTab}
            onPress={() => onNavigate(id)}
          >
            <Text style={screen === id ? styles.subTabActiveText : styles.subTabText}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Mandatory explicit disclaimer: Customer cash is NEVER rider income */}
      <View style={styles.noticeCard}>
        <Text style={styles.noticeTitle}>Customer COD Cash (Not Rider Income)</Text>
        <Text style={styles.noticeText}>
          {summary?.disclaimer ??
            'Customer cash collected on COD deliveries belongs to DeliveryCaptain operations and sellers. It is NOT rider earnings or payout balance.'}
        </Text>
      </View>

      {screen === 'COD_SUMMARY' && (
        <View style={styles.card}>
          <Text style={styles.title}>COD Cash Custody Summary</Text>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Customer Cash Collected (Total)</Text>
            <Text style={styles.rowVal}>{formatInr(summary?.customerCashCollectedTotalMinor)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Cash Currently Held by You (Unverified)</Text>
            <Text style={styles.rowValCoral}>{formatInr(summary?.cashHeldByRiderMinor)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Cash Submitted for Ops Handover</Text>
            <Text style={styles.rowVal}>{formatInr(summary?.cashSubmittedForHandoverMinor)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Cash Verified by Operations</Text>
            <Text style={styles.rowValGreen}>{formatInr(summary?.cashVerifiedByOpsMinor)}</Text>
          </View>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Rider Cash Custody Limit</Text>
            <Text style={styles.rowVal}>{formatInr(summary?.maxOutstandingCodLimitMinor)}</Text>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.ctaButton}
            onPress={() => onNavigate('CASH_HANDOVER')}
          >
            <Text style={styles.ctaText}>Submit Cash Handover ({handoverEligible.length} Ready)</Text>
          </TouchableOpacity>
        </View>
      )}

      {screen === 'COD_COLLECTION' && (
        <View style={styles.card}>
          <Text style={styles.title}>Assigned COD Deliveries ({dueCollections.length} Due)</Text>
          {dueCollections.length === 0 ? (
            <Text style={styles.muted}>No pending COD collections right now.</Text>
          ) : (
            dueCollections.map((c) => {
              const isSelected = selectedCodId === c.id || (!selectedCodId && dueCollections[0]?.id === c.id);
              return (
                <TouchableOpacity
                  key={c.id}
                  style={isSelected ? styles.itemSelected : styles.item}
                  onPress={() => {
                    setSelectedCodId(c.id);
                    setCollectedInput(c.expectedAmountMinor);
                  }}
                >
                  <Text style={styles.itemTitle}>
                    Job {c.deliveryJobId.slice(0, 10)} — Due: {formatInr(c.expectedAmountMinor)}
                  </Text>
                  <Text style={styles.muted}>{c.collectionInstructions}</Text>
                </TouchableOpacity>
              );
            })
          )}

          {dueCollections.length > 0 && (
            <View style={styles.formBox}>
              <Text style={styles.label}>Amount Collected (paise)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={collectedInput || dueCollections[0]!.expectedAmountMinor}
                onChangeText={setCollectedInput}
              />
              <Text style={styles.label}>Collection Outcome</Text>
              <View style={styles.subNav}>
                {(
                  [
                    ['NONE', 'Full Cash'],
                    ['PARTIAL_COLLECTION', 'Partial'],
                    ['CASH_NOT_COLLECTED', 'Not Paid'],
                    ['CUSTOMER_PAYMENT_DISPUTE', 'Dispute'],
                  ] as const
                ).map(([t, lbl]) => (
                  <TouchableOpacity
                    key={t}
                    style={exceptionType === t ? styles.subTabActive : styles.subTab}
                    onPress={() => setExceptionType(t)}
                  >
                    <Text style={exceptionType === t ? styles.subTabActiveText : styles.subTabText}>
                      {lbl}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {exceptionType !== 'NONE' && (
                <TextInput
                  style={styles.input}
                  placeholder="Mandatory reason (min 5 characters)"
                  value={exceptionNote}
                  onChangeText={setExceptionNote}
                />
              )}
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.ctaButton}
                onPress={() => {
                  const target =
                    dueCollections.find((c) => c.id === selectedCodId) ?? dueCollections[0]!;
                  void onCollectCod(target.deliveryJobId, {
                    collectedAmountMinor:
                      exceptionType === 'CASH_NOT_COLLECTED'
                        ? '0'
                        : collectedInput || target.expectedAmountMinor,
                    exceptionType,
                    exceptionNote: exceptionNote.trim() || undefined,
                    allowPartialByPolicy: exceptionType === 'PARTIAL_COLLECTION',
                  });
                }}
              >
                <Text style={styles.ctaText}>Confirm Cash Collection</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {screen === 'CASH_HANDOVER' && (
        <View style={styles.card}>
          <Text style={styles.title}>Submit Cash Handover to Operations</Text>
          <Text style={styles.muted}>
            Handover remains PENDING until Operations counts physical cash and verifies the batch.
          </Text>
          {handoverEligible.length === 0 ? (
            <Text style={styles.muted}>No collected COD cash awaiting handover submission.</Text>
          ) : (
            <>
              {handoverEligible.map((c) => (
                <View key={c.id} style={styles.item}>
                  <Text style={styles.itemTitle}>
                    {c.collectionReference || c.deliveryJobId.slice(0, 10)} — {formatInr(c.collectedAmountMinor)}
                  </Text>
                  <Text style={styles.muted}>Status: {c.status}</Text>
                </View>
              ))}
              <Text style={styles.label}>Deposit / Slip Reference (optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. OPS-COUNTER-01"
                value={depositRef}
                onChangeText={setDepositRef}
              />
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.ctaButton}
                onPress={() =>
                  void onSubmitHandover(
                    handoverEligible.map((c) => c.id),
                    depositRef.trim() || undefined,
                  )
                }
              >
                <Text style={styles.ctaText}>
                  Submit Handover Batch ({handoverEligible.length} Collections)
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      )}

      {screen === 'HANDOVER_HISTORY' && (
        <View style={styles.card}>
          <Text style={styles.title}>Handover History ({handovers.length})</Text>
          {handovers.length === 0 ? (
            <Text style={styles.muted}>No cash handover batches submitted yet.</Text>
          ) : (
            handovers.map((h) => (
              <View key={h.id} style={styles.item}>
                <Text style={styles.itemTitle}>
                  {h.batchCode} — {h.status}
                </Text>
                <Text style={styles.muted}>
                  Declared: {formatInr(h.declaredTotalMinor)} • Verified:{' '}
                  {h.verifiedTotalMinor ? formatInr(h.verifiedTotalMinor) : 'Pending Ops'}
                </Text>
                {h.rejectionReason && (
                  <Text style={styles.errorText}>Rejection: {h.rejectionReason}</Text>
                )}
              </View>
            ))
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: dcSpacing.sm },
  subNav: { flexDirection: 'row', gap: 6 },
  subTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: dcRadii.controlMobile,
    borderWidth: 1,
    borderColor: dcColors.border,
    backgroundColor: dcColors.white,
    alignItems: 'center',
  },
  subTabActive: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: dcRadii.controlMobile,
    backgroundColor: dcColors.coral,
    alignItems: 'center',
  },
  subTabText: { fontSize: 12, fontWeight: '600', color: dcColors.navy },
  subTabActiveText: { fontSize: 12, fontWeight: '700', color: dcColors.white },
  noticeCard: {
    backgroundColor: '#FFF7ED',
    borderColor: '#FED7AA',
    borderWidth: 1,
    borderRadius: dcRadii.card,
    padding: dcSpacing.sm,
    gap: 4,
  },
  noticeTitle: { fontSize: 13, fontWeight: '700', color: dcColors.navy },
  noticeText: { fontSize: 12, color: dcColors.textSecondary, lineHeight: 18 },
  card: {
    backgroundColor: dcColors.white,
    borderRadius: dcRadii.card,
    borderWidth: 1,
    borderColor: dcColors.border,
    padding: dcSpacing.md,
    gap: dcSpacing.sm,
  },
  title: { fontSize: 17, fontWeight: '700', color: dcColors.navy },
  muted: { fontSize: 13, color: dcColors.textSecondary },
  errorText: { fontSize: 12, color: dcColors.danger, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F6',
  },
  rowLabel: { fontSize: 13, color: dcColors.textSecondary },
  rowVal: { fontSize: 14, fontWeight: '700', color: dcColors.navy },
  rowValCoral: { fontSize: 14, fontWeight: '700', color: dcColors.coralAccessibleText },
  rowValGreen: { fontSize: 14, fontWeight: '700', color: dcColors.success },
  item: {
    padding: 12,
    borderRadius: dcRadii.controlMobile,
    borderWidth: 1,
    borderColor: dcColors.border,
    backgroundColor: dcColors.softGrey,
    gap: 4,
  },
  itemSelected: {
    padding: 12,
    borderRadius: dcRadii.controlMobile,
    borderWidth: 2,
    borderColor: dcColors.navy,
    backgroundColor: dcColors.white,
    gap: 4,
  },
  itemTitle: { fontSize: 14, fontWeight: '700', color: dcColors.navy },
  formBox: { gap: 8, marginTop: 6 },
  label: { fontSize: 13, fontWeight: '700', color: dcColors.navy },
  input: {
    minHeight: dcComponents.input.minHeightMobile,
    borderWidth: 1,
    borderColor: dcColors.border,
    borderRadius: dcRadii.controlMobile,
    paddingHorizontal: 12,
    backgroundColor: dcColors.white,
    color: dcColors.textPrimary,
    fontSize: 14,
  },
  ctaButton: {
    minHeight: dcComponents.button.minHeightRiderPrimary,
    borderRadius: dcRadii.controlMobile,
    backgroundColor: dcColors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  ctaText: { color: dcColors.white, fontSize: 15, fontWeight: '700' },
});
