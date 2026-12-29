#!/bin/sh
set -eu

# DeliveryCaptain Local PostgreSQL 16 + PostGIS Bootstrap
# Creates least-privilege application user and dedicated `deliverycaptain` schema.
# Explicitly prevents application user from creating objects in `public`.

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  CREATE EXTENSION IF NOT EXISTS postgis;
  CREATE EXTENSION IF NOT EXISTS pgcrypto;

  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${DC_PG_APP_USER}') THEN
      EXECUTE format('CREATE ROLE %I LOGIN PASSWORD %L', '${DC_PG_APP_USER}', '${DC_PG_APP_PASS}');
    END IF;
  END
  \$\$;

  CREATE SCHEMA IF NOT EXISTS deliverycaptain AUTHORIZATION ${DC_PG_APP_USER};

  REVOKE CREATE ON SCHEMA public FROM PUBLIC;
  REVOKE CREATE ON SCHEMA public FROM ${DC_PG_APP_USER};

  GRANT CONNECT ON DATABASE ${POSTGRES_DB} TO ${DC_PG_APP_USER};
  GRANT USAGE, CREATE ON SCHEMA deliverycaptain TO ${DC_PG_APP_USER};
  GRANT USAGE ON SCHEMA public TO ${DC_PG_APP_USER};

  ALTER ROLE ${DC_PG_APP_USER} IN DATABASE ${POSTGRES_DB} SET search_path TO deliverycaptain, public;
EOSQL
