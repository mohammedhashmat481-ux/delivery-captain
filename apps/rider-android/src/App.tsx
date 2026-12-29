import React, { useCallback, useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  DeliveryFailureReason,
  DeliveryJobStatus,
  DeliveryProofMethod,
  RiderDocumentType,
} from '@dc/shared-types';
import { dcColors, dcComponents, dcRadii, dcSpacing } from '@dc/ui-tokens';
import {
  riderApi,
  RiderApiError,
  RiderApplicationStatusView,
  RiderCodCollectionView,
  RiderCodSummaryView,
  RiderDeliveryJobView,
  RiderHandoverBatchView,
  RiderNotificationView,
  RiderProfileView,
  RiderSession,
} from './api/riderApi';
import { RiderCodScreens } from './screens/RiderCodScreens';
import {
  ApplicationStatusScreen,
  AvailabilityScreen,
  DocumentsScreen,
  JobWorkflowScreen,
  NotificationsScreen,
  ProfileScreen,
  RiderScreenId,
} from './screens/RiderScreens';
import { OfflineMutationQueue } from './storage/offlineQueue';
import { clearSecureTokens, saveSecureTokens } from './storage/secureTokens';

const PRIMARY_TABS: Array<{ id: RiderScreenId; label: string }> = [
  { id: 'AVAILABILITY', label: 'Duty' },
  { id: 'ASSIGNMENTS', label: 'Jobs' },
  { id: 'COD_SUMMARY', label: 'Cash' },
  { id: 'HISTORY', label: 'History' },
  { id: 'NOTIFICATIONS', label: 'Alerts' },
  { id: 'PROFILE', label: 'Profile' },
];

