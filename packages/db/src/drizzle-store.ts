import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { GENESIS_HASH, auditHash } from "@nest/gateway";
import {
  agentDecisions,
  agentLessons,
  agentMemories,
  alerts,
  apiTokens,
  approvals,
  auditEvents,
  connectorVersions,
  dataRecords,
  integrations,
  memberships,
  organizations,
  providerKeys,
  runMessages,
  runs,
  spendLines,
  stagingRecords,
  systemFlags,
} from "./schema";
import type {
  AgentDecision,
  AgentLesson,
  AgentMemory,
  Alert,
  Approval,
  AuditEvent,
  DataRecord,
  Integration,
  Membership,
  Run,
  RunMessage,
  SecretHint,
  SpendLine,
  Store,
  Version,
} from "./types";

type Db = {
  select: () => {
    from: (table: unknown) => {
      where: (clause: unknown) => Promise<unknown[]>;
    } & Promise<unknown[]>;
  };
  insert: (table: unknown) => {
    values: (value: unknown) => {
      onConflictDoUpdate: (config: unknown) => Promise<unknown>;
      onConflictDoNothing: () => Promise<unknown>;
    } & Promise<unknown>;
  };
  update: (table: unknown) => {
    set: (value: unknown) => { where: (clause: unknown) => Promise<unknown> };
  };
  delete: (table: unknown) => {
    where: (clause: unknown) => Promise<unknown>;
  };
};

function as<T>(rows: unknown): T[] {
  return rows as T[];
}

