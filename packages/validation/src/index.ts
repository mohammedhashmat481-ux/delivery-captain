import { z } from 'zod';
import {
  AccountStatus,
  BusinessCategory,
  CodCollectionExceptionType,
  CourierExceptionResolutionStatus,
  CourierExceptionType,
  CourierNormalizedStatus,
  CustomerDevicePlatform,
  CustomerNotificationCategory,
  DeliveryFailureReason,
  HubExceptionType,
  HubInboundStatus,
  HubOutboundHandoverMethod,
  HubPackageStatus,
  HubStatus,
  SupportCaseCategory,
  SupportCasePriority,
  SupportCaseStatus,
  DeliveryProofMethod,
  FulfilmentMode,
  InventoryMovementType,
  InventoryUnitType,
  LedgerEntryDirection,
  PaymentMethodType,
  RiderDocumentType,
  RiderDutyStatus,
  RiderVehicleType,
  RoleCode,
  SellerBusinessType,
  SellerDocumentType,
  SellerStaffRole,
  SettlementPaymentMethod,
} from '@dc/shared-types';

export const nonNegativeMinorSchema = z
  .union([z.bigint(), z.number().int(), z.string().regex(/^\d+$/)])
  .transform((val) => BigInt(val))
  .refine((val) => val >= 0n, { message: 'Amount in paise must be non-negative' });

export const positiveMinorSchema = nonNegativeMinorSchema.refine((val) => val > 0n, {
  message: 'Amount in paise must be greater than zero',
});

export const strongPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long')
  .max(128, 'Password must not exceed 128 characters')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/\d/, 'Password must include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character');

export const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Email or phone is required').max(160),
  password: z.string().min(1, 'Password is required').max(128),
  deviceId: z.string().trim().min(4).max(128).optional(),
  totpCode: z
    .string()
    .regex(/^\d{6}$/, 'TOTP code must be 6 digits')
    .optional(),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(32, 'Refresh token is required').max(512),
  deviceId: z.string().trim().min(4).max(128).optional(),
});

export const createUserSchema = z.object({
  email: z.string().trim().email().max(160).optional(),
  phoneE164: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{7,14}$/, 'Phone must be valid E.164 format (e.g. +919876543210)')
    .optional(),
  fullName: z.string().trim().min(2).max(120),
  password: strongPasswordSchema,
  roleCode: z.nativeEnum(RoleCode),
  sellerId: z.string().trim().min(1).max(64).optional(),
});

export const mfaVerifySchema = z.object({
  totpCode: z.string().regex(/^\d{6}$/, 'TOTP code must be 6 digits'),
});

export const riskLimitUpdateSchema = z.object({
  key: z.string().trim().min(3).max(80),
  valueMinorOrInt: z
    .union([z.bigint(), z.number().int(), z.string().regex(/^\d+$/)])
    .transform((v) => BigInt(v)),
  reason: z.string().trim().min(5, 'Audit reason is required').max(300),
});

export const ledgerEntryInputSchema = z.object({
  accountId: z.string().trim().min(1),
  direction: z.nativeEnum(LedgerEntryDirection),
  amountMinor: positiveMinorSchema,
});

export const ledgerTransactionInputSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(128),
    txType: z.string().trim().min(3).max(64),
    referenceType: z.string().trim().min(2).max(64),
    referenceId: z.string().trim().min(1).max(64),
    description: z.string().trim().min(3).max(300),
    entries: z.array(ledgerEntryInputSchema).min(2, 'Double-entry transaction requires >= 2 entries'),
  })
  .refine(
    (data) => {
      let debit = 0n;
      let credit = 0n;
      for (const entry of data.entries) {
        if (entry.direction === LedgerEntryDirection.DEBIT) debit += entry.amountMinor;
        else credit += entry.amountMinor;
      }
      return debit > 0n && debit === credit;
    },
    { message: 'Double-entry ledger transaction must balance: SUM(DEBIT) must equal SUM(CREDIT)' },
  );

export const codCollectSchema = z.object({
  deliveryJobId: z.string().trim().min(1),
  collectedAmountMinor: positiveMinorSchema,
  deliveryOtpVerified: z.boolean(),
  idempotencyKey: z.string().trim().min(8).max(128),
});

export const courierPartialRemittanceSchema = z.object({
  carrierShipmentId: z.string().trim().min(1),
  providerRemittanceRef: z.string().trim().min(4).max(120),
  bankUtr: z.string().trim().min(4).max(120).optional(),
  remittedGrossMinor: positiveMinorSchema,
  courierDeductionsMinor: nonNegativeMinorSchema.default(0n),
  idempotencyKey: z.string().trim().min(8).max(128),
});

export const fileUploadRequestSchema = z.object({
  purpose: z.enum([
    'RIDER_KYC',
    'SELLER_KYC',
    'SELLER_DOCUMENT',
    'SELLER_VERIFICATION',
    'POD_PHOTO',
    'COD_RECEIPT',
    'CATALOG_MEDIA',
    'PRODUCT_IMAGE',
    'BRANCH_IMAGE',
  ]),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  fileSizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024, 'Max file size is 5 MB'),
});

// ==============================================================================
// Phase 3: Seller Onboarding, Branches, Staff, Categories, Catalogue & Inventory
// ==============================================================================

const e164PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, 'Phone must be valid E.164 format (e.g. +919876543210)');

const pincodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9 -]{4,12}$/, 'PIN / postal code must be 4-12 valid characters');

const decimalQuantitySchema = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((s) => /^-?\d+(\.\d{1,3})?$/.test(s), {
    message: 'Quantity must be a valid decimal with at most 3 decimal places',
  });

const nonNegativeDecimalQuantitySchema = decimalQuantitySchema.refine((s) => !s.startsWith('-'), {
  message: 'Quantity must be non-negative',
});

