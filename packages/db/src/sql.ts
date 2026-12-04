/** Bump when schemaStatements gains a change that existing databases must apply once. */
export const SCHEMA_VERSION = 1;

/** DDL shared by pglite tests and a fresh Neon database. No seed rows. */
export const SCHEMA_SQL = `
CREATE SCHEMA IF NOT EXISTS ctl;
CREATE SCHEMA IF NOT EXISTS staging;
CREATE SCHEMA IF NOT EXISTS data;

CREATE TABLE IF NOT EXISTS ctl.schema_migrations (
  id text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  email_verified boolean NOT NULL,
  image text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS "session" (
  id text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  ip_address text,
  user_agent text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS "account" (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS "verification" (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz,
  updated_at timestamptz
);

CREATE TABLE IF NOT EXISTS ctl.organizations (
  id text PRIMARY KEY,
  name text NOT NULL,
  domain text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS ctl.memberships (
  user_id text PRIMARY KEY,
  organization_id text NOT NULL REFERENCES ctl.organizations(id),
  role text NOT NULL
);
CREATE TABLE IF NOT EXISTS ctl.system_flags (
  id text PRIMARY KEY,
  halt boolean NOT NULL DEFAULT false,
  review text NOT NULL DEFAULT 'always'
);
CREATE TABLE IF NOT EXISTS ctl.integrations (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  app text NOT NULL,
  docs_url text NOT NULL DEFAULT '',
  status text NOT NULL,
  owner text NOT NULL,
  last_sync text,
  host text NOT NULL,
  active_version_id text
);
CREATE TABLE IF NOT EXISTS ctl.runs (
  id text PRIMARY KEY,
  user_id text NOT NULL,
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
  plan jsonb NOT NULL,
  UNIQUE (integration_id, tag)
);
CREATE TABLE IF NOT EXISTS ctl.audit_events (
  id text PRIMARY KEY,
  user_id text NOT NULL,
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
  user_id text NOT NULL,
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
CREATE TABLE IF NOT EXISTS ctl.api_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  host text NOT NULL,
  ciphertext text NOT NULL,
  hint text NOT NULL,
  UNIQUE (user_id, host)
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

export function schemaStatements(): string[] {
  const statements = SCHEMA_SQL.split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
  return [
    ...statements,
    `CREATE OR REPLACE FUNCTION ctl.audit_no_mutate() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ctl.audit_events is append-only';
