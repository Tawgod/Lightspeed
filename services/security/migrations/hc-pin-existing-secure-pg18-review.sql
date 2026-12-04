-- REVIEW ONLY: run once by authorized HC Secure DBA in the EXISTING private PG18
-- database hc_owner_stage_test, after independently verified backup/restore,
-- catalog isolation review and protected-resource approval. No startup DDL.
-- No legacy schema, data, roles, Bot database or credentials are modified.
BEGIN;
DO $$BEGIN
 IF current_database()<>'hc_owner_stage_test' OR current_setting('server_version_num')::int NOT BETWEEN 180000 AND 189999
 OR to_regnamespace('hc_pin_session') IS NOT NULL OR to_regnamespace('hc_pin_admission') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('hc_pin_session_runtime','hc_pin_admission_runtime','hc_pin_control'))
 THEN RAISE EXCEPTION 'Wrong or nonempty PIN target'; END IF;
END$$;
CREATE ROLE hc_pin_session_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE hc_pin_admission_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE hc_pin_control NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT CONNECT ON DATABASE hc_owner_stage_test TO hc_pin_session_runtime,hc_pin_admission_runtime,hc_pin_control;
CREATE SCHEMA hc_pin_session;
CREATE SCHEMA hc_pin_admission;
REVOKE ALL ON SCHEMA hc_pin_session,hc_pin_admission FROM PUBLIC;
CREATE TABLE hc_pin_session.settings(tenant text PRIMARY KEY CHECK(tenant='hobby-corner'),version bigint NOT NULL CHECK(version>=0),idle_ms bigint NOT NULL CHECK(idle_ms BETWEEN 1000 AND 28800000));
CREATE TABLE hc_pin_session.state(tenant text NOT NULL CHECK(tenant='hobby-corner'),employee text NOT NULL CHECK(employee~'^[1-9][0-9]{0,18}$'),version bigint NOT NULL CHECK(version>0),status text NOT NULL CHECK(status IN ('ACTIVE','INACTIVE')),generation text NOT NULL,policy jsonb NOT NULL,employment_version bigint NOT NULL DEFAULT 0 CHECK(employment_version>=0),employment_hold boolean NOT NULL DEFAULT false,employment_fence uuid,employment_expected bigint,PRIMARY KEY(tenant,employee));
CREATE TABLE hc_pin_session.revisions(tenant text NOT NULL CHECK(tenant='hobby-corner'),employee text NOT NULL,kind text NOT NULL CHECK(kind IN ('employment','permission')),value text NOT NULL,PRIMARY KEY(tenant,employee,kind,value));
CREATE TABLE hc_pin_session.sessions(tenant text NOT NULL CHECK(tenant='hobby-corner'),key text NOT NULL CHECK(key~'^[a-f0-9]{64}$'),employee text NOT NULL,scope jsonb NOT NULL,generation text NOT NULL,policy jsonb NOT NULL,created bigint NOT NULL,last_activity bigint NOT NULL,idle_until bigint NOT NULL,expires bigint NOT NULL,revision bigint NOT NULL CHECK(revision>=0),revoked boolean NOT NULL,PRIMARY KEY(tenant,key),CHECK(created<=last_activity AND last_activity<=idle_until AND idle_until<=expires));
CREATE INDEX hc_pin_session_employee ON hc_pin_session.sessions(tenant,employee);
CREATE TABLE hc_pin_session.employment_receipts(tenant text NOT NULL CHECK(tenant='hobby-corner'),event_id uuid NOT NULL,employee text NOT NULL,change_version bigint NOT NULL,event jsonb NOT NULL,PRIMARY KEY(tenant,event_id),UNIQUE(tenant,employee,change_version));
CREATE FUNCTION hc_pin_session.fence_write() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain PIN security records; reviewed retention required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('hc.secure.session/1:'||NEW.tenant,0::bigint));
 IF TG_OP='UPDATE' AND NEW.tenant IS DISTINCT FROM OLD.tenant THEN RAISE EXCEPTION 'Immutable tenant'; END IF;
 IF TG_TABLE_NAME='sessions' THEN
  IF TG_OP='INSERT' AND (NEW.revision<>0 OR NEW.revoked OR NEW.last_activity<>NEW.created) THEN RAISE EXCEPTION 'Invalid session insert'; END IF;
  IF TG_OP='UPDATE' AND ((NEW.key,NEW.employee,NEW.scope,NEW.generation,NEW.policy,NEW.created,NEW.expires) IS DISTINCT FROM (OLD.key,OLD.employee,OLD.scope,OLD.generation,OLD.policy,OLD.created,OLD.expires) OR NEW.revision<>OLD.revision+1 OR NEW.last_activity<OLD.last_activity OR (OLD.revoked AND NOT NEW.revoked)) THEN RAISE EXCEPTION 'Invalid session transition'; END IF;
 ELSIF TG_OP='UPDATE' AND TG_TABLE_NAME IN ('revisions','employment_receipts') THEN RAISE EXCEPTION 'Immutable receipt';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hc_pin_session.fence_write() FROM PUBLIC;
