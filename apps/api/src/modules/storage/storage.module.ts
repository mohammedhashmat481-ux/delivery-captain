import crypto from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Global,
  Inject,
  Injectable,
  Module,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ControlledObjectPurpose, generateControlledObjectKey } from '../../common/crypto';
import { AppEnvConfig } from '../../config/env';

export const OBJECT_STORAGE_ADAPTER = Symbol('DC_OBJECT_STORAGE_ADAPTER');

export const MAX_STORAGE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface PreparedObjectUpload {
  bucket: 'dc-private-kyc' | 'dc-public-media';
  objectKey: string;
  isPublicBucket: boolean;
  presignedUploadUrl: string;
  expiresInSeconds: number;
  isMock: boolean;
  mockNotice?: string;
}

export interface PrivateDownloadToken {
  bucket: 'dc-private-kyc';
  objectKey: string;
  signedReadUrl: string;
  expiresInSeconds: number;
  isMock: boolean;
  mockNotice?: string;
}

export interface IObjectStorageAdapter {
  readonly providerName: string;
  readonly isMock: boolean;
  prepareUpload(input: {
    purpose: ControlledObjectPurpose;
    ownerId: string;
    mimeType: string;
    fileSizeBytes: number;
  }): PreparedObjectUpload;
  generatePrivateReadAccess(input: {
    bucket: string;
    objectKey: string;
    actorId: string;
  }): PrivateDownloadToken;
  getPublicMediaUrl(input: {
    bucket: string;
    objectKey: string;
    isApprovedPublic: boolean;
  }): string;
  createSignedUploadUrl(input: {
    purpose: ControlledObjectPurpose;
    ownerId: string;
    mimeType: string;
    fileSizeBytes: number;
    expiresInSeconds?: number;
  }): Promise<PreparedObjectUpload>;
  createSignedPrivateReadUrl(input: {
    bucket: string;
    objectKey: string;
    actorId: string;
    expiresInSeconds?: number;
  }): Promise<PrivateDownloadToken>;
  uploadObject?(input: {
    bucket: string;
    objectKey: string;
    body: Buffer;
    contentType: string;
  }): Promise<{ bucket: string; objectKey: string; etag: string | null }>;
  downloadObject?(input: {
    bucket: string;
    objectKey: string;
  }): Promise<{ body: Buffer; contentType: string | null }>;
  deleteObject?(input: {
    bucket: string;
    objectKey: string;
  }): Promise<{ deleted: true; bucket: string; objectKey: string }>;
}

function validateUploadRequest(input: {
  purpose: ControlledObjectPurpose;
  ownerId: string;
  mimeType: string;
  fileSizeBytes: number;
}) {
  if (
    !Number.isInteger(input.fileSizeBytes) ||
    input.fileSizeBytes <= 0 ||
    input.fileSizeBytes > MAX_STORAGE_FILE_BYTES
  ) {
    throw new BadRequestException({
      code: 'INVALID_FILE_SIZE',
      message: `File size must be between 1 byte and ${MAX_STORAGE_FILE_BYTES} bytes (5 MB).`,
    });
  }
  if (
    (input.purpose === 'PRODUCT_IMAGE' || input.purpose === 'BRANCH_IMAGE') &&
    input.mimeType === 'application/pdf'
  ) {
    throw new BadRequestException({
      code: 'UNSUPPORTED_IMAGE_MIME',
      message: 'Product and branch images must be JPEG, PNG, or WEBP.',
    });
  }
  try {
    return generateControlledObjectKey(input.purpose, input.ownerId, input.mimeType);
  } catch (err) {
    throw new BadRequestException({
      code: 'INVALID_STORAGE_OBJECT',
      message: err instanceof Error ? err.message : 'Invalid file metadata.',
    });
  }
}

function assertSafeObjectKey(objectKey: string): void {
  if (!objectKey || objectKey.includes('..') || objectKey.startsWith('/')) {
    throw new BadRequestException({
      code: 'INVALID_OBJECT_KEY',
      message: 'Path traversal or malformed object keys are forbidden.',
    });
  }
}

