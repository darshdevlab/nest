import { randomUUID } from "node:crypto";
import type { Run, RunStep, Store } from "@nest/db";

export type DemoScenario = "demo-happy" | "demo-gate";

export interface SimGate {
  id: string;
  name: string;
  status: "pass" | "fail";
  why: string;
  evidence: string;
  simulated: true;
}

export interface SimFile {
  name: string;
  body: string;
  simulated: true;
}

export interface SimPlan {
  simulated: true;
  files: SimFile[];
  gates: SimGate[];
}

const CLIENT = `export async function calendlyGet(path: string, token: string) {
  const response = await fetch("https://api.calendly.com" + path, {
    method: "GET",
    headers: { authorization: "Bearer " + token, accept: "application/json" },
  });
  if (response.status === 429) throw new Error("Calendly rate limited the call.");
  if (!response.ok) throw new Error("Calendly returned " + response.status);
  return response.json();
}
`;

const AUTH = `export function bearer(token: string) {
  if (!token) throw new Error("Missing token.");
  return { authorization: "Bearer " + token };
}
`;

const USERS = `export function listUsers(token: string) {
  return calendlyGet("/users/me", token);
}
export function listMemberships(token: string) {
  return calendlyGet("/organization_memberships", token);
}
`;

const ERRORS = `export function explain(status: number) {
  if (status === 401) return "The token was rejected.";
  if (status === 429) return "Wait and retry the GET.";
  return "The call failed.";
}
`;

const PAGING = `export async function eachPage(token: string, path: string) {
  let next = path;
  const rows = [];
  while (next) {
    const page = await calendlyGet(next, token);
    rows.push(...(page.collection ?? []));
    next = page.pagination?.next_page ?? "";
  }
  return rows;
}
`;

const LOGS = `export function logCall(path: string, status: number) {
  console.log(JSON.stringify({ simulated: true, method: "GET", path, status }));
}
`;

function files(): SimFile[] {
  return [
    { name: "client.ts", body: CLIENT, simulated: true },
    { name: "auth.ts", body: AUTH, simulated: true },
    { name: "users.ts", body: USERS, simulated: true },
    { name: "errors.ts", body: ERRORS, simulated: true },
    { name: "pagination.ts", body: PAGING, simulated: true },
    { name: "logging.ts", body: LOGS, simulated: true },
  ];
}

function gates(kind: DemoScenario): SimGate[] {
  const over = kind === "demo-gate";
  return [
    {
      id: "egress",
      name: "Egress allowlist",
      status: "pass",
      why: "Only api.calendly.com is allowed out of the sandbox.",
      evidence: "Host allowlist: api.calendly.com",
      simulated: true,
    },
    {
      id: "get",
      name: "GET only",
      status: "pass",
      why: "The plan has no write calls.",
      evidence: "GET /users/me, GET /organization_memberships",
      simulated: true,
    },
    {
      id: "secrets",
      name: "Secret isolation",
      status: "pass",
      why: "The token stays in the Tool Gateway. The model never sees it.",
      evidence: "Model input has no token field.",
      simulated: true,
    },
    {
      id: "spend",
      name: "Spend cap $2.50",
      status: over ? "fail" : "pass",
      why: over ? "Simulated spend is $2.80, over the $2.50 review line." : "Simulated spend is $0.04, under $2.50.",
      evidence: over ? "$2.8000 simulated" : "$0.0400 simulated",
      simulated: true,
    },
    {
      id: "risk",
      name: "Risk threshold",
      status: "pass",
      why: "The spec is read-only.",
      evidence: "No POST, PUT, PATCH, or DELETE.",
      simulated: true,
    },
    {
      id: "sandbox",
      name: "Sandbox before production",
      status: "pass",
      why: "The sandbox finished before any promotion.",
      evidence: "Simulated GET /users/me returned 200.",
      simulated: true,
    },
    {
      id: "review",
      name: "Human review",
      status: over ? "fail" : "pass",
      why: over ? "A gate failed, so a person has to approve promotion." : "Every gate passed, so review stays automatic.",
      evidence: over ? "Waiting for a person." : "Automatic promotion.",
      simulated: true,
    },
  ];
}

function step(agent: string, message: string): RunStep {
  return { id: randomUUID(), agent, state: "MONITOR", message, model: "simulated" };
}

function baseSteps(): RunStep[] {
  return [
    step("orchestrator", "Planned a read-only Calendly connector. Simulated."),
    step("doc-reader", "Read the docs into a GET-only spec. Simulated."),
    step("architect", "Wrote the design. A new client is justified. Simulated."),
    step("developer", "Generated the client, auth, users, errors, pagination, and logging. Simulated."),
    step("tester", "Sandbox GET /users/me returned a simulated 200."),
    step("qa", "No write calls and no secrets in the diff. Simulated."),
  ];
}

export function simulationPlan(kind: DemoScenario): SimPlan {
  return { simulated: true, files: files(), gates: gates(kind) };
}

