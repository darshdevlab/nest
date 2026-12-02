import { randomUUID } from "node:crypto";
import type { Alert, ProductRow, Run, RunProduct, Store } from "@nest/db";
import { GatewayError } from "@nest/gateway";
import { simulationPlan } from "./simulate";

export type ProductAction = "approve-plan" | "request-changes" | "approve-merge" | "approve-promote" | "reject";

const ROWS: ProductRow[] = [
  { id: "row-ava", user: "ava.patel@calendly.example", licence: "Admin seat", role: "Owner", lastActive: "2026-12-01T18:04:00.000Z", logins: 42, events: 18 },
  { id: "row-leo", user: "leo.nguyen@calendly.example", licence: "User seat", role: "User", lastActive: "2026-11-28T09:12:00.000Z", logins: 17, events: 6 },
  { id: "row-mina", user: "mina.okafor@calendly.example", licence: "User seat", role: "User", lastActive: "2026-12-02T07:41:00.000Z", logins: 9, events: 4 },
  { id: "row-sam", user: "sam.reyes@calendly.example", licence: "Admin seat", role: "Admin", lastActive: "2026-11-30T15:22:00.000Z", logins: 28, events: 11 },
  { id: "row-priya", user: "priya.shah@calendly.example", licence: "User seat", role: "User", lastActive: "2026-12-01T11:05:00.000Z", logins: 5, events: 2 },
  { id: "row-noah", user: "noah.berg@calendly.example", licence: "User seat", role: "User", lastActive: "2026-11-19T20:18:00.000Z", logins: 3, events: 1 },
];

const USAGE = `export function usage(user: { logins: number; events: number }) {
  return { logins: user.logins, events: user.events };
}
`;

const TEST = `import { listUsers } from "./users";

test("reads the signed-in user with GET", async () => {
  const me = await listUsers("token");
  if (!me) throw new Error("Expected a user.");
});
`;

const TRD = `# Calendly read connector

## Scope
Read the signed-in user and organization memberships. No writes.

## Endpoints
- GET /users/me
- GET /organization_memberships

## Auth
Bearer token, stored in the Tool Gateway. The model never sees the token.

## Data model
User email, seat, role, last active, login count, and event count.

## Pagination
Cursor pages on organization memberships. Count 20.

## Errors
401 means the token was rejected. 429 waits and retries the GET.

## Logging
Each call logs method, path, status, and latency. Tokens are redacted.

## Rate limits
Retry a 429 once, then stop the page loop.

## Safeguards
Egress is api.calendly.com only. GET only. Sandbox before production. A person approves when Ask mode is on.
`;

function logs(): string[] {
  return [
    "2026-12-02T10:00:01.102Z GET https://api.calendly.com/users/me 200 84ms",
    "2026-12-02T10:00:01.240Z GET https://api.calendly.com/organization_memberships?count=20 200 120ms page 1",
    "2026-12-02T10:00:01.410Z GET https://api.calendly.com/organization_memberships?count=20&page_token=next 200 96ms page 2",
    "2026-12-02T10:00:01.430Z retry skipped. No 429 on this run.",
    "2026-12-02T10:00:01.450Z simulated rows: 6. Token redacted.",
  ];
}

function samples(): RunProduct["samples"] {
  return [
    {
      name: "GET /users/me",
      body: `{ "resource": { "email": "ava.patel@calendly.example", "role": "Owner", "updated_at": "2026-12-01T18:04:00.000Z" }, "authorization": "Bearer ••••" }`,
    },
    {
      name: "GET /organization_memberships",
      body: `{ "collection": [{ "role": "User", "user": { "email": "leo.nguyen@calendly.example" } }], "pagination": { "next_page": "redacted" } }`,
    },
  ];
}

