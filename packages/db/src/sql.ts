/** DDL shared by pglite tests and a fresh Neon database. */
export const SCHEMA_SQL = `
CREATE SCHEMA IF NOT EXISTS ctl;
CREATE SCHEMA IF NOT EXISTS staging;
CREATE SCHEMA IF NOT EXISTS data;

CREATE TABLE IF NOT EXISTS ctl.users (
  id text PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL,
  password text NOT NULL
);
CREATE TABLE IF NOT EXISTS ctl.sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  email text NOT NULL,
  name text NOT NULL
);
CREATE TABLE IF NOT EXISTS ctl.system_flags (
  id text PRIMARY KEY,
  halt boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS ctl.integrations (
  id text PRIMARY KEY,
  app text NOT NULL,
  docs_url text NOT NULL DEFAULT '',
  status text NOT NULL,
  owner text NOT NULL,
  last_sync text NOT NULL,
  host text NOT NULL,
  active_version_id text
);
CREATE TABLE IF NOT EXISTS ctl.runs (
  id text PRIMARY KEY,
  integration_id text NOT NULL,
  state text NOT NULL,
  scenario text NOT NULL,
  mode text NOT NULL,
  payload jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS ctl.connector_versions (
  id text PRIMARY KEY,
  integration_id text NOT NULL,
  tag text NOT NULL,
  active boolean NOT NULL DEFAULT false,
  plan jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS ctl.audit_events (
  id text PRIMARY KEY,
  run_id text,
  agent text NOT NULL,
  model text,
  tool text,
  args jsonb NOT NULL,
  decision text NOT NULL,
  prev_hash text NOT NULL,
  hash text NOT NULL,
  cost_micro integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ctl.alerts (
  id text PRIMARY KEY,
  integration_id text,
  message text NOT NULL,
  level text NOT NULL
);
CREATE TABLE IF NOT EXISTS ctl.approvals (
  id text PRIMARY KEY,
  run_id text NOT NULL,
  gate text NOT NULL,
  decision text NOT NULL,
  actor text NOT NULL
);
CREATE TABLE IF NOT EXISTS staging.records (
  id text PRIMARY KEY,
  integration_id text NOT NULL,
  app text NOT NULL,
  user_email text NOT NULL,
  licence text NOT NULL,
  last_active text NOT NULL,
  usage integer NOT NULL
);
CREATE TABLE IF NOT EXISTS data.records (
  id text PRIMARY KEY,
  integration_id text NOT NULL,
  app text NOT NULL,
  user_email text NOT NULL,
  licence text NOT NULL,
  last_active text NOT NULL,
  usage integer NOT NULL
);
`;

export const AUDIT_TRIGGER_SQL = `
CREATE OR REPLACE FUNCTION ctl.audit_no_mutate() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ctl.audit_events is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_no_update ON ctl.audit_events;
CREATE TRIGGER audit_no_update
  BEFORE UPDATE OR DELETE ON ctl.audit_events
  FOR EACH ROW EXECUTE FUNCTION ctl.audit_no_mutate();
`;