function assertAllowedBucket(bucket: string, config: AppEnvConfig): void {
  if (
    bucket !== config.DC_MINIO_BUCKET_PRIVATE_KYC &&
    bucket !== config.DC_MINIO_BUCKET_PUBLIC_MEDIA
  ) {
    throw new ForbiddenException({
      code: 'INVALID_BUCKET',
      message: 'Access to unconfigured object storage bucket is forbidden.',
    });
  }
}

/**
 * Controlled MinIO Object Storage Abstraction (Local Mock Implementation).
 */
@Injectable()
export class MockMinioStorageAdapter implements IObjectStorageAdapter {
  readonly providerName = 'MOCK_MINIO_STORAGE_LOCAL_ONLY';
  readonly isMock = true as const;

  constructor(@Inject(AppEnvConfig) private readonly config: AppEnvConfig) {}

  prepareUpload(input: {
    purpose: ControlledObjectPurpose;
    ownerId: string;
    mimeType: string;
    fileSizeBytes: number;
  }): PreparedObjectUpload {
    const generated = validateUploadRequest(input);
    const sig = crypto
      .createHmac('sha256', this.config.DC_WEBHOOK_HMAC_SECRET)
      .update(`${generated.bucket}/${generated.objectKey}`)
      .digest('hex')
      .slice(0, 24);

    return {
      bucket: generated.bucket,
      objectKey: generated.objectKey,
      isPublicBucket: generated.isPublicBucket,
      presignedUploadUrl: `${this.config.DC_MINIO_ENDPOINT}/${generated.bucket}/${generated.objectKey}?mock_upload_sig=${sig}&expires=300`,
      expiresInSeconds: 300,
      isMock: true,
      mockNotice: 'LOCAL_MOCK_MINIO_ONLY — Live MinIO binary upload not verified without MinIO container',
    };
  }

  generatePrivateReadAccess(input: {
    bucket: string;
    objectKey: string;
    actorId: string;
  }): PrivateDownloadToken {
    if (input.bucket !== 'dc-private-kyc') {
      throw new ForbiddenException({
        code: 'INVALID_PRIVATE_BUCKET',
        message: 'Private read access is restricted to dc-private-kyc objects.',
      });
    }
    assertSafeObjectKey(input.objectKey);

    const sig = crypto
      .createHmac('sha256', this.config.DC_WEBHOOK_HMAC_SECRET)
      .update(`read:${input.actorId}:${input.objectKey}`)
      .digest('hex')
      .slice(0, 24);

    return {
      bucket: 'dc-private-kyc',
      objectKey: input.objectKey,
      signedReadUrl: `${this.config.DC_MINIO_ENDPOINT}/dc-private-kyc/${input.objectKey}?mock_read_sig=${sig}&expires=120`,
      expiresInSeconds: 120,
      isMock: true,
      mockNotice: 'LOCAL_MOCK_MINIO_PRIVATE_URL — Never expose dc-private-kyc publicly',
    };
  }

  async createSignedUploadUrl(input: {
    purpose: ControlledObjectPurpose;
    ownerId: string;
    mimeType: string;
    fileSizeBytes: number;
    expiresInSeconds?: number;
  }): Promise<PreparedObjectUpload> {
    const base = this.prepareUpload(input);
    return {
      ...base,
      ...(input.expiresInSeconds !== undefined ? { expiresInSeconds: input.expiresInSeconds } : {}),
    };
  }

  async createSignedPrivateReadUrl(input: {
    bucket: string;
    objectKey: string;
    actorId: string;
    expiresInSeconds?: number;
  }): Promise<PrivateDownloadToken> {
    const base = this.generatePrivateReadAccess(input);
    return {
      ...base,
      ...(input.expiresInSeconds !== undefined ? { expiresInSeconds: input.expiresInSeconds } : {}),
    };
  }

