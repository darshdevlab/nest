import { advanceUntilGate, decide } from "@nest/agents";
import { getStore } from "@nest/api";
import { defineHook } from "workflow";

export const gateHook = defineHook<{ decision: "approve" | "reject"; actor: string }>();
export const tokenHook = defineHook<{ actor: string }>();

export async function integrationWorkflow(runId: string) {
  "use workflow";
  let state = await stepUntilPause(runId);
  if (state === "G1") {
    const g1 = await gateHook.create({ token: `${runId}:G1` });
    state = await stepDecision(runId, "G1", g1.decision, g1.actor);
  }
  if (state === "NEEDS_TOKEN") {
    await tokenHook.create({ token: `${runId}:token` });
    state = await stepResumeTest(runId);
  }
  if (state === "G2") {
    const g2 = await gateHook.create({ token: `${runId}:G2` });
    await stepDecision(runId, "G2", g2.decision, g2.actor);
  }
}

async function stepUntilPause(runId: string) {
  "use step";
  const store = await getStore();
  const run = await advanceUntilGate(store, runId);
  return run.state;
}

async function stepDecision(
  runId: string,
  gate: "G1" | "G2",
  decision: "approve" | "reject",
  actor: string,
) {
  "use step";
  const store = await getStore();
  const run = await decide(store, runId, gate, decision, actor);
  return run.state;
}

async function stepResumeTest(runId: string) {
  "use step";
  const store = await getStore();
  const current = await store.loadRun(runId);
  if (current && current.state === "NEEDS_TOKEN") {
    current.state = "TEST";
    await store.saveRun(current);
  }
  const run = await advanceUntilGate(store, runId);
  return run.state;
}