export async function startSimulation(
  store: Store,
  input: { userId: string; owner: string; scenario: DemoScenario; name?: string },
): Promise<Run> {
  const halted = await store.halt(input.userId);
  const integrationId = randomUUID();
  const runId = randomUUID();
  const kind = input.scenario;
  const plan = simulationPlan(kind);
  const steps = baseSteps();
  if (halted) {
    steps.push(step("orchestrator", "Kill switch is on. The simulated run stopped."));
  } else if (kind === "demo-happy") {
    steps.push(step("devops", "Promoted v2. v1 stays available for rollback. Simulated."));
    steps.push(step("monitor", "Watching production syncs. Simulated."));
  } else {
    steps.push(step("orchestrator", "Spend crossed $2.50. A person has to approve promotion. Simulated."));
  }
  const run: Run = {
    id: runId,
    userId: input.userId,
    integrationId,
    state: halted ? "HALTED" : kind === "demo-happy" ? "MONITOR" : "G2",
    scenario: kind,
    mode: "auto",
    spec: {
      app: "Calendly",
      host: "api.calendly.com",
      endpoints: [
        { method: "GET", path: "/users/me" },
        { method: "GET", path: "/organization_memberships" },
      ],
      simulated: true,
    },
    design: {
      trd: "Read users and memberships from Calendly. Simulated.",
      hld: "Browser to Nest to the Tool Gateway to the sandbox. Simulated.",
      lld: "GET only, bearer auth, cursor pagination, structured logs. Simulated.",
    },
    plan,
    sandbox: {
      ok: !halted,
      simulated: true,
      logs: ["simulated GET https://api.calendly.com/users/me 200", "simulated rows: 1"],
    },
    records: [],
    costUsd: kind === "demo-gate" ? 1.2 : 0.04,
    tokensIn: 800,
    tokensOut: 400,
    testLoops: 0,
    qaLoops: 0,
    toolCalls: 4,
    g1: "approve",
    g2: halted ? null : kind === "demo-happy" ? "approve" : null,
    error: halted ? "Kill switch is on." : kind === "demo-gate" ? "Spend crossed $1. A person has to approve promotion." : null,
    simulated: true,
    steps,
    product: null,
    createdAt: new Date().toISOString(),
  };
  await store.saveIntegration({
    id: integrationId,
    userId: input.userId,
    app: "Calendly",
    name: input.name?.trim() || "Calendly",
    docsUrl: "https://developer.calendly.com/api-docs",
    status: run.state === "MONITOR" ? "Live" : run.state === "HALTED" ? "Halted" : "Waiting approval",
    owner: input.owner,
    lastSync: run.state === "MONITOR" ? new Date().toISOString() : null,
    host: "api.calendly.com",
    activeVersionId: null,
  });
  if (kind === "demo-happy" && !halted) {
    const previous = randomUUID();
    const current = randomUUID();
    await store.saveVersion({ id: previous, integrationId, tag: "v1", active: false, plan });
    await store.saveVersion({ id: current, integrationId, tag: "v2", active: true, plan });
    await store.activateVersion(input.userId, integrationId, current);
  }
  await store.saveRun(run);
  await store.appendAudit({
    userId: input.userId,
    runId,
    agent: "orchestrator",
    model: "simulated",
    tool: null,
    args: { scenario: kind, simulated: true },
    decision: "simulated-run",
    costUsd: run.costUsd,
  });
  return run;
}

export async function settleSimulation(store: Store, run: Run, decision: "approve" | "reject", actor: string): Promise<Run> {
  const plan = (run.plan ?? {}) as SimPlan;
  const gates = Array.isArray(plan.gates) ? plan.gates : [];
  if (decision === "reject") {
    run.state = "NEEDS_HUMAN";
    run.g2 = "reject";
    run.error = `${actor} rejected promotion.`;
    run.steps.push(step("orchestrator", `${actor} rejected promotion. Simulated.`));
    await store.saveRun(run);
    const integration = await store.getIntegration(run.userId, run.integrationId);
    if (integration) {
      integration.status = "Failing";
      await store.saveIntegration(integration);
    }
    return run;
  }
  for (const gate of gates) {
    if (gate.status === "fail") {
      gate.status = "pass";
      gate.why = `${actor} approved the exception.`;
      gate.evidence = "Approved by a person. Simulated.";
    }
  }
  plan.gates = gates;
  run.plan = plan;
  run.g2 = "approve";
  run.error = null;
  run.state = "MONITOR";
  run.steps.push(step("devops", "Promoted v2 after approval. v1 stays available for rollback. Simulated."));
  run.steps.push(step("monitor", "Watching production syncs. Simulated."));
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (integration) {
    const previous = randomUUID();
    const current = randomUUID();
    await store.saveVersion({ id: previous, integrationId: integration.id, tag: "v1", active: false, plan });
    await store.saveVersion({ id: current, integrationId: integration.id, tag: "v2", active: true, plan });
    await store.activateVersion(run.userId, integration.id, current);
    integration.status = "Live";
    integration.lastSync = new Date().toISOString();
    await store.saveIntegration(integration);
  }
  await store.addApproval({ id: randomUUID(), runId: run.id, gate: "G2", decision: "approve", actor });
  await store.saveRun(run);
  return run;
}