export const sellerOnboardingRegisterSchema = z.object({
  businessName: z.string().trim().min(2).max(160),
  legalBusinessName: z.string().trim().min(2).max(160).optional(),
  ownerName: z.string().trim().min(2).max(120),
  primaryPhoneE164: e164PhoneSchema,
  email: z.string().trim().email().max(160),
  password: strongPasswordSchema.optional(),
  businessType: z.nativeEnum(SellerBusinessType),
  primaryCategory: z.nativeEnum(BusinessCategory),
  preferredCategories: z.array(z.nativeEnum(BusinessCategory)).min(1).max(8),
  businessAddressLine1: z.string().trim().min(5).max(255),
  city: z.string().trim().min(2).max(80),
  stateCode: z.string().trim().min(2).max(40),
  pincode: pincodeSchema,
  countryCode: z.string().trim().min(2).max(3).default('IN'),
  businessDescription: z.string().trim().max(600).optional(),
  gstinNumber: z.string().trim().min(10).max(20).optional(),
  submitImmediately: z.boolean().default(false),
});

export const sellerProfileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(160).optional(),
  legalName: z.string().trim().min(2).max(160).optional(),
  ownerName: z.string().trim().min(2).max(120).optional(),
  primaryPhoneE164: e164PhoneSchema.optional(),
  contactEmail: z.string().trim().email().max(160).optional(),
  businessAddressLine1: z.string().trim().min(5).max(255).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  stateCode: z.string().trim().min(2).max(40).optional(),
  pincode: pincodeSchema.optional(),
  countryCode: z.string().trim().min(2).max(3).optional(),
  businessDescription: z.string().trim().max(600).optional(),
  gstinNumber: z.string().trim().min(10).max(20).nullable().optional(),
  preferredCategories: z.array(z.nativeEnum(BusinessCategory)).min(1).max(8).optional(),
  requestReverification: z.boolean().optional(),
});

export const sellerDocumentSubmitSchema = z.object({
  documentType: z.nativeEnum(SellerDocumentType),
  documentNumberMasked: z.string().trim().min(4).max(64).optional(),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  fileSizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024, 'Max document size is 5 MB'),
});

export const adminSellerDecisionSchema = z.object({
  reason: z.string().trim().min(5, 'Administrative reason must be at least 5 characters').max(500).optional(),
  sellerVisibleFeedback: z.string().trim().max(500).optional(),
  internalNote: z.string().trim().max(500).optional(),
});

export const branchOperatingHourSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    isClosed: z.boolean().default(false),
    openTimeMinutes: z.number().int().min(0).max(1439).default(540),
    closeTimeMinutes: z.number().int().min(1).max(1440).default(1320),
  })
  .refine((h) => h.isClosed || h.closeTimeMinutes > h.openTimeMinutes, {
    message: 'Branch closing time must be after opening time',
  });

export const branchCreateSchema = z.object({
  branchCode: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, 'Branch code may only contain letters, numbers, hyphens and underscores'),
  name: z.string().trim().min(2).max(160),
  contactName: z.string().trim().min(2).max(120).optional(),
  contactPhoneE164: e164PhoneSchema.optional(),
  addressLine1: z.string().trim().min(5).max(255),
  city: z.string().trim().min(2).max(80),
  stateCode: z.string().trim().min(2).max(40).default('KA'),
  pincode: pincodeSchema,
  countryCode: z.string().trim().min(2).max(3).default('IN'),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  serviceRadiusMeters: z.number().int().min(100).max(100_000).optional(),
  servicePincodes: z.array(pincodeSchema).max(100).default([]),
  pickupInstructions: z.string().trim().max(400).optional(),
  supportedFulfilmentModes: z.array(z.nativeEnum(FulfilmentMode)).min(1).max(4),
  operatingHours: z.array(branchOperatingHourSchema).max(7).optional(),
});

export const branchUpdateSchema = branchCreateSchema.omit({ branchCode: true }).partial();

export const sellerStaffCreateSchema = z.object({
  email: z.string().trim().email().max(160).optional(),
  phoneE164: e164PhoneSchema.optional(),
  fullName: z.string().trim().min(2).max(120),
  password: strongPasswordSchema,
  staffRole: z.nativeEnum(SellerStaffRole),
  branchIds: z.array(z.string().trim().min(1)).max(50).default([]),
});

export const sellerStaffUpdateSchema = z.object({
  staffRole: z.nativeEnum(SellerStaffRole).optional(),
  branchIds: z.array(z.string().trim().min(1)).max(50).optional(),
  isActive: z.boolean().optional(),
});

export const categoryAttributeSchema = z.object({
  attributeKey: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_]+$/),
  label: z.string().trim().min(2).max(80),
  valueType: z.enum(['TEXT', 'ENUM', 'NUMBER', 'BOOLEAN']).default('TEXT'),
  isVariantAxis: z.boolean().default(false),
  isRequired: z.boolean().default(false),
  allowedValues: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
});

export const categoryCreateSchema = z.object({
  parentId: z.string().trim().min(1).nullable().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(120),
  marketplaceVertical: z.nativeEnum(BusinessCategory),
  description: z.string().trim().max(400).optional(),
  displayOrder: z.number().int().min(0).max(10_000).default(0),
  isActive: z.boolean().default(true),
  requiresProductApproval: z.boolean().default(true),
  attributes: z.array(categoryAttributeSchema).max(30).default([]),
});

export const categoryUpdateSchema = categoryCreateSchema.omit({ slug: true }).partial();

