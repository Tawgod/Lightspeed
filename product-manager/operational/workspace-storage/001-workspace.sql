-- Candidate migration: apply only through approved shared business DB migration owner.
-- No grants, credentials, vendor effects or changes to existing tables.
CREATE SCHEMA IF NOT EXISTS hc_edit_workspace;
CREATE TABLE hc_edit_workspace.projects (
 project_id text PRIMARY KEY, employee_id text NOT NULL, scope_id text NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 version bigint NOT NULL DEFAULT 1 CHECK(version > 0),
 state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','reviewing','committing','attention','complete','discarded')),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,employee_id,scope_id)
);
CREATE INDEX hc_edit_workspace_employee ON hc_edit_workspace.projects(employee_id,scope_id,updated_at DESC);
CREATE TABLE hc_edit_workspace.snapshots (
 project_id text NOT NULL REFERENCES hc_edit_workspace.projects(project_id),
 version bigint NOT NULL CHECK(version > 0), request_id text NOT NULL,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,version), UNIQUE(project_id,request_id)
);
-- Shared invoice source is a reference to the canonical Scanner/Purchasing record,
-- not another invoice database. Receipt and PO finality are independently verified.
-- Durable writer ledger is external to this schema; do not cascade-delete it.
