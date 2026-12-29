import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  DeliveryFailureReason,
  RiderDocumentType,
  RiderDutyStatus,
} from '@dc/shared-types';
import { dcColors, dcComponents, dcRadii, dcSpacing } from '@dc/ui-tokens';
import {
  RiderApplicationStatusView,
  RiderDeliveryJobView,
  RiderNotificationView,
  RiderProfileView,
} from '../api/riderApi';
import { BACKGROUND_LOCATION_PROMINENT_DISCLOSURE } from '../notifications/channels';
import { RIDER_SCREEN_REGISTRY, RiderScreenId } from './screenRegistry';

export { RIDER_SCREEN_REGISTRY };
export type { RiderScreenId };

export function ApplicationStatusScreen({
  appStatus,
  onRequestPhoneOtp,
  onVerifyPhoneOtp,
  onSubmitApplication,
  onNavigate,
}: {
  appStatus: RiderApplicationStatusView | null;
  onRequestPhoneOtp: () => Promise<void>;
  onVerifyPhoneOtp: (otp: string) => Promise<void>;
  onSubmitApplication: () => Promise<void>;
  onNavigate: (screen: RiderScreenId) => void;
}) {
  const [phoneOtp, setPhoneOtp] = useState('');
  if (!appStatus) {
    return (
      <View style={s.card}>
        <Text style={s.title}>Application Status</Text>
        <Text style={s.body}>Loading application status from DeliveryCaptain API...</Text>
      </View>
    );
  }
  return (
    <View style={s.card}>
      <Text style={s.title}>Onboarding Status: {appStatus.onboardingStatus}</Text>
      <Text style={s.body}>
        Rider Code: {appStatus.riderCode} • Phone Verified: {appStatus.phoneVerified ? 'YES' : 'NO'}
      </Text>
      {appStatus.rejectionReason && (
        <Text style={s.errorText}>Rejection Reason: {appStatus.rejectionReason}</Text>
      )}
      {appStatus.additionalInfoRequiredNote && (
        <Text style={s.warnText}>Action Required: {appStatus.additionalInfoRequiredNote}</Text>
      )}
      {appStatus.missingDocTypes.length > 0 && (
        <Text style={s.body}>Missing Documents: {appStatus.missingDocTypes.join(', ')}</Text>
      )}
      {!appStatus.phoneVerified && (
        <View style={s.section}>
          <TouchableOpacity style={s.navyBtn} onPress={() => void onRequestPhoneOtp()}>
            <Text style={s.btnText}>Send Mock Phone OTP</Text>
          </TouchableOpacity>
          <TextInput
            style={s.input}
            value={phoneOtp}
            onChangeText={setPhoneOtp}
            placeholder="Enter 6-digit phone OTP"
            keyboardType="number-pad"
          />
          <TouchableOpacity style={s.greenBtn} onPress={() => void onVerifyPhoneOtp(phoneOtp)}>
            <Text style={s.btnText}>Verify Mobile Number</Text>
          </TouchableOpacity>
        </View>
      )}
      <TouchableOpacity style={s.outlineBtn} onPress={() => onNavigate('DOCUMENTS')}>
        <Text style={s.outlineText}>Upload / Manage Documents</Text>
      </TouchableOpacity>
      <TouchableOpacity style={s.coralBtn} onPress={() => void onSubmitApplication()}>
        <Text style={s.btnText}>Submit Application for Review</Text>
      </TouchableOpacity>
    </View>
  );
}

