import { randomUUID } from "node:crypto";
import { GENESIS_HASH, auditHash } from "@nest/gateway";
import type {
  AgentDecision,
  AgentLesson,
  AgentMemory,
  Alert,
  Approval,
  AuditEvent,
  DataRecord,
  Integration,
  Run,
  RunMessage,
  RunSummary,
  SecretHint,
  SpendLine,
  Store,
  Version,
} from "./types";

interface Memory {
  integrations: Integration[];
  runs: Run[];
  versions: Version[];
  audit: AuditEvent[];
  alerts: Alert[];
  approvals: Approval[];
  records: DataRecord[];
  halt: Map<string, boolean>;
  review: Map<string, "auto" | "always">;
  tour: Map<string, boolean>;
  simulation: Map<string, boolean>;
  sampleHidden: Map<string, boolean>;
  sampleVersion: Map<string, number>;
  secrets: Map<string, { ciphertext: string; hint: string }>;
  messages: RunMessage[];
  spend: SpendLine[];
  memories: AgentMemory[];
  lessons: AgentLesson[];
  decisions: AgentDecision[];
  providerKeys: Map<string, { ciphertext: string; hint: string }>;
}

function empty(): Memory {
  return {
    integrations: [],
    runs: [],
    versions: [],
    audit: [],
    alerts: [],
    approvals: [],
    records: [],
    halt: new Map(),
    review: new Map(),
    tour: new Map(),
    simulation: new Map(),
    sampleHidden: new Map(),
    sampleVersion: new Map(),
    secrets: new Map(),
    messages: [],
    spend: [],
    memories: [],
    lessons: [],
    decisions: [],
    providerKeys: new Map(),
  };
}

function secretKey(userId: string, host: string): string {
  return `${userId}\n${host}`;
}