END;
$$ LANGUAGE plpgsql`,
    `DROP TRIGGER IF EXISTS audit_no_update ON ctl.audit_events`,
    `CREATE TRIGGER audit_no_update
  BEFORE UPDATE OR DELETE ON ctl.audit_events
  FOR EACH ROW EXECUTE FUNCTION ctl.audit_no_mutate()`,
    `ALTER TABLE ctl.system_flags ADD COLUMN IF NOT EXISTS review text NOT NULL DEFAULT 'always'`,
    `ALTER TABLE ctl.system_flags ADD COLUMN IF NOT EXISTS review_chosen boolean NOT NULL DEFAULT false`,
    `UPDATE ctl.system_flags SET review = 'always', review_chosen = true WHERE review_chosen = false`,
    `CREATE TABLE IF NOT EXISTS ctl.provider_keys (
  user_id text PRIMARY KEY,
  ciphertext text NOT NULL,
  hint text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS ctl.spend_lines (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  integration_id text NOT NULL,
  run_id text NOT NULL,
  agent text NOT NULL,
  duration_ms integer NOT NULL,
  tokens_in integer NOT NULL,
  tokens_out integer NOT NULL,
  cost_micro integer NOT NULL,
  simulated boolean NOT NULL DEFAULT false,
  created_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS ctl.agent_memories (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  agent text NOT NULL,
  integration_id text,
  run_id text,
  body text NOT NULL,
  created_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS ctl.agent_lessons (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  agent text NOT NULL,
  integration_id text,
  run_id text,
  problem text NOT NULL,
  fix text NOT NULL,
  rule text NOT NULL,
  created_at text NOT NULL
)`,
    `CREATE TABLE IF NOT EXISTS ctl.agent_decisions (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  agent text NOT NULL,
  integration_id text,
  run_id text,
  decision text NOT NULL,
  reason text NOT NULL,
  created_at text NOT NULL
)`,
    `ALTER TABLE ctl.system_flags ADD COLUMN IF NOT EXISTS tour_completed boolean NOT NULL DEFAULT false`,
    `ALTER TABLE ctl.system_flags ADD COLUMN IF NOT EXISTS simulation boolean NOT NULL DEFAULT true`,
    `ALTER TABLE ctl.alerts ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'info'`,
    `ALTER TABLE ctl.alerts ADD COLUMN IF NOT EXISTS read boolean NOT NULL DEFAULT false`,
    `ALTER TABLE ctl.alerts ADD COLUMN IF NOT EXISTS created_at text NOT NULL DEFAULT ''`,
    `CREATE TABLE IF NOT EXISTS ctl.run_messages (
  id text PRIMARY KEY,
  run_id text NOT NULL,
  user_id text NOT NULL,
  role text NOT NULL,
  agent text,
  body text NOT NULL,
  kind text NOT NULL DEFAULT 'text',
  simulated boolean NOT NULL DEFAULT false,
  created_at text NOT NULL
)`,
    `ALTER TABLE ctl.run_messages ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'text'`,
    `ALTER TABLE ctl.integrations ADD COLUMN IF NOT EXISTS sample boolean NOT NULL DEFAULT false`,
    `ALTER TABLE ctl.integrations ADD COLUMN IF NOT EXISTS name text NOT NULL DEFAULT ''`,
    `UPDATE ctl.integrations SET name = app WHERE name = ''`,
    `ALTER TABLE ctl.system_flags ADD COLUMN IF NOT EXISTS sample_hidden boolean NOT NULL DEFAULT false`,
    `ALTER TABLE ctl.system_flags ADD COLUMN IF NOT EXISTS sample_version integer NOT NULL DEFAULT 0`,
    `ALTER TABLE ctl.audit_events ADD COLUMN IF NOT EXISTS created_at text NOT NULL DEFAULT ''`,
    `CREATE TABLE IF NOT EXISTS ctl.schema_version (
  id text PRIMARY KEY,
  version integer NOT NULL
)`,
    `CREATE INDEX IF NOT EXISTS integrations_user ON ctl.integrations (user_id)`,
    `CREATE INDEX IF NOT EXISTS runs_user_integration ON ctl.runs (user_id, integration_id)`,
    `CREATE INDEX IF NOT EXISTS run_messages_user_run ON ctl.run_messages (user_id, run_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS alerts_user_created ON ctl.alerts (user_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS audit_events_user ON ctl.audit_events (user_id)`,
    `CREATE INDEX IF NOT EXISTS api_tokens_user_host_lookup ON ctl.api_tokens (user_id, host)`,
    `CREATE TABLE IF NOT EXISTS ctl.budgets (
  user_id text PRIMARY KEY,
  run_cap_micro integer NOT NULL DEFAULT 2500000,
  agents jsonb NOT NULL DEFAULT '{}'::jsonb
)`,
    `DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ctl.schema_migrations WHERE id = 'purge-calendly-dummy-1') THEN
    ALTER TABLE ctl.audit_events DISABLE TRIGGER audit_no_update;
    DELETE FROM ctl.audit_events WHERE decision = 'simulated-run';
    DELETE FROM ctl.audit_events WHERE run_id IN (
      SELECT id FROM ctl.runs WHERE integration_id IN (
        SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false
      )
    );
    ALTER TABLE ctl.audit_events ENABLE TRIGGER audit_no_update;
    DELETE FROM ctl.alerts WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM ctl.spend_lines WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM ctl.run_messages WHERE run_id IN (
      SELECT id FROM ctl.runs WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false)
    );
    DELETE FROM ctl.connector_versions WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM ctl.agent_memories WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM ctl.agent_lessons WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM ctl.agent_decisions WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM data.records WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM staging.records WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM ctl.runs WHERE integration_id IN (SELECT id FROM ctl.integrations WHERE app = 'Calendly' AND sample = false);
    DELETE FROM ctl.integrations WHERE app = 'Calendly' AND sample = false;
    INSERT INTO ctl.schema_migrations (id) VALUES ('purge-calendly-dummy-1');
  END IF;
END $$`,
  ];
}
