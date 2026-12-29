#!/bin/sh
set -eu

# Non-destructive staging backup script (Phase 12)
# Creates a timestamped compressed pg_dump strictly for the `deliverycaptain` schema.

: "${DC_PG_SUPERUSER:?DC_PG_SUPERUSER is required}"
: "${DC_PG_DB:=deliverycaptain_staging}"
: "${DC_BACKUP_DIR:=/var/backups/deliverycaptain-staging}"

case "$DC_PG_DB" in
  *bellaryonline*)
    echo "FATAL: Refusing Bellary Online database." >&2
    exit 1
    ;;
esac

mkdir -p "$DC_BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${DC_BACKUP_DIR}/${DC_PG_DB}_${STAMP}.dump"

echo "[backup-staging] Backing up schema deliverycaptain from ${DC_PG_DB} to ${OUT_FILE}..."
pg_dump \
  --username="$DC_PG_SUPERUSER" \
  --dbname="$DC_PG_DB" \
  --schema=deliverycaptain \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="$OUT_FILE"

sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"
echo "[backup-staging] Backup and checksum created: ${OUT_FILE}"
