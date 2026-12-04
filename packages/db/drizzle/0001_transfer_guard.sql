ALTER TABLE ctl.system_flags ADD COLUMN IF NOT EXISTS sample_version integer NOT NULL DEFAULT 0;
ALTER TABLE ctl.audit_events ADD COLUMN IF NOT EXISTS created_at text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS ctl.schema_version (
  id text PRIMARY KEY,
  version integer NOT NULL
);
CREATE INDEX IF NOT EXISTS integrations_user ON ctl.integrations (user_id);
CREATE INDEX IF NOT EXISTS runs_user_integration ON ctl.runs (user_id, integration_id);
CREATE INDEX IF NOT EXISTS run_messages_user_run ON ctl.run_messages (user_id, run_id, created_at);
CREATE INDEX IF NOT EXISTS alerts_user_created ON ctl.alerts (user_id, created_at);
CREATE INDEX IF NOT EXISTS audit_events_user ON ctl.audit_events (user_id);
CREATE INDEX IF NOT EXISTS api_tokens_user_host_lookup ON ctl.api_tokens (user_id, host);
