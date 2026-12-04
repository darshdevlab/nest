import { boolean, integer, jsonb, pgSchema, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const ctl = pgSchema("ctl");
export const staging = pgSchema("staging");
export const data = pgSchema("data");

export const authUser = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull(),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const authSession = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull(),
});

export const authAccount = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true, mode: "date" }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true, mode: "date" }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const authVerification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }),
});

export const organizations = ctl.table("organizations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  domain: text("domain").notNull().unique(),
});

export const memberships = ctl.table("memberships", {
  userId: text("user_id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  role: text("role").notNull(),
});

export const systemFlags = ctl.table("system_flags", {
  id: text("id").primaryKey(),
  halt: boolean("halt").notNull().default(false),
  review: text("review").notNull().default("always"),
  reviewChosen: boolean("review_chosen").notNull().default(false),
  tourCompleted: boolean("tour_completed").notNull().default(false),
  simulation: boolean("simulation").notNull().default(true),
  sampleHidden: boolean("sample_hidden").notNull().default(false),
  sampleVersion: integer("sample_version").notNull().default(0),
});

export const integrations = ctl.table("integrations", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  app: text("app").notNull(),
  name: text("name").notNull().default(""),
  docsUrl: text("docs_url").notNull().default(""),
  status: text("status").notNull(),
  owner: text("owner").notNull(),
  lastSync: text("last_sync"),
  host: text("host").notNull(),
  activeVersionId: text("active_version_id"),
  sample: boolean("sample").notNull().default(false),
});

export const runMessages = ctl.table("run_messages", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  userId: text("user_id").notNull(),
  role: text("role").notNull(),
  agent: text("agent"),
  body: text("body").notNull(),
  kind: text("kind").notNull().default("text"),
  simulated: boolean("simulated").notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const runs = ctl.table("runs", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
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
  userId: text("user_id").notNull(),
  runId: text("run_id"),
  agent: text("agent").notNull(),
  model: text("model"),
  tool: text("tool"),
  args: jsonb("args").notNull(),
  decision: text("decision").notNull(),
  prevHash: text("prev_hash").notNull(),
  hash: text("hash").notNull(),
  costUsd: integer("cost_micro").notNull().default(0),
  createdAt: text("created_at").notNull().default(""),
});

export const alerts = ctl.table("alerts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  integrationId: text("integration_id"),
  message: text("message").notNull(),
  level: text("level").notNull(),
  kind: text("kind").notNull().default("info"),
  read: boolean("read").notNull().default(false),
  createdAt: text("created_at").notNull().default(""),
});

export const approvals = ctl.table("approvals", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull(),
  gate: text("gate").notNull(),
  decision: text("decision").notNull(),
  actor: text("actor").notNull(),
});

export const apiTokens = ctl.table(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    host: text("host").notNull(),
    ciphertext: text("ciphertext").notNull(),
    hint: text("hint").notNull(),
  },
  (table) => [uniqueIndex("api_tokens_user_host").on(table.userId, table.host)],
);

const recordColumns = {
  id: text("id").primaryKey(),
  integrationId: text("integration_id").notNull(),
  app: text("app").notNull(),
  user: text("user_email").notNull(),
  licence: text("licence").notNull(),
  lastActive: text("last_active").notNull(),
  usage: integer("usage").notNull(),
};

export const providerKeys = ctl.table("provider_keys", {
  userId: text("user_id").primaryKey(),
  ciphertext: text("ciphertext").notNull(),
  hint: text("hint").notNull(),
});

export const spendLines = ctl.table("spend_lines", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  integrationId: text("integration_id").notNull(),
  runId: text("run_id").notNull(),
  agent: text("agent").notNull(),
  durationMs: integer("duration_ms").notNull(),
  tokensIn: integer("tokens_in").notNull(),
  tokensOut: integer("tokens_out").notNull(),
  costMicro: integer("cost_micro").notNull(),
  simulated: boolean("simulated").notNull().default(false),
  createdAt: text("created_at").notNull(),
});

export const agentMemories = ctl.table("agent_memories", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  agent: text("agent").notNull(),
  integrationId: text("integration_id"),
  runId: text("run_id"),
  body: text("body").notNull(),
  createdAt: text("created_at").notNull(),
});

export const agentLessons = ctl.table("agent_lessons", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  agent: text("agent").notNull(),
  integrationId: text("integration_id"),
  runId: text("run_id"),
  problem: text("problem").notNull(),
  fix: text("fix").notNull(),
  rule: text("rule").notNull(),
  createdAt: text("created_at").notNull(),
});

export const agentDecisions = ctl.table("agent_decisions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  agent: text("agent").notNull(),
  integrationId: text("integration_id"),
  runId: text("run_id"),
  decision: text("decision").notNull(),
  reason: text("reason").notNull(),
  createdAt: text("created_at").notNull(),
});

export const stagingRecords = staging.table("records", recordColumns);
export const dataRecords = data.table("records", recordColumns);

export const schemaVersion = ctl.table("schema_version", {
  id: text("id").primaryKey(),
  version: integer("version").notNull(),
});
