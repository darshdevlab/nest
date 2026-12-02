import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, it } from "vitest";
import { createDrizzleStore } from "./drizzle-store";
import { resetMemoryStore } from "./memory";
import { AUDIT_TRIGGER_SQL, SCHEMA_SQL } from "./sql";

describe("memory store", () => {
  it("seeds the demo user and refuses audit mutation by not exposing update", async () => {
    const store = resetMemoryStore();
    const user = await store.findUser("darsh@acme.com");
    expect(user?.name).toBe("Darsh Dave");
    const first = await store.appendAudit({
      runId: null,
      agent: "monitor",
      model: null,
      tool: "read_logs",
      args: {},
      decision: "ok",
      costUsd: 0,
    });
    const second = await store.appendAudit({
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

  it("stores the halt flag", async () => {
    const store = resetMemoryStore();
    expect(await store.halt()).toBe(false);
    await store.setHalt(true);
    expect(await store.halt()).toBe(true);
  });
});

describe("pglite schemas", () => {
  it("creates ctl, staging, and data, and rejects audit updates", async () => {
    const client = new PGlite();
    await client.exec(SCHEMA_SQL);
    await client.exec(AUDIT_TRIGGER_SQL);
    const db = drizzle(client);
    const store = createDrizzleStore(db as never);
    await store.setHalt(false);
    expect(await store.halt()).toBe(false);
    await store.setHalt(true);
    expect(await store.halt()).toBe(true);

    const event = await store.appendAudit({
      runId: "run_1",
      agent: "developer",
      model: "anthropic/claude-sonnet-5.5",
      tool: "write_code",
      args: { token: "hidden" },
      decision: "allowed",
      costUsd: 0.01,
    });
    expect(event.prevHash).toBe("0".repeat(64));
    const listed = await store.listAudit("run_1");
    expect(listed).toHaveLength(1);

    await expect(
      client.query("UPDATE ctl.audit_events SET decision = 'tampered' WHERE id = $1", [event.id]),
    ).rejects.toThrow(/append-only/);
    await expect(
      client.query("DELETE FROM ctl.audit_events WHERE id = $1", [event.id]),
    ).rejects.toThrow(/append-only/);

    await store.saveIntegration({
      id: "int_test",
      app: "Calendly",
      docsUrl: "https://developer.calendly.com/api-docs",
      status: "Building",
      owner: "Darsh Dave",
      lastSync: "—",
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
    await store.activateVersion("int_test", "ver_1");
    const versions = await store.listVersions("int_test");
    expect(versions.find((version) => version.id === "ver_1")?.active).toBe(true);
    expect(versions.find((version) => version.id === "ver_2")?.active).toBe(false);
    const integration = await store.getIntegration("int_test");
    expect(integration?.activeVersionId).toBe("ver_1");
  });
});
