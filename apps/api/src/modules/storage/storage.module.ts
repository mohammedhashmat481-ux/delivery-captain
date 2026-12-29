import crypto from 'crypto';
import { BadRequestException, ForbiddenException, Global, Inject, Injectable, Module } from '@nestjs/common';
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
  isMock: true;
  mockNotice: string;
}

export interface PrivateDownloadToken {
  bucket: 'dc-private-kyc';
  objectKey: string;
  signedReadUrl: string;
  expiresInSeconds: number;
  isMock: true;
  mockNotice: string;
}

export interface IObjectStorageAdapter {
  readonly providerName: string;
  readonly isMock: true;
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
}

/**
 * Controlled MinIO Object Storage Abstraction (Local Mock Implementation).
 *
 * SECURITY:
 * - Private seller documents & KYC files ALWAYS go to `dc-private-kyc`.
 * - Approved product/branch images ONLY go to `dc-public-media`.
 * - NEVER trusts user-provided filenames; rejects path traversal and unsafe MIME types.
 * - Live MinIO upload is NOT verified on this host (Docker/MinIO unavailable).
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
    if (!Number.isInteger(input.fileSizeBytes) || input.fileSizeBytes <= 0 || input.fileSizeBytes > MAX_STORAGE_FILE_BYTES) {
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

    let generated: ReturnType<typeof generateControlledObjectKey>;
    try {
      generated = generateControlledObjectKey(input.purpose, input.ownerId, input.mimeType);
    } catch (err) {
      throw new BadRequestException({
        code: 'INVALID_STORAGE_OBJECT',
        message: err instanceof Error ? err.message : 'Invalid file metadata.',
      });
    }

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
    if (input.objectKey.includes('..') || input.objectKey.startsWith('/')) {
      throw new BadRequestException({
        code: 'INVALID_OBJECT_KEY',
        message: 'Path traversal or malformed object keys are forbidden.',
      });
    }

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
    if (input.objectKey.includes('..') || input.objectKey.startsWith('/')) {
      throw new BadRequestException({
        code: 'INVALID_OBJECT_KEY',
        message: 'Invalid object key.',
      });
    }
    return `${this.config.DC_MINIO_ENDPOINT}/dc-public-media/${input.objectKey}`;
  }
}

@Global()
@Module({
  providers: [
    MockMinioStorageAdapter,
    { provide: OBJECT_STORAGE_ADAPTER, useExisting: MockMinioStorageAdapter },
  ],
  exports: [MockMinioStorageAdapter, OBJECT_STORAGE_ADAPTER],
})
export class StorageModule {}
