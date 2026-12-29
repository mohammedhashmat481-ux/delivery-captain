#!/bin/sh
set -eu

# Non-destructive PRODUCTION backup script (Phase 13)
# Creates a timestamped custom-format pg_dump strictly for the `deliverycaptain` schema,
# verifies archive readability with `pg_restore --list`, writes SHA-256 checksum,
# and optionally prunes local backups older than RETENTION_DAYS (default: 30).
# Copy backups encrypted off-host (e.g., S3/object storage with SSE & versioning).

: "${DC_PG_SUPERUSER:?DC_PG_SUPERUSER is required}"
: "${DC_PG_DB:=deliverycaptain_prod}"
: "${DC_BACKUP_DIR:=/var/backups/deliverycaptain-prod}"
: "${RETENTION_DAYS:=30}"

case "$DC_PG_DB" in
  *bellaryonline*|*dev*|*staging*)
    echo "FATAL: Refusing non-production or Bellary Online database: ${DC_PG_DB}" >&2
    exit 1
    ;;
esac

mkdir -p "$DC_BACKUP_DIR"
chmod 700 "$DC_BACKUP_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${DC_BACKUP_DIR}/${DC_PG_DB}_${STAMP}.dump"

echo "[backup-production] Backing up schema deliverycaptain from ${DC_PG_DB}..."
pg_dump \
  --username="$DC_PG_SUPERUSER" \
  --dbname="$DC_PG_DB" \
  --schema=deliverycaptain \
  --format=custom \
  --compress=9 \
  --no-owner \
  --no-privileges \
  --file="$OUT_FILE"

chmod 600 "$OUT_FILE"
pg_restore --list "$OUT_FILE" >/dev/null
sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"
chmod 600 "${OUT_FILE}.sha256"

# Retain encrypted off-host copies per regulatory retention policy; prune old local files only
find "$DC_BACKUP_DIR" -type f \( -name "${DC_PG_DB}_*.dump" -o -name "${DC_PG_DB}_*.dump.sha256" \) -mtime "+${RETENTION_DAYS}" -delete

echo "[backup-production] Verified backup and SHA-256 checksum created: ${OUT_FILE}"
