#!/bin/sh
# Restore an actual consistent logical snapshot into a disposable local PG18
# cluster. No live DDL. Never expose archive contents or SQL diagnostics.
set -eu
umask 077
stage=TARGET
work=''
cleanup() {
 if [ -n "$work" ]; then
   pg_ctl -D "$work/pg" -m immediate stop >/dev/null 2>&1 || true
   rm -rf "$work"
 fi
}
trap 'rc=$?; cleanup; if [ "$rc" -ne 0 ]; then echo "HC_CONTROL_REHEARSAL:BLOCKED $stage"; fi' EXIT
trap 'exit 1' INT TERM
run_psql() {
 if psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate "$@" >"$work/error" 2>&1; then
   return 0
 fi
 sqlstate=$(sed -n 's/^psql:[^:]*: ERROR: \([A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]\):.*/\1/p' "$work/error" | tail -n 1)
 case "$sqlstate" in
   42710) reason=ROLE_EXISTS ;;
   42501) reason=PRIVILEGE ;;
   42601) reason=SQL_SYNTAX ;;
   42704) reason=ROLE_OR_OBJECT_MISSING ;;
   0A000) reason=UNSUPPORTED_SQL ;;
   *) reason=SQL_OTHER ;;
 esac
 echo "HC_CONTROL_REHEARSAL:SQL_FAILURE $stage $reason"
 return 1
}
[ "${RAILWAY_PROJECT_ID:-}" = '120de974-f2e8-46be-9a00-8eb8b1be4cc4' ]
[ "${RAILWAY_ENVIRONMENT_ID:-}" = '8c8cd3a9-079f-4fe8-b8f5-a76c79813f0c' ]
[ "${RAILWAY_SERVICE_ID:-}" = '7540c382-0db1-42b5-9f45-da24d0ec6b7c' ]
[ "${HC_COMMISSION_MODE:-}" = 'rehearsal' ]
[ "${HC_COMMISSION_DB_HOST:-}" = 'hc-secure-postgres-staging.railway.internal' ]
[ -n "${HC_COMMISSION_DB_USER:-}" ] && [ -n "${HC_COMMISSION_DB_PASSWORD:-}" ]
export PGHOST="$HC_COMMISSION_DB_HOST" PGPORT=5432 PGUSER="$HC_COMMISSION_DB_USER" PGPASSWORD="$HC_COMMISSION_DB_PASSWORD" PGDATABASE=hc_owner_stage_test PGCONNECT_TIMEOUT=10 PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=30000'
stage=SOURCE
[ "$(psql -XAt -v ON_ERROR_STOP=1 -c "SELECT current_database()='hc_owner_stage_test' AND current_setting('server_version_num')::int BETWEEN 180000 AND 189999 AND to_regclass('hc_pin_session.sessions') IS NOT NULL AND to_regnamespace('hc_pin_admin') IS NULL" 2>/dev/null)" = t ]
work=$(mktemp -d /tmp/hc-owner-restore.XXXXXX)
stage=ARCHIVE
pg_dumpall --roles-only --no-role-passwords -l hc_owner_stage_test > "$work/roles.sql" 2>"$work/error"
pg_dump --format=custom --lock-wait-timeout=5000 --file="$work/database.dump" 2>"$work/error"
[ -s "$work/roles.sql" ] && [ -s "$work/database.dump" ]
pg_restore --list "$work/database.dump" > "$work/toc" 2>"$work/error"
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGOPTIONS HC_COMMISSION_DB_USER HC_COMMISSION_DB_PASSWORD HC_COMMISSION_DB_HOST
stage=LOCAL_CLUSTER
mkdir "$work/socket"
initdb -D "$work/pg" -U hc_commission_rehearsal --auth-local=trust --auth-host=reject >"$work/error" 2>&1
pg_ctl -D "$work/pg" -o "-c listen_addresses='' -c unix_socket_directories='$work/socket' -p 55432" -l "$work/local.log" start >"$work/error" 2>&1
export PGHOST="$work/socket" PGPORT=55432 PGUSER=hc_commission_rehearsal PGDATABASE=postgres
stage=RESTORE_ROLES
run_psql -f "$work/roles.sql"
stage=RESTORE_DATABASE
pg_restore --create --exit-on-error --dbname=postgres "$work/database.dump" >"$work/error" 2>&1
export PGDATABASE=hc_owner_stage_test
stage=RESTORE_BASELINE
[ "$(psql -XAt -v ON_ERROR_STOP=1 -c "SELECT to_regclass('hc_pin_admission.devices') IS NOT NULL AND to_regclass('hc_pin_session.sessions') IS NOT NULL AND to_regnamespace('hc_pin_admin') IS NULL AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hc_pin_control' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls)" 2>"$work/error")" = t ]
echo HC_CONTROL_REHEARSAL:RESTORE_PASS
stage=MIGRATE_COPY
run_psql -f /commission/hc-pin-admin-device-review.sql -f /commission/hc-launch-owner-sessions.sql -f /commission/hc-employee-personal-pin-sessions.sql
stage=VERIFY_COPY
run_psql -f /commission/verify-control-schema.sql
echo HC_CONTROL_REHEARSAL:MIGRATION_PASS
echo HC_CONTROL_REHEARSAL:PASS