export function ProfileScreen({
  profile,
  onSave,
}: {
  profile: RiderProfileView | null;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const [address, setAddress] = useState(profile?.addressLine1 ?? '');
  const [emergencyName, setEmergencyName] = useState(profile?.emergencyContactName ?? '');

  if (!profile) {
    return (
      <View style={s.card}>
        <Text style={s.title}>Rider Profile</Text>
        <Text style={s.body}>No rider profile loaded.</Text>
      </View>
    );
  }
  return (
    <View style={s.card}>
      <Text style={s.title}>Rider Profile ({profile.riderCode})</Text>
      <Text style={s.body}>
        Name: {profile.fullName ?? '—'} • Vehicle: {profile.vehicleType} ({profile.vehicleRegistration ?? 'N/A'})
      </Text>
      <Text style={s.body}>City: {profile.serviceCity} • Max Concurrent Jobs: {profile.maxConcurrentJobs}</Text>
      <Text style={s.label}>Address</Text>
      <TextInput style={s.input} value={address} onChangeText={setAddress} />
      <Text style={s.label}>Emergency Contact Name</Text>
      <TextInput style={s.input} value={emergencyName} onChangeText={setEmergencyName} />
      <TouchableOpacity
        style={s.navyBtn}
        onPress={() => void onSave({ addressLine1: address, emergencyContactName: emergencyName })}
      >
        <Text style={s.btnText}>Save Profile Updates</Text>
      </TouchableOpacity>
    </View>
  );
}

export function DocumentsScreen({
  profile,
  onUploadDocument,
}: {
  profile: RiderProfileView | null;
  onUploadDocument: (docType: RiderDocumentType, maskedNumber: string) => Promise<void>;
}) {
  const [docType, setDocType] = useState<RiderDocumentType>(RiderDocumentType.IDENTITY_PROOF);
  const [maskedNum, setMaskedNum] = useState('XXXX-1234');

  return (
    <View style={s.card}>
      <Text style={s.title}>Private KYC Documents (dc-private-kyc)</Text>
      <Text style={s.body}>Documents are stored privately and never exposed publicly.</Text>
      <View style={s.rowWrap}>
        {Object.values(RiderDocumentType).map((dt) => (
          <TouchableOpacity
            key={dt}
            style={docType === dt ? s.chipActive : s.chip}
            onPress={() => setDocType(dt)}
          >
            <Text style={docType === dt ? s.chipActiveText : s.chipText}>{dt}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={s.label}>Masked Document Reference</Text>
      <TextInput style={s.input} value={maskedNum} onChangeText={setMaskedNum} />
      <TouchableOpacity
        style={s.coralBtn}
        onPress={() => void onUploadDocument(docType, maskedNum)}
      >
        <Text style={s.btnText}>Submit Document Metadata</Text>
      </TouchableOpacity>
      {(profile?.documents ?? []).map((d) => (
        <Text key={d.id} style={s.body}>
          • {d.documentType} — {d.status} ({d.storageBucket})
        </Text>
      ))}
    </View>
  );
}

export function AvailabilityScreen({
  profile,
  onChangeDuty,
}: {
  profile: RiderProfileView | null;
  onChangeDuty: (
    next: RiderDutyStatus.ONLINE | RiderDutyStatus.OFFLINE | RiderDutyStatus.PAUSED,
  ) => Promise<void>;
}) {
  return (
    <View style={s.card}>
      <Text style={s.title}>Duty Availability: {profile?.dutyStatus ?? 'OFFLINE'}</Text>
      <Text style={s.body}>{BACKGROUND_LOCATION_PROMINENT_DISCLOSURE.body}</Text>
      <TouchableOpacity
        style={s.greenBtn}
        onPress={() => void onChangeDuty(RiderDutyStatus.ONLINE)}
      >
        <Text style={s.btnText}>Go ONLINE</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={s.navyBtn}
        onPress={() => void onChangeDuty(RiderDutyStatus.PAUSED)}
      >
        <Text style={s.btnText}>Pause Shifts (PAUSED)</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={s.outlineBtn}
        onPress={() => void onChangeDuty(RiderDutyStatus.OFFLINE)}
      >
        <Text style={s.outlineText}>Go OFFLINE</Text>
      </TouchableOpacity>
    </View>
  );
}

export function JobWorkflowScreen({
  screen,
  job,
  onNavigate,
  onAccept,
  onReject,
  onPickup,
  onArrived,
  onVerifyOtp,
  onSubmitProof,
  onFail,
  onReturn,
}: {
  screen: RiderScreenId;
  job: RiderDeliveryJobView | null;
  onNavigate: (next: RiderScreenId) => void;
  onAccept: (jobId: string) => Promise<void>;
  onReject: (jobId: string, reason: string) => Promise<void>;
  onPickup: (jobId: string) => Promise<void>;
  onArrived: (jobId: string) => Promise<void>;
  onVerifyOtp: (jobId: string, otp: string) => Promise<void>;
  onSubmitProof: (jobId: string, recipientName: string, notes: string) => Promise<void>;
  onFail: (jobId: string, reason: DeliveryFailureReason, note: string) => Promise<void>;
  onReturn: (
    jobId: string,
    action: 'INITIATE_RETURN' | 'START_RETURN' | 'CONFIRM_RETURNED_TO_SELLER',
  ) => Promise<void>;
}) {
  const [rejectReason, setRejectReason] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [podNotes, setPodNotes] = useState('');
  const [failReason, setFailReason] = useState<DeliveryFailureReason>(
    DeliveryFailureReason.CUSTOMER_UNAVAILABLE,
  );
  const [failNote, setFailNote] = useState('');

  if (!job) {
    return (
      <View style={s.card}>
        <Text style={s.title}>No Delivery Job Selected</Text>
        <Text style={s.body}>Select an assigned job from the Assignments list to continue.</Text>
        <TouchableOpacity style={s.navyBtn} onPress={() => onNavigate('ASSIGNMENTS')}>
          <Text style={s.btnText}>Back to Assignments</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (screen === 'ACCEPT_REJECT') {
    return (
      <View style={s.card}>
        <Text style={s.title}>Accept or Reject Job ({job.id.slice(0, 8)})</Text>
        <Text style={s.body}>Type: {job.jobType} • Status: {job.status}</Text>
        <TouchableOpacity style={s.greenBtn} onPress={() => void onAccept(job.id)}>
          <Text style={s.btnText}>Accept Assignment</Text>
        </TouchableOpacity>
        <Text style={s.label}>Rejection Reason (Required to Reject)</Text>
        <TextInput
          style={s.input}
          value={rejectReason}
          onChangeText={setRejectReason}
          placeholder="e.g., Vehicle breakdown"
        />
        <TouchableOpacity style={s.dangerBtn} onPress={() => void onReject(job.id, rejectReason)}>
          <Text style={s.btnText}>Reject Assignment</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (screen === 'NAVIGATION') {
    return (
      <View style={s.card}>
        <Text style={s.title}>Navigation Destination Details</Text>
        <Text style={s.body}>
          Pickup: {String(job.pickupAddress?.addressLine1 ?? 'Store Branch')} (
          {String(job.pickupAddress?.city ?? '')} {String(job.pickupAddress?.pincode ?? '')})
        </Text>
        <Text style={s.body}>
          Drop: {String(job.dropAddress?.addressLine1 ?? 'Customer Location')} (
          {String(job.dropAddress?.city ?? '')} {String(job.dropAddress?.pincode ?? '')})
        </Text>
        <Text style={s.warnText}>
          Local test mode: External navigation/live GPS routing is not enabled in Phase 5.
        </Text>
        <TouchableOpacity style={s.coralBtn} onPress={() => onNavigate('PICKUP')}>
          <Text style={s.btnText}>Proceed to Pickup Confirmation</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (screen === 'PICKUP') {
    return (
      <View style={s.card}>
        <Text style={s.title}>Pickup Confirmation</Text>
        <Text style={s.body}>Current Status: {job.status}</Text>
        <TouchableOpacity style={s.coralBtn} onPress={() => void onPickup(job.id)}>
          <Text style={s.btnText}>Confirm Order Pickup</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.navyBtn} onPress={() => onNavigate('DELIVERY_DETAILS')}>
          <Text style={s.btnText}>View Delivery Details</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (screen === 'DELIVERY_DETAILS') {
    return (
      <View style={s.card}>
        <Text style={s.title}>Delivery Details</Text>
        <Text style={s.body}>Status: {job.status} • OTP Required: {job.otpRequired ? 'YES' : 'NO'}</Text>
        <Text style={s.body}>Instructions: {job.deliveryInstructions ?? 'None'}</Text>
        <TouchableOpacity style={s.navyBtn} onPress={() => void onArrived(job.id)}>
          <Text style={s.btnText}>Mark Arrived at Customer</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.coralBtn} onPress={() => onNavigate('OTP_VERIFY')}>
          <Text style={s.btnText}>Verify Customer OTP</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.dangerBtn} onPress={() => onNavigate('FAILED_DELIVERY')}>
          <Text style={s.btnText}>Report Failed Delivery</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (screen === 'OTP_VERIFY') {
    return (
      <View style={s.card}>
        <Text style={s.title}>Customer OTP Verification</Text>
        <Text style={s.body}>
          Verified: {job.otpVerified ? 'YES' : 'NO'} • Remaining Attempts: {job.otpAttemptsRemaining}
        </Text>
        <TextInput
          style={s.input}
          value={otpInput}
          onChangeText={setOtpInput}
          placeholder="Enter customer 6-digit OTP"
          keyboardType="number-pad"
        />
        <TouchableOpacity style={s.greenBtn} onPress={() => void onVerifyOtp(job.id, otpInput)}>
          <Text style={s.btnText}>Verify Customer OTP</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.navyBtn} onPress={() => onNavigate('PROOF_OF_DELIVERY')}>
          <Text style={s.btnText}>Continue to Proof of Delivery</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (screen === 'PROOF_OF_DELIVERY') {
    return (
      <View style={s.card}>
        <Text style={s.title}>Proof of Delivery (POD)</Text>
        <Text style={s.body}>
          OTP Verified: {job.otpVerified ? 'VERIFIED' : 'REQUIRED BEFORE COMPLETION'}
        </Text>
        <Text style={s.label}>Recipient Name</Text>
        <TextInput
          style={s.input}
          value={recipientName}
          onChangeText={setRecipientName}
          placeholder="Name of person receiving package"
        />
        <Text style={s.label}>Delivery Notes (Optional)</Text>
        <TextInput style={s.input} value={podNotes} onChangeText={setPodNotes} />
        <TouchableOpacity
          style={s.greenBtn}
          onPress={() => void onSubmitProof(job.id, recipientName, podNotes)}
        >
          <Text style={s.btnText}>Complete Delivery with Proof</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (screen === 'FAILED_DELIVERY') {
    return (
      <View style={s.card}>
        <Text style={s.title}>Report Failed Delivery</Text>
        <View style={s.rowWrap}>
          {Object.values(DeliveryFailureReason).map((reason) => (
            <TouchableOpacity
              key={reason}
              style={failReason === reason ? s.chipActive : s.chip}
              onPress={() => setFailReason(reason)}
            >
              <Text style={failReason === reason ? s.chipActiveText : s.chipText}>{reason}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={s.label}>Failure Details (Mandatory)</Text>
        <TextInput
          style={s.input}
          value={failNote}
          onChangeText={setFailNote}
          placeholder="Explain why delivery failed"
        />
        <TouchableOpacity
          style={s.dangerBtn}
          onPress={() => void onFail(job.id, failReason, failNote)}
        >
          <Text style={s.btnText}>Submit Failed Delivery Report</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.outlineBtn} onPress={() => onNavigate('RETURN_WORKFLOW')}>
          <Text style={s.outlineText}>Open Return-to-Seller Workflow</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (screen === 'RETURN_WORKFLOW') {
    return (
      <View style={s.card}>
        <Text style={s.title}>Return-to-Seller Workflow</Text>
        <Text style={s.body}>Current Job Status: {job.status}</Text>
        <TouchableOpacity
          style={s.navyBtn}
          onPress={() => void onReturn(job.id, 'INITIATE_RETURN')}
        >
          <Text style={s.btnText}>1. Mark Return Required</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={s.coralBtn}
          onPress={() => void onReturn(job.id, 'START_RETURN')}
        >
          <Text style={s.btnText}>2. Start Return Transit</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={s.greenBtn}
          onPress={() => void onReturn(job.id, 'CONFIRM_RETURNED_TO_SELLER')}
        >
          <Text style={s.btnText}>3. Confirm Returned to Seller</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Default: JOB_DETAIL
  return (
    <View style={s.card}>
      <Text style={s.title}>Assignment Details ({job.id.slice(0, 8)})</Text>
      <Text style={s.body}>Type: {job.jobType} • Status: {job.status}</Text>
      <TouchableOpacity style={s.greenBtn} onPress={() => onNavigate('ACCEPT_REJECT')}>
        <Text style={s.btnText}>Accept / Reject Offer</Text>
      </TouchableOpacity>
      <TouchableOpacity style={s.navyBtn} onPress={() => onNavigate('NAVIGATION')}>
        <Text style={s.btnText}>View Navigation Details</Text>
      </TouchableOpacity>
      <TouchableOpacity style={s.coralBtn} onPress={() => onNavigate('PICKUP')}>
        <Text style={s.btnText}>Pickup &amp; Delivery Execution</Text>
      </TouchableOpacity>
    </View>
  );
}

export function NotificationsScreen({
  notifications,
}: {
  notifications: RiderNotificationView[];
}) {
  return (
    <View style={s.card}>
      <Text style={s.title}>Notifications ({notifications.length})</Text>
      {notifications.length === 0 ? (
        <Text style={s.body}>No notifications yet.</Text>
      ) : (
        notifications.map((n) => (
          <View key={n.id} style={s.notifItem}>
            <Text style={s.label}>{n.title}</Text>
            <Text style={s.body}>{n.body}</Text>
          </View>
        ))
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: dcColors.white,
    borderRadius: dcRadii.card,
    borderWidth: 1,
    borderColor: dcColors.border,
    padding: dcSpacing.md,
    gap: dcSpacing.sm,
  },
  section: { gap: dcSpacing.xs, marginTop: 4 },
  title: { fontSize: 18, fontWeight: '700', color: dcColors.navy },
  label: { fontSize: 13, fontWeight: '700', color: dcColors.navy },
  body: { fontSize: 14, color: dcColors.textSecondary, lineHeight: 20 },
  errorText: { fontSize: 13, fontWeight: '600', color: dcColors.danger },
  warnText: { fontSize: 13, fontWeight: '600', color: '#92400E' },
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
  coralBtn: {
    minHeight: dcComponents.button.minHeightRiderPrimary,
    borderRadius: dcRadii.controlMobile,
    backgroundColor: dcColors.coral,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navyBtn: {
    minHeight: dcComponents.button.minHeightRiderPrimary,
    borderRadius: dcRadii.controlMobile,
    backgroundColor: dcColors.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  greenBtn: {
    minHeight: dcComponents.button.minHeightRiderPrimary,
    borderRadius: dcRadii.controlMobile,
    backgroundColor: dcColors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtn: {
    minHeight: dcComponents.button.minHeightRiderPrimary,
    borderRadius: dcRadii.controlMobile,
    backgroundColor: dcColors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineBtn: {
    minHeight: dcComponents.button.minHeightRiderSecondary,
    borderRadius: dcRadii.controlMobile,
    borderWidth: 1,
    borderColor: dcColors.border,
    backgroundColor: dcColors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { color: dcColors.white, fontSize: 15, fontWeight: '700' },
  outlineText: { color: dcColors.navy, fontSize: 15, fontWeight: '600' },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: dcRadii.pill,
    borderWidth: 1,
    borderColor: dcColors.border,
    backgroundColor: dcColors.softGrey,
  },
  chipActive: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: dcRadii.pill,
    backgroundColor: dcColors.navy,
  },
  chipText: { fontSize: 12, fontWeight: '600', color: dcColors.navy },
  chipActiveText: { fontSize: 12, fontWeight: '700', color: dcColors.white },
  notifItem: {
    borderTopWidth: 1,
    borderTopColor: dcColors.border,
    paddingTop: 8,
    gap: 2,
  },
});