export function createDrizzleStore(db: Db): Store {
  const recordTable = (schema: "staging" | "data") => (schema === "staging" ? stagingRecords : dataRecords);

  return {
    async listIntegrations(userId) {
      const rows = as<Integration>(await db.select().from(integrations));
      return rows.filter((row) => row.userId === userId);
    },
    async getIntegration(userId, id) {
      const rows = as<Integration>(await db.select().from(integrations).where(eq(integrations.id, id)));
      const row = rows[0];
      return row && row.userId === userId ? row : null;
    },
    async saveIntegration(row) {
      const value = { ...row, sample: row.sample ?? false, name: row.name?.trim() || row.app };
      await db.insert(integrations).values(value).onConflictDoUpdate({ target: integrations.id, set: value });
    },
    async deleteIntegration(userId, id) {
      const owned = await this.getIntegration(userId, id);
      if (!owned) return false;
      const runRows = as<Run>(await db.select().from(runs).where(eq(runs.userId, userId)));
      const ownedRuns = runRows.filter((run) => run.integrationId === id);
      for (const run of ownedRuns) {
        await db.delete(runMessages).where(eq(runMessages.runId, run.id));
        await db.delete(approvals).where(eq(approvals.runId, run.id));
        await db.delete(runs).where(eq(runs.id, run.id));
      }
      await db.delete(connectorVersions).where(eq(connectorVersions.integrationId, id));
      for (const table of [dataRecords, stagingRecords]) {
        const current = as<DataRecord>(await db.select().from(table));
        for (const record of current) {
          if (record.integrationId === id) await db.delete(table).where(eq(table.id, record.id));
        }
      }
      await db.delete(alerts).where(eq(alerts.integrationId, id));
      await db.delete(spendLines).where(eq(spendLines.integrationId, id));
      await db.delete(agentMemories).where(eq(agentMemories.integrationId, id));
      await db.delete(agentLessons).where(eq(agentLessons.integrationId, id));
      await db.delete(agentDecisions).where(eq(agentDecisions.integrationId, id));
      await db.delete(integrations).where(and(eq(integrations.id, id), eq(integrations.userId, userId)));
      return true;
    },
    async listRuns(userId, integrationId) {
      const rows = as<{ payload: Run }>(await db.select().from(runs));
      return rows
        .map((row) => row.payload)
        .filter((run) => run.userId === userId && (!integrationId || run.integrationId === integrationId));
    },
    async getRun(userId, id) {
      const run = await this.loadRun(id);
      return run && run.userId === userId ? run : null;
    },
    async loadRun(id) {
      const rows = as<{ payload: Run }>(await db.select().from(runs).where(eq(runs.id, id)));
      return rows[0]?.payload ?? null;
    },
    async saveRun(run) {
      const value = {
        id: run.id,
        userId: run.userId,
        integrationId: run.integrationId,
        state: run.state,
        scenario: run.scenario,
        mode: run.mode,
        payload: run,
      };
      await db.insert(runs).values(value).onConflictDoUpdate({ target: runs.id, set: value });
    },
    async listVersions(userId, integrationId) {
      const owned = await this.getIntegration(userId, integrationId);
      if (!owned) return [];
      const rows = as<Version>(await db.select().from(connectorVersions));
      return rows.filter((version) => version.integrationId === integrationId);
    },
    async saveVersion(version) {
      await db
        .insert(connectorVersions)
        .values(version)
        .onConflictDoUpdate({ target: connectorVersions.id, set: version });
    },
    async activateVersion(userId, integrationId, versionId) {
      const owned = await this.getIntegration(userId, integrationId);
      if (!owned) return;
      const rows = as<Version>(await db.select().from(connectorVersions));
      for (const version of rows) {
        if (version.integrationId !== integrationId) continue;
        await db
          .update(connectorVersions)
          .set({ active: version.id === versionId })
          .where(eq(connectorVersions.id, version.id));
      }
      await db.update(integrations).set({ activeVersionId: versionId }).where(eq(integrations.id, integrationId));
    },
    async appendAudit(event) {
      const existing = as<AuditEvent>(await db.select().from(auditEvents));
      const prev = existing.at(-1)?.hash ?? GENESIS_HASH;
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
      await db.insert(auditEvents).values({
        ...row,
        costUsd: Math.round(row.costUsd * 1_000_000),
      });
      return row;
    },
    async listAudit(userId, runId) {
      const rows = as<AuditEvent & { costUsd: number }>(await db.select().from(auditEvents));
      return rows
        .map((row) => ({ ...row, costUsd: row.costUsd / 1_000_000 }))
        .filter((row) => row.userId === userId && (!runId || row.runId === runId));
    },
    async halt(userId) {
      const rows = as<{ halt: boolean }>(
        await db.select().from(systemFlags).where(eq(systemFlags.id, userId)),
      );
      return rows[0]?.halt ?? false;
    },
    async setHalt(userId, halt) {
      await db
        .insert(systemFlags)
        .values({ id: userId, halt })
        .onConflictDoUpdate({ target: systemFlags.id, set: { halt } });
    },
    async reviewPolicy(userId) {
      const rows = as<{ review: string }>(
        await db.select().from(systemFlags).where(eq(systemFlags.id, userId)),
      );
      if (!rows[0]) return "always";
      return rows[0].review === "auto" ? "auto" : "always";
    },
    async setReviewPolicy(userId, review) {
      await db
        .insert(systemFlags)
        .values({ id: userId, review, reviewChosen: true })
        .onConflictDoUpdate({ target: systemFlags.id, set: { review, reviewChosen: true } });
    },
    async tourCompleted(userId) {
      const rows = as<{ tourCompleted: boolean }>(
        await db.select().from(systemFlags).where(eq(systemFlags.id, userId)),
      );
      return rows[0]?.tourCompleted ?? false;
    },
    async setTourCompleted(userId, completed) {
      await db
        .insert(systemFlags)
        .values({ id: userId, tourCompleted: completed })
        .onConflictDoUpdate({ target: systemFlags.id, set: { tourCompleted: completed } });
    },
    async simulationEnabled(userId) {
      const rows = as<{ simulation: boolean }>(
        await db.select().from(systemFlags).where(eq(systemFlags.id, userId)),
      );
      return rows[0]?.simulation ?? true;
    },
    async setSimulation(userId, enabled) {
      await db
        .insert(systemFlags)
        .values({ id: userId, simulation: enabled })
        .onConflictDoUpdate({ target: systemFlags.id, set: { simulation: enabled } });
    },
    async sampleHidden(userId) {
      const rows = as<{ sampleHidden: boolean }>(
        await db.select().from(systemFlags).where(eq(systemFlags.id, userId)),
      );
      return rows[0]?.sampleHidden ?? false;
    },
    async setSampleHidden(userId, hidden) {
      await db
        .insert(systemFlags)
        .values({ id: userId, sampleHidden: hidden })
        .onConflictDoUpdate({ target: systemFlags.id, set: { sampleHidden: hidden } });
    },
    async listAlerts(userId) {
      const rows = as<Alert>(await db.select().from(alerts));
      return rows.filter((alert) => alert.userId === userId);
    },
    async addAlert(alert) {
      await db.insert(alerts).values(alert);
    },
    async markAlertRead(userId, id) {
      const rows = as<Alert>(await db.select().from(alerts));
      const owned = rows.find((alert) => alert.id === id && alert.userId === userId);
      if (!owned) return;
      await db.update(alerts).set({ read: true }).where(eq(alerts.id, id));
    },
    async clearIntegrationAlerts(userId, integrationId) {
      await db.delete(alerts).where(and(eq(alerts.userId, userId), eq(alerts.integrationId, integrationId)));
    },
    async deleteAlert(userId, alertId) {
      await db.delete(alerts).where(and(eq(alerts.userId, userId), eq(alerts.id, alertId)));
    },
    async markAlertsRead(userId) {
      const rows = as<Alert>(await db.select().from(alerts));
      for (const alert of rows) {
        if (alert.userId === userId) await db.update(alerts).set({ read: true }).where(eq(alerts.id, alert.id));
      }
    },
    async addApproval(approval) {
      await db.insert(approvals).values(approval);
    },
    async listApprovals(runId) {
      const rows = as<Approval>(await db.select().from(approvals));
      return rows.filter((approval) => approval.runId === runId);
    },
    async replaceRecords(userId, integrationId, schema, rows) {
      const owned = await this.getIntegration(userId, integrationId);
      if (!owned) return;
      const table = recordTable(schema);
      const current = as<DataRecord>(await db.select().from(table));
      for (const row of current) {
        if (row.integrationId === integrationId) await db.delete(table).where(eq(table.id, row.id));
      }
      for (const row of rows) await db.insert(table).values(row);
    },
    async listRecords(userId, integrationId, schema) {
      const owned = await this.getIntegration(userId, integrationId);
      if (!owned) return [];
      const table = recordTable(schema);
      const rows = as<DataRecord>(await db.select().from(table));
      return rows.filter((row) => row.integrationId === integrationId);
    },
    async listSecrets(userId) {
      const rows = as<SecretHint & { userId: string }>(await db.select().from(apiTokens));
      return rows.filter((row) => row.userId === userId).map((row) => ({ host: row.host, hint: row.hint }));
    },
    async saveSecret(userId, host, ciphertext, hint) {
      const value = { id: randomUUID(), userId, host, ciphertext, hint };
      const existing = as<{ id: string; userId: string; host: string }>(await db.select().from(apiTokens));
      const prior = existing.find((row) => row.userId === userId && row.host === host);
      if (prior) {
        await db
          .update(apiTokens)
          .set({ ciphertext, hint })
          .where(eq(apiTokens.id, prior.id));
        return;
      }
      await db.insert(apiTokens).values(value);
    },
    async readSecret(userId, host) {
      const rows = as<{ userId: string; host: string; ciphertext: string }>(await db.select().from(apiTokens));
      return rows.find((row) => row.userId === userId && row.host === host)?.ciphertext ?? null;
    },
    async deleteSecret(userId, host) {
      const rows = as<{ id: string; userId: string; host: string }>(await db.select().from(apiTokens));
      const prior = rows.find((row) => row.userId === userId && row.host === host);
      if (prior) await db.delete(apiTokens).where(eq(apiTokens.id, prior.id));
    },
    async listMessages(userId, runId) {
      const rows = as<RunMessage>(await db.select().from(runMessages));
      return rows
        .filter((message) => message.userId === userId && message.runId === runId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async clearMessages(userId, runId) {
      await db.delete(runMessages).where(and(eq(runMessages.userId, userId), eq(runMessages.runId, runId)));
    },
    async updateMessageBody(userId, id, body) {
      const rows = as<RunMessage>(await db.select().from(runMessages));
      const owned = rows.find((message) => message.id === id && message.userId === userId);
      if (!owned) return;
      await db.update(runMessages).set({ body }).where(eq(runMessages.id, id));
    },
    async updateAlertMessage(userId, id, message) {
      const rows = as<Alert>(await db.select().from(alerts));
      const owned = rows.find((alert) => alert.id === id && alert.userId === userId);
      if (!owned) return;
      await db.update(alerts).set({ message }).where(eq(alerts.id, id));
    },
    async addMessage(message) {
      const row: RunMessage = {
        ...message,
        kind: message.kind ?? "text",
        id: randomUUID(),
        createdAt: message.createdAt ?? new Date().toISOString(),
      };
      await db.insert(runMessages).values(row);
      return row;
    },
    async listSpend(userId) {
      const rows = as<SpendLine & { costMicro?: number }>(await db.select().from(spendLines));
      return rows
        .filter((row) => row.userId === userId)
        .map((row) => ({
          ...row,
          costUsd: row.costUsd ?? (row.costMicro ?? 0) / 1_000_000,
        }));
    },
    async addSpend(line) {
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      await db.insert(spendLines).values({
        id,
        userId: line.userId,
        integrationId: line.integrationId,
        runId: line.runId,
        agent: line.agent,
        durationMs: line.durationMs,
        tokensIn: line.tokensIn,
        tokensOut: line.tokensOut,
        costMicro: Math.round(line.costUsd * 1_000_000),
        simulated: line.simulated,
        createdAt,
      });
      return { ...line, id, createdAt };
    },
    async listMemories(userId, agent) {
      const rows = as<AgentMemory>(await db.select().from(agentMemories));
      return rows.filter((row) => row.userId === userId && (!agent || row.agent === agent));
    },
    async addMemory(memory) {
      const row: AgentMemory = { ...memory, id: randomUUID(), createdAt: new Date().toISOString() };
      await db.insert(agentMemories).values(row);
      return row;
    },
    async listLessons(userId, agent) {
      const rows = as<AgentLesson>(await db.select().from(agentLessons));
      return rows.filter((row) => row.userId === userId && (!agent || row.agent === agent));
    },
    async addLesson(lesson) {
      const row: AgentLesson = { ...lesson, id: randomUUID(), createdAt: new Date().toISOString() };
      await db.insert(agentLessons).values(row);
      return row;
    },
    async listDecisions(userId, agent) {
      const rows = as<AgentDecision>(await db.select().from(agentDecisions));
      return rows.filter((row) => row.userId === userId && (!agent || row.agent === agent));
    },
    async addDecision(decision) {
      const row: AgentDecision = { ...decision, id: randomUUID(), createdAt: new Date().toISOString() };
      await db.insert(agentDecisions).values(row);
      return row;
    },
    async providerKeyHint(userId) {
      const rows = as<{ userId: string; hint: string }>(await db.select().from(providerKeys));
      return rows.find((row) => row.userId === userId)?.hint ?? null;
    },
    async saveProviderKey(userId, ciphertext, hint) {
      const existing = as<{ userId: string }>(await db.select().from(providerKeys));
      if (existing.some((row) => row.userId === userId)) {
        await db.update(providerKeys).set({ ciphertext, hint }).where(eq(providerKeys.userId, userId));
        return;
      }
      await db.insert(providerKeys).values({ userId, ciphertext, hint });
    },
    async readProviderKey(userId) {
      const rows = as<{ userId: string; ciphertext: string }>(await db.select().from(providerKeys));
      return rows.find((row) => row.userId === userId)?.ciphertext ?? null;
    },
    async deleteProviderKey(userId) {
      await db.delete(providerKeys).where(eq(providerKeys.userId, userId));
    },
    async membership(userId) {
      const rows = as<{ userId: string; organizationId: string; role: string }>(await db.select().from(memberships));
      const row = rows.find((item) => item.userId === userId);
      if (!row) return null;
      const orgs = as<{ id: string; name: string }>(await db.select().from(organizations));
      const org = orgs.find((item) => item.id === row.organizationId);
      if (!org) return null;
      return { organization: org.name, role: row.role } satisfies Membership;
    },
  };
}
