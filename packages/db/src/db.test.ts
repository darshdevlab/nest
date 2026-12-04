import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, it } from "vitest";
import { dedupeIntegrations } from "./dedupe";
import { createDrizzleStore } from "./drizzle-store";
import { resetMemoryStore } from "./memory";
import { applySchema } from "./postgres";
import { schemaStatements } from "./sql";

const userId = "user_test";

describe("integration dedupe", () => {
  it("keeps two Calendly rows when the names differ", () => {
    const rows = dedupeIntegrations([
      { id: "b", name: "Calendly sales", app: "Calendly", host: "api.calendly.com", status: "Building", lastSync: null },
      { id: "a", name: "Calendly support", app: "Calendly", host: "api.calendly.com", status: "Live", lastSync: "2026-12-02T10:00:00.000Z" },
      { id: "c", name: "Calendly sales", app: "Calendly", host: "api.calendly.com", status: "Live", lastSync: "2026-12-02T11:00:00.000Z" },
    ]);
    expect(rows.map((row) => row.id).sort()).toEqual(["a", "c"]);
  });
});

describe("memory store", () => {
  it("starts empty and chains audit hashes", async () => {
    const store = resetMemoryStore();
    expect(await store.listIntegrations(userId)).toEqual([]);
    expect(await store.listSecrets(userId)).toEqual([]);
    const first = await store.appendAudit({
      userId,
      runId: null,
      agent: "monitor",
      model: null,
      tool: "read_logs",
      args: {},
      decision: "ok",
      costUsd: 0,
    });
    const second = await store.appendAudit({
      userId,
      runId: null,
      agent: "monitor",
      model: null,
      tool: "write_alert",
      args: {},
      decision: "ok",
      costUsd: 0,
    });
    expect(second.prevHash).toBe(first.hash);
    expect(store).not.toHaveProperty("updateAudit");
    expect(store).not.toHaveProperty("deleteAudit");
  });

  it("stores the halt flag per account", async () => {
    const store = resetMemoryStore();
    expect(await store.halt(userId)).toBe(false);
    await store.setHalt(userId, true);
    expect(await store.halt(userId)).toBe(true);
    expect(await store.halt("someone-else")).toBe(false);
    expect(await store.reviewPolicy(userId)).toBe("always");
    await store.setReviewPolicy(userId, "auto");
    expect(await store.reviewPolicy(userId)).toBe("auto");
    expect(await store.reviewPolicy("someone-else")).toBe("always");
    expect(await store.membership(userId)).toBeNull();
  });
});

