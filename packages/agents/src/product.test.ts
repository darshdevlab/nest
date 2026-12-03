import { resetMemoryStore } from "@nest/db";
import { describe, expect, it } from "vitest";
import { decideProduct, raiseBudgetHold, startProductRun } from "./product";

const userId = "user_test";
const source = {
  kind: "url" as const,
  label: "https://developer.calendly.com/api-docs",
  text: "Calendly API\nGET /users/me\nGET /organization_memberships",
};

describe("product flow", () => {
  it("auto approves through merge, data, and alerts", async () => {
    const store = resetMemoryStore();
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    expect(started.state).toBe("INTAKE");
    expect(started.product?.gate).toBe("brief");
    const run = await decideProduct(store, started, "ready", "Tester");
    expect(run.state).toBe("MONITOR");
    expect(run.simulated).toBe(true);
    expect(run.product?.gate).toBe("done");
    expect(run.product?.trd).toContain("## Safeguards");
    expect(run.product?.pr).toMatchObject({
      status: "merged",
      number: 0,
      branch: "nest/calendly-sales-read",
      url: null,
    });
    expect(run.product?.pr?.title).toContain("Calendly sales");
    expect(run.product?.commits ?? []).toEqual([]);
    expect(run.product?.docApproval).toEqual({ trd: "Architect", hld: "Architect", lld: "Architect" });
    const names = (run.plan as { files: Array<{ name: string }> }).files.map((file) => file.name);
    expect(names).toEqual(
      expect.arrayContaining(["client.ts", "auth.ts", "users.ts", "usage.ts", "pagination.ts", "errors.ts", "logging.ts", "users.test.ts"]),
    );
    expect(run.product?.rows).toHaveLength(6);
    expect(run.product?.sandboxLogs.some((line) => line.includes("page 2"))).toBe(true);
    const alerts = await store.listAlerts(userId);
    expect(alerts.map((alert) => alert.kind)).toEqual(expect.arrayContaining(["plan", "pr", "merged", "promoted"]));
    expect(alerts.map((alert) => alert.kind)).not.toEqual(expect.arrayContaining(["sync", "token"]));
    expect(alerts.every((alert) => alert.read === false)).toBe(true);
  });

  it("creates a second Calendly integration when the name is different", async () => {
    const store = resetMemoryStore();
    const first = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    await decideProduct(store, first, "ready", "Tester");
    const second = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly support",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    expect(second.integrationId).not.toBe(first.integrationId);
    const rows = await store.listIntegrations(userId);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.app)).toEqual(["Calendly", "Calendly"]);
    expect(rows.map((row) => row.name).sort()).toEqual(["Calendly sales", "Calendly support"]);
    const messages = await store.listMessages(userId, second.id);
    expect(messages.some((message) => message.body.includes("Calendly support") && message.body.includes("four questions"))).toBe(true);
  });

  it("asks before the plan, the merge, and promotion", async () => {
    const store = resetMemoryStore();
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "ask",
      source,
      docsUrl: source.label,
    });
    expect(started.state).toBe("INTAKE");
    const run = await decideProduct(store, started, "ready", "Tester");
    expect(run.state).toBe("G1");
    expect(run.product?.rows).toEqual([]);
    const planned = await decideProduct(store, run, "approve-plan", "Tester");
    expect(planned.state).toBe("MERGE");
    expect(planned.product?.pr.number).toBe(0);
    expect(planned.product?.pr.url).toBeNull();
    expect(planned.product?.pr.status).toBe("open");
    expect(planned.product?.pr.title).toContain("Calendly sales");
    expect(planned.product?.pr.branch).toBe("nest/calendly-sales-read");
    const merged = await decideProduct(store, planned, "approve-merge", "Tester");
    expect(merged.state).toBe("G2");
    expect(merged.product?.pr.status).toBe("merged");
    expect(merged.product?.pr.url).toBeNull();
    expect(merged.product?.rows).toEqual([]);
    const live = await decideProduct(store, merged, "approve-promote", "Tester");
    expect(live.state).toBe("MONITOR");
    expect(live.product?.rows).toHaveLength(6);
    const integration = await store.getIntegration(userId, live.integrationId);
    expect(integration?.status).toBe("Live");
  });

  it("keeps a rejected plan and a change request off production", async () => {
    const store = resetMemoryStore();
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "ask",
      source: { kind: "text", label: "Pasted documentation", text: source.text },
      docsUrl: source.label,
    });
    const run = await decideProduct(store, started, "ready", "Tester");
    const revised = await decideProduct(store, run, "request-changes", "Tester", "Also pull last active date");
    expect(revised.state).toBe("G1");
    expect(revised.product?.trd).toContain("Also pull last active date");
    expect(started.product?.planSteps.find((step) => step.agent === "devops")?.detail).toBe(
      "Read Calendly sales users and memberships on nest/calendly-sales-read. Merge when the gates pass.",
    );
    const rejected = await decideProduct(store, revised, "reject", "Tester");
    expect(rejected.state).toBe("NEEDS_HUMAN");
    expect(await store.listRecords(userId, rejected.integrationId, "data")).toEqual([]);
  });

  it("pauses when an agent is over the plan and can resume", async () => {
    const store = resetMemoryStore();
    const run = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "ask",
      source,
      docsUrl: source.label,
    });
    const held = await raiseBudgetHold(store, run);
    expect(held.state).toBe("NEEDS_HUMAN");
    expect(held.budgetHold).toMatchObject({ agent: "developer", extraUsd: 0.22 });
    const messages = await store.listMessages(userId, held.id);
    expect(messages.some((message) => message.kind === "budget" && message.body.includes("0.22"))).toBe(true);
    const resumed = await decideProduct(store, held, "resume-budget", "Tester");
    expect(resumed.budgetHold).toBeNull();
    expect(resumed.state).toBe("INTAKE");
    const reduced = await decideProduct(store, resumed, "reduce-budget", "Tester");
    const after = await store.listMessages(userId, reduced.id);
    expect(after.some((message) => message.body.includes("free fallback"))).toBe(true);
  });

  it("stops a product run when the kill switch is on", async () => {
    const store = resetMemoryStore();
    await store.setHalt(userId, true);
    const run = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    expect(run.state).toBe("HALTED");
    expect(run.product?.rows).toEqual([]);
  });
});
