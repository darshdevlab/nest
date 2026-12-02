import { randomUUID } from "node:crypto";
import { GENESIS_HASH, auditHash } from "@nest/gateway";
import type {
  Alert,
  Approval,
  AuditEvent,
  DataRecord,
  Integration,
  Run,
  Session,
  Store,
  User,
  Version,
} from "./types";

const DEMO_PASSWORD = "password";

function seedIntegrations(): Integration[] {
  return [
    {
      id: "int_calendly",
      app: "Calendly",
      docsUrl: "https://developer.calendly.com/api-docs",
      status: "Live",
      owner: "Darsh Dave",
      lastSync: "2 min ago",
      host: "api.calendly.com",
      activeVersionId: "ver_calendly_1",
    },
    {
      id: "int_slack",
      app: "Slack",
      docsUrl: "",
      status: "Building",
      owner: "Darsh Dave",
      lastSync: "—",
      host: "slack.com",
      activeVersionId: null,
    },
    {
      id: "int_salesforce",
      app: "Salesforce",
      docsUrl: "",
      status: "Waiting approval",
      owner: "Darsh Dave",
      lastSync: "—",
      host: "login.salesforce.com",
      activeVersionId: null,
    },
    {
      id: "int_zoom",
      app: "Zoom",
      docsUrl: "",
      status: "Failing",
      owner: "Darsh Dave",
      lastSync: "1 hour ago",
      host: "api.zoom.us",
      activeVersionId: null,
    },
  ];
}

export function createMemoryStore(): Store {
  const users: User[] = [
    { id: "usr_darsh", email: "darsh@acme.com", name: "Darsh Dave", password: DEMO_PASSWORD },
  ];
  const sessions = new Map<string, Session>();
  const integrations = new Map<string, Integration>(seedIntegrations().map((row) => [row.id, row]));
  const runs = new Map<string, Run>();
  const versions = new Map<string, Version>([
    [
      "ver_calendly_1",
      {
        id: "ver_calendly_1",
        integrationId: "int_calendly",
        tag: "v1",
        active: true,
        plan: { calls: [{ method: "GET", path: "/users" }] },
      },
    ],
  ]);
  const audit: AuditEvent[] = [];
  const alerts: Alert[] = [
    {
      id: "al_zoom",
      integrationId: "int_zoom",
      level: "error",
      message: "Zoom sync failed schema validation. Connector paused.",
    },
  ];
  const approvals: Approval[] = [];
  const records: DataRecord[] = [
    {
      id: "rec_ada",
      integrationId: "int_calendly",
      schema: "data",
      app: "Calendly",
      user: "ada@acme.com",
      licence: "Acme",
      lastActive: "2026-12-01T10:00:00Z",
      usage: 12,
    },
  ];
  let halted = false;

  return {
    async findUser(email) {
      return users.find((user) => user.email === email) ?? null;
    },
    async createSession(user) {
      const session = { id: randomUUID(), userId: user.id, email: user.email, name: user.name };
      sessions.set(session.id, session);
      return session;
    },
    async readSession(id) {
      return sessions.get(id) ?? null;
    },
    async deleteSession(id) {
      sessions.delete(id);
    },
    async listIntegrations() {
      return [...integrations.values()];
    },
    async getIntegration(id) {
      return integrations.get(id) ?? null;
    },
    async saveIntegration(row) {
      integrations.set(row.id, row);
    },
    async listRuns(integrationId) {
      return [...runs.values()].filter((run) => !integrationId || run.integrationId === integrationId);
    },
    async getRun(id) {
      return runs.get(id) ?? null;
    },
    async saveRun(run) {
      runs.set(run.id, structuredClone(run));
    },
    async listVersions(integrationId) {
      return [...versions.values()].filter((version) => version.integrationId === integrationId);
    },
    async saveVersion(version) {
      versions.set(version.id, version);
    },
    async activateVersion(integrationId, versionId) {
      for (const version of versions.values()) {
        if (version.integrationId === integrationId) version.active = version.id === versionId;
      }
      const integration = integrations.get(integrationId);
      if (integration) integration.activeVersionId = versionId;
    },
    async appendAudit(event) {
      const prev = audit.at(-1)?.hash ?? GENESIS_HASH;
      const body = {
        runId: event.runId,
        agent: event.agent,
        model: event.model,
        tool: event.tool,
        args: event.args,
        decision: event.decision,
        costUsd: event.costUsd,
      };
      const row: AuditEvent = {
        ...event,
        id: randomUUID(),
        prevHash: prev,
        hash: auditHash(prev, body),
      };
      audit.push(row);
      return row;
    },
    async listAudit(runId) {
      return audit.filter((event) => !runId || event.runId === runId);
    },
    async halt() {
      return halted;
    },
    async setHalt(next) {
      halted = next;
    },
    async listAlerts() {
      return alerts;
    },
    async addAlert(alert) {
      alerts.unshift(alert);
    },
    async addApproval(approval) {
      approvals.push(approval);
    },
    async listApprovals(runId) {
      return approvals.filter((approval) => approval.runId === runId);
    },
    async replaceRecords(integrationId, schema, rows) {
      for (let index = records.length - 1; index >= 0; index -= 1) {
        const row = records[index];
        if (row.integrationId === integrationId && row.schema === schema) records.splice(index, 1);
      }
      records.push(...rows);
    },
    async listRecords(integrationId, schema) {
      return records.filter((row) => row.integrationId === integrationId && row.schema === schema);
    },
  };
}

const globalStore = globalThis as { __nestStore?: Store };

export function getMemoryStore(): Store {
  if (!globalStore.__nestStore) globalStore.__nestStore = createMemoryStore();
  return globalStore.__nestStore;
}

export function resetMemoryStore(): Store {
  globalStore.__nestStore = createMemoryStore();
  return globalStore.__nestStore;
}
