-- Apply in the existing approved staging schema/connection as the migration owner.
-- The application role needs SELECT, INSERT and UPDATE only on this table.
CREATE TABLE IF NOT EXISTS hc_product_edit_projects (
    scope text NOT NULL,
    project_id uuid NOT NULL,
    employee_id text NOT NULL,
    source_kind text NOT NULL CHECK (source_kind IN ('catalog', 'po', 'invoice')),
    source_ref text NOT NULL,
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'pending', 'verified')),
    payload jsonb,
    request_id uuid,
    receipt_ref text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (scope, project_id),
    UNIQUE (scope, employee_id, source_kind, source_ref),
    UNIQUE (scope, request_id),
    CHECK (
      (state = 'draft' AND payload IS NOT NULL AND request_id IS NULL AND receipt_ref IS NULL) OR
      (state = 'pending' AND payload IS NOT NULL AND request_id IS NOT NULL AND receipt_ref IS NULL) OR
      (state = 'verified' AND payload IS NULL AND request_id IS NOT NULL AND receipt_ref IS NOT NULL)
    )
);
CREATE INDEX IF NOT EXISTS hc_product_edit_projects_resume
    ON hc_product_edit_projects (scope, employee_id, updated_at DESC, project_id DESC);
