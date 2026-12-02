import { createMemoryStore } from "@nest/db";
import { describe, expect, it } from "vitest";
import { settleSimulation, simulationPlan, startSimulation } from "./simulate";

describe("scripted simulation", () => {
  it("runs the happy path with every gate passing", async () => {
    const store = createMemoryStore();
    const run = await startSimulation(store, { userId: "user-1", owner: "Darsh Dave", scenario: "demo-happy" });
    expect(run.simulated).toBe(true);
    expect(run.state).toBe("MONITOR");
    const plan = simulationPlan("demo-happy");
    expect(plan.gates.every((gate) => gate.status === "pass")).toBe(true);
    expect(plan.files.map((file) => file.name)).toEqual([
      "client.ts",
      "auth.ts",
      "users.ts",
      "errors.ts",
      "pagination.ts",
      "logging.ts",
    ]);
    expect(plan.files.every((file) => file.simulated)).toBe(true);
    const versions = await store.listVersions("user-1", run.integrationId);
    expect(versions.map((version) => version.tag).sort()).toEqual(["v1", "v2"]);
    const agents = run.steps.map((item) => item.agent);
    expect(agents).toEqual(["orchestrator", "doc-reader", "architect", "developer", "tester", "qa", "devops", "monitor"]);
  });

  it("stops a gate failure for a person, then promotes on approval", async () => {
    const store = createMemoryStore();
    const run = await startSimulation(store, { userId: "user-1", owner: "Darsh Dave", scenario: "demo-gate" });
    expect(run.state).toBe("G2");
    const spend = (run.plan as { gates: Array<{ id: string; status: string; simulated: boolean }> }).gates.find(
      (gate) => gate.id === "spend",
    );
    expect(spend).toMatchObject({ status: "fail", simulated: true });
    const promoted = await settleSimulation(store, run, "approve", "Darsh Dave");
    expect(promoted.state).toBe("MONITOR");
    const after = (promoted.plan as { gates: Array<{ id: string; status: string }> }).gates.find((gate) => gate.id === "spend");
    expect(after?.status).toBe("pass");
    const integration = await store.getIntegration("user-1", run.integrationId);
    expect(integration?.status).toBe("Live");
  });

  it("stops when the kill switch is on", async () => {
    const store = createMemoryStore();
    await store.setHalt("user-1", true);
    const run = await startSimulation(store, { userId: "user-1", owner: "Darsh Dave", scenario: "demo-happy" });
    expect(run.state).toBe("HALTED");
    expect(run.error).toBe("Kill switch is on.");
  });
});
