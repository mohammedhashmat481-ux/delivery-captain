#!/bin/sh
set -eu

# Non-destructive PRODUCTION database verification script (Phase 13)
# Execute ONLY on the owner-authorized isolated production server.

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
  *deliverycaptain_dev*|*deliverycaptain_staging*)
    echo "FATAL: Refusing dev/staging database URL in production verification." >&2
    exit 1
    ;;
esac

echo "[verify-production-db] Checking PostgreSQL version, PostGIS, schema isolation, and table counts..."
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT version();"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT current_database(), current_schema(), PostGIS_Version();"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT count(*) AS deliverycaptain_tables FROM information_schema.tables WHERE table_schema = 'deliverycaptain' AND table_type = 'BASE TABLE';"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT count(*) AS public_dc_tables FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'dc_%';"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT count(*) AS total_indexes FROM pg_indexes WHERE schemaname = 'deliverycaptain';"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "SELECT migration_name, finished_at, rolled_back_at FROM deliverycaptain._prisma_migrations ORDER BY started_at;"
echo "[verify-production-db] Done."
