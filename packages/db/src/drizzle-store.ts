import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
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
  AccountFlags,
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
  RunProduct,
  RunSummary,
  SecretHint,
  SpendLine,
  Store,
  Version,
} from "./types";

type Chain = Promise<unknown[]> & {
  where: (clause: unknown) => Chain;
  orderBy: (...clauses: unknown[]) => Chain;
  limit: (count: number) => Chain;
  innerJoin: (table: unknown, clause: unknown) => Chain;
};

type Db = {
  select: (shape?: unknown) => {
    from: (table: unknown) => Chain;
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

function asBool(value: unknown): boolean {
  return value === true || value === "true" || value === "t";
}

function asNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asMonitor(value: unknown): RunProduct["monitor"] | null {
  if (!value) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as RunProduct["monitor"];
    } catch {
      return null;
    }
  }
  if (typeof value === "object") return value as RunProduct["monitor"];
  return null;
}

function runWhere(userId: string, integrationId?: string) {
  return integrationId
    ? and(eq(runs.userId, userId), eq(runs.integrationId, integrationId))
    : eq(runs.userId, userId);
}

export function createDrizzleStore(db: Db): Store {
  const recordTable = (schema: "staging" | "data") => (schema === "staging" ? stagingRecords : dataRecords);

  return {
    async listIntegrations(userId) {
      return as<Integration>(await db.select().from(integrations).where(eq(integrations.userId, userId)));
    },
    async getIntegration(userId, id) {
      const rows = as<Integration>(
        await db.select().from(integrations).where(and(eq(integrations.id, id), eq(integrations.userId, userId))),
      );
      return rows[0] ?? null;
    },
    async saveIntegration(row) {
      const value = { ...row, sample: row.sample ?? false, name: row.name?.trim() || row.app };
      await db.insert(integrations).values(value).onConflictDoUpdate({ target: integrations.id, set: value });
    },
    async deleteIntegration(userId, id) {
      const owned = await this.getIntegration(userId, id);
      if (!owned) return false;
      const runMatch = sql`run_id in (select id from ctl.runs where integration_id = ${id} and user_id = ${userId})`;
      await db.delete(runMessages).where(runMatch);
      await db.delete(approvals).where(runMatch);
      await db.delete(runs).where(and(eq(runs.userId, userId), eq(runs.integrationId, id)));
      await db.delete(connectorVersions).where(eq(connectorVersions.integrationId, id));
      await db.delete(dataRecords).where(eq(dataRecords.integrationId, id));
      await db.delete(stagingRecords).where(eq(stagingRecords.integrationId, id));
      await db.delete(alerts).where(and(eq(alerts.userId, userId), eq(alerts.integrationId, id)));
      await db.delete(spendLines).where(and(eq(spendLines.userId, userId), eq(spendLines.integrationId, id)));
      await db.delete(agentMemories).where(and(eq(agentMemories.userId, userId), eq(agentMemories.integrationId, id)));
      await db.delete(agentLessons).where(and(eq(agentLessons.userId, userId), eq(agentLessons.integrationId, id)));
      await db.delete(agentDecisions).where(and(eq(agentDecisions.userId, userId), eq(agentDecisions.integrationId, id)));
      await db.delete(integrations).where(and(eq(integrations.id, id), eq(integrations.userId, userId)));
      return true;
    },
    async listRuns(userId, integrationId) {
      const rows = as<{ payload: Run }>(
        await db
          .select({ payload: runs.payload })
          .from(runs)
          .where(runWhere(userId, integrationId))
          .orderBy(sql`${runs.payload}->>'createdAt' asc`),
      );
      return rows.map((row) => row.payload);
    },
    async listRunSummaries(userId) {
      const rows = as<{
        id: string;
        integrationId: string;
        state: RunSummary["state"];
        scenario: RunSummary["scenario"];
        mode: RunSummary["mode"];
        simulated: unknown;
        costUsd: unknown;
        hasProduct: unknown;
        prUrl: string | null;
        gate: string | null;
        lastAgent: string | null;
        createdAt: string | null;
        monitor: unknown;
        sandboxOk: unknown;
        specApp: string | null;
      }>(
        await db
          .select({
            id: runs.id,
            integrationId: runs.integrationId,
            state: runs.state,
            scenario: runs.scenario,
            mode: runs.mode,
            simulated: sql`${runs.payload}->>'simulated'`.as("simulated"),
            costUsd: sql`${runs.payload}->>'costUsd'`.as("cost_usd_json"),
            hasProduct: sql`(${runs.payload}->'product') is not null`.as("has_product"),
            prUrl: sql`${runs.payload}->'product'->'pr'->>'url'`.as("pr_url"),
            gate: sql`${runs.payload}->'product'->>'gate'`.as("gate"),
            lastAgent: sql`${runs.payload}->'steps'->-1->>'agent'`.as("last_agent"),
            createdAt: sql`${runs.payload}->>'createdAt'`.as("created_at_json"),
            monitor: sql`${runs.payload}->'product'->'monitor'`.as("monitor"),
            sandboxOk: sql`${runs.payload}->'sandbox'->>'ok'`.as("sandbox_ok"),
            specApp: sql`${runs.payload}->'spec'->>'app'`.as("spec_app"),
          })
          .from(runs)
          .where(eq(runs.userId, userId))
          .orderBy(sql`${runs.payload}->>'createdAt' asc`),
      );
      return rows.map((row) => ({
        id: row.id,
        integrationId: row.integrationId,
        state: row.state,
        scenario: row.scenario,
        mode: row.mode,
        simulated: asBool(row.simulated),
        costUsd: asNumber(row.costUsd),
        hasProduct: asBool(row.hasProduct),
        prUrl: row.prUrl || null,
        gate: row.gate || null,
        lastAgent: row.lastAgent || null,
        createdAt: row.createdAt || null,
        monitor: asMonitor(row.monitor),
        sandboxOk: asBool(row.sandboxOk),
        specApp: row.specApp || null,
      }));
    },
    async getRun(userId, id) {
      const run = await this.loadRun(id);
      return run && run.userId === userId ? run : null;
    },
    async loadRun(id) {
      const rows = as<{ payload: Run }>(await db.select({ payload: runs.payload }).from(runs).where(eq(runs.id, id)));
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
      return as<Version>(
        await db.select().from(connectorVersions).where(eq(connectorVersions.integrationId, integrationId)),
      );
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
      await db.update(connectorVersions).set({ active: false }).where(eq(connectorVersions.integrationId, integrationId));
      await db
        .update(connectorVersions)
        .set({ active: true })
        .where(and(eq(connectorVersions.integrationId, integrationId), eq(connectorVersions.id, versionId)));
      await db.update(integrations).set({ activeVersionId: versionId }).where(eq(integrations.id, integrationId));
    },
    async appendAudit(event) {
      const existing = as<{ hash: string }>(
        await db.select({ hash: auditEvents.hash }).from(auditEvents).orderBy(sql`ctid desc`).limit(1),
      );
      const prev = existing[0]?.hash ?? GENESIS_HASH;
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
        createdAt: new Date().toISOString(),
      };
      await db.insert(auditEvents).values({
        ...row,
        costUsd: Math.round(row.costUsd * 1_000_000),
        createdAt: row.createdAt,
      });
      return row;
    },
    async listAudit(userId, runId, since) {
      const rows = as<AuditEvent & { costUsd: number }>(
        await db
          .select()
          .from(auditEvents)
          .where(
            and(
              eq(auditEvents.userId, userId),
              runId ? eq(auditEvents.runId, runId) : undefined,
              since ? gt(auditEvents.createdAt, since) : undefined,
            ),
          )
          .orderBy(sql`ctid desc`)
          .limit(200),
      );
      return rows.map((row) => ({ ...row, costUsd: row.costUsd / 1_000_000 }));
    },
    async halt(userId) {
      const rows = as<{ halt: boolean }>(await db.select().from(systemFlags).where(eq(systemFlags.id, userId)));
      return rows[0]?.halt ?? false;
    },
    async setHalt(userId, halt) {
      await db
        .insert(systemFlags)
        .values({ id: userId, halt })
        .onConflictDoUpdate({ target: systemFlags.id, set: { halt } });
    },
    async reviewPolicy(userId) {
      const rows = as<{ review: string }>(await db.select().from(systemFlags).where(eq(systemFlags.id, userId)));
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
      return (await this.readFlags(userId)).tourCompleted;
    },
    async setTourCompleted(userId, completed) {
      await db
        .insert(systemFlags)
        .values({ id: userId, tourCompleted: completed })
        .onConflictDoUpdate({ target: systemFlags.id, set: { tourCompleted: completed } });
    },
    async simulationEnabled(userId) {
      return (await this.readFlags(userId)).simulation;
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
    async readFlags(userId) {
      const rows = as<{ sampleVersion: number | null; tourCompleted: boolean | null; simulation: boolean | null }>(
        await db
          .select({
            sampleVersion: systemFlags.sampleVersion,
            tourCompleted: systemFlags.tourCompleted,
            simulation: systemFlags.simulation,
          })
          .from(systemFlags)
          .where(eq(systemFlags.id, userId)),
      );
      const row = rows[0];
      return {
        sampleVersion: row?.sampleVersion ?? 0,
        tourCompleted: Boolean(row?.tourCompleted),
        simulation: row ? row.simulation !== false : true,
      } satisfies AccountFlags;
    },
    async sampleVersion(userId) {
      return (await this.readFlags(userId)).sampleVersion;
    },
    async setSampleVersion(userId, version) {
      await db
        .insert(systemFlags)
        .values({ id: userId, sampleVersion: version })
        .onConflictDoUpdate({ target: systemFlags.id, set: { sampleVersion: version } });
    },
    async listAlerts(userId, since) {
      return as<Alert>(
        await db
          .select()
          .from(alerts)
          .where(and(eq(alerts.userId, userId), since ? gt(alerts.createdAt, since) : undefined))
          .orderBy(desc(alerts.createdAt))
          .limit(100),
      );
    },
    async addAlert(alert) {
      await db.insert(alerts).values(alert);
    },
    async markAlertRead(userId, id) {
      await db.update(alerts).set({ read: true }).where(and(eq(alerts.id, id), eq(alerts.userId, userId)));
    },
    async clearIntegrationAlerts(userId, integrationId) {
      await db.delete(alerts).where(and(eq(alerts.userId, userId), eq(alerts.integrationId, integrationId)));
    },
    async deleteAlert(userId, alertId) {
      await db.delete(alerts).where(and(eq(alerts.userId, userId), eq(alerts.id, alertId)));
    },
    async markAlertsRead(userId) {
      await db.update(alerts).set({ read: true }).where(eq(alerts.userId, userId));
    },
    async addApproval(approval) {
      await db.insert(approvals).values(approval);
    },
    async listApprovals(runId) {
      return as<Approval>(await db.select().from(approvals).where(eq(approvals.runId, runId)));
    },
    async replaceRecords(userId, integrationId, schema, rows) {
      const owned = await this.getIntegration(userId, integrationId);
      if (!owned) return;
      const table = recordTable(schema);
      await db.delete(table).where(eq(table.integrationId, integrationId));
      if (rows.length) await db.insert(table).values(rows);
    },
    async listRecords(userId, integrationId, schema) {
      const owned = await this.getIntegration(userId, integrationId);
      if (!owned) return [];
      const table = recordTable(schema);
      return as<DataRecord>(await db.select().from(table).where(eq(table.integrationId, integrationId)).limit(500));
    },
    async listSecrets(userId) {
      const rows = as<SecretHint & { userId: string }>(
        await db.select().from(apiTokens).where(eq(apiTokens.userId, userId)),
      );
      return rows.map((row) => ({ host: row.host, hint: row.hint }));
    },
    async saveSecret(userId, host, ciphertext, hint) {
      await db
        .insert(apiTokens)
        .values({ id: randomUUID(), userId, host, ciphertext, hint })
        .onConflictDoUpdate({
          target: [apiTokens.userId, apiTokens.host],
          set: { ciphertext, hint },
        });
    },
    async readSecret(userId, host) {
      const rows = as<{ ciphertext: string }>(
        await db
          .select({ ciphertext: apiTokens.ciphertext })
          .from(apiTokens)
          .where(and(eq(apiTokens.userId, userId), eq(apiTokens.host, host)))
          .limit(1),
      );
      return rows[0]?.ciphertext ?? null;
    },
    async deleteSecret(userId, host) {
      await db.delete(apiTokens).where(and(eq(apiTokens.userId, userId), eq(apiTokens.host, host)));
    },
    async listMessages(userId, runId, since) {
      const rows = as<RunMessage>(
        await db
          .select()
          .from(runMessages)
          .where(
            and(
              eq(runMessages.userId, userId),
              eq(runMessages.runId, runId),
              since ? gt(runMessages.createdAt, since) : undefined,
            ),
          )
          .orderBy(desc(runMessages.createdAt))
          .limit(500),
      );
      return rows.reverse();
    },
    async latestMessageAt(userId, runId) {
      const rows = as<{ createdAt: string }>(
        await db
          .select({ createdAt: runMessages.createdAt })
          .from(runMessages)
          .where(and(eq(runMessages.userId, userId), eq(runMessages.runId, runId)))
          .orderBy(desc(runMessages.createdAt))
          .limit(1),
      );
      return rows[0]?.createdAt ?? null;
    },
    async clearMessages(userId, runId) {
      await db.delete(runMessages).where(and(eq(runMessages.userId, userId), eq(runMessages.runId, runId)));
    },
    async updateMessageBody(userId, id, body) {
      await db.update(runMessages).set({ body }).where(and(eq(runMessages.id, id), eq(runMessages.userId, userId)));
    },
    async updateAlertMessage(userId, id, message) {
      await db.update(alerts).set({ message }).where(and(eq(alerts.id, id), eq(alerts.userId, userId)));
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
      const rows = as<SpendLine & { costMicro?: number }>(
        await db.select().from(spendLines).where(eq(spendLines.userId, userId)),
      );
      return rows.map((row) => ({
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
      return as<AgentMemory>(
        await db
          .select()
          .from(agentMemories)
          .where(and(eq(agentMemories.userId, userId), agent ? eq(agentMemories.agent, agent) : undefined)),
      );
    },
    async addMemory(memory) {
      const row: AgentMemory = { ...memory, id: randomUUID(), createdAt: new Date().toISOString() };
      await db.insert(agentMemories).values(row);
      return row;
    },
    async listLessons(userId, agent) {
      return as<AgentLesson>(
        await db
          .select()
          .from(agentLessons)
          .where(and(eq(agentLessons.userId, userId), agent ? eq(agentLessons.agent, agent) : undefined)),
      );
    },
    async addLesson(lesson) {
      const row: AgentLesson = { ...lesson, id: randomUUID(), createdAt: new Date().toISOString() };
      await db.insert(agentLessons).values(row);
      return row;
    },
    async listDecisions(userId, agent) {
      return as<AgentDecision>(
        await db
          .select()
          .from(agentDecisions)
          .where(and(eq(agentDecisions.userId, userId), agent ? eq(agentDecisions.agent, agent) : undefined)),
      );
    },
    async addDecision(decision) {
      const row: AgentDecision = { ...decision, id: randomUUID(), createdAt: new Date().toISOString() };
      await db.insert(agentDecisions).values(row);
      return row;
    },
    async providerKeyHint(userId) {
      const rows = as<{ hint: string }>(
        await db.select({ hint: providerKeys.hint }).from(providerKeys).where(eq(providerKeys.userId, userId)).limit(1),
      );
      return rows[0]?.hint ?? null;
    },
    async saveProviderKey(userId, ciphertext, hint) {
      await db
        .insert(providerKeys)
        .values({ userId, ciphertext, hint })
        .onConflictDoUpdate({ target: providerKeys.userId, set: { ciphertext, hint } });
    },
    async readProviderKey(userId) {
      const rows = as<{ ciphertext: string }>(
        await db
          .select({ ciphertext: providerKeys.ciphertext })
          .from(providerKeys)
          .where(eq(providerKeys.userId, userId))
          .limit(1),
      );
      return rows[0]?.ciphertext ?? null;
    },
    async deleteProviderKey(userId) {
      await db.delete(providerKeys).where(eq(providerKeys.userId, userId));
    },
    async membership(userId) {
      const rows = as<{ organization: string; role: string }>(
        await db
          .select({ organization: organizations.name, role: memberships.role })
          .from(memberships)
          .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
          .where(eq(memberships.userId, userId))
          .limit(1),
      );
      const row = rows[0];
      if (!row) return null;
      return { organization: row.organization, role: row.role } satisfies Membership;
    },
  };
}
