import type { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import { loadAppConfig } from '../../config/env';
import { MockMinioStorageAdapter, RealMinioS3StorageAdapter } from './storage.module';

describe('RealMinioS3StorageAdapter & MockMinioStorageAdapter (DEP-002)', () => {
  const cfg = loadAppConfig({
    DC_STORAGE_DRIVER: 'minio',
    DC_MINIO_ENDPOINT: 'http://minio.internal:9000',
    DC_MINIO_APP_ACCESS_KEY: 'dc_app_key',
    DC_MINIO_APP_SECRET_KEY: 'dc_super_secret_do_not_leak',
    DC_MINIO_BUCKET_PRIVATE_KYC: 'dc-private-kyc',
    DC_MINIO_BUCKET_PUBLIC_MEDIA: 'dc-public-media',
  });

  it('refuses sync unsigned URLs on RealMinioS3StorageAdapter and supports async mock parity', async () => {
    const real = new RealMinioS3StorageAdapter(
      cfg,
      { send: vi.fn() } as unknown as S3Client,
      vi.fn(),
    );
    expect(() => real.prepareUpload()).toThrow(/unsigned/i);
    expect(() => real.generatePrivateReadAccess()).toThrow(/unsigned/i);

    const mock = new MockMinioStorageAdapter(cfg);
    const up = await mock.createSignedUploadUrl({
      purpose: 'RIDER_KYC',
      ownerId: 'rider-1',
      mimeType: 'application/pdf',
      fileSizeBytes: 1000,
    });
    expect(up.isMock).toBe(true);
    expect(up.presignedUploadUrl).toContain('mock_upload_sig=');

    const rd = await mock.createSignedPrivateReadUrl({
      bucket: up.bucket,
      objectKey: up.objectKey,
      actorId: 'ops-1',
    });
    expect(rd.isMock).toBe(true);
    expect(rd.signedReadUrl).toContain('mock_read_sig=');
  });

  it('supports upload, download, delete, and signed URLs without exposing credentials', async () => {
    const send = vi.fn().mockImplementation(async (cmd: { constructor: { name: string } }) => {
      if (cmd.constructor.name === 'PutObjectCommand') return { ETag: '"etag-123"' };
      if (cmd.constructor.name === 'GetObjectCommand') {
        return {
          ContentType: 'application/pdf',
          Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3, 4]) },
        };
      }
      return {};
    });
    const presign = vi.fn().mockResolvedValue('http://minio.internal:9000/signed?X-Amz-Signature=abc');

    const adapter = new RealMinioS3StorageAdapter(cfg, { send } as unknown as S3Client, presign);
    expect(adapter.isMock).toBe(false);

    const upUrl = await adapter.createSignedUploadUrl({
      purpose: 'RIDER_KYC',
      ownerId: 'rider-1',
      mimeType: 'application/pdf',
      fileSizeBytes: 1200,
    });
    expect(upUrl.bucket).toBe('dc-private-kyc');
    expect(upUrl.presignedUploadUrl).not.toContain('dc_super_secret_do_not_leak');
    expect(upUrl.isMock).toBe(false);

    const readUrl = await adapter.createSignedPrivateReadUrl({
      bucket: 'dc-private-kyc',
      objectKey: upUrl.objectKey,
      actorId: 'ops-1',
    });
    expect(readUrl.signedReadUrl).toContain('X-Amz-Signature=');
    expect(readUrl.signedReadUrl).not.toContain('dc_super_secret_do_not_leak');

    const put = await adapter.uploadObject({
      bucket: 'dc-private-kyc',
      objectKey: upUrl.objectKey,
      body: Buffer.from([1, 2, 3, 4]),
      contentType: 'application/pdf',
    });
    expect(put.etag).toBe('"etag-123"');

    const got = await adapter.downloadObject({
      bucket: 'dc-private-kyc',
      objectKey: upUrl.objectKey,
    });
    expect(Array.from(got.body)).toEqual([1, 2, 3, 4]);
    expect(got.contentType).toBe('application/pdf');

    const del = await adapter.deleteObject({
      bucket: 'dc-private-kyc',
      objectKey: upUrl.objectKey,
    });
    expect(del.deleted).toBe(true);
  });

  it('handles signing failures safely without leaking credentials and validates config', async () => {
    const badCfg = loadAppConfig({
      DC_STORAGE_DRIVER: 'minio',
      DC_MINIO_APP_ACCESS_KEY: '',
      DC_MINIO_APP_SECRET_KEY: '',
    });
    expect(() => new RealMinioS3StorageAdapter(badCfg)).toThrow(/credentials are required/);

    const failingPresign = vi.fn().mockRejectedValue(new Error('secret_key_leaked_in_sdk'));
    const adapter = new RealMinioS3StorageAdapter(
      cfg,
      { send: vi.fn() } as unknown as S3Client,
      failingPresign,
    );
    await expect(
      adapter.createSignedUploadUrl({
        purpose: 'RIDER_KYC',
        ownerId: 'r1',
        mimeType: 'application/pdf',
        fileSizeBytes: 200,
      }),
    ).rejects.toThrow(/Failed to sign upload URL/);
    await expect(
      adapter.createSignedPrivateReadUrl({
        bucket: 'dc-private-kyc',
        objectKey: 'rider_kyc/r1/a.pdf',
        actorId: 'ops-1',
      }),
    ).rejects.toThrow(/Failed to sign private read URL/);
  });

  it('blocks unconfigured buckets, path traversal, oversized files, and disallowed MIME types', async () => {
    const adapter = new RealMinioS3StorageAdapter(
      cfg,
      { send: vi.fn() } as unknown as S3Client,
      vi.fn(),
    );

    await expect(
      adapter.uploadObject({
        bucket: 'bellaryonline-bucket',
        objectKey: 'x/y.png',
        body: Buffer.from('a'),
        contentType: 'image/png',
      }),
    ).rejects.toThrow(/unconfigured/);

    await expect(
      adapter.downloadObject({ bucket: 'dc-private-kyc', objectKey: '../../etc/passwd' }),
    ).rejects.toThrow(/traversal/);

    await expect(
      adapter.createSignedUploadUrl({
        purpose: 'PRODUCT_IMAGE',
        ownerId: 'p1',
        mimeType: 'application/pdf',
        fileSizeBytes: 500,
      }),
    ).rejects.toThrow(/JPEG, PNG, or WEBP/);

    await expect(
      adapter.uploadObject({
        bucket: 'dc-public-media',
        objectKey: 'prod/big.png',
        body: Buffer.alloc(6 * 1024 * 1024),
        contentType: 'image/png',
      }),
    ).rejects.toThrow(/5 MB/);
  });
});
