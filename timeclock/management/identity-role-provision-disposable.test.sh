#!/usr/bin/env bash
# Only the explicitly provisioned disposable CI PostgreSQL service.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test -n "${PG_CONTAINER:-}"
case "$(docker inspect --format '{{.Config.Image}}' "$PG_CONTAINER")" in
  postgres:16|postgres:18) ;;
  *) echo 'Not an explicitly supported disposable PostgreSQL image'; exit 1;;
esac
major="$(docker exec -i "$PG_CONTAINER" psql -X -U hc_test -d hc_test -At -c 'SHOW server_version_num')"
case "$major" in 16????|18????) ;; *) exit 1;; esac
test "$#" = 1
plan="$1"
sql() { docker exec -i "$PG_CONTAINER" psql -X -U hc_test -d hc_test -v ON_ERROR_STOP=1 -At -c "$1"; }
apply() { docker exec -i "$PG_CONTAINER" psql -X -U hc_test -d hc_test -v ON_ERROR_STOP=1 "$@" < "$plan"; }
absent() {
  test "$(sql "SELECT NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hc_timeclock_identity_dev') AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='hc_security_identity')")" = t
}
test "$(sql "SELECT current_database()='hc_test' AND current_user='hc_test'")" = t
absent
sql "CREATE TABLE public.employees(id bigint PRIMARY KEY,active boolean,pin_hash text,name text)" >/dev/null
apply
absent
apply -v apply_reviewed_ddl=true -v reviewed_database=wrong_db
absent
# Explicitly inject PUBLIC TEMP on the disposable DB, since a previous catalog
# test may have revoked it. Never rely on image defaults or earlier test state.
sql "GRANT TEMP ON DATABASE hc_test TO PUBLIC" >/dev/null
# PUBLIC TEMP is deliberately unacceptable. Abort and leave no objects.
if apply -v apply_reviewed_ddl=true -v reviewed_database=hc_test; then
  echo 'ERROR: unexpectedly accepted PUBLIC TEMP'; exit 1
fi
absent
# This is the dedicated disposable database, not an instruction for production.
sql "REVOKE TEMP,CREATE ON DATABASE hc_test FROM PUBLIC; REVOKE CREATE ON SCHEMA public FROM PUBLIC" >/dev/null
apply -v apply_reviewed_ddl=true -v reviewed_database=hc_test
test "$(sql "SELECT NOT rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolinherit AND NOT rolreplication AND NOT rolbypassrls AND rolconnlimit=2 FROM pg_roles WHERE rolname='hc_timeclock_identity_dev'")" = t
test "$(sql "SELECT has_column_privilege('hc_timeclock_identity_dev','public.employees','id','SELECT') AND has_column_privilege('hc_timeclock_identity_dev','public.employees','active','SELECT') AND has_column_privilege('hc_timeclock_identity_dev','public.employees','pin_hash','SELECT') AND NOT has_column_privilege('hc_timeclock_identity_dev','public.employees','name','SELECT') AND NOT has_table_privilege('hc_timeclock_identity_dev','public.employees','SELECT')")" = t
test "$(sql "SELECT has_column_privilege('hc_timeclock_identity_dev','hc_security_identity.limits','scope_key','INSERT') AND has_column_privilege('hc_timeclock_identity_dev','hc_security_identity.limits','count','UPDATE') AND NOT has_column_privilege('hc_timeclock_identity_dev','hc_security_identity.limits','scope_key','UPDATE') AND NOT has_table_privilege('hc_timeclock_identity_dev','hc_security_identity.limits','DELETE')")" = t
echo 'PASS: no-op guards, PUBLIC privilege rollback, NOLOGIN and exact column grants on disposable PostgreSQL'