  getPublicMediaUrl(input: {
    bucket: string;
    objectKey: string;
    isApprovedPublic: boolean;
  }): string {
    if (input.bucket !== 'dc-public-media' || !input.isApprovedPublic) {
      throw new ForbiddenException({
        code: 'ASSET_NOT_PUBLIC',
        message: 'Only approved product/branch media in dc-public-media may have a public URL.',
      });
    }
    assertSafeObjectKey(input.objectKey);
    return `${this.config.DC_MINIO_ENDPOINT}/dc-public-media/${input.objectKey}`;
  }
}

export type S3ClientLike = Pick<S3Client, 'send'>;
export type SignedUrlGenerator = (
  client: S3Client,
  command: PutObjectCommand | GetObjectCommand,
  options: { expiresIn: number },
) => Promise<string>;

/**
 * Real S3-Compatible MinIO Storage Adapter (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`).
 *
 * SECURITY:
 * - Uses `forcePathStyle: true` (required by MinIO).
 * - Never exposes credentials in responses or error messages.
 * - Rejects unconfigured buckets, path traversal, oversized payloads, and disallowed MIME types.
 */
@Injectable()
export class RealMinioS3StorageAdapter implements IObjectStorageAdapter {
  readonly providerName = 'MINIO_S3_ADAPTER';
  readonly isMock = false as const;
  private readonly s3: S3Client;
  private readonly presign: SignedUrlGenerator;

  constructor(
    private readonly config: AppEnvConfig,
    injectedClient?: S3Client,
    injectedPresigner?: SignedUrlGenerator,
  ) {
    if (!config.DC_MINIO_APP_ACCESS_KEY || !config.DC_MINIO_APP_SECRET_KEY) {
      throw new Error('FATAL: MinIO S3 credentials are required for RealMinioS3StorageAdapter.');
    }
    this.s3 =
      injectedClient ??
      new S3Client({
        endpoint: config.DC_MINIO_ENDPOINT,
        region: 'us-east-1',
        forcePathStyle: true,
        credentials: {
          accessKeyId: config.DC_MINIO_APP_ACCESS_KEY,
          secretAccessKey: config.DC_MINIO_APP_SECRET_KEY,
        },
      });
    this.presign = injectedPresigner ?? ((c, cmd, opts) => getSignedUrl(c, cmd, opts));
  }

  prepareUpload(): PreparedObjectUpload {
    throw new ServiceUnavailableException({
      code: 'SYNC_UNSIGNED_URL_FORBIDDEN',
      message:
        'RealMinioS3StorageAdapter refuses to emit unsigned upload URLs. Use async createSignedUploadUrl().',
    });
  }

  async createSignedUploadUrl(input: {
    purpose: ControlledObjectPurpose;
    ownerId: string;
    mimeType: string;
    fileSizeBytes: number;
    expiresInSeconds?: number;
  }): Promise<PreparedObjectUpload> {
    const generated = validateUploadRequest(input);
    const expires = Math.max(60, Math.min(input.expiresInSeconds ?? 300, 900));
    const cmd = new PutObjectCommand({
      Bucket: generated.bucket,
      Key: generated.objectKey,
      ContentType: input.mimeType,
      ContentLength: input.fileSizeBytes,
    });
    try {
      const presignedUploadUrl = await this.presign(this.s3, cmd, { expiresIn: expires });
      return {
        bucket: generated.bucket,
        objectKey: generated.objectKey,
        isPublicBucket: generated.isPublicBucket,
        presignedUploadUrl,
        expiresInSeconds: expires,
        isMock: false,
      };
    } catch {
      throw new ServiceUnavailableException({
        code: 'STORAGE_SIGNING_FAILED',
        message: 'Failed to sign upload URL for object storage.',
      });
    }
  }

  generatePrivateReadAccess(): PrivateDownloadToken {
    throw new ServiceUnavailableException({
      code: 'SYNC_UNSIGNED_URL_FORBIDDEN',
      message:
        'RealMinioS3StorageAdapter refuses to emit unsigned private read URLs. Use async createSignedPrivateReadUrl().',
    });
  }

