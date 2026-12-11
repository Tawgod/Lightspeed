#!/usr/bin/env bash
set -euo pipefail
if [[ "$#" != 1 || "$1" != postgres ]]; then
    exec docker-entrypoint.sh "$@"
fi
if [[ "${POSTGRES_DB:-}" != hc_product_edit ||
      "${POSTGRES_USER:-}" != hc_product_edit_owner ||
      ! "${POSTGRES_PASSWORD:-}" =~ ^[[:alnum:]]{48,64}$ ||
      ! "${HC_PRODUCT_EDIT_APP_PASSWORD:-}" =~ ^[[:xdigit:]]{64}$ ||
      "${HC_PRODUCT_EDIT_APP_PASSWORD}" == "${POSTGRES_PASSWORD}" ]]; then
    echo HC_PRODUCT_EDIT_DB_CONFIGURATION_INVALID >&2
    exit 1
fi
docker-entrypoint.sh postgres &
postgres_pid=$!
trap 'kill -TERM "$postgres_pid" 2>/dev/null || true; wait "$postgres_pid" || true' EXIT
trap 'exit 0' TERM INT
# TCP is available only when the final server starts; initdb uses a temporary socket-only server.
for (( attempt=0; attempt<60; attempt++ )); do
    kill -0 "$postgres_pid"
    if pg_isready -h 127.0.0.1 -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"; then
        break
    fi
    sleep 1
done
pg_isready -h 127.0.0.1 -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"
psql --no-psqlrc --quiet --set ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    --file=/usr/local/share/hc-product-edit/grants.sql >/dev/null
result=$(
    PGPASSWORD="$HC_PRODUCT_EDIT_APP_PASSWORD" psql --no-psqlrc --tuples-only --no-align \
        --set ON_ERROR_STOP=1 -h 127.0.0.1 -U hc_product_edit_app -d "$POSTGRES_DB" <<'SQL'
SELECT has_table_privilege('hc_product_edit_projects', 'SELECT')
   AND has_table_privilege('hc_product_edit_projects', 'INSERT')
   AND has_table_privilege('hc_product_edit_projects', 'UPDATE')
   AND NOT has_table_privilege('hc_product_edit_projects', 'DELETE')
   AND NOT has_schema_privilege('public', 'CREATE')
   AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname = CURRENT_USER AND rolsuper);
SQL
)
[[ "$result" == t ]]
PGPASSWORD="$HC_PRODUCT_EDIT_APP_PASSWORD" psql --no-psqlrc --quiet \
    --set ON_ERROR_STOP=1 -h 127.0.0.1 -U hc_product_edit_app -d "$POSTGRES_DB" >/dev/null <<'SQL'
BEGIN;
INSERT INTO hc_product_edit_projects (scope, project_id, employee_id, source_kind, source_ref, payload)
VALUES ('migration-check', gen_random_uuid(), 'migration-check', 'po', gen_random_uuid()::text, '{"drafts":[]}');
DO $smoke$
BEGIN
    UPDATE hc_product_edit_projects SET revision = 2
    WHERE scope = 'migration-check' AND employee_id = 'migration-check' AND revision = 1;
    IF NOT FOUND OR NOT EXISTS (
        SELECT FROM hc_product_edit_projects WHERE scope = 'migration-check' AND revision = 2
    ) THEN
        RAISE EXCEPTION 'Staging readback failed';
    END IF;
END;
$smoke$;
ROLLBACK;
SQL
echo HC_PRODUCT_EDIT_DB_SCHEMA_READY
wait "$postgres_pid"
