-- REVIEW ONLY. Additive administration metadata for the existing PIN registry.
-- No changes to live admission/session schemas, runtime roles or catalog pins.
-- Run only in a disposable PG18 fixture until custody and backup are approved.
BEGIN;
DO $$BEGIN
 IF current_database()<>'hc_owner_stage_test' OR current_setting('server_version_num')::int NOT BETWEEN 180000 AND 189999
 OR to_regclass('hc_pin_admission.devices') IS NULL OR to_regclass('hc_pin_session.sessions') IS NULL
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hc_pin_control')
 OR to_regnamespace('hc_pin_admin') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected admin migration target'; END IF;
END$$;
CREATE SCHEMA hc_pin_admin;
REVOKE ALL ON SCHEMA hc_pin_admin FROM PUBLIC;
CREATE TABLE hc_pin_admin.device_requests(
 tenant text NOT NULL CHECK(tenant='hobby-corner'), request_id uuid NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint~'^[a-f0-9]{64}$'),
 site text NOT NULL CHECK(site IN ('store','home')), label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 created_at bigint NOT NULL, expires_at bigint NOT NULL CHECK(expires_at>created_at),
 status text NOT NULL CHECK(status IN ('pending','approved','denied')),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 PRIMARY KEY(tenant,request_id), UNIQUE(tenant,fingerprint));
CREATE INDEX hc_pin_admin_pending ON hc_pin_admin.device_requests(tenant,status,expires_at);
CREATE TABLE hc_pin_admin.device_labels(
 tenant text NOT NULL CHECK(tenant='hobby-corner'), site text NOT NULL CHECK(site IN ('store','home')),
 device text NOT NULL, generation text NOT NULL, label text NOT NULL CHECK(length(label) BETWEEN 1 AND 80),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0), PRIMARY KEY(tenant,site,device,generation));
CREATE TABLE hc_pin_admin.device_previews(
 tenant text NOT NULL CHECK(tenant='hobby-corner'), preview_id uuid NOT NULL,
 actor text NOT NULL, binding_digest text NOT NULL CHECK(binding_digest~'^[a-f0-9]{64}$'),
 intent jsonb NOT NULL, expires_at bigint NOT NULL, PRIMARY KEY(tenant,preview_id));
CREATE TABLE hc_pin_admin.device_audit(
 tenant text NOT NULL CHECK(tenant='hobby-corner'), change_id uuid NOT NULL,
 actor text NOT NULL, operation text NOT NULL CHECK(operation IN ('approve','deny','rename','revoke')),
 target text NOT NULL, intent_digest text NOT NULL CHECK(intent_digest~'^[a-f0-9]{64}$'),
 reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 250), at_ms bigint NOT NULL,
 result jsonb NOT NULL, PRIMARY KEY(tenant,change_id));
-- Durable publication receipts for the existing resolved session policy.
-- Role definitions/assignments will be supplied by the approved role owner.
CREATE TABLE hc_pin_admin.role_publications(
 tenant text NOT NULL CHECK(tenant='hobby-corner'), change_id uuid NOT NULL,
 actor text NOT NULL, binding_digest text NOT NULL CHECK(binding_digest~'^[a-f0-9]{64}$'),
 preview_id uuid NOT NULL, reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 250),
 at_ms bigint NOT NULL, result jsonb NOT NULL, PRIMARY KEY(tenant,change_id),
 UNIQUE(tenant,preview_id));
CREATE TABLE hc_pin_admin.enrollment_rate(
 tenant text NOT NULL CHECK(tenant='hobby-corner'), bucket text NOT NULL,
 window_start bigint NOT NULL, attempts int NOT NULL CHECK(attempts>0), PRIMARY KEY(tenant,bucket,window_start));
CREATE TABLE hc_pin_admin.role_registry(
 tenant text PRIMARY KEY CHECK(tenant='hobby-corner'), revision uuid NOT NULL, document jsonb NOT NULL);
CREATE TABLE hc_pin_admin.role_previews(
 tenant text NOT NULL CHECK(tenant='hobby-corner'), preview_id uuid NOT NULL,
 actor text NOT NULL, binding_digest text NOT NULL CHECK(binding_digest~'^[a-f0-9]{64}$'),
 expires_at bigint NOT NULL, intent jsonb NOT NULL, plan jsonb NOT NULL, PRIMARY KEY(tenant,preview_id));
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['device_requests','device_labels','device_previews','device_audit','role_publications','enrollment_rate','role_registry','role_previews'] LOOP
 EXECUTE format('ALTER TABLE hc_pin_admin.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE hc_pin_admin.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY admin_tenant ON hc_pin_admin.%I TO hc_pin_control USING (tenant=''hobby-corner'') WITH CHECK (tenant=''hobby-corner'')',t);
 END LOOP;
END$$;
GRANT USAGE ON SCHEMA hc_pin_admin TO hc_pin_control;
GRANT SELECT,INSERT ON hc_pin_admin.device_requests,hc_pin_admin.device_labels,hc_pin_admin.device_previews,hc_pin_admin.device_audit,hc_pin_admin.role_publications,hc_pin_admin.role_previews,hc_pin_admin.role_registry,hc_pin_admin.enrollment_rate TO hc_pin_control;
GRANT UPDATE(revision,document) ON hc_pin_admin.role_registry TO hc_pin_control;
GRANT UPDATE(attempts),DELETE ON hc_pin_admin.enrollment_rate TO hc_pin_control;
GRANT UPDATE(status,revision) ON hc_pin_admin.device_requests TO hc_pin_control;
GRANT UPDATE(label,revision) ON hc_pin_admin.device_labels TO hc_pin_control;
-- Existing control role remains NOLOGIN; no new credentials or direct Web grants.
-- Do not grant either PIN runtime role access to this schema.
COMMIT;