-- Owners must also acquire the same tenant advisory lock BEFORE any multi-row
-- control transaction; triggers are a database backstop, not a lock-order waiver.
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['settings','state','revisions','sessions','employment_receipts'] LOOP
 EXECUTE format('ALTER TABLE hc_pin_session.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE hc_pin_session.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY pin_tenant ON hc_pin_session.%I TO hc_pin_session_runtime,hc_pin_control USING (tenant=''hobby-corner'') WITH CHECK (tenant=''hobby-corner'')',t);
 EXECUTE format('CREATE TRIGGER pin_fence BEFORE INSERT OR UPDATE OR DELETE ON hc_pin_session.%I FOR EACH ROW EXECUTE FUNCTION hc_pin_session.fence_write()',t);
 END LOOP;
END$$;
GRANT USAGE ON SCHEMA hc_pin_session TO hc_pin_session_runtime;
GRANT SELECT ON hc_pin_session.settings,hc_pin_session.state,hc_pin_session.sessions TO hc_pin_session_runtime;
GRANT INSERT ON hc_pin_session.sessions TO hc_pin_session_runtime;
GRANT UPDATE(last_activity,idle_until,revision,revoked) ON hc_pin_session.sessions TO hc_pin_session_runtime;
CREATE TABLE hc_pin_admission.devices(tenant text NOT NULL CHECK(tenant='hobby-corner'),fingerprint text NOT NULL CHECK(fingerprint~'^[a-f0-9]{64}$'),site text NOT NULL CHECK(site IN ('store','home')),device text NOT NULL,generation text NOT NULL,active boolean NOT NULL DEFAULT false,not_after bigint NOT NULL CHECK(not_after>0),PRIMARY KEY(tenant,fingerprint),UNIQUE(tenant,site,device,generation));
CREATE UNIQUE INDEX hc_pin_one_active_device ON hc_pin_admission.devices(tenant,site,device) WHERE active;
CREATE TABLE hc_pin_admission.links(tenant text NOT NULL CHECK(tenant='hobby-corner'),link_id text NOT NULL CHECK(link_id IN ('hc-timcorp-web','hc-web-secure','hc-timcorp-secure','hc-secure-orders','hc-orders-secure')),kid text NOT NULL,active boolean NOT NULL DEFAULT false,PRIMARY KEY(tenant,link_id,kid));
CREATE UNIQUE INDEX hc_pin_one_active_key ON hc_pin_admission.links(tenant,link_id) WHERE active;
CREATE TABLE hc_pin_admission.nonces(tenant text NOT NULL CHECK(tenant='hobby-corner'),namespace text NOT NULL CHECK(namespace IN ('hc-timcorp-web','hc-web-secure','hc-timcorp-secure','hc-secure-orders','hc-orders-secure','hc-gateway-proof')),request_id text NOT NULL CHECK(request_id~'^[a-f0-9]{32}$'),expires_at bigint NOT NULL CHECK(expires_at>0),PRIMARY KEY(tenant,namespace,request_id));
CREATE INDEX hc_pin_nonce_expiry ON hc_pin_admission.nonces(expires_at);
DO $$DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['devices','links','nonces'] LOOP
 EXECUTE format('ALTER TABLE hc_pin_admission.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE hc_pin_admission.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY pin_tenant ON hc_pin_admission.%I TO hc_pin_admission_runtime,hc_pin_control USING (tenant=''hobby-corner'') WITH CHECK (tenant=''hobby-corner'')',t);
 END LOOP;
END$$;
GRANT USAGE ON SCHEMA hc_pin_admission TO hc_pin_admission_runtime;
GRANT SELECT ON hc_pin_admission.devices,hc_pin_admission.links TO hc_pin_admission_runtime;
GRANT INSERT ON hc_pin_admission.nonces TO hc_pin_admission_runtime;
GRANT USAGE ON SCHEMA hc_pin_session,hc_pin_admission TO hc_pin_control;
GRANT SELECT,INSERT,UPDATE ON hc_pin_session.settings,hc_pin_session.state TO hc_pin_control;
GRANT SELECT,INSERT ON hc_pin_session.revisions,hc_pin_session.employment_receipts TO hc_pin_control;
GRANT SELECT ON hc_pin_session.sessions TO hc_pin_control;
GRANT UPDATE(last_activity,idle_until,revision,revoked) ON hc_pin_session.sessions TO hc_pin_control;
GRANT SELECT,INSERT,UPDATE ON hc_pin_admission.devices,hc_pin_admission.links TO hc_pin_control;
-- Nonce retention is a separate reviewed custodian task; no runtime DELETE.
-- Intentionally NO device, link, employee, policy, idle setting or credential rows.
-- Review actual grants including inherited PUBLIC privileges. If isolation
-- fails, do NOT alter legacy roles or database privileges automatically.
COMMIT;
