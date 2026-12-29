import crypto from 'crypto';

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function generateNumericOtp(digits = 6): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

export function hashOtp(otp: string, salt: string): string {
  return crypto.createHmac('sha256', salt).update(otp).digest('hex');
}

export function verifyOtpConstantTime(otp: string, salt: string, expectedHashHex: string): boolean {
  const computed = Buffer.from(hashOtp(otp, salt), 'hex');
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

export function computeHmacSha256Hex(rawPayload: string | Buffer, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
}

export function verifyHmacSha256Signature(
  rawPayload: string | Buffer,
  providedHexSignature: string,
  secret: string,
): boolean {
  if (!/^[0-9a-fA-F]{64}$/.test(providedHexSignature)) {
    return false;
  }
  const computed = Buffer.from(computeHmacSha256Hex(rawPayload, secret), 'hex');
  const provided = Buffer.from(providedHexSignature, 'hex');
  if (computed.length !== provided.length) return false;
  return crypto.timingSafeEqual(computed, provided);
}

/**
 * Generates controlled, collision-resistant object storage keys.
 * NEVER trusts user-provided filenames or relative path traversal segments.
 */
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export type ControlledObjectPurpose =
  | 'RIDER_KYC'
  | 'SELLER_KYC'
  | 'SELLER_DOCUMENT'
  | 'SELLER_VERIFICATION'
  | 'POD_PHOTO'
  | 'COD_RECEIPT'
  | 'CARRIER_LABEL'
  | 'CATALOG_MEDIA'
  | 'PRODUCT_IMAGE'
  | 'BRANCH_IMAGE';

const PUBLIC_PURPOSES = new Set<ControlledObjectPurpose>([
  'CATALOG_MEDIA',
  'PRODUCT_IMAGE',
  'BRANCH_IMAGE',
]);

export function generateControlledObjectKey(
  purpose: ControlledObjectPurpose,
  ownerId: string,
  mimeType: string,
): { bucket: 'dc-private-kyc' | 'dc-public-media'; objectKey: string; isPublicBucket: boolean } {
  const ext = ALLOWED_MIME_EXT[mimeType];
  if (!ext) {
    throw new Error(`Unsupported MIME type: ${mimeType}`);
  }
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeOwner) {
    throw new Error('Invalid owner identifier for object key');
  }
  const isPublicBucket = PUBLIC_PURPOSES.has(purpose);
  const bucket = isPublicBucket ? 'dc-public-media' : 'dc-private-kyc';
  const folder = purpose.toLowerCase();
  const id = crypto.randomUUID();
  return {
    bucket,
    objectKey: `${folder}/${safeOwner}/${id}.${ext}`,
    isPublicBucket,
  };
}
