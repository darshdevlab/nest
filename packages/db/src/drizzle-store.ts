import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { GENESIS_HASH, auditHash } from "@nest/gateway";
import {
  alerts,
  approvals,
  auditEvents,
  connectorVersions,
  dataRecords,
  integrations,
  runs,
  sessions,
  stagingRecords,
  systemFlags,
  users,
} from "./schema";
import type { AuditEvent, DataRecord, Integration, Run, Session, Store, User, Version } from "./types";

// Both the Neon HTTP driver and pglite satisfy this query builder.
// The concrete driver is chosen by the caller.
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
    async findUser(email) {
      const rows = as<User>(await db.select().from(users).where(eq(users.email, email)));
      return rows[0] ?? null;
    },
    async createSession(user) {
      const session: Session = {
        id: randomUUID(),
        userId: user.id,
        email: user.email,
        name: user.name,
      };
      await db.insert(sessions).values(session);
      return session;
    },
    async readSession(id) {
      const rows = as<Session>(await db.select().from(sessions).where(eq(sessions.id, id)));
      return rows[0] ?? null;
    },
    async deleteSession(id) {
      await db.delete(sessions).where(eq(sessions.id, id));
    },
    async listIntegrations() {
      return as<Integration>(await db.select().from(integrations));
    },
    async getIntegration(id) {
      const rows = as<Integration>(
        await db.select().from(integrations).where(eq(integrations.id, id)),
      );
      return rows[0] ?? null;
    },
    async saveIntegration(row) {
      await db
        .insert(integrations)
        .values(row)
        .onConflictDoUpdate({ target: integrations.id, set: row });
    },
    async listRuns(integrationId) {
      const rows = as<{ payload: Run }>(await db.select().from(runs));
      return rows
        .map((row) => row.payload)
        .filter((run) => !integrationId || run.integrationId === integrationId);
    },
    async getRun(id) {
      const rows = as<{ payload: Run }>(await db.select().from(runs).where(eq(runs.id, id)));
      return rows[0]?.payload ?? null;
    },
    async saveRun(run) {
      const value = {
        id: run.id,
        integrationId: run.integrationId,
        state: run.state,
        scenario: run.scenario,
        mode: run.mode,
        payload: run,
      };
      await db.insert(runs).values(value).onConflictDoUpdate({ target: runs.id, set: value });
    },
    async listVersions(integrationId) {
      const rows = as<Version>(await db.select().from(connectorVersions));
      return rows.filter((version) => version.integrationId === integrationId);
    },
    async saveVersion(version) {
      await db
        .insert(connectorVersions)
        .values(version)
        .onConflictDoUpdate({ target: connectorVersions.id, set: version });
    },
    async activateVersion(integrationId, versionId) {
      const rows = as<Version>(await db.select().from(connectorVersions));
      for (const version of rows) {
        if (version.integrationId !== integrationId) continue;
        await db
          .update(connectorVersions)
          .set({ active: version.id === versionId })
          .where(eq(connectorVersions.id, version.id));
      }
      await db
        .update(integrations)
        .set({ activeVersionId: versionId })
        .where(eq(integrations.id, integrationId));
    },
    async appendAudit(event) {
      const existing = as<AuditEvent>(await db.select().from(auditEvents));
      const prev = existing.at(-1)?.hash ?? GENESIS_HASH;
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
      await db.insert(auditEvents).values({
        ...row,
        costUsd: Math.round(row.costUsd * 1_000_000),
      });
      return row;
    },
    async listAudit(runId) {
      const rows = as<AuditEvent & { costUsd: number }>(await db.select().from(auditEvents));
      return rows
        .map((row) => ({ ...row, costUsd: row.costUsd / 1_000_000 }))
        .filter((row) => !runId || row.runId === runId);
    },
    async halt() {
      const rows = as<{ halt: boolean }>(
        await db.select().from(systemFlags).where(eq(systemFlags.id, "global")),
      );
      return rows[0]?.halt ?? false;
    },
    async setHalt(halt) {
      await db
        .insert(systemFlags)
        .values({ id: "global", halt })
        .onConflictDoUpdate({ target: systemFlags.id, set: { halt } });
    },
    async listAlerts() {
      return as<import("./types").Alert>(await db.select().from(alerts));
    },
    async addAlert(alert) {
      await db.insert(alerts).values(alert);
    },
    async addApproval(approval) {
      await db.insert(approvals).values(approval);
    },
    async listApprovals(runId) {
      const rows = as<import("./types").Approval>(await db.select().from(approvals));
      return rows.filter((approval) => approval.runId === runId);
    },
    async replaceRecords(integrationId, schema, rows) {
      const table = recordTable(schema);
      const current = as<DataRecord>(await db.select().from(table));
      for (const row of current) {
        if (row.integrationId === integrationId) {
          await db.delete(table).where(eq(table.id, row.id));
        }
      }
      for (const row of rows) await db.insert(table).values(row);
    },
    async listRecords(integrationId, schema) {
      const table = recordTable(schema);
      const rows = as<DataRecord>(await db.select().from(table));
      return rows.filter((row) => row.integrationId === integrationId);
    },
  };
}
