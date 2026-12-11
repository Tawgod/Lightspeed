\set ON_ERROR_STOP on
\getenv db_owner_password POSTGRES_PASSWORD
\getenv app_password HC_PRODUCT_EDIT_APP_PASSWORD
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(22710, 1);
ALTER ROLE hc_product_edit_owner PASSWORD :'db_owner_password';
DO $roles$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'hc_product_edit_app') THEN
        CREATE ROLE hc_product_edit_app LOGIN;
    END IF;
END;
$roles$;
ALTER ROLE hc_product_edit_app WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_password';
REVOKE ALL ON DATABASE hc_product_edit FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE hc_product_edit TO hc_product_edit_app;
GRANT USAGE ON SCHEMA public TO hc_product_edit_app;
\ir schema.sql
GRANT SELECT, INSERT, UPDATE ON TABLE public.hc_product_edit_projects TO hc_product_edit_app;
COMMIT;
