export interface AndroidNotificationChannelSpec {
  id: string;
  name: string;
  importance: 'HIGH' | 'DEFAULT' | 'LOW';
  sound: boolean;
  vibration: boolean;
  description: string;
}

/**
 * Canonical Android Notification Channel Architecture for DeliveryCaptain Rider.
 */
export const RIDER_NOTIFICATION_CHANNELS: readonly AndroidNotificationChannelSpec[] = [
  {
    id: 'order_offers_urgent',
    name: 'Incoming Delivery Offers',
    importance: 'HIGH',
    sound: true,
    vibration: true,
    description: 'Time-sensitive delivery job offers requiring immediate rider action.',
  },
  {
    id: 'active_order_updates',
    name: 'Active Delivery Updates',
    importance: 'HIGH',
    sound: true,
    vibration: true,
    description: 'Order cancellations, reassignments, and urgent operations alerts.',
  },
  {
    id: 'duty_tracking_silent',
    name: 'Online Duty Location Service',
    importance: 'LOW',
    sound: false,
    vibration: false,
    description: 'Persistent transparent indicator shown ONLY while rider is Online or on a job.',
  },
  {
    id: 'account_and_payouts',
    name: 'KYC, COD & Payouts',
    importance: 'DEFAULT',
    sound: true,
    vibration: false,
    description: 'KYC approval status, COD handover verification, and settlement alerts.',
  },
] as const;

export const BACKGROUND_LOCATION_PROMINENT_DISCLOSURE = {
  title: 'Location Access Required While Online',
  body:
    'DeliveryCaptain collects precise location data to match you with nearby orders and show live delivery progress even when the app is closed or not in use — ONLY while you are Online or completing an active delivery. Location collection stops immediately when you go Offline.',
  acceptLabel: 'I Understand & Continue',
  declineLabel: 'Not Now',
} as const;