export function App() {
  const [session, setSession] = useState<RiderSession | null>(null);
  const [screen, setScreen] = useState<RiderScreenId>('LOGIN');
  const [phone, setPhone] = useState('+919000000020');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'error' | 'success' | 'info'; text: string } | null>(
    null,
  );
  const [offlineQueue] = useState(() => new OfflineMutationQueue(2000));

  const [profile, setProfile] = useState<RiderProfileView | null>(null);
  const [appStatus, setAppStatus] = useState<RiderApplicationStatusView | null>(null);
  const [jobs, setJobs] = useState<RiderDeliveryJobView[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<RiderNotificationView[]>([]);
  const [codSummary, setCodSummary] = useState<RiderCodSummaryView | null>(null);
  const [codCollections, setCodCollections] = useState<RiderCodCollectionView[]>([]);
  const [handovers, setHandovers] = useState<RiderHandoverBatchView[]>([]);

  const handleError = (err: unknown) => {
    const text =
      err instanceof RiderApiError || err instanceof Error
        ? err.message
        : 'Unable to complete action.';
    setBanner({ tone: 'error', text });
  };

  const refreshData = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [profRes, statusRes, jobsRes, notifRes, codSumRes, codColRes, hbRes] =
        await Promise.allSettled([
          riderApi.getProfile(token),
          riderApi.getApplicationStatus(token),
          riderApi.listJobs(token),
          riderApi.listNotifications(token),
          riderApi.getCodSummary(token),
          riderApi.listCodCollections(token),
          riderApi.listHandovers(token),
        ]);
      if (profRes.status === 'fulfilled') setProfile(profRes.value.rider);
      if (statusRes.status === 'fulfilled') setAppStatus(statusRes.value);
      if (jobsRes.status === 'fulfilled') setJobs(jobsRes.value.items);
      if (notifRes.status === 'fulfilled') setNotifications(notifRes.value.notifications);
      if (codSumRes.status === 'fulfilled') setCodSummary(codSumRes.value);
      if (codColRes.status === 'fulfilled') setCodCollections(codColRes.value.items);
      if (hbRes.status === 'fulfilled') setHandovers(hbRes.value.items);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (session?.accessToken) {
      void refreshData(session.accessToken);
    }
  }, [session?.accessToken, refreshData]);

  const handleLogin = async () => {
    setBanner(null);
    setLoading(true);
    try {
      const data = await riderApi.login(phone.trim(), password);
      await saveSecureTokens({
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        deviceId: 'android-dev-client',
      }).catch(() => undefined);
      setSession(data);
      setScreen('AVAILABILITY');
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await clearSecureTokens().catch(() => undefined);
    setSession(null);
    setProfile(null);
    setJobs([]);
    setScreen('LOGIN');
  };

  const runAction = async (fn: () => Promise<string>) => {
    if (!session) return;
    setBanner(null);
    setLoading(true);
    try {
      const msg = await fn();
      setBanner({ tone: 'success', text: msg });
      await refreshData(session.accessToken);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  };

  if (!session || screen === 'LOGIN') {
    return (
      <SafeAreaView style={styles.screen}>
        <ScrollView contentContainerStyle={styles.container}>
          <Text style={styles.heading}>DeliveryCaptain Rider</Text>
          <Text style={styles.subtitle}>
            Sign in with your DeliveryCaptain Rider account. Tokens are stored via Expo SecureStore.
          </Text>
          {banner && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{banner.text}</Text>
            </View>
          )}
          <View style={styles.card}>
            <Text style={styles.label}>Mobile Number (E.164)</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="+919000000020"
            />
            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="Enter password"
            />
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.ctaButton}
              disabled={loading}
              onPress={() => void handleLogin()}
            >
              <Text style={styles.ctaButtonText}>
                {loading ? 'Signing In...' : 'Sign In'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const activeJobs = jobs.filter(
    (j) =>
      j.status !== DeliveryJobStatus.DELIVERED &&
      j.status !== DeliveryJobStatus.RETURNED_TO_SELLER &&
      j.status !== DeliveryJobStatus.CANCELLED,
  );
  const historyJobs = jobs.filter(
    (j) =>
      j.status === DeliveryJobStatus.DELIVERED ||
      j.status === DeliveryJobStatus.RETURNED_TO_SELLER ||
      j.status === DeliveryJobStatus.CANCELLED,
  );
  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? activeJobs[0] ?? null;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>DeliveryCaptain Rider</Text>
          <Text style={styles.headerSub}>
            {profile?.riderCode ?? session.user.fullName} • Queue: {offlineQueue.size()}
          </Text>
        </View>
        <View style={styles.statusPill}>
          <Text style={styles.statusPillText}>{profile?.dutyStatus ?? 'OFFLINE'}</Text>
        </View>
      </View>

      <View style={styles.navBar}>
        {PRIMARY_TABS.map((t) => (
          <TouchableOpacity
            key={t.id}
            style={screen === t.id ? styles.navTabActive : styles.navTab}
            onPress={() => setScreen(t.id)}
          >
            <Text style={screen === t.id ? styles.navTabActiveText : styles.navTabText}>
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.container}>
        {banner && (
          <View
            style={banner.tone === 'error' ? styles.errorBanner : styles.successBanner}
          >
            <Text style={banner.tone === 'error' ? styles.errorBannerText : styles.successBannerText}>
              {banner.text}
            </Text>
          </View>
        )}

        {screen === 'AVAILABILITY' && (
          <AvailabilityScreen
            profile={profile}
            onChangeDuty={(next) =>
              runAction(async () => {
                await riderApi.updateAvailability(session.accessToken, next);
                return `Duty status updated to ${next}.`;
              })
            }
          />
        )}

        {screen === 'APPLICATION_STATUS' && (
          <ApplicationStatusScreen
            appStatus={appStatus}
            onRequestPhoneOtp={() =>
              runAction(async () => {
                const res = await riderApi.requestPhoneOtp(session.accessToken);
                return res.devMockOtpForLocalTest
                  ? `Mock OTP dispatched (${res.devMockOtpForLocalTest}).`
                  : 'Mock OTP dispatched.';
              })
            }
            onVerifyPhoneOtp={(otp) =>
              runAction(async () => {
                await riderApi.verifyPhoneOtp(session.accessToken, otp);
                return 'Mobile number verified.';
              })
            }
            onSubmitApplication={() =>
              runAction(async () => {
                await riderApi.submitApplicationForReview(session.accessToken);
                return 'Application submitted for Operations Admin review.';
              })
            }
            onNavigate={setScreen}
          />
        )}

        {screen === 'PROFILE' && (
          <ProfileScreen
            profile={profile}
            onSave={(patch) =>
              runAction(async () => {
                await riderApi.updateProfile(session.accessToken, patch);
                return 'Rider profile updated.';
              })
            }
          />
        )}

        {screen === 'DOCUMENTS' && (
          <DocumentsScreen
            profile={profile}
            onUploadDocument={(docType: RiderDocumentType, maskedNumber: string) =>
              runAction(async () => {
                await riderApi.submitDocument(session.accessToken, {
                  documentType: docType,
                  documentNumberMasked: maskedNumber,
                  mimeType: 'application/pdf',
                  fileSizeBytes: 120_000,
                });
                return `${docType} recorded in private KYC storage.`;
              })
            }
          />
        )}

        {screen === 'ASSIGNMENTS' && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Active Assignments ({activeJobs.length})</Text>
            {activeJobs.length === 0 ? (
              <Text style={styles.bodyText}>No active delivery assignments right now.</Text>
            ) : (
              activeJobs.map((j) => (
                <TouchableOpacity
                  key={j.id}
                  style={styles.jobRow}
                  onPress={() => {
                    setSelectedJobId(j.id);
                    setScreen('JOB_DETAIL');
                  }}
                >
                  <Text style={styles.label}>
                    Job {j.id.slice(0, 8)} • {j.jobType}
                  </Text>
                  <Text style={styles.bodyText}>Status: {j.status}</Text>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {screen === 'HISTORY' && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Delivery History ({historyJobs.length})</Text>
            {historyJobs.length === 0 ? (
              <Text style={styles.bodyText}>
                No completed or returned deliveries yet. (Earnings and payouts arrive in Phase 6.)
              </Text>
            ) : (
              historyJobs.map((j) => (
                <View key={j.id} style={styles.jobRow}>
                  <Text style={styles.label}>
                    Job {j.id.slice(0, 8)} • {j.status}
                  </Text>
                  <Text style={styles.bodyText}>
                    {j.deliveredAt
                      ? `Delivered: ${j.deliveredAt}`
                      : j.returnedToSellerAt
                        ? `Returned: ${j.returnedToSellerAt}`
                        : j.status}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {screen === 'NOTIFICATIONS' && <NotificationsScreen notifications={notifications} />}

        {(screen === 'JOB_DETAIL' ||
          screen === 'ACCEPT_REJECT' ||
          screen === 'NAVIGATION' ||
          screen === 'PICKUP' ||
          screen === 'DELIVERY_DETAILS' ||
          screen === 'OTP_VERIFY' ||
          screen === 'PROOF_OF_DELIVERY' ||
          screen === 'FAILED_DELIVERY' ||
          screen === 'RETURN_WORKFLOW') && (
          <JobWorkflowScreen
            screen={screen}
            job={selectedJob}
            onNavigate={setScreen}
            onAccept={(jobId) =>
              runAction(async () => {
                await riderApi.acceptJob(session.accessToken, jobId);
                setScreen('NAVIGATION');
                return 'Assignment accepted.';
              })
            }
            onReject={(jobId, reason) =>
              runAction(async () => {
                await riderApi.rejectJob(session.accessToken, jobId, reason);
                setScreen('ASSIGNMENTS');
                return 'Assignment rejected.';
              })
            }
            onPickup={(jobId) =>
              runAction(async () => {
                await riderApi.confirmPickup(session.accessToken, jobId);
                setScreen('DELIVERY_DETAILS');
                return 'Pickup confirmed and customer OTP dispatched.';
              })
            }
            onArrived={(jobId) =>
              runAction(async () => {
                await riderApi.markArrived(session.accessToken, jobId);
                setScreen('OTP_VERIFY');
                return 'Marked arrived at customer location.';
              })
            }
            onVerifyOtp={(jobId, otp) =>
              runAction(async () => {
                await riderApi.verifyDeliveryOtp(session.accessToken, jobId, otp);
                setScreen('PROOF_OF_DELIVERY');
                return 'Customer OTP verified.';
              })
            }
            onSubmitProof={(jobId, recipientName, deliveryNotes) =>
              runAction(async () => {
                await riderApi.submitProofOfDelivery(session.accessToken, jobId, {
                  proofMethod: DeliveryProofMethod.CUSTOMER_OTP,
                  recipientName,
                  ...(deliveryNotes ? { deliveryNotes } : {}),
                });
                setScreen('HISTORY');
                return 'Delivery completed with Proof of Delivery.';
              })
            }
            onFail={(jobId, reason: DeliveryFailureReason, note: string) =>
              runAction(async () => {
                await riderApi.reportFailedDelivery(session.accessToken, jobId, {
                  reason,
                  note,
                  reattemptEligible: true,
                });
                setScreen('RETURN_WORKFLOW');
                return 'Failed delivery attempt recorded.';
              })
            }
            onReturn={(jobId, action) =>
              runAction(async () => {
                await riderApi.progressReturn(session.accessToken, jobId, action);
                if (action === 'CONFIRM_RETURNED_TO_SELLER') setScreen('HISTORY');
                return `Return step ${action} recorded.`;
              })
            }
          />
        )}

        {(screen === 'COD_SUMMARY' ||
          screen === 'COD_COLLECTION' ||
          screen === 'CASH_HANDOVER' ||
          screen === 'HANDOVER_HISTORY') && (
          <RiderCodScreens
            screen={screen}
            summary={codSummary}
            collections={codCollections}
            handovers={handovers}
            onNavigate={setScreen}
            onCollectCod={(deliveryJobId, payload) =>
              runAction(async () => {
                await riderApi.collectCod(session.accessToken, deliveryJobId, {
                  ...payload,
                  idempotencyKey: `cod-collect-${deliveryJobId}-${Date.now()}`,
                });
                return 'Customer COD collection recorded (awaiting Ops handover verification).';
              })
            }
            onSubmitHandover={(collectionIds, depositReference) =>
              runAction(async () => {
                await riderApi.submitHandover(session.accessToken, {
                  collectionIds,
                  depositReference,
                  idempotencyKey: `cod-handover-${Date.now()}`,
                });
                setScreen('HANDOVER_HISTORY');
                return 'Cash handover batch submitted for Operations verification.';
              })
            }
          />
        )}

        <TouchableOpacity
          accessibilityRole="button"
          style={styles.outlineButton}
          onPress={() => void handleLogout()}
        >
          <Text style={styles.outlineButtonText}>Sign Out</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: dcColors.softGrey },
  header: {
    backgroundColor: dcColors.navy,
    paddingHorizontal: dcSpacing.md,
    paddingVertical: dcSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: { color: dcColors.white, fontSize: 18, fontWeight: '700' },
  headerSub: { color: '#D0DCE6', fontSize: 12, marginTop: 2 },
  statusPill: {
    backgroundColor: dcColors.coral,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: dcRadii.pill,
  },
  statusPillText: { color: dcColors.white, fontSize: 12, fontWeight: '700' },
  navBar: {
    flexDirection: 'row',
    backgroundColor: dcColors.white,
    borderBottomWidth: 1,
    borderBottomColor: dcColors.border,
    paddingHorizontal: 6,
    paddingVertical: 6,
    gap: 4,
  },
  navTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: dcRadii.controlMobile,
    alignItems: 'center',
  },
  navTabActive: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: dcRadii.controlMobile,
    backgroundColor: dcColors.navy,
    alignItems: 'center',
  },
  navTabText: { fontSize: 12, fontWeight: '600', color: dcColors.navy },
  navTabActiveText: { fontSize: 12, fontWeight: '700', color: dcColors.white },
  container: { padding: dcSpacing.md, gap: dcSpacing.md },
  heading: { fontSize: 24, fontWeight: '700', color: dcColors.navy },
  subtitle: { fontSize: 14, color: dcColors.textSecondary, lineHeight: 20 },
  card: {
    backgroundColor: dcColors.white,
    borderRadius: dcRadii.card,
    borderWidth: 1,
    borderColor: dcColors.border,
    padding: dcSpacing.md,
    gap: dcSpacing.sm,
  },
  label: { fontSize: 13, fontWeight: '700', color: dcColors.navy },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: dcColors.navy },
  bodyText: { fontSize: 14, color: dcColors.textSecondary, lineHeight: 20 },
  input: {
    minHeight: dcComponents.input.minHeightMobile,
    borderWidth: 1,
    borderColor: dcColors.border,
    borderRadius: dcRadii.controlMobile,
    paddingHorizontal: 14,
    backgroundColor: dcColors.white,
    color: dcColors.textPrimary,
    fontSize: 15,
  },
  ctaButton: {
    minHeight: dcComponents.button.minHeightRiderPrimary,
    borderRadius: dcRadii.controlMobile,
    backgroundColor: dcColors.coral,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  ctaButtonText: { color: dcColors.white, fontSize: 16, fontWeight: '700' },
  outlineButton: {
    minHeight: dcComponents.button.minHeightRiderSecondary,
    borderRadius: dcRadii.controlMobile,
    borderWidth: 1,
    borderColor: dcColors.border,
    backgroundColor: dcColors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineButtonText: { color: dcColors.navy, fontSize: 15, fontWeight: '600' },
  errorBanner: {
    backgroundColor: dcColors.dangerSoft,
    padding: dcSpacing.sm,
    borderRadius: dcRadii.controlMobile,
  },
  errorBannerText: { color: dcColors.danger, fontSize: 13, fontWeight: '600' },
  successBanner: {
    backgroundColor: dcColors.successSoft,
    padding: dcSpacing.sm,
    borderRadius: dcRadii.controlMobile,
  },
  successBannerText: { color: dcColors.success, fontSize: 13, fontWeight: '600' },
  jobRow: {
    padding: 12,
    borderRadius: dcRadii.controlMobile,
    borderWidth: 1,
    borderColor: dcColors.border,
    backgroundColor: dcColors.softGrey,
    gap: 4,
  },
});
