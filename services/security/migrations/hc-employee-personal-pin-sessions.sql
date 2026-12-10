-- Additive, short-lived Employee Home re-verification records. Apply only
-- after the HC Secure production database and restricted role are provisioned.
CREATE TABLE IF NOT EXISTS hc_pin_admin.employee_personal_sessions (
  tenant text NOT NULL CHECK (tenant = 'hobby-corner'),
  token_digest char(64) NOT NULL CHECK (token_digest ~ '^[a-f0-9]{64}$'),
  employee_id varchar(19) NOT NULL CHECK (employee_id ~ '^[1-9][0-9]{0,18}$'),
  web_session_digest char(64) NOT NULL CHECK (web_session_digest ~ '^[a-f0-9]{64}$'),
  created_at bigint NOT NULL CHECK (created_at >= 0),
  expires_at bigint NOT NULL CHECK (expires_at > created_at AND expires_at - created_at <= 600000),
  revoked boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant, token_digest)
);

ALTER TABLE hc_pin_admin.employee_personal_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hc_pin_admin.employee_personal_sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hc_personal_session_tenant ON hc_pin_admin.employee_personal_sessions;
CREATE POLICY hc_personal_session_tenant ON hc_pin_admin.employee_personal_sessions
  TO hc_pin_control
  USING (tenant = 'hobby-corner')
  WITH CHECK (tenant = 'hobby-corner');
GRANT SELECT, INSERT, UPDATE ON hc_pin_admin.employee_personal_sessions TO hc_pin_control;