export const productCreateSchema = z
  .object({
    categoryId: z.string().trim().min(1),
    subcategoryId: z.string().trim().min(1).nullable().optional(),
    name: z.string().trim().min(2).max(180),
    description: z.string().trim().max(2000).optional(),
    brand: z.string().trim().max(120).optional(),
    sku: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
    barcode: z.string().trim().max(64).optional(),
    taxClassificationCode: z.string().trim().max(32).optional(),
    hasVariants: z.boolean().default(false),
    baseSellingPriceMinor: positiveMinorSchema,
    comparisonPriceMinor: positiveMinorSchema.nullable().optional(),
    unitType: z.nativeEnum(InventoryUnitType).default(InventoryUnitType.PIECE),
    isAvailable: z.boolean().default(true),
    attributes: z.record(z.string().trim().min(1).max(64), z.string().trim().max(200)).optional(),
  })
  .refine(
    (p) =>
      p.comparisonPriceMinor === undefined ||
      p.comparisonPriceMinor === null ||
      p.comparisonPriceMinor >= p.baseSellingPriceMinor,
    { message: 'Comparison price must be greater than or equal to selling price' },
  );

export const productUpdateSchema = z
  .object({
    categoryId: z.string().trim().min(1).optional(),
    subcategoryId: z.string().trim().min(1).nullable().optional(),
    name: z.string().trim().min(2).max(180).optional(),
    description: z.string().trim().max(2000).optional(),
    brand: z.string().trim().max(120).nullable().optional(),
    barcode: z.string().trim().max(64).nullable().optional(),
    taxClassificationCode: z.string().trim().max(32).nullable().optional(),
    baseSellingPriceMinor: positiveMinorSchema.optional(),
    comparisonPriceMinor: positiveMinorSchema.nullable().optional(),
    isAvailable: z.boolean().optional(),
    priceChangeReason: z.string().trim().max(200).optional(),
    attributes: z.record(z.string().trim().min(1).max(64), z.string().trim().max(200)).optional(),
  })
  .refine(
    (p) =>
      p.comparisonPriceMinor === undefined ||
      p.comparisonPriceMinor === null ||
      p.baseSellingPriceMinor === undefined ||
      p.comparisonPriceMinor >= p.baseSellingPriceMinor,
    { message: 'Comparison price must be greater than or equal to selling price' },
  );

export const productVariantCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    sku: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/),
    barcode: z.string().trim().max(64).optional(),
    attributes: z.record(z.string().trim().min(1).max(64), z.string().trim().max(120)).default({}),
    sellingPriceMinor: positiveMinorSchema,
    comparisonPriceMinor: positiveMinorSchema.nullable().optional(),
    unitType: z.nativeEnum(InventoryUnitType).default(InventoryUnitType.PIECE),
    isAvailable: z.boolean().default(true),
    isActive: z.boolean().default(true),
    trackInventory: z.boolean().default(true),
  })
  .refine(
    (v) =>
      v.comparisonPriceMinor === undefined ||
      v.comparisonPriceMinor === null ||
      v.comparisonPriceMinor >= v.sellingPriceMinor,
    { message: 'Variant comparison price must be greater than or equal to selling price' },
  );

export const productVariantUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    barcode: z.string().trim().max(64).nullable().optional(),
    attributes: z.record(z.string().trim().min(1).max(64), z.string().trim().max(120)).optional(),
    sellingPriceMinor: positiveMinorSchema.optional(),
    comparisonPriceMinor: positiveMinorSchema.nullable().optional(),
    isAvailable: z.boolean().optional(),
    isActive: z.boolean().optional(),
    trackInventory: z.boolean().optional(),
    priceChangeReason: z.string().trim().max(200).optional(),
  })
  .refine(
    (v) =>
      v.comparisonPriceMinor === undefined ||
      v.comparisonPriceMinor === null ||
      v.sellingPriceMinor === undefined ||
      v.comparisonPriceMinor >= v.sellingPriceMinor,
    { message: 'Variant comparison price must be greater than or equal to selling price' },
  );

export const productImageAttachSchema = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  fileSizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024, 'Max product image size is 5 MB'),
  altText: z.string().trim().max(200).optional(),
  isPrimary: z.boolean().default(false),
});

export const adminProductDecisionSchema = z.object({
  reason: z.string().trim().min(5, 'Administrative reason is required').max(500).optional(),
  activateImmediately: z.boolean().default(true),
});

