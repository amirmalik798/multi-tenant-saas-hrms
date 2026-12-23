#!/usr/bin/env bash
# This file is bind-mounted into Linux; .gitattributes enforces LF endings.
set -Eeuo pipefail

: "${PGHOST:?PGHOST is required}"
: "${PGUSER:?PGUSER is required}"
: "${PGDATABASE:?PGDATABASE is required}"
: "${PGPASSWORD:?PGPASSWORD is required}"
: "${DB_USER:?DB_USER is required}"
: "${DB_PASSWORD:?DB_PASSWORD is required}"

DUMP_FILE="/backups/crm_db.dump"

if [[ "$DB_USER" == "$PGUSER" ]]; then
  echo "DB_USER must be a separate, least-privilege application account (not the PostgreSQL administrator)." >&2
  exit 1
fi

echo "Checking whether the HRMS database schema is already present..."
HAS_CORE_TABLES="$(psql -X -v ON_ERROR_STOP=1 -Atqc "SELECT (to_regclass('public.organizations') IS NOT NULL AND to_regclass('public.employees') IS NOT NULL AND to_regclass('public.users') IS NOT NULL);")"

if [[ "$HAS_CORE_TABLES" != "t" ]]; then
  if [[ ! -s "$DUMP_FILE" ]]; then
    echo "No initialized HRMS schema and no database dump found." >&2
    echo "Place your custom-format PostgreSQL dump at backups/crm_db.dump, then run Docker Compose again." >&2
    exit 1
  fi

  echo "Validating PostgreSQL archive..."
  pg_restore --list "$DUMP_FILE" >/dev/null

  EXISTING_TABLES="$(psql -X -v ON_ERROR_STOP=1 -Atqc "SELECT COUNT(*) FROM pg_catalog.pg_tables WHERE schemaname = 'public';")"
  if [[ "$EXISTING_TABLES" != "0" ]]; then
    echo "The target database contains public tables but the required HRMS core tables are incomplete." >&2
    echo "Refusing to restore over a partially initialized or unrelated database." >&2
    exit 1
  fi

  echo "Restoring the HRMS database into $PGDATABASE..."
  pg_restore \
    --dbname="$PGDATABASE" \
    --no-owner \
    --no-acl \
    --no-tablespaces \
    --exit-on-error \
    --single-transaction \
    "$DUMP_FILE"

  HAS_CORE_TABLES="$(psql -X -v ON_ERROR_STOP=1 -Atqc "SELECT (to_regclass('public.organizations') IS NOT NULL AND to_regclass('public.employees') IS NOT NULL AND to_regclass('public.users') IS NOT NULL);")"
  if [[ "$HAS_CORE_TABLES" != "t" ]]; then
    echo "Restore completed, but one or more required HRMS core tables are missing." >&2
    exit 1
  fi

  echo "HRMS database restore completed."
else
  echo "An existing HRMS schema was detected. Skipping dump restore to preserve current data."
fi

echo "Preparing the least-privilege application database account..."
psql -X -v ON_ERROR_STOP=1 \
  --set=db_user="$DB_USER" \
  --set=db_password="$DB_PASSWORD" \
  --dbname="$PGDATABASE" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'db_user', :'db_password')
WHERE NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = :'db_user'
)
\gexec

SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'db_user', :'db_password')
\gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'db_user')
\gexec

SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'db_user')
\gexec

SELECT format('GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO %I', :'db_user')
\gexec

SELECT format('GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO %I', :'db_user')
\gexec

SELECT format('GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO %I', :'db_user')
\gexec

SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT ALL PRIVILEGES ON TABLES TO %I',
  current_user,
  :'db_user'
)
\gexec

SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT ALL PRIVILEGES ON SEQUENCES TO %I',
  current_user,
  :'db_user'
)
\gexec

SELECT format(
  'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT ALL PRIVILEGES ON FUNCTIONS TO %I',
  current_user,
  :'db_user'
)
\gexec
SQL

echo "Database initialization and application grants completed successfully."