function planSteps(): RunProduct["planSteps"] {
  return [
    { agent: "doc-reader", title: "Read the docs", detail: "Pull GET /users/me and GET /organization_memberships." },
    { agent: "architect", title: "Write the design", detail: "Bearer auth, cursor pagination, six data fields, read-only risk." },
    { agent: "developer", title: "Write the client", detail: "client, auth, users, usage, pagination, errors, logging, and a test." },
    { agent: "tester", title: "Run the sandbox", detail: "Two pages, timestamps, latency, one skipped retry." },
    { agent: "qa", title: "Review the diff", detail: "No write calls and no secrets in the files." },
    { agent: "devops", title: "Open the pull request", detail: "Branch nest/calendly-read. Merge when the gates pass." },
    { agent: "monitor", title: "Watch syncs", detail: "Last sync, success rate, p95 latency, and sync history." },
  ];
}

function pull(status: "open" | "merged"): RunProduct["pr"] {
  return {
    title: "Read Calendly users and memberships",
    number: 128,
    branch: "nest/calendly-read",
    status,
    checks: [
      { name: "Sandbox", status: "pass" },
      { name: "Types", status: "pass" },
      { name: "Tests", status: "pass" },
    ],
    files: [
      { name: "users.ts", patch: "@@ -1,2 +1,4 @@\n export function listUsers(token) {\n   return calendlyGet(\"/users/me\", token);\n }\n+export function listMemberships(token) {\n+  return calendlyGet(\"/organization_memberships\", token);\n+}" },
      { name: "usage.ts", patch: "@@ -0,0 +1,3 @@\n+export function usage(user) {\n+  return { logins: user.logins, events: user.events };\n+}" },
    ],
  };
}

function quietMonitor(): RunProduct["monitor"] {
  return {
    lastSync: null,
    successRate: 0,
    latencyP95: 0,
    recordsSynced: 0,
    errorRate: 0,
    nextSync: "After promotion",
    history: [],
    series: [],
  };
}

function liveMonitor(syncedAt: string): RunProduct["monitor"] {
  return {
    lastSync: syncedAt,
    successRate: 0.98,
    latencyP95: 140,
    recordsSynced: ROWS.length,
    errorRate: 0.02,
    nextSync: "In 15 minutes",
    history: [
      { at: "2026-12-02T09:00:00.000Z", status: "failed", latencyMs: 800, records: 0 },
      { at: "2026-12-02T09:15:00.000Z", status: "ok", latencyMs: 132, records: 6 },
      { at: "2026-12-02T09:30:00.000Z", status: "ok", latencyMs: 118, records: 6 },
      { at: "2026-12-02T09:45:00.000Z", status: "ok", latencyMs: 141, records: 6 },
      { at: syncedAt, status: "ok", latencyMs: 126, records: 6 },
    ],
    series: [800, 132, 118, 141, 126],
  };
}

function buildProduct(approval: "auto" | "ask", source: RunProduct["source"], gate: RunProduct["gate"]): RunProduct {
  return {
    approval,
    gate,
    source,
    trd: TRD,
    planSteps: planSteps(),
    endpoints: [
      { method: "GET", path: "/users/me" },
      { method: "GET", path: "/organization_memberships" },
    ],
    auth: "Bearer token in the Tool Gateway",
    pagination: "Cursor pages, count 20",
    fields: ["email", "seat", "role", "last active", "logins", "events"],
    risk: "Read only. No POST, PUT, PATCH, or DELETE.",
    pr: pull(gate === "done" || gate === "promote" ? "merged" : "open"),
    monitor: gate === "done" ? liveMonitor(new Date().toISOString()) : quietMonitor(),
    rows: gate === "done" ? ROWS : [],
    samples: samples(),
    sandboxLogs: logs(),
  };
}

async function notify(store: Store, userId: string, integrationId: string, level: Alert["level"], kind: string, message: string) {
  await store.addAlert({
    id: randomUUID(),
    userId,
    integrationId,
    level,
    kind,
    read: false,
    createdAt: new Date().toISOString(),
    message,
  });
}

function step(agent: string, message: string, state: Run["state"]) {
  return { id: randomUUID(), agent, state, message, model: "simulated" };
}