export const inventoryAdjustmentSchema = z.object({
  branchId: z.string().trim().min(1),
  variantId: z.string().trim().min(1),
  movementType: z.nativeEnum(InventoryMovementType),
  quantityDelta: decimalQuantitySchema,
  lowStockThreshold: nonNegativeDecimalQuantitySchema.optional(),
  reason: z.string().trim().min(3, 'Adjustment reason is required').max(300),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

// ==============================================================================
// Phase 4: Unified Multi-Seller Checkout, Seller Order Workflow & Cancellations
// ==============================================================================

const positiveDecimalQuantitySchema = nonNegativeDecimalQuantitySchema.refine(
  (s) => !/^0+(\.0+)?$/.test(s),
  { message: 'Order item quantity must be greater than zero' },
);

export const checkoutAddressSchema = z.object({
  recipientName: z.string().trim().min(2).max(120),
  phoneE164: e164PhoneSchema,
  addressLine1: z.string().trim().min(5).max(255),
  addressLine2: z.string().trim().max(255).optional(),
  city: z.string().trim().min(2).max(80),
  stateCode: z.string().trim().min(2).max(40).default('KA'),
  pincode: pincodeSchema,
  countryCode: z.string().trim().min(2).max(3).default('IN'),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

export const checkoutItemInputSchema = z.object({
  sellerId: z.string().trim().min(1).max(64),
  branchId: z.string().trim().min(1).max(64),
  productId: z.string().trim().min(1).max(64),
  variantId: z.string().trim().min(1).max(64),
  quantity: positiveDecimalQuantitySchema,
  requestedFulfilmentMode: z.nativeEnum(FulfilmentMode).optional(),
});

// Strict schemas intentionally ignore/forbid client-supplied prices, totals, or delivery fees
export const checkoutPreviewSchema = z.object({
  items: z.array(checkoutItemInputSchema).min(1, 'Cart must contain at least one item').max(50),
  deliveryAddress: checkoutAddressSchema,
  paymentMethod: z.nativeEnum(PaymentMethodType).default(PaymentMethodType.COD),
  deliveryInstructions: z.string().trim().max(300).optional(),
  requestedFulfilmentMode: z.nativeEnum(FulfilmentMode).optional(),
});

export const checkoutSubmitSchema = checkoutPreviewSchema.extend({
  idempotencyKey: z.string().trim().min(8, 'Checkout idempotencyKey must be at least 8 characters').max(128),
  externalSource: z.enum(['BELLARY_ONLINE', 'WOOCOMMERCE', 'DIRECT_API', 'EXTERNAL_OMS']).default('DIRECT_API'),
  externalOrderRef: z.string().trim().max(128).optional(),
});

export const sellerOrderAcceptSchema = z.object({
  prepEstimateMinutes: z.number().int().min(5).max(240).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const sellerOrderRejectSchema = z.object({
  reason: z.string().trim().min(5, 'A rejection reason (5+ characters) is required').max(400),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const sellerOrderPrepUpdateSchema = z.object({
  prepEstimateMinutes: z.number().int().min(5).max(240),
});

export const orderCancelSchema = z.object({
  reason: z.string().trim().min(5, 'A cancellation reason (5+ characters) is required').max(400),
  sellerOrderId: z.string().trim().min(1).optional(),
  orderItemIds: z.array(z.string().trim().min(1)).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const mockCarrierEventSchema = z.object({
  status: z.enum([
    'PICKED_UP',
    'IN_TRANSIT',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'FAILED_DELIVERY',
    'RTO_INITIATED',
  ]),
  locationText: z.string().trim().max(160).optional(),
  note: z.string().trim().max(300).optional(),
});

// ==============================================================================
// Phase 5: Rider Onboarding, Dispatch, Delivery Lifecycle, OTP POD & Returns
// ==============================================================================

export const riderApplicationCreateSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phoneE164: e164PhoneSchema,
  email: z.string().trim().email().max(160).optional(),
  password: z.string().min(10, 'Password must be at least 10 characters').max(128).optional(),
  addressLine1: z.string().trim().min(5).max(255),
  serviceCity: z.string().trim().min(2).max(80),
  stateCode: z.string().trim().min(2).max(40).default('KA'),
  pincode: pincodeSchema,
  emergencyContactName: z.string().trim().min(2).max(120),
  emergencyContactPhoneE164: e164PhoneSchema,
  vehicleType: z.nativeEnum(RiderVehicleType),
  vehicleRegistration: z.string().trim().max(32).optional(),
  drivingLicenceNumberMasked: z.string().trim().max(40).optional(),
  servicePincodes: z.array(pincodeSchema).max(50).default([]),
  supportedFulfilmentModes: z
    .array(z.enum([FulfilmentMode.INSTANT_DELIVERY, FulfilmentMode.LOCAL_STORE_DELIVERY]))
    .min(1)
    .default([FulfilmentMode.INSTANT_DELIVERY, FulfilmentMode.LOCAL_STORE_DELIVERY]),
  maxConcurrentJobs: z.number().int().min(1).max(5).default(1),
  submitImmediately: z.boolean().default(false),
});

export const riderProfileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  addressLine1: z.string().trim().min(5).max(255).optional(),
  emergencyContactName: z.string().trim().min(2).max(120).optional(),
  emergencyContactPhoneE164: e164PhoneSchema.optional(),
  vehicleType: z.nativeEnum(RiderVehicleType).optional(),
  vehicleRegistration: z.string().trim().max(32).optional(),
  drivingLicenceNumberMasked: z.string().trim().max(40).optional(),
  serviceCity: z.string().trim().min(2).max(80).optional(),
  servicePincodes: z.array(pincodeSchema).max(50).optional(),
});

export const riderDocumentSubmitSchema = z.object({
  documentType: z.nativeEnum(RiderDocumentType),
  documentNumberMasked: z.string().trim().max(64).optional(),
  mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  fileSizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024, 'Max KYC document size is 5 MB'),
});

export const riderVerifyPhoneOtpSchema = z.object({
  otpCode: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const riderAvailabilityUpdateSchema = z.object({
  dutyStatus: z.enum([RiderDutyStatus.OFFLINE, RiderDutyStatus.ONLINE, RiderDutyStatus.PAUSED]),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

export const adminRiderDecisionSchema = z.object({
  reason: z.string().trim().min(5, 'Administrative reason (5+ characters) is required').max(500).optional(),
  internalNote: z.string().trim().max(1000).optional(),
  maxConcurrentJobs: z.number().int().min(1).max(5).optional(),
});

export const adminRiderServiceAreaSchema = z.object({
  city: z.string().trim().min(2).max(80),
  pincodes: z.array(pincodeSchema).min(1).max(100),
  branchIds: z.array(z.string().trim().min(1).max(64)).max(50).default([]),
  serviceRadiusMeters: z.number().int().min(500).max(50_000).default(8000),
  isActive: z.boolean().default(true),
});

export const dispatchAssignSchema = z.object({
  riderProfileId: z.string().trim().min(1).max(64).optional(),
  mode: z.enum(['MANUAL', 'AUTO']).default('MANUAL'),
  offerTimeoutSeconds: z.number().int().min(10).max(3600).default(120),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
  reason: z.string().trim().max(300).optional(),
});

export const dispatchReassignSchema = z.object({
  riderProfileId: z.string().trim().min(1).max(64).optional(),
  mode: z.enum(['MANUAL', 'AUTO']).default('MANUAL'),
  reason: z.string().trim().min(5, 'Reassignment reason (5+ characters) is required').max(300),
  offerTimeoutSeconds: z.number().int().min(10).max(3600).default(120),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const riderJobActionSchema = z.object({
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
  notes: z.string().trim().max(300).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

export const riderJobRejectSchema = z.object({
  reason: z.string().trim().min(5, 'Rejection reason (5+ characters) is required').max(300),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const deliveryOtpVerifySchema = z.object({
  otpCode: z.string().trim().regex(/^\d{4,6}$/, 'Customer delivery OTP must be 4–6 digits'),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const deliveryProofSubmitSchema = z.object({
  proofMethod: z.nativeEnum(DeliveryProofMethod).default(DeliveryProofMethod.CUSTOMER_OTP),
  recipientName: z.string().trim().min(2).max(120),
  otpCode: z.string().trim().regex(/^\d{4,6}$/).optional(),
  photoMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  photoFileSizeBytes: z.number().int().positive().max(5 * 1024 * 1024).optional(),
  deliveryNotes: z.string().trim().max(400).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const deliveryFailSchema = z.object({
  reason: z.nativeEnum(DeliveryFailureReason),
  note: z.string().trim().min(5, 'Failure details (5+ characters) are required').max(400),
  reattemptEligible: z.boolean().default(true),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

export const deliveryReturnSchema = z.object({
  action: z.enum(['INITIATE_RETURN', 'START_RETURN', 'CONFIRM_RETURNED_TO_SELLER']),
  note: z.string().trim().max(400).optional(),
  idempotencyKey: z.string().trim().min(6).max(128).optional(),
});

// ==============================================================================
// Phase 6: COD Collection, Handovers, Verification, Settlements & Refunds
// ==============================================================================

const nonNegativeMinorBigIntSchema = z
  .union([z.bigint(), z.number().int(), z.string().regex(/^\d+$/)])
  .transform((v) => BigInt(v))
  .refine((v) => v >= 0n, { message: 'Amount in paise must be >= 0' });

export const riderCodCollectSchema = z.object({
  collectedAmountMinor: nonNegativeMinorBigIntSchema,
  exceptionType: z
    .nativeEnum(CodCollectionExceptionType)
    .default(CodCollectionExceptionType.NONE),
  exceptionNote: z.string().trim().max(400).optional(),
  allowPartialByPolicy: z.boolean().default(false),
  idempotencyKey: z.string().trim().min(6, 'Idempotency key is required').max(128),
});

export const riderHandoverSubmitSchema = z.object({
  collectionIds: z.array(z.string().trim().min(1)).min(1, 'At least one COD collection is required').max(100),
  depositReference: z.string().trim().max(128).optional(),
  evidenceFileName: z.string().trim().max(160).optional(),
  evidenceMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']).optional(),
  evidenceFileSizeBytes: z.number().int().positive().max(5 * 1024 * 1024).optional(),
  evidenceBase64: z.string().max(7_000_000).optional(),
  idempotencyKey: z.string().trim().min(6, 'Idempotency key is required').max(128),
});

export const adminHandoverVerifySchema = z.object({
  verifiedTotalMinor: nonNegativeMinorBigIntSchema,
  releaseReserveImmediately: z.boolean().default(false),
  verificationNote: z.string().trim().max(400).optional(),
});

export const adminHandoverRejectSchema = z.object({
  reason: z.string().trim().min(5, 'Rejection reason (5+ characters) is required').max(400),
});

export const adminHandoverEscalateSchema = z.object({
  escalationNote: z.string().trim().min(5, 'Escalation details (5+ characters) is required').max(500),
  escalationStatus: z.enum(['OPEN', 'UNDER_INVESTIGATION', 'RESOLVED']).default('UNDER_INVESTIGATION'),
});

export const adminSellerAdjustmentSchema = z.object({
  adjustmentType: z.enum(['CREDIT', 'DEBIT']),
  amountMinor: positiveMinorSchema,
  reason: z.string().trim().min(5, 'Adjustment reason (5+ characters) is required').max(400),
  idempotencyKey: z.string().trim().min(6).max(128),
});

export const adminSettlementCreateSchema = z.object({
  sellerId: z.string().trim().min(1).max(64).optional(),
  sellerOrderIds: z.array(z.string().trim().min(1)).min(1).max(200).optional(),
  sellerIds: z.array(z.string().trim().min(1).max(64)).min(1).max(50).optional(),
  paymentMethod: z
    .nativeEnum(SettlementPaymentMethod)
    .default(SettlementPaymentMethod.MOCK_BANK_TRANSFER),
  supportingDocRef: z.string().trim().max(255).optional(),
  idempotencyKey: z.string().trim().min(6).max(128),
});

export const adminSettlementInitiateSchema = z.object({
  forceMockFailure: z.boolean().default(false),
  supportingDocRef: z.string().trim().max(255).optional(),
});

export const adminSettlementConfirmSchema = z.object({
  bankOrUtrReference: z.string().trim().min(4, 'Confirmed bank/UTR reference is required').max(128),
  supportingDocRef: z.string().trim().max(255).optional(),
});

export const adminSettlementReverseSchema = z.object({
  reason: z.string().trim().min(5, 'Reversal reason (5+ characters) is required').max(400),
  idempotencyKey: z.string().trim().min(6).max(128),
});

export const adminLedgerReverseSchema = z.object({
  reason: z.string().trim().min(5, 'Reversal reason (5+ characters) is required').max(400),
  idempotencyKey: z.string().trim().min(6).max(128),
});

export const adminRefundCreateSchema = z.object({
  orderGroupId: z.string().trim().min(1).max(64),
  sellerOrderId: z.string().trim().min(1).max(64).optional(),
  amountMinor: positiveMinorSchema,
  reason: z.string().trim().min(5).max(255),
  isCodRefundException: z.boolean().default(false),
  idempotencyKey: z.string().trim().min(6).max(128),
});

export const adminRefundDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  rejectionReason: z.string().trim().max(400).optional(),
});

// ==============================================================================
// Phase 7: Third-Party Courier Providers, Quotes, Booking, Pickups, Webhooks & COD
// ==============================================================================

export const adminCourierProviderUpsertSchema = z.object({
  code: z.string().trim().min(2).max(64).regex(/^[A-Z0-9_]+$/),
  name: z.string().trim().min(2).max(120),
  adapterType: z.enum(['MOCK_EXPRESS_AIR', 'MOCK_SURFACE_LOGISTICS']),
  isActive: z.boolean().default(true),
  supportedServices: z.array(z.string().trim().min(1).max(64)).min(1).max(20).default(['STANDARD']),
  supportedRegions: z.array(z.string().trim().min(2).max(32)).default(['ALL_INDIA']),
  supportsCod: z.boolean().default(true),
  supportsPrepaid: z.boolean().default(true),
  supportsReversePickup: z.boolean().default(false),
  supportsTracking: z.boolean().default(true),
  maxWeightGrams: z.number().int().positive().max(100_000).default(15_000),
  maxLengthCm: z.number().positive().max(300).default(100),
  maxWidthCm: z.number().positive().max(300).default(100),
  maxHeightCm: z.number().positive().max(300).default(100),
  credentialRef: z.string().trim().min(3).max(128).default('ENV_MOCK_COURIER_CRED_REF'),
  webhookSecretRef: z.string().trim().min(3).max(128).default('ENV_DC_WEBHOOK_HMAC_SECRET'),
  timeoutMs: z.number().int().min(500).max(30_000).default(5000),
  maxRetries: z.number().int().min(0).max(5).default(2),
  rateLimitPerMinute: z.number().int().min(1).max(5000).default(120),
});

export const adminCourierProviderPatchSchema = adminCourierProviderUpsertSchema.partial().omit({
  code: true,
});

export const courierServiceabilityQuoteSchema = z.object({
  sellerId: z.string().trim().min(1).max(64).optional(),
  branchId: z.string().trim().min(1).max(36).optional(),
  pickupPincode: z.string().trim().regex(/^\d{6}$/, 'Pickup pincode must be 6 digits'),
  dropPincode: z.string().trim().regex(/^\d{6}$/, 'Drop pincode must be 6 digits'),
  weightGrams: z.number().int().positive().max(100_000),
  lengthCm: z.number().positive().max(300),
  widthCm: z.number().positive().max(300),
  heightCm: z.number().positive().max(300),
  declaredValueMinor: positiveMinorSchema,
  isCod: z.boolean().default(false),
  codAmountMinor: nonNegativeMinorBigIntSchema.default(0n),
  serviceType: z.string().trim().max(64).optional(),
  providerCode: z.string().trim().max(64).optional(),
});

export const courierParcelUpsertSchema = z.object({
  sellerOrderId: z.string().trim().min(1).max(64),
  branchId: z.string().trim().min(1).max(36).optional(),
  weightGrams: z.number().int().positive().max(100_000),
  lengthCm: z.number().positive().max(300),
  widthCm: z.number().positive().max(300),
  heightCm: z.number().positive().max(300),
  packageCount: z.number().int().min(1).max(50).default(1),
  declaredValueMinor: positiveMinorSchema,
  itemDescription: z.string().trim().min(2).max(250),
  shipmentCategory: z.string().trim().min(2).max(64),
  handlingInstructions: z.string().trim().max(300).optional(),
  confirmPacked: z.boolean().default(false),
});

export const courierShipmentBookSchema = z.object({
  sellerOrderId: z.string().trim().min(1).max(64),
  providerCode: z.string().trim().min(2).max(64),
  serviceCode: z.string().trim().min(2).max(64).default('STANDARD'),
  quoteId: z.string().trim().min(1).max(64).optional(),
  parcelId: z.string().trim().min(1).max(64).optional(),
  idempotencyKey: z.string().trim().min(6).max(128),
  simulateProviderTimeoutAfterBooking: z.boolean().default(false),
});

export const courierShipmentCancelSchema = z.object({
  reason: z.string().trim().min(5, 'Cancellation reason (5+ chars) is required').max(300),
});

export const courierPickupScheduleSchema = z.object({
  scheduledWindowStart: z.string().datetime(),
  scheduledWindowEnd: z.string().datetime(),
  idempotencyKey: z.string().trim().min(6).max(128),
  simulateFailure: z.boolean().default(false),
});

export const courierPickupCancelSchema = z.object({
  reason: z.string().trim().min(5).max(300),
});

export const courierWebhookPayloadSchema = z.object({
  eventId: z.string().trim().min(4).max(128),
  eventType: z.enum(['TRACKING_UPDATE', 'DELIVERY_UPDATE', 'RTO_UPDATE', 'COD_REMITTANCE_REPORT']),
  awbNumber: z.string().trim().min(4).max(100),
  providerStatus: z.string().trim().min(2).max(80),
  eventTimestamp: z.string().datetime(),
  locationText: z.string().trim().max(160).optional(),
  description: z.string().trim().max(400).optional(),
  codCollectedMinor: nonNegativeMinorBigIntSchema.optional(),
  remittanceRef: z.string().trim().max(128).optional(),
  remittedGrossMinor: nonNegativeMinorBigIntSchema.optional(),
  deductionsMinor: nonNegativeMinorBigIntSchema.optional(),
  bankUtr: z.string().trim().max(128).optional(),
  forceProcessingFailure: z.boolean().default(false),
});

export const courierTrackingManualEventSchema = z.object({
  providerEventRef: z.string().trim().min(4).max(128),
  providerStatus: z.string().trim().min(2).max(80),
  normalizedStatus: z.nativeEnum(CourierNormalizedStatus).optional(),
  eventTimestamp: z.string().datetime().optional(),
  locationText: z.string().trim().max(160).optional(),
  description: z.string().trim().max(400).optional(),
  codCollectedMinor: nonNegativeMinorBigIntSchema.optional(),
});

export const courierExceptionCreateSchema = z.object({
  exceptionType: z.nativeEnum(CourierExceptionType),
  reason: z.string().trim().min(5).max(400),
  providerReference: z.string().trim().max(128).optional(),
});

export const courierExceptionResolveSchema = z.object({
  resolutionStatus: z.nativeEnum(CourierExceptionResolutionStatus),
  resolutionNote: z.string().trim().min(5).max(400),
});

export const courierRemittanceCreateSchema = z.object({
  carrierShipmentId: z.string().trim().min(1).max(64),
  providerRemittanceRef: z.string().trim().min(4).max(128),
  idempotencyKey: z.string().trim().min(6).max(128),
  bankUtr: z.string().trim().max(128).optional(),
  remittedGrossMinor: positiveMinorSchema,
  deductionsMinor: nonNegativeMinorBigIntSchema.default(0n),
  evidenceRef: z.string().trim().max(255).optional(),
  remittedAt: z.string().datetime().optional(),
});

export const courierRemittanceVerifySchema = z.object({
  bankUtr: z.string().trim().min(4, 'Verified bank UTR reference is required').max(128),
  releaseReserveOnFullReconcile: z.boolean().default(false),
  verificationNote: z.string().trim().max(400).optional(),
});

export const courierRemittanceDisputeSchema = z.object({
  disputeNote: z.string().trim().min(5, 'Dispute reason (5+ chars) is required').max(400),
});

export const courierRemittanceReverseSchema = z.object({
  reason: z.string().trim().min(5, 'Reversal reason (5+ chars) is required').max(400),
  idempotencyKey: z.string().trim().min(6).max(128),
});

/* ============================================================================
 * Phase 8: Customer Auth, Profile, Addresses, Multi-Seller Cart & Notifications
 * ============================================================================ */

export const customerRegisterSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email address is required').max(160).optional(),
  phoneE164: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{7,14}$/, 'Phone must be in E.164 format (e.g. +919876543210)'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  defaultCity: z.string().trim().min(2).max(80).optional(),
  defaultPincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits').optional(),
  deviceId: z.string().trim().max(128).optional(),
});

export const customerPasswordResetRequestSchema = z.object({
  identifier: z.string().trim().min(3).max(160),
});

export const customerProfileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  defaultCity: z.string().trim().min(2).max(80).nullable().optional(),
  defaultPincode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Pincode must be 6 digits')
    .nullable()
    .optional(),
  pushNotificationsEnabled: z.boolean().optional(),
  smsNotificationsEnabled: z.boolean().optional(),
  emailNotificationsEnabled: z.boolean().optional(),
});

export const customerAddressCreateSchema = z.object({
  label: z.string().trim().min(2).max(40).default('Home'),
  recipientName: z.string().trim().min(2).max(120),
  phoneE164: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{7,14}$/, 'Phone must be in E.164 format (e.g. +919876543210)'),
  addressLine1: z.string().trim().min(4).max(200),
  addressLine2: z.string().trim().max(200).nullable().optional(),
  landmark: z.string().trim().max(160).nullable().optional(),
  city: z.string().trim().min(2).max(80),
  stateCode: z.string().trim().min(2).max(10).default('KA'),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  countryCode: z.string().trim().length(2).default('IN'),
  deliveryInstructions: z.string().trim().max(300).nullable().optional(),
  isDefault: z.boolean().default(false),
});

export const customerAddressUpdateSchema = customerAddressCreateSchema.partial();

export const customerCartAddItemSchema = z.object({
  sellerId: z.string().trim().min(1).max(64),
  branchId: z.string().trim().min(1).max(36),
  productId: z.string().trim().min(1).max(36),
  variantId: z.string().trim().min(1).max(36),
  quantity: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must be a positive decimal number')
    .refine((v) => Number(v) > 0 && Number(v) <= 500, 'Quantity must be between 0.001 and 500'),
});

export const customerCartUpdateItemSchema = z.object({
  quantity: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must be a non-negative decimal number')
    .refine((v) => Number(v) >= 0 && Number(v) <= 500, 'Quantity must be between 0 and 500'),
});

export const customerPushTokenRegisterSchema = z.object({
  deviceId: z.string().trim().min(4).max(128),
  platform: z.nativeEnum(CustomerDevicePlatform),
  pushToken: z.string().trim().min(8).max(512),
  appVersion: z.string().trim().max(32).optional(),
});

export const customerNotificationCategoryEnum = z.nativeEnum(CustomerNotificationCategory);

/* ============================================================================
 * Phase 9: Super Admin Platform Controls, RBAC & Support / Dispute Management
 * ============================================================================ */

export const adminAccountStatusUpdateSchema = z.object({
  status: z.enum([AccountStatus.ACTIVE, AccountStatus.SUSPENDED, AccountStatus.DEACTIVATED]),
  reason: z.string().trim().min(5, 'Reason (5+ chars) is required for audit trail').max(400),
});

export const adminRoleAssignSchema = z.object({
  roleCode: z.nativeEnum(RoleCode),
  reason: z.string().trim().min(5, 'Reason (5+ chars) is required').max(400),
});

export const supportCaseCreateSchema = z.object({
  category: z.nativeEnum(SupportCaseCategory),
  priority: z.nativeEnum(SupportCasePriority).default(SupportCasePriority.MEDIUM),
  subject: z.string().trim().min(4).max(180),
  description: z.string().trim().min(8).max(2000),
  customerUserId: z.string().trim().max(36).optional(),
  sellerId: z.string().trim().max(64).optional(),
  riderProfileId: z.string().trim().max(64).optional(),
  orderGroupId: z.string().trim().max(64).optional(),
  sellerOrderId: z.string().trim().max(64).optional(),
  carrierShipmentId: z.string().trim().max(64).optional(),
});

export const supportCaseUpdateSchema = z.object({
  status: z.nativeEnum(SupportCaseStatus).optional(),
  priority: z.nativeEnum(SupportCasePriority).optional(),
  assignedAdminId: z.string().trim().max(36).nullable().optional(),
  resolutionSummary: z.string().trim().max(1000).nullable().optional(),
});

export const supportCaseNoteCreateSchema = z.object({
  note: z.string().trim().min(2).max(1500),
});

/* ============================================================================
 * Phase 10: Hub Management, Inbound, Receiving QC, Consolidation & Outbound
 * ============================================================================ */

export const hubCreateSchema = z.object({
  hubCode: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[A-Z0-9-]+$/, 'Hub code must be uppercase alphanumeric with hyphens'),
  name: z.string().trim().min(3).max(120),
  addressLine1: z.string().trim().min(4).max(200),
  city: z.string().trim().min(2).max(80),
  stateCode: z.string().trim().min(2).max(10).default('KA'),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Pincode must be 6 digits'),
  contactName: z.string().trim().min(2).max(100),
  contactPhoneE164: z.string().trim().regex(/^\+[1-9]\d{7,14}$/),
  servicePincodes: z.array(z.string().trim().regex(/^\d{6}$/)).min(1).max(500),
  eligibleCategories: z.array(z.nativeEnum(BusinessCategory)).min(1),
  allowPerishables: z.boolean().default(false),
  maxDailyConsignments: z.number().int().positive().max(100_000).default(500),
  maxDailyPackages: z.number().int().positive().max(100_000).default(500),
  operatingHoursText: z.string().trim().max(120).default('08:00-21:00 IST'),
  receivingEnabled: z.boolean().default(true),
  dispatchEnabled: z.boolean().default(true),
});

export const hubStatusUpdateSchema = z.object({
  status: z.nativeEnum(HubStatus),
  reason: z.string().trim().min(5).max(300),
});

export const hubStaffAssignSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  hubRole: z.enum([
    RoleCode.HUB_MANAGER,
    RoleCode.HUB_RECEIVING_STAFF,
    RoleCode.HUB_SORTING_STAFF,
    RoleCode.HUB_PACKING_STAFF,
    RoleCode.HUB_DISPATCH_STAFF,
    RoleCode.HUB_AUDITOR,
  ]),
});

export const hubEligibilityCheckSchema = z.object({
  hubId: z.string().trim().min(1).max(64),
  sellerId: z.string().trim().min(1).max(64),
  category: z.nativeEnum(BusinessCategory),
  dropPincode: z.string().trim().regex(/^\d{6}$/),
  isPerishable: z.boolean().default(false),
  sellerHubOptIn: z.boolean().default(false),
});

export const hubInboundCreateSchema = z.object({
  hubId: z.string().trim().min(1).max(64),
  orderGroupId: z.string().trim().min(1).max(64),
  sellerOrderId: z.string().trim().min(1).max(64),
  sellerId: z.string().trim().min(1).max(64),
  sellerBranchId: z.string().trim().max(64).optional(),
  category: z.nativeEnum(BusinessCategory),
  isPerishable: z.boolean().default(false),
  pickupInstructions: z.string().trim().max(300).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1).max(64),
        variantId: z.string().trim().min(1).max(64),
        productName: z.string().trim().min(1).max(160),
        expectedQty: z.number().int().positive().max(10_000),
      }),
    )
    .min(1)
    .max(100),
});

export const hubInboundTransitionSchema = z.object({
  toStatus: z.nativeEnum(HubInboundStatus),
  note: z.string().trim().max(300).optional(),
  pickupRef: z.string().trim().max(120).optional(),
});

export const hubReceivingSubmitSchema = z.object({
  idempotencyKey: z.string().trim().min(6).max(128),
  evidenceRef: z.string().trim().max(255).optional(),
  packagingNote: z.string().trim().max(300).optional(),
  items: z
    .array(
      z.object({
        inboundItemId: z.string().trim().min(1).max(64),
        receivedQty: z.number().int().min(0).max(10_000),
        acceptedQty: z.number().int().min(0).max(10_000),
        damagedQty: z.number().int().min(0).max(10_000).default(0),
        missingQty: z.number().int().min(0).max(10_000).default(0),
        rejectedQty: z.number().int().min(0).max(10_000).default(0),
        incorrectItem: z.boolean().default(false),
        issueNote: z.string().trim().max(300).optional(),
      }),
    )
    .min(1),
});

export const hubConsolidationCreateSchema = z.object({
  hubId: z.string().trim().min(1).max(64),
  orderGroupId: z.string().trim().min(1).max(64),
  idempotencyKey: z.string().trim().min(6).max(128),
  weightGrams: z.number().int().positive().max(100_000).optional(),
  lengthCm: z.number().positive().max(300).optional(),
  widthCm: z.number().positive().max(300).optional(),
  heightCm: z.number().positive().max(300).optional(),
  items: z
    .array(
      z.object({
        inboundItemId: z.string().trim().min(1).max(64),
        quantity: z.number().int().positive().max(10_000),
      }),
    )
    .min(1)
    .max(200),
});

export const hubPackageStatusSchema = z.object({
  toStatus: z.nativeEnum(HubPackageStatus),
  note: z.string().trim().max(300).optional(),
});

export const hubOutboundDispatchSchema = z.object({
  idempotencyKey: z.string().trim().min(6).max(128),
  handoverMethod: z.nativeEnum(HubOutboundHandoverMethod),
  handoverRef: z.string().trim().min(3).max(128),
  confirmHandover: z.boolean(),
  carrierCode: z.string().trim().max(64).optional(),
  riderProfileId: z.string().trim().max(64).optional(),
  note: z.string().trim().max(300).optional(),
});

export const hubExceptionCreateSchema = z.object({
  hubId: z.string().trim().min(1).max(64),
  exceptionType: z.nativeEnum(HubExceptionType),
  reason: z.string().trim().min(5).max(400),
  consignmentId: z.string().trim().max(64).optional(),
  packageId: z.string().trim().max(64).optional(),
  evidenceRef: z.string().trim().max(255).optional(),
});

export const hubExceptionResolveSchema = z.object({
  resolutionNote: z.string().trim().min(5).max(500),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type LedgerTransactionInput = z.infer<typeof ledgerTransactionInputSchema>;
export type FileUploadRequestInput = z.infer<typeof fileUploadRequestSchema>;