  async createSignedPrivateReadUrl(input: {
    bucket: string;
    objectKey: string;
    actorId: string;
    expiresInSeconds?: number;
  }): Promise<PrivateDownloadToken> {
    if (input.bucket !== this.config.DC_MINIO_BUCKET_PRIVATE_KYC) {
      throw new ForbiddenException({
        code: 'INVALID_PRIVATE_BUCKET',
        message: 'Private read access is restricted to dc-private-kyc objects.',
      });
    }
    assertSafeObjectKey(input.objectKey);
    const expires = Math.max(30, Math.min(input.expiresInSeconds ?? 120, 600));
    const cmd = new GetObjectCommand({
      Bucket: input.bucket,
      Key: input.objectKey,
    });
    try {
      const signedReadUrl = await this.presign(this.s3, cmd, { expiresIn: expires });
      return {
        bucket: 'dc-private-kyc',
        objectKey: input.objectKey,
        signedReadUrl,
        expiresInSeconds: expires,
        isMock: false,
      };
    } catch {
      throw new ServiceUnavailableException({
        code: 'STORAGE_SIGNING_FAILED',
        message: 'Failed to sign private read URL for object storage.',
      });
    }
  }

  async uploadObject(input: {
    bucket: string;
    objectKey: string;
    body: Buffer;
    contentType: string;
  }): Promise<{ bucket: string; objectKey: string; etag: string | null }> {
    assertAllowedBucket(input.bucket, this.config);
    assertSafeObjectKey(input.objectKey);
    if (input.body.byteLength === 0 || input.body.byteLength > MAX_STORAGE_FILE_BYTES) {
      throw new BadRequestException({
        code: 'INVALID_FILE_SIZE',
        message: `File size must be between 1 byte and ${MAX_STORAGE_FILE_BYTES} bytes (5 MB).`,
      });
    }
    const res = await this.s3.send(
      new PutObjectCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
        Body: input.body,
        ContentType: input.contentType,
      }),
    );
    return { bucket: input.bucket, objectKey: input.objectKey, etag: res.ETag ?? null };
  }

  async downloadObject(input: {
    bucket: string;
    objectKey: string;
  }): Promise<{ body: Buffer; contentType: string | null }> {
    assertAllowedBucket(input.bucket, this.config);
    assertSafeObjectKey(input.objectKey);
    const res = await this.s3.send(
      new GetObjectCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
      }),
    );
    const bytes = res.Body ? await res.Body.transformToByteArray() : new Uint8Array();
    return { body: Buffer.from(bytes), contentType: res.ContentType ?? null };
  }

  async deleteObject(input: {
    bucket: string;
    objectKey: string;
  }): Promise<{ deleted: true; bucket: string; objectKey: string }> {
    assertAllowedBucket(input.bucket, this.config);
    assertSafeObjectKey(input.objectKey);
    await this.s3.send(
      new DeleteObjectCommand({
        Bucket: input.bucket,
        Key: input.objectKey,
      }),
    );
    return { deleted: true, bucket: input.bucket, objectKey: input.objectKey };
  }

  getPublicMediaUrl(input: {
    bucket: string;
    objectKey: string;
    isApprovedPublic: boolean;
  }): string {
    if (input.bucket !== this.config.DC_MINIO_BUCKET_PUBLIC_MEDIA || !input.isApprovedPublic) {
      throw new ForbiddenException({
        code: 'ASSET_NOT_PUBLIC',
        message: 'Only approved product/branch media in dc-public-media may have a public URL.',
      });
    }
    assertSafeObjectKey(input.objectKey);
    return `${this.config.DC_MINIO_ENDPOINT}/${input.bucket}/${input.objectKey}`;
  }
}

@Global()
@Module({
  providers: [
    MockMinioStorageAdapter,
    {
      provide: OBJECT_STORAGE_ADAPTER,
      useFactory: (config: AppEnvConfig, mock: MockMinioStorageAdapter): IObjectStorageAdapter => {
        if (config.DC_STORAGE_DRIVER === 'minio') {
          return new RealMinioS3StorageAdapter(config);
        }
        return mock;
      },
      inject: [AppEnvConfig, MockMinioStorageAdapter],
    },
  ],
  exports: [MockMinioStorageAdapter, OBJECT_STORAGE_ADAPTER],
})
export class StorageModule {}
