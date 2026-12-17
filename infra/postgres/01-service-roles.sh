#!/bin/sh
# Creates one database role and one schema per service (Section 2.5: one database per subsystem).
# Each role owns only its schema and cannot read the others.
set -eu
: "${SERVICE_DB_PASSWORD:?SERVICE_DB_PASSWORD must be set}"
for s in users campus occupancy twin prediction energy lecture minutes search notification report timetable attendance allocation access externals; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${s}_svc') THEN
    CREATE ROLE ${s}_svc LOGIN PASSWORD '${SERVICE_DB_PASSWORD}';
  END IF;
END \$\$;
ALTER ROLE ${s}_svc PASSWORD '${SERVICE_DB_PASSWORD}';
CREATE SCHEMA IF NOT EXISTS ${s} AUTHORIZATION ${s}_svc;
REVOKE ALL ON SCHEMA ${s} FROM PUBLIC;
SQL
done
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "REVOKE CREATE ON SCHEMA public FROM PUBLIC;"
# Shared extensions live in public so every service can use the types (citext, trigram search).
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "CREATE EXTENSION IF NOT EXISTS citext; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS btree_gist;"