export async function startProductRun(
  store: Store,
  input: {
    userId: string;
    owner: string;
    approval: "auto" | "ask";
    source: RunProduct["source"];
    docsUrl: string;
  },
): Promise<Run> {
  const halted = await store.halt(input.userId);
  const integrationId = randomUUID();
  const auto = input.approval === "auto" && !halted;
  const product = buildProduct(input.approval, input.source, halted ? "plan" : auto ? "done" : "plan");
  const plan = simulationPlan("demo-happy");
  plan.files.push({ name: "usage.ts", body: USAGE, simulated: true });
  plan.files.push({ name: "users.test.ts", body: TEST, simulated: true });
  const steps = [
    step("orchestrator", "Planned a read-only Calendly connector. Simulated.", "INTAKE"),
    step("doc-reader", "Read the docs into a GET-only spec. Simulated.", "SPEC"),
    step("architect", "Wrote the plan and the TRD. Simulated.", "DESIGN"),
  ];
  if (auto) {
    steps.push(
      step("developer", "Generated the client files and tests. Simulated.", "BUILD"),
      step("tester", "Sandbox finished two pages. Simulated.", "TEST"),
      step("qa", "No write calls and no secrets in the diff. Simulated.", "REVIEW"),
      step("devops", "Merged PR 128 on nest/calendly-read. Simulated.", "MERGE"),
      step("monitor", "Watching production syncs. Simulated.", "MONITOR"),
    );
  }
  const run: Run = {
    id: randomUUID(),
    userId: input.userId,
    integrationId,
    state: halted ? "HALTED" : auto ? "MONITOR" : "G1",
    scenario: "product",
    mode: input.approval === "ask" ? "manual" : "auto",
    spec: {
      app: "Calendly",
      host: "api.calendly.com",
      endpoints: product.endpoints,
      simulated: true,
    },
    design: { trd: "See the TRD document.", hld: "Browser to Nest to the sandbox.", lld: product.auth },
    plan,
    sandbox: { ok: !halted, simulated: true, logs: product.sandboxLogs },
    records: [],
    costUsd: 0.04,
    tokensIn: 900,
    tokensOut: 420,
    testLoops: 0,
    qaLoops: 0,
    toolCalls: 4,
    g1: auto ? "approve" : null,
    g2: auto ? "approve" : null,
    error: halted ? "Kill switch is on." : null,
    simulated: true,
    steps,
    product,
  };
  await store.saveIntegration({
    id: integrationId,
    userId: input.userId,
    app: "Calendly",
    docsUrl: input.docsUrl,
    status: halted ? "Halted" : auto ? "Live" : "Waiting approval",
    owner: input.owner,
    lastSync: auto ? new Date().toISOString() : null,
    host: "api.calendly.com",
    activeVersionId: null,
  });
  if (auto) await publish(store, run);
  await store.saveRun(run);
  if (halted) {
    await notify(store, input.userId, integrationId, "error", "halted", "Run stopped by the kill switch.");
    return run;
  }
  await notify(store, input.userId, integrationId, "info", "plan", "Plan ready for Calendly.");
  if (!auto) {
    await notify(store, input.userId, integrationId, "warning", "approval", "Run needs approval before the plan continues.");
    return run;
  }
  await notify(store, input.userId, integrationId, "info", "pr", "PR ready: Read Calendly users and memberships.");
  await notify(store, input.userId, integrationId, "info", "merged", "PR 128 merged.");
  await notify(store, input.userId, integrationId, "info", "promoted", "Calendly promoted to production.");
  await notify(store, input.userId, integrationId, "warning", "sync", "Simulated: a Calendly sync failed, then the next sync succeeded.");
  await notify(store, input.userId, integrationId, "warning", "token", "Simulated: the Calendly token expires in 12 days.");
  return run;
}