export function createMemoryStore(seed: Memory = empty()): Store {
  const db = seed;
  return {
    async listIntegrations(userId) {
      return db.integrations.filter((row) => row.userId === userId);
    },
    async getIntegration(userId, id) {
      return db.integrations.find((row) => row.userId === userId && row.id === id) ?? null;
    },
    async saveIntegration(row) {
      const next = { ...row, name: row.name?.trim() || row.app };
      const index = db.integrations.findIndex((item) => item.id === next.id);
      if (index === -1) db.integrations.push(next);
      else db.integrations[index] = next;
    },
    async deleteIntegration(userId, id) {
      const owned = db.integrations.find((item) => item.userId === userId && item.id === id);
      if (!owned) return false;
      const runIds = new Set(db.runs.filter((run) => run.userId === userId && run.integrationId === id).map((run) => run.id));
      db.integrations = db.integrations.filter((item) => item.id !== id);
      db.runs = db.runs.filter((run) => !runIds.has(run.id));
      db.versions = db.versions.filter((version) => version.integrationId !== id);
      db.alerts = db.alerts.filter((alert) => alert.integrationId !== id);
      db.approvals = db.approvals.filter((approval) => !runIds.has(approval.runId));
      db.records = db.records.filter((record) => record.integrationId !== id);
      db.messages = db.messages.filter((message) => !runIds.has(message.runId));
      db.spend = db.spend.filter((line) => line.integrationId !== id);
      db.memories = db.memories.filter((item) => item.integrationId !== id);
      db.lessons = db.lessons.filter((item) => item.integrationId !== id);
      db.decisions = db.decisions.filter((item) => item.integrationId !== id);
      return true;
    },
    async listRuns(userId, integrationId) {
      return db.runs
        .filter((run) => run.userId === userId && (!integrationId || run.integrationId === integrationId))
        .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
    },
    async listRunSummaries(userId) {
      return db.runs
        .filter((run) => run.userId === userId)
        .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""))
        .map((run): RunSummary => ({
          id: run.id,
          integrationId: run.integrationId,
          state: run.state,
          scenario: run.scenario,
          mode: run.mode,
          simulated: run.simulated,
          costUsd: run.costUsd,
          hasProduct: Boolean(run.product),
          prUrl: run.product?.pr?.url ?? null,
          gate: run.product?.gate ?? null,
          lastAgent: run.steps.at(-1)?.agent ?? null,
          createdAt: run.createdAt ?? null,
          monitor: run.product?.monitor ?? null,
          sandboxOk: Boolean(run.sandbox && typeof run.sandbox === "object" && "ok" in run.sandbox && (run.sandbox as { ok?: boolean }).ok),
          specApp: run.spec && typeof run.spec === "object" && "app" in run.spec ? String((run.spec as { app?: string }).app ?? "") || null : null,
        }));
    },
    async getRun(userId, id) {
      return db.runs.find((run) => run.userId === userId && run.id === id) ?? null;
    },
    async loadRun(id) {
      return db.runs.find((run) => run.id === id) ?? null;
    },
    async saveRun(run) {
      const index = db.runs.findIndex((item) => item.id === run.id);
      if (index === -1) db.runs.push(run);
      else db.runs[index] = run;
    },
    async listVersions(userId, integrationId) {
      const owned = db.integrations.find((row) => row.userId === userId && row.id === integrationId);
      if (!owned) return [];
      return db.versions.filter((version) => version.integrationId === integrationId);
    },
    async saveVersion(version) {
      const index = db.versions.findIndex((item) => item.id === version.id);
      if (index === -1) db.versions.push(version);
      else db.versions[index] = version;
    },
    async activateVersion(userId, integrationId, versionId) {
      const owned = db.integrations.find((row) => row.userId === userId && row.id === integrationId);
      if (!owned) return;
      for (const version of db.versions) {
        if (version.integrationId === integrationId) version.active = version.id === versionId;
      }
      owned.activeVersionId = versionId;
    },
    async appendAudit(event) {
      const prev = db.audit.at(-1)?.hash ?? GENESIS_HASH;
      const body = {
        userId: event.userId,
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
      row.createdAt = new Date().toISOString();
      db.audit.push(row);
      return row;
    },
    async listAudit(userId, runId, since) {
      return db.audit
        .filter((event) => event.userId === userId && (!runId || event.runId === runId) && (!since || (event.createdAt ?? "") > since))
        .slice(-200)
        .reverse();
    },
    async halt(userId) {
      return db.halt.get(userId) ?? false;
    },
    async setHalt(userId, halt) {
      db.halt.set(userId, halt);
    },
    async reviewPolicy(userId) {
      return db.review.get(userId) ?? "always";
    },
    async setReviewPolicy(userId, review) {
      db.review.set(userId, review);
    },
    async tourCompleted(userId) {
      return db.tour.get(userId) ?? false;
    },
    async setTourCompleted(userId, completed) {
      db.tour.set(userId, completed);
    },
    async simulationEnabled(userId) {
      return db.simulation.get(userId) ?? true;
    },
    async setSimulation(userId, enabled) {
      db.simulation.set(userId, enabled);
    },
    async sampleHidden(userId) {
      return db.sampleHidden.get(userId) ?? false;
    },
    async setSampleHidden(userId, hidden) {
      db.sampleHidden.set(userId, hidden);
    },
    async readFlags(userId) {
      return {
        sampleVersion: db.sampleVersion.get(userId) ?? 0,
        tourCompleted: db.tour.get(userId) ?? false,
        simulation: db.simulation.get(userId) ?? true,
      };
    },
    async sampleVersion(userId) {
      return db.sampleVersion.get(userId) ?? 0;
    },
    async setSampleVersion(userId, version) {
      db.sampleVersion.set(userId, version);
    },
    async listAlerts(userId, since) {
      return db.alerts
        .filter((alert) => alert.userId === userId && (!since || alert.createdAt > since))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 100);
    },
    async addAlert(alert) {
      db.alerts.push(alert);
    },
    async markAlertRead(userId, id) {
      const alert = db.alerts.find((item) => item.id === id && item.userId === userId);
      if (alert) alert.read = true;
    },
    async markAlertsRead(userId) {
      for (const alert of db.alerts) {
        if (alert.userId === userId) alert.read = true;
      }
    },
    async addApproval(approval) {
      db.approvals.push(approval);
    },
    async listApprovals(runId) {
      return db.approvals.filter((approval) => approval.runId === runId);
    },
    async replaceRecords(userId, integrationId, schema, rows) {
      const owned = db.integrations.find((row) => row.userId === userId && row.id === integrationId);
      if (!owned) return;
      db.records = db.records.filter(
        (row) => !(row.integrationId === integrationId && row.schema === schema),
      );
      db.records.push(...rows);
    },
    async listRecords(userId, integrationId, schema) {
      const owned = db.integrations.find((row) => row.userId === userId && row.id === integrationId);
      if (!owned) return [];
      return db.records.filter((row) => row.integrationId === integrationId && row.schema === schema);
    },
    async listSecrets(userId) {
      const hints: SecretHint[] = [];
      for (const [key, value] of db.secrets) {
        const [owner, host] = key.split("\n");
        if (owner === userId) hints.push({ host, hint: value.hint });
      }
      return hints;
    },
    async saveSecret(userId, host, ciphertext, hint) {
      db.secrets.set(secretKey(userId, host), { ciphertext, hint });
    },
    async readSecret(userId, host) {
      return db.secrets.get(secretKey(userId, host))?.ciphertext ?? null;
    },
    async deleteSecret(userId, host) {
      db.secrets.delete(secretKey(userId, host));
    },
    async clearIntegrationAlerts(userId, integrationId) {
      db.alerts = db.alerts.filter((alert) => !(alert.userId === userId && alert.integrationId === integrationId));
    },
    async deleteAlert(userId, alertId) {
      db.alerts = db.alerts.filter((alert) => !(alert.userId === userId && alert.id === alertId));
    },
    async listMessages(userId, runId, since) {
      return db.messages
        .filter((message) => message.userId === userId && message.runId === runId && (!since || message.createdAt > since))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(-500);
    },
    async latestMessageAt(userId, runId) {
      const times = db.messages
        .filter((message) => message.userId === userId && message.runId === runId)
        .map((message) => message.createdAt)
        .sort();
      return times.at(-1) ?? null;
    },
    async clearMessages(userId, runId) {
      db.messages = db.messages.filter((message) => !(message.userId === userId && message.runId === runId));
    },
    async updateMessageBody(userId, id, body) {
      const message = db.messages.find((item) => item.id === id && item.userId === userId);
      if (message) message.body = body;
    },
    async updateAlertMessage(userId, id, message) {
      const alert = db.alerts.find((item) => item.id === id && item.userId === userId);
      if (alert) alert.message = message;
    },
    async addMessage(message) {
      const row: RunMessage = {
        ...message,
        kind: message.kind ?? "text",
        id: randomUUID(),
        createdAt: message.createdAt ?? new Date().toISOString(),
      };
      db.messages.push(row);
      return row;
    },
    async listSpend(userId) {
      return db.spend.filter((line) => line.userId === userId);
    },
    async addSpend(line) {
      const row: SpendLine = { ...line, id: randomUUID(), createdAt: new Date().toISOString() };
      db.spend.push(row);
      return row;
    },
    async listMemories(userId, agent) {
      return db.memories.filter((item) => item.userId === userId && (!agent || item.agent === agent));
    },
    async addMemory(memory) {
      const row: AgentMemory = { ...memory, id: randomUUID(), createdAt: new Date().toISOString() };
      db.memories.push(row);
      return row;
    },
    async listLessons(userId, agent) {
      return db.lessons.filter((item) => item.userId === userId && (!agent || item.agent === agent));
    },
    async addLesson(lesson) {
      const row: AgentLesson = { ...lesson, id: randomUUID(), createdAt: new Date().toISOString() };
      db.lessons.push(row);
      return row;
    },
    async listDecisions(userId, agent) {
      return db.decisions.filter((item) => item.userId === userId && (!agent || item.agent === agent));
    },
    async addDecision(decision) {
      const row: AgentDecision = { ...decision, id: randomUUID(), createdAt: new Date().toISOString() };
      db.decisions.push(row);
      return row;
    },
    async providerKeyHint(userId) {
      return db.providerKeys.get(userId)?.hint ?? null;
    },
    async saveProviderKey(userId, ciphertext, hint) {
      db.providerKeys.set(userId, { ciphertext, hint });
    },
    async readProviderKey(userId) {
      return db.providerKeys.get(userId)?.ciphertext ?? null;
    },
    async deleteProviderKey(userId) {
      db.providerKeys.delete(userId);
    },
    async membership() {
      return null;
    },
  };
}

const globalStore = globalThis as typeof globalThis & { __nestStore?: Store };

export function getMemoryStore(): Store {
  globalStore.__nestStore ??= createMemoryStore();
  return globalStore.__nestStore;
}

export function resetMemoryStore(): Store {
  globalStore.__nestStore = createMemoryStore();
  return globalStore.__nestStore;
}
