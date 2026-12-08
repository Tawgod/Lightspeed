-- Shared M7/M8 remote ledger operational candidate. Explicit reviewed migration only.
-- The existing Phase 1 tables and frozen M7/M8 transaction engines are unchanged.
CREATE SCHEMA IF NOT EXISTS hc_shared_writer;
CREATE TABLE IF NOT EXISTS hc_shared_writer.commands (
 tenant text NOT NULL, key text NOT NULL, digest text NOT NULL, approval_digest text NOT NULL,
 target_identity text NOT NULL, predecessor text,
 state text NOT NULL CHECK (state IN ('reserved','dispatching','blocked','unknown','verified')),
 event_id uuid UNIQUE, receipt jsonb, acknowledgement jsonb, PRIMARY KEY(tenant,key),
 CHECK(state <> 'verified' OR (event_id IS NOT NULL AND receipt IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS hc_shared_writer.reservations (
 tenant text NOT NULL, identity text NOT NULL, key text NOT NULL,
 PRIMARY KEY(tenant,identity), FOREIGN KEY(tenant,key) REFERENCES hc_shared_writer.commands(tenant,key)
);
CREATE TABLE IF NOT EXISTS hc_shared_writer.audit (
 event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 occurred_at timestamptz NOT NULL DEFAULT now(), record jsonb NOT NULL
);
CREATE OR REPLACE FUNCTION hc_shared_writer.immutable_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Shared writer audit is append only'; END;
$$;
DROP TRIGGER IF EXISTS immutable_audit ON hc_shared_writer.audit;
CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE OR TRUNCATE ON hc_shared_writer.audit
 FOR EACH STATEMENT EXECUTE FUNCTION hc_shared_writer.immutable_audit();
-- Role grants and schema installation remain separate commissioning operations.

-- Immutable independently reviewed M12 originals, in the SAME shared ledger.
-- This is an additive migration candidate; no grants or production install.
CREATE TABLE IF NOT EXISTS hc_shared_writer.catalog_originals (
 tenant text NOT NULL, key text NOT NULL, actor_id text NOT NULL,
 execution_digest text NOT NULL CHECK(execution_digest ~ '^[a-f0-9]{64}$'),
 original_digest text NOT NULL CHECK(original_digest ~ '^[a-f0-9]{64}$'),
 original jsonb NOT NULL,
 staged_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant,key)
);
DROP TRIGGER IF EXISTS immutable_catalog_originals ON hc_shared_writer.catalog_originals;
CREATE TRIGGER immutable_catalog_originals BEFORE UPDATE OR DELETE OR TRUNCATE ON hc_shared_writer.catalog_originals
 FOR EACH STATEMENT EXECUTE FUNCTION hc_shared_writer.immutable_audit();
