-- Structural and privilege checks only. No grants or data updates.
DO $check$
DECLARE r record; t text;
BEGIN
 IF current_database()<>'hc_owner_stage_test' OR current_setting('server_version_num')::int NOT BETWEEN 180000 AND 189999
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='hc_pin_control' AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AND NOT rolbypassrls)
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='hc_pin_control')
 OR has_database_privilege('hc_pin_control',current_database(),'CREATE,TEMP')
 OR has_schema_privilege('hc_pin_control','public','CREATE')
 THEN RAISE EXCEPTION 'Control identity or privilege mismatch'; END IF;
 FOREACH t IN ARRAY ARRAY['device_requests','device_labels','device_previews','device_audit','role_publications','enrollment_rate','role_registry','role_previews','owner_sessions','employee_personal_sessions'] LOOP
   IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='hc_pin_admin' AND c.relname=t AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner<>(SELECT oid FROM pg_roles WHERE rolname='hc_pin_control'))
   OR NOT has_table_privilege('hc_pin_control','hc_pin_admin.'||t,'SELECT')
   OR has_table_privilege('hc_pin_admission_runtime','hc_pin_admin.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('hc_pin_admission_runtime','hc_pin_admin.'||t,'SELECT,INSERT,UPDATE,REFERENCES')
   OR has_table_privilege('hc_pin_session_runtime','hc_pin_admin.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege('hc_pin_session_runtime','hc_pin_admin.'||t,'SELECT,INSERT,UPDATE,REFERENCES')
   THEN RAISE EXCEPTION 'Admin table isolation mismatch'; END IF;
 END LOOP;
 IF has_schema_privilege('hc_pin_session_runtime','hc_pin_admin','USAGE,CREATE') OR has_schema_privilege('hc_pin_admission_runtime','hc_pin_admin','USAGE,CREATE') OR NOT has_schema_privilege('hc_pin_control','hc_pin_admin','USAGE') OR has_schema_privilege('hc_pin_control','hc_pin_admin','CREATE')
 THEN RAISE EXCEPTION 'Admin schema isolation mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND left(n.nspname,3)<>'pg_' AND has_schema_privilege('hc_pin_control',n.oid,'CREATE'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('information_schema','hc_pin_session','hc_pin_admission','hc_pin_admin') AND left(n.nspname,3)<>'pg_' AND CASE WHEN c.relkind='S' THEN has_sequence_privilege('hc_pin_control',c.oid,'USAGE,SELECT,UPDATE') WHEN c.relkind IN ('r','p','v','m','f') THEN has_table_privilege('hc_pin_control',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege('hc_pin_control',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') ELSE false END)
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname<>'information_schema' AND left(n.nspname,3)<>'pg_' AND has_function_privilege('hc_pin_control',p.oid,'EXECUTE') AND NOT(n.nspname='public' AND p.proname IN ('hc_admin_auth_event_append_only','hc_passkey_audit_append_only','hc_staff_recovery_append_only','hc_first_owner_activation_events_immutable') AND p.prokind='f' AND p.prorettype='pg_catalog.trigger'::regtype AND p.pronargs=0 AND NOT p.prosecdef AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')))
 THEN RAISE EXCEPTION 'Unexpected control access outside security schemas'; END IF;
END $check$;