describe("pglite schemas", () => {
  it("creates the schemas, rejects audit updates, and scopes rows by user", async () => {
    const client = new PGlite();
    for (const statement of schemaStatements()) {
      await client.exec(statement);
    }
    const db = drizzle(client);
    const store = createDrizzleStore(db as never);
    await store.setHalt(userId, false);
    expect(await store.halt(userId)).toBe(false);
    await store.setHalt(userId, true);
    expect(await store.halt(userId)).toBe(true);
    expect(await store.reviewPolicy(userId)).toBe("always");
    await store.setReviewPolicy(userId, "auto");
    expect(await store.reviewPolicy(userId)).toBe("auto");
    expect(await store.halt(userId)).toBe(true);

    const event = await store.appendAudit({
      userId,
      runId: "run_1",
      agent: "developer",
      model: "anthropic/claude-sonnet-5.5",
      tool: "write_code",
      args: { token: "hidden" },
      decision: "allowed",
      costUsd: 0.01,
    });
    expect(event.prevHash).toBe("0".repeat(64));
    const listed = await store.listAudit(userId, "run_1");
    expect(listed).toHaveLength(1);
    expect(await store.listAudit("other")).toHaveLength(0);

    await expect(
      client.query("UPDATE ctl.audit_events SET decision = 'tampered' WHERE id = $1", [event.id]),
    ).rejects.toThrow(/append-only/);
    await expect(client.query("DELETE FROM ctl.audit_events WHERE id = $1", [event.id])).rejects.toThrow(
      /append-only/,
    );

    await store.saveIntegration({
      id: "int_test",
      userId,
      app: "Calendly",
      name: "Calendly",
      docsUrl: "https://developer.calendly.com/api-docs",
      status: "Building",
      owner: "Tester",
      lastSync: null,
      host: "api.calendly.com",
      activeVersionId: null,
    });
    await store.saveVersion({
      id: "ver_1",
      integrationId: "int_test",
      tag: "v1",
      active: false,
      plan: { calls: [] },
    });
    await store.saveVersion({
      id: "ver_2",
      integrationId: "int_test",
      tag: "v2",
      active: false,
      plan: { calls: [] },
    });
    await store.activateVersion(userId, "int_test", "ver_1");
    const versions = await store.listVersions(userId, "int_test");
    expect(versions.find((version) => version.id === "ver_1")?.active).toBe(true);
    expect(versions.find((version) => version.id === "ver_2")?.active).toBe(false);
    const integration = await store.getIntegration(userId, "int_test");
    expect(integration?.activeVersionId).toBe("ver_1");
    expect(await store.getIntegration("other", "int_test")).toBeNull();

    await store.saveSecret(userId, "api.calendly.com", "ciphertext", "••••abcd");
    expect(await store.readSecret(userId, "api.calendly.com")).toBe("ciphertext");
    expect(await store.listSecrets("other")).toEqual([]);
    const saved = await store.addMessage({
      runId: "run_1",
      userId,
      role: "agent",
      agent: "orchestrator",
      body: "Which endpoints should I sync?",
      simulated: true,
    });
    expect(saved.id).toBeTruthy();
    expect(await store.listMessages(userId, "run_1")).toEqual([saved]);
    expect(await store.listMessages("other", "run_1")).toEqual([]);

    const users = await client.query(`SELECT count(*)::int AS count FROM "user"`);
    expect(users.rows[0]).toEqual({ count: 0 });

    await store.saveRun({
      id: "run_1",
      userId,
      integrationId: "int_test",
      state: "MONITOR",
      scenario: "product",
      mode: "manual",
      spec: { app: "Calendly" },
      design: null,
      plan: null,
      sandbox: { ok: true },
      records: [],
      costUsd: 1.5,
      tokensIn: 0,
      tokensOut: 0,
      testLoops: 0,
      qaLoops: 0,
      toolCalls: 0,
      g1: null,
      g2: null,
      error: null,
      simulated: false,
      steps: [{ id: "s", agent: "monitor", state: "MONITOR", message: "ok", model: null }],
      product: {
        approval: "ask",
        gate: "done",
        source: { kind: "text", label: "Docs", text: "GET /users/me" },
        trd: "a very long requirements document that must stay in the payload",
        planSteps: [],
        endpoints: [],
        auth: "Bearer",
        pagination: "cursor",
        fields: [],
        risk: "Read only.",
        hld: "",
        lld: "",
        docApproval: null,
        commits: [],
        pr: {
          title: "Read",
          number: 1,
          branch: "nest/calendly-read",
          status: "open",
          checks: [],
          files: [],
          url: "https://github.com/example/pull/1",
        },
        monitor: {
          lastSync: "2026-12-03T00:00:00.000Z",
          successRate: 1,
          latencyP95: 40,
          recordsSynced: 2,
          errorRate: 0,
          nextSync: "Every hour",
          history: [],
          series: [2],
        },
        rows: [],
        samples: [],
        sandboxLogs: [],
      },
      createdAt: "2026-12-03T00:00:00.000Z",
    });
    const summaries = await store.listRunSummaries(userId);
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      id: "run_1",
      state: "MONITOR",
      prUrl: "https://github.com/example/pull/1",
      costUsd: 1.5,
      lastAgent: "monitor",
      sandboxOk: true,
      specApp: "Calendly",
      hasProduct: true,
      simulated: false,
    });
    expect(summaries[0]?.monitor?.recordsSynced).toBe(2);
    expect(JSON.stringify(summaries[0])).not.toContain("very long requirements");
    expect(await store.listRunSummaries("other")).toEqual([]);
  });

  it("applies ddl once and then reads only the schema version", async () => {
    const client = new PGlite();
    let statements = 0;
    const query = async (statement: string) => {
      statements += 1;
      const result = await client.query<Record<string, unknown>>(statement);
      return result.rows;
    };
    await applySchema(query);
    expect(statements).toBeGreaterThan(10);
    statements = 0;
    await applySchema(query);
    expect(statements).toBe(1);
  });
});
