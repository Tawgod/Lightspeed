-- CR-03 proposed additive DDL for DBA review; NOT a migration or startup script.
-- This file is never invoked by the application. Do not execute on production
-- without separately approved exact database, role/schema ownership, privilege
-- inventory, backup and rollback packet. No password or LOGIN activation here.
-- If existing role/schema or PUBLIC privileges conflict, stop and review; never
-- silently revoke shared PUBLIC grants or replace existing identity data.
\set ON_ERROR_STOP on
\if :{?apply_reviewed_ddl}
\else
  \echo 'Review only: no DDL executed'
  \quit
\endif
\if :apply_reviewed_ddl
\else
  \echo 'Review only: no DDL executed'
  \quit
\endif
\if :{?reviewed_database}
\else
  \echo 'Exact reviewed database name required'
  \quit
\endif
SELECT current_database() = :'reviewed_database' AS correct_target \gset
\if :correct_target
\else
  \echo 'Wrong database; no DDL executed'
  \quit
\endif
BEGIN;
SET LOCAL search_path=pg_catalog;
-- Refuse existing objects; a different approved reconciliation is needed.
CREATE ROLE hc_timeclock_identity_dev NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
CREATE SCHEMA hc_security_identity;
CREATE TABLE hc_security_identity.limits (
  scope_key text PRIMARY KEY CHECK (scope_key ~ '^[0-9a-f]{64}$'),
  count integer NOT NULL CHECK (count BETWEEN 1 AND 121),
  window_start timestamptz NOT NULL
);
GRANT CONNECT ON DATABASE :"reviewed_database" TO hc_timeclock_identity_dev;
GRANT USAGE ON SCHEMA public,hc_security_identity TO hc_timeclock_identity_dev;
GRANT SELECT(id,active,pin_hash) ON public.employees TO hc_timeclock_identity_dev;
GRANT SELECT(scope_key,count,window_start), INSERT(scope_key,count,window_start),
      UPDATE(count,window_start) ON hc_security_identity.limits TO hc_timeclock_identity_dev;
ALTER ROLE hc_timeclock_identity_dev IN DATABASE :"reviewed_database" SET search_path=public;
DO $review$
BEGIN
  IF pg_catalog.has_database_privilege('hc_timeclock_identity_dev',pg_catalog.current_database(),'CREATE')
    OR pg_catalog.has_database_privilege('hc_timeclock_identity_dev',pg_catalog.current_database(),'TEMP')
    OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n
      WHERE n.nspname NOT LIKE 'pg\_%' ESCAPE '\' AND n.nspname<>'information_schema'
        AND pg_catalog.has_schema_privilege('hc_timeclock_identity_dev',n.oid,'CREATE'))
    OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname NOT LIKE 'pg\_%' ESCAPE '\' AND n.nspname<>'information_schema'
        AND pg_catalog.has_schema_privilege('hc_timeclock_identity_dev',n.oid,'USAGE')
        AND pg_catalog.has_function_privilege('hc_timeclock_identity_dev',p.oid,'EXECUTE'))
    OR EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER')) p(privilege)
      WHERE c.relkind IN ('r','p','v','m','f') AND n.nspname NOT LIKE 'pg\_%' ESCAPE '\' AND n.nspname<>'information_schema'
        AND pg_catalog.has_table_privilege('hc_timeclock_identity_dev',c.oid,p.privilege))
  THEN RAISE EXCEPTION 'Restricted role has unexpected effective privileges; rollback and DBA review required';
  END IF;
END
$review$;
-- Separate approval required to activate login, issue credential, install secret
-- references, verify actual TLS/role/column/routine/ownership and enable listener.
-- No LOGIN, password, PUBLIC revocation or provider effect in this script.
COMMIT;
