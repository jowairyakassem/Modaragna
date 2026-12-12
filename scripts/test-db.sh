#!/bin/sh
# Creates (or empties) the integration-test database with the same per-service roles and schemas
# as production. Uses the standard PG* variables, e.g. PGHOST=127.0.0.1 PGUSER=postgres PGPASSWORD=...
set -eu
DB="${TEST_DB:-modaragna_test}"
psql -v ON_ERROR_STOP=1 -d postgres -qc "DROP DATABASE IF EXISTS ${DB} WITH (FORCE)"
psql -v ON_ERROR_STOP=1 -d postgres -qc "CREATE DATABASE ${DB}"
POSTGRES_USER="${PGUSER:-postgres}" POSTGRES_DB="${DB}" sh "$(dirname "$0")/../infra/postgres/01-service-roles.sh" >/dev/null
echo "Test database ${DB} is ready."