async function publish(store: Store, run: Run) {
  const now = new Date().toISOString();
  if (run.product) {
    run.product.gate = "done";
    run.product.pr = pull("merged");
    run.product.rows = ROWS;
    run.product.monitor = liveMonitor(now);
  }
  run.records = ROWS.map((row) => ({
    user: row.user,
    licence: row.licence,
    usage: row.logins,
    lastActive: row.lastActive,
    role: row.role,
    events: row.events,
  }));
  await store.replaceRecords(
    run.userId,
    run.integrationId,
    "data",
    ROWS.map((row) => ({
      id: randomUUID(),
      integrationId: run.integrationId,
      schema: "data" as const,
      app: "Calendly",
      user: row.user,
      licence: `${row.licence} · ${row.role}`,
      lastActive: row.lastActive,
      usage: row.logins,
    })),
  );
  const previous = randomUUID();
  const current = randomUUID();
  await store.saveVersion({ id: previous, integrationId: run.integrationId, tag: "v1", active: false, plan: run.plan });
  await store.saveVersion({ id: current, integrationId: run.integrationId, tag: "v2", active: true, plan: run.plan });
  await store.activateVersion(run.userId, run.integrationId, current);
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (integration) {
    integration.status = "Live";
    integration.lastSync = now;
    await store.saveIntegration(integration);
  }
}

export async function decideProduct(store: Store, run: Run, action: ProductAction, actor: string, note = ""): Promise<Run> {
  if (!run.product) throw new GatewayError("This run has no plan.", "gate");
  if (await store.halt(run.userId)) {
    run.state = "HALTED";
    run.error = "Kill switch is on.";
    await store.saveRun(run);
    return run;
  }
  if (action === "reject") {
    run.state = "NEEDS_HUMAN";
    run.error = `${actor} rejected the run.`;
    run.steps.push(step("orchestrator", `${actor} rejected the run. Simulated.`, "NEEDS_HUMAN"));
    await store.saveRun(run);
    const integration = await store.getIntegration(run.userId, run.integrationId);
    if (integration) {
      integration.status = "Failing";
      await store.saveIntegration(integration);
    }
    return run;
  }
  if (action === "request-changes") {
    if (run.product.gate !== "plan") throw new GatewayError("Changes can be requested while the plan is open.", "gate");
    const text = note.trim() || "Please revise the plan.";
    run.steps.push(step("architect", `Revising the plan: ${text}`, "G1"));
    run.product.trd += `\n\n## Requested change\n${text}\n`;
    await store.saveRun(run);
    return run;
  }
  if (action === "approve-plan") {
    if (run.state !== "G1") throw new GatewayError("The plan is not waiting.", "gate");
    run.g1 = "approve";
    run.product.gate = "merge";
    run.state = "MERGE";
    run.steps.push(step("developer", "Generated the client files and tests. Simulated.", "BUILD"));
    run.steps.push(step("tester", "Sandbox finished two pages. Simulated.", "TEST"));
    run.steps.push(step("qa", "No write calls and no secrets in the diff. Simulated.", "REVIEW"));
    run.steps.push(step("devops", "PR 128 is open on nest/calendly-read. Simulated.", "MERGE"));
    await notify(store, run.userId, run.integrationId, "info", "pr", "PR ready: Read Calendly users and memberships.");
    await store.saveRun(run);
    return run;
  }
  if (action === "approve-merge") {
    if (run.product.gate !== "merge") throw new GatewayError("There is no pull request waiting.", "gate");
    run.product.gate = "promote";
    run.product.pr = pull("merged");
    run.state = "G2";
    run.steps.push(step("devops", "Merged PR 128. Promotion still needs approval. Simulated.", "G2"));
    await notify(store, run.userId, run.integrationId, "info", "merged", "PR 128 merged.");
    await notify(store, run.userId, run.integrationId, "warning", "approval", "Run needs approval before production.");
    await store.saveRun(run);
    return run;
  }
  if (run.product.gate !== "promote" && run.state !== "G2") throw new GatewayError("Promotion is not waiting.", "gate");
  run.g2 = "approve";
  run.state = "MONITOR";
  run.error = null;
  run.steps.push(step("monitor", "Watching production syncs. Simulated.", "MONITOR"));
  await publish(store, run);
  await notify(store, run.userId, run.integrationId, "info", "promoted", "Calendly promoted to production.");
  await notify(store, run.userId, run.integrationId, "warning", "sync", "Simulated: a Calendly sync failed, then the next sync succeeded.");
  await notify(store, run.userId, run.integrationId, "warning", "token", "Simulated: the Calendly token expires in 12 days.");
  await store.saveRun(run);
  return run;
}

export function productRows(): ProductRow[] {
  return ROWS;
}
