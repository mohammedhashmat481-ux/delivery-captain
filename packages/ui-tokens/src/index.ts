/**
 * DeliveryCaptain Independent Design System Tokens
 * Approved palette: Deep Navy #173B57, Coral Orange #FF7043, White #FFFFFF,
 * Soft Grey #F5F7FA, Success Green #249B65.
 * Light-theme default. Independent of Bellary Online branding.
 */

export const dcColors = {
  // Core brand palette
  navy: '#173B57',
  navyHover: '#102B40',
  navySoft: '#EBF1F6',
  coral: '#FF7043',
  coralHover: '#E0562B',
  coralAccessibleText: '#C8431B', // WCAG AA (>5.0:1) for small coral text on white
  coralSoft: '#FFF1EC',
  white: '#FFFFFF',
  softGrey: '#F5F7FA',
  success: '#249B65',
  successSoft: '#E9F7F0',

  // Supporting semantic & neutral tokens
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  danger: '#C62828',
  dangerSoft: '#FDECEC',
  info: '#173B57',
  infoSoft: '#EBF1F6',

  textPrimary: '#122333',
  textSecondary: '#526475',
  textMuted: '#6C7D8E',
  textOnDark: '#FFFFFF',

  border: '#DCE3EB',
  borderStrong: '#B8C6D4',
  focusRing: '#173B57',
} as const;

export const dcTypography = {
  fontFamilyWebHeading:
    "'Plus Jakarta Sans', 'Inter', 'Noto Sans Kannada', 'Noto Sans Devanagari', system-ui, sans-serif",
  fontFamilyWebBody:
    "'Inter', 'Noto Sans Kannada', 'Noto Sans Devanagari', system-ui, -apple-system, sans-serif",
  fontFamilyNative: 'System',
  sizes: {
    kpi: { fontSize: 28, lineHeight: 34, fontWeight: '700' as const },
    pageTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
    sectionTitle: { fontSize: 17, lineHeight: 24, fontWeight: '600' as const },
    body: { fontSize: 15, lineHeight: 22, fontWeight: '400' as const },
    bodyStrong: { fontSize: 15, lineHeight: 22, fontWeight: '600' as const },
    compact: { fontSize: 13, lineHeight: 18, fontWeight: '500' as const },
    labelCaps: { fontSize: 11, lineHeight: 16, fontWeight: '700' as const },
  },
} as const;

export const dcSpacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const dcBorders = {
  widthThin: 1,
  widthFocus: 2,
  defaultColor: dcColors.border,
  focusColor: dcColors.focusRing,
} as const;

export const dcRadii = {
  sm: 6,
  controlWeb: 10,
  controlMobile: 12,
  card: 12,
  sheet: 16,
  pill: 9999,
} as const;

export const dcShadows = {
  cardWeb: '0 1px 3px rgba(23, 59, 87, 0.06)',
  modalWeb: '0 10px 28px rgba(23, 59, 87, 0.14)',
  cardNative: {
    shadowColor: '#173B57',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2,
  },
} as const;

export const dcComponents = {
  button: {
    minHeightWeb: 44,
    minHeightRiderPrimary: 54,
    minHeightRiderSecondary: 48,
    variants: {
      primary: { bg: dcColors.navy, text: dcColors.white, hoverBg: dcColors.navyHover },
      cta: { bg: dcColors.coral, text: dcColors.white, hoverBg: dcColors.coralHover },
      success: { bg: dcColors.success, text: dcColors.white, hoverBg: '#1E8254' },
      outline: { bg: dcColors.white, text: dcColors.navy, border: dcColors.border },
      danger: { bg: dcColors.danger, text: dcColors.white, hoverBg: '#A61F1F' },
    },
  },
  input: {
    minHeightWeb: 44,
    minHeightMobile: 52,
    bg: dcColors.white,
    border: dcColors.border,
    focusBorder: dcColors.navy,
  },
  card: {
    bg: dcColors.white,
    border: dcColors.border,
    radius: dcRadii.card,
    paddingWeb: dcSpacing.lg,
    paddingMobile: dcSpacing.md,
  },
  alert: {
    success: { bg: dcColors.successSoft, text: dcColors.success, border: '#B9E6D0' },
    warning: { bg: dcColors.warningSoft, text: '#92400E', border: '#FCD34D' },
    danger: { bg: dcColors.dangerSoft, text: dcColors.danger, border: '#F5B5B5' },
    info: { bg: dcColors.infoSoft, text: dcColors.navy, border: '#C7D8E6' },
  },
  statusIndicator: {
    ONLINE: { bg: dcColors.successSoft, text: dcColors.success, label: 'Online' },
    OFFLINE: { bg: dcColors.softGrey, text: dcColors.textSecondary, label: 'Offline' },
    PENDING: { bg: dcColors.warningSoft, text: '#92400E', label: 'Pending' },
    ACTIVE: { bg: dcColors.infoSoft, text: dcColors.navy, label: 'Active' },
    URGENT: { bg: dcColors.coralSoft, text: dcColors.coralAccessibleText, label: 'Action Needed' },
    DELIVERED: { bg: dcColors.successSoft, text: dcColors.success, label: 'Delivered' },
    VERIFIED: { bg: dcColors.successSoft, text: dcColors.success, label: 'Verified' },
    DISPUTED: { bg: dcColors.dangerSoft, text: dcColors.danger, label: 'Disputed' },
    DEV_PLACEHOLDER: {
      bg: dcColors.warningSoft,
      text: '#92400E',
      label: 'Phase 1B Dev Shell',
    },
  },
} as const;

export function buildCssVariables(): Record<string, string> {
  return {
    '--dc-navy': dcColors.navy,
    '--dc-navy-hover': dcColors.navyHover,
    '--dc-navy-soft': dcColors.navySoft,
    '--dc-coral': dcColors.coral,
    '--dc-coral-hover': dcColors.coralHover,
    '--dc-coral-text': dcColors.coralAccessibleText,
    '--dc-coral-soft': dcColors.coralSoft,
    '--dc-white': dcColors.white,
    '--dc-soft-grey': dcColors.softGrey,
    '--dc-success': dcColors.success,
    '--dc-success-soft': dcColors.successSoft,
    '--dc-warning': dcColors.warning,
    '--dc-warning-soft': dcColors.warningSoft,
    '--dc-danger': dcColors.danger,
    '--dc-danger-soft': dcColors.dangerSoft,
    '--dc-text-primary': dcColors.textPrimary,
    '--dc-text-secondary': dcColors.textSecondary,
    '--dc-border': dcColors.border,
  };
}

export const dcTheme = {
  colors: dcColors,
  typography: dcTypography,
  spacing: dcSpacing,
  borders: dcBorders,
  radii: dcRadii,
  shadows: dcShadows,
  components: dcComponents,
} as const;
