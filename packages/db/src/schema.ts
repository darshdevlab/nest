import { boolean, integer, jsonb, pgSchema, text, uniqueIndex } from "drizzle-orm/pg-core";

export const ctl = pgSchema("ctl");
export const staging = pgSchema("staging");
export const data = pgSchema("data");

export const users = ctl.table("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  name: text("name").notNull(),
  password: text("password").notNull(),
});

export const sessions = ctl.table("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  email: text("email").notNull(),
  name: text("name").notNull(),
});

export const systemFlags = ctl.table("system_flags", {
  id: text("id").primaryKey(),
  halt: boolean("halt").notNull().default(false),
});

export const integrations = ctl.table("integrations", {
  id: text("id").primaryKey(),
  app: text("app").notNull(),
  docsUrl: text("docs_url").notNull().default(""),
  status: text("status").notNull(),
  owner: text("owner").notNull(),
  lastSync: text("last_sync").notNull(),
  host: text("host").notNull(),
  activeVersionId: text("active_version_id"),
});

export const runs = ctl.table("runs", {
  id: text("id").primaryKey(),
  integrationId: text("integration_id").notNull(),
  state: text("state").notNull(),
  scenario: text("scenario").notNull(),
  mode: text("mode").notNull(),
  payload: jsonb("payload").notNull(),
});

export const connectorVersions = ctl.table(
  "connector_versions",
  {
    id: text("id").primaryKey(),
    integrationId: text("integration_id").notNull(),
    tag: text("tag").notNull(),
    active: boolean("active").notNull().default(false),
    plan: jsonb("plan").notNull(),
  },
  (table) => [uniqueIndex("connector_versions_integration_tag").on(table.integrationId, table.tag)],
);

export const auditEvents = ctl.table("audit_events", {
  id: text("id").primaryKey(),
  runId: text("run_id"),
  agent: text("agent").notNull(),
  model: text("model"),
  tool: text("tool"),
  args: jsonb("args").notNull(),
  decision: text("decision").notNull(),
  prevHash: text("prev_hash").notNull(),
  hash: text("hash").notNull(),
  costUsd: integer("cost_micro").notNull().default(0),
});

export const alerts = ctl.table("alerts", {
  id: text("id").primaryKey(),
  integrationId: text("integration_id"),
  message: text("message").notNull(),
  level: text("level").notNull(),
});

export const approvals = ctl.table("approvals", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  gate: text("gate").notNull(),
  decision: text("decision").notNull(),
  actor: text("actor").notNull(),
});

const recordColumns = {
  id: text("id").primaryKey(),
  integrationId: text("integration_id").notNull(),
  app: text("app").notNull(),
  user: text("user_email").notNull(),
  licence: text("licence").notNull(),
  lastActive: text("last_active").notNull(),
  usage: integer("usage").notNull(),
};

export const stagingRecords = staging.table("records", recordColumns);
export const dataRecords = data.table("records", recordColumns);
