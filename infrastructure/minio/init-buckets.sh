#!/bin/sh
set -eu

# DeliveryCaptain Local MinIO Bucket & Least-Privilege App Credential Bootstrap
mc alias set dclocal http://minio:9000 "$DC_MINIO_ROOT_USER" "$DC_MINIO_ROOT_PASSWORD"

# 1. Create isolated buckets
mc mb --ignore-existing "dclocal/${DC_MINIO_BUCKET_PRIVATE_KYC}"
mc mb --ignore-existing "dclocal/${DC_MINIO_BUCKET_PUBLIC_MEDIA}"

# 2. Enforce strictly private policy on KYC bucket (NO anonymous access)
mc anonymous set none "dclocal/${DC_MINIO_BUCKET_PRIVATE_KYC}"

# 3. Deliberately limited read-only public policy ONLY on public catalog media prefix
mc anonymous set download "dclocal/${DC_MINIO_BUCKET_PUBLIC_MEDIA}"

# 4. Create dedicated non-root application policy and user
cat > /tmp/dc-app-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:ListBucket"],
      "Resource": [
        "arn:aws:s3:::${DC_MINIO_BUCKET_PRIVATE_KYC}",
        "arn:aws:s3:::${DC_MINIO_BUCKET_PRIVATE_KYC}/*",
        "arn:aws:s3:::${DC_MINIO_BUCKET_PUBLIC_MEDIA}",
        "arn:aws:s3:::${DC_MINIO_BUCKET_PUBLIC_MEDIA}/*"
      ]
    }
  ]
}
EOF

mc admin policy create dclocal dc-app-bucket-policy /tmp/dc-app-policy.json || true
mc admin user add dclocal "$DC_MINIO_APP_ACCESS_KEY" "$DC_MINIO_APP_SECRET_KEY" || true
mc admin policy attach dclocal dc-app-bucket-policy --user "$DC_MINIO_APP_ACCESS_KEY" || true

echo "[dc-local-minio-init] Buckets and least-privilege app credentials configured."
