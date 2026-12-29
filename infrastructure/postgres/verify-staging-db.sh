#!/bin/sh
set -eu

# Non-destructive staging database verification script (Phase 12)
# Execute ONLY inside the isolated staging environment against deliverycaptain_staging.

: "${DATABASE_URL:?DATABASE_URL is required}"

case "$DATABASE_URL" in
  *bellaryonline*)
    echo "FATAL: Refusing Bellary Online database URL." >&2
    exit 1
    ;;
  *schema=public*)
    echo "FATAL: Refusing schema=public database URL." >&2
    exit 1
    ;;
esac

echo "[verify-staging-db] Checking PostgreSQL connectivity, PostGIS, and schema isolation..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_schema(), PostGIS_Version();"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT count(*) AS deliverycaptain_tables FROM information_schema.tables WHERE table_schema = 'deliverycaptain' AND table_type = 'BASE TABLE';"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT count(*) AS public_dc_tables FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'dc_%';"
echo "[verify-staging-db] Done."
