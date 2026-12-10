-- Additive launch Owner session storage. Run only after reviewed admin schema,
-- isolated restore and exact control-role custody; never at application startup.
BEGIN;
DO $$BEGIN
 IF current_database()<>'hc_owner_stage_test' OR current_setting('server_version_num')::int NOT BETWEEN 180000 AND 189999
 OR to_regclass('hc_pin_admin.role_registry') IS NULL OR to_regclass('hc_pin_admin.enrollment_rate') IS NULL
 OR to_regclass('hc_pin_admin.owner_sessions') IS NOT NULL
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hc_pin_control' AND NOT rolcanlogin AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls)
 THEN RAISE EXCEPTION 'Unexpected Owner control target'; END IF;
END$$;
CREATE TABLE hc_pin_admin.owner_sessions(
 tenant text NOT NULL CHECK(tenant='hobby-corner'),
 token_digest text NOT NULL CHECK(token_digest~'^[a-f0-9]{64}$'),
 credential_binding text NOT NULL CHECK(credential_binding~'^[a-f0-9]{64}$'),
 created_at bigint NOT NULL, expires_at bigint NOT NULL CHECK(expires_at>created_at),
 revoked boolean NOT NULL DEFAULT false, PRIMARY KEY(tenant,token_digest));
ALTER TABLE hc_pin_admin.owner_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc_pin_admin.owner_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_tenant ON hc_pin_admin.owner_sessions TO hc_pin_control USING(tenant='hobby-corner') WITH CHECK(tenant='hobby-corner');
REVOKE ALL ON hc_pin_admin.owner_sessions FROM PUBLIC;
GRANT SELECT,INSERT ON hc_pin_admin.owner_sessions TO hc_pin_control;
GRANT UPDATE(revoked) ON hc_pin_admin.owner_sessions TO hc_pin_control;
COMMIT;
