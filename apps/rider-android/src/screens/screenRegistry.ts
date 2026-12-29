export type RiderScreenId =
  | 'LOGIN'
  | 'APPLICATION_STATUS'
  | 'PROFILE'
  | 'DOCUMENTS'
  | 'AVAILABILITY'
  | 'ASSIGNMENTS'
  | 'JOB_DETAIL'
  | 'ACCEPT_REJECT'
  | 'NAVIGATION'
  | 'PICKUP'
  | 'DELIVERY_DETAILS'
  | 'OTP_VERIFY'
  | 'PROOF_OF_DELIVERY'
  | 'FAILED_DELIVERY'
  | 'RETURN_WORKFLOW'
  | 'HISTORY'
  | 'NOTIFICATIONS'
  | 'COD_SUMMARY'
  | 'COD_COLLECTION'
  | 'CASH_HANDOVER'
  | 'HANDOVER_HISTORY';

/**
 * Registry of all 21 DeliveryCaptain Rider Android operational screens
 * (17 Phase 5 delivery screens + 4 Phase 6 COD cash collection & handover screens).
 * Customer COD cash is NEVER represented as rider earnings or income.
 */
export const RIDER_SCREEN_REGISTRY: ReadonlyArray<{ id: RiderScreenId; title: string }> = [
  { id: 'LOGIN', title: 'Rider Login' },
  { id: 'APPLICATION_STATUS', title: 'Application & Onboarding Status' },
  { id: 'PROFILE', title: 'Rider Profile' },
  { id: 'DOCUMENTS', title: 'Document Submission' },
  { id: 'AVAILABILITY', title: 'Online / Offline Availability' },
  { id: 'ASSIGNMENTS', title: 'Available Assignments' },
  { id: 'JOB_DETAIL', title: 'Assignment Details' },
  { id: 'ACCEPT_REJECT', title: 'Accept / Reject Job' },
  { id: 'NAVIGATION', title: 'Navigation Destination Details' },
  { id: 'PICKUP', title: 'Pickup Confirmation' },
  { id: 'DELIVERY_DETAILS', title: 'Delivery Details' },
  { id: 'OTP_VERIFY', title: 'Customer OTP Verification' },
  { id: 'PROOF_OF_DELIVERY', title: 'Proof of Delivery' },
  { id: 'FAILED_DELIVERY', title: 'Failed Delivery' },
  { id: 'RETURN_WORKFLOW', title: 'Return-to-Seller Workflow' },
  { id: 'HISTORY', title: 'Delivery History' },
  { id: 'NOTIFICATIONS', title: 'Notifications' },
  { id: 'COD_SUMMARY', title: 'Customer Cash (COD) Summary' },
  { id: 'COD_COLLECTION', title: 'COD Collection & Exceptions' },
  { id: 'CASH_HANDOVER', title: 'Submit Cash Handover' },
  { id: 'HANDOVER_HISTORY', title: 'Cash Handover History' },
];
