import { randomUUID } from "node:crypto";
import type { Alert, ProductRow, Run, RunProduct, Store } from "@nest/db";
import { GatewayError } from "@nest/gateway";
import { credentialCardBody, credentialFieldsFromDocs, type CredentialField } from "./credentials";
import { integrationAlert, integrationPrCard, integrationPullRequest, planPullDetail } from "./sample-pr";
import { ROSTER } from "./roster";
import { simulationPlan } from "./simulate";

export type ProductAction = "ready" | "approve-plan" | "request-changes" | "approve-merge" | "approve-promote" | "reject" | "resume-budget" | "reduce-budget";

const ROWS: ProductRow[] = [
  { id: "row-ava", user: "ava.patel@cloudeagle.ai", licence: "Admin seat", role: "Owner", lastActive: "2026-12-01T18:04:00.000Z", logins: 42, events: 18 },
  { id: "row-leo", user: "leo.nguyen@cloudeagle.ai", licence: "User seat", role: "User", lastActive: "2026-11-28T09:12:00.000Z", logins: 17, events: 6 },
  { id: "row-mina", user: "mina.okafor@cloudeagle.ai", licence: "User seat", role: "User", lastActive: "2026-12-02T07:41:00.000Z", logins: 9, events: 4 },
  { id: "row-sam", user: "sam.reyes@cloudeagle.ai", licence: "Admin seat", role: "Admin", lastActive: "2026-11-30T15:22:00.000Z", logins: 28, events: 11 },
  { id: "row-priya", user: "priya.shah@cloudeagle.ai", licence: "User seat", role: "User", lastActive: "2026-12-01T11:05:00.000Z", logins: 5, events: 2 },
  { id: "row-noah", user: "noah.berg@cloudeagle.ai", licence: "User seat", role: "User", lastActive: "2026-11-19T20:18:00.000Z", logins: 3, events: 1 },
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

const HLD = `# Calendly read connector

## Browser
The person works in Nest.

## Nest
The Orchestrator runs the agents. The Tool Gateway holds the token.

## Sandbox
GET calls to api.calendly.com run in the Vercel Sandbox.

## Data
Rows land in Neon.
`;

const LLD = `# Calendly read connector

## Client
Typed functions for GET /users/me and GET /organization_memberships.

## Auth
Authorization Bearer, read from the Tool Gateway.

## Pagination
Follow next_page_token until it is empty. Page size 20.

## Errors
401 stops the run. 429 retries once.

## Logs
Method, path, status, and latency. The token is redacted.
`;

function logs(): string[] {
  return [
    "2026-12-02T10:00:01.102Z GET https://api.calendly.com/users/me 200 84ms",
    "2026-12-02T10:00:01.240Z GET https://api.calendly.com/organization_memberships?count=20 200 120ms page 1",
    "2026-12-02T10:00:01.410Z GET https://api.calendly.com/organization_memberships?count=20&page_token=next 200 96ms page 2",
    "2026-12-02T10:00:01.430Z retry skipped. No 429 on this run.",
    "2026-12-02T10:00:01.450Z rows loaded: 6. Token redacted.",
  ];
}

function samples(): RunProduct["samples"] {
  return [
    {
      name: "GET /users/me",
      body: `{ "resource": { "email": "ava.patel@cloudeagle.ai", "role": "Owner", "updated_at": "2026-12-01T18:04:00.000Z" }, "authorization": "Bearer ••••" }`,
    },
    {
      name: "GET /organization_memberships",
      body: `{ "collection": [{ "role": "User", "user": { "email": "leo.nguyen@cloudeagle.ai" } }], "pagination": { "next_page": "redacted" } }`,
    },
  ];
}

function planSteps(label: string): RunProduct["planSteps"] {
  return [
    { agent: "doc-reader", title: "Read the docs", detail: "Pull GET /users/me and GET /organization_memberships." },
    { agent: "architect", title: "Write the design", detail: "Bearer auth, cursor pagination, six data fields, read-only risk." },
    { agent: "developer", title: "Write the client", detail: "client, auth, users, usage, pagination, errors, logging, and a test." },
    { agent: "tester", title: "Run the sandbox", detail: "Two pages, timestamps, latency, one skipped retry." },
    { agent: "qa", title: "Review the diff", detail: "No write calls and no secrets in the files." },
    { agent: "devops", title: "Open the pull request", detail: planPullDetail(label) },
    { agent: "monitor", title: "Watch syncs", detail: "Last sync, success rate, p95 latency, and sync history." },
  ];
}

function pull(status: "open" | "merged", label: string): RunProduct["pr"] {
  const named = integrationPullRequest(label, status);
  return {
    title: named.title,
    number: named.number,
    branch: named.branch,
    status,
    url: null,
    mergeSha: status === "merged" ? "c0ffee" : null,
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

function buildProduct(approval: "auto" | "ask", source: RunProduct["source"], gate: RunProduct["gate"], label: string): RunProduct {
  return {
    approval,
    gate,
    source,
    trd: TRD,
    planSteps: planSteps(label),
    endpoints: [
      { method: "GET", path: "/users/me" },
      { method: "GET", path: "/organization_memberships" },
    ],
    auth: "Bearer token in the Tool Gateway",
    pagination: "Cursor pages, count 20",
    fields: ["email", "seat", "role", "last active", "logins", "events"],
    risk: "Read only. No POST, PUT, PATCH, or DELETE.",
    hld: HLD,
    lld: LLD,
    docApproval: null,
    commits: [],
    pr: pull(gate === "done" || gate === "promote" ? "merged" : "open", label),
    monitor: gate === "done" ? liveMonitor(new Date().toISOString()) : quietMonitor(),
    rows: gate === "done" ? ROWS : [],
    samples: samples(),
    sandboxLogs: logs(),
  };
}

function credentialAsk(label: string, fields: CredentialField[]): string {
  const names = fields.map((field) => field.label).join(" and ");
  const pronoun = fields.length > 1 ? "them" : "it";
  return `${label} is missing ${names}. Paste ${fields.length > 1 ? "each one" : "it"} in the card. I store ${pronoun} encrypted and I will never repeat ${pronoun}.`;
}

async function integrationLabel(store: Store, run: Run): Promise<string> {
  const row = await store.getIntegration(run.userId, run.integrationId);
  return row?.name?.trim() || row?.app || "this integration";
}

async function rememberPullRequest(store: Store, run: Run) {
  const product = run.product;
  if (!product?.pr) return;
  const messages = await store.listMessages(run.userId, run.id);
  const card = [...messages].reverse().find((message) => message.kind === "pr");
  if (!card) return;
  const body = JSON.stringify({ ...product.pr, gate: product.gate, commits: product.commits ?? [] });
  if (card.body !== body) await store.updateMessageBody(run.userId, card.id, body);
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
  const model = ROSTER.find((item) => item.id === agent)?.model ?? null;
  return { id: randomUUID(), agent, state, message, model };
}

const SPEND: Record<string, { usd: number; ms: number; tokensIn: number; tokensOut: number }> = {
  orchestrator: { usd: 0.22, ms: 4200, tokensIn: 1800, tokensOut: 420 },
  "doc-reader": { usd: 0.08, ms: 6100, tokensIn: 6400, tokensOut: 900 },
  architect: { usd: 0.48, ms: 9800, tokensIn: 3200, tokensOut: 2100 },
  developer: { usd: 0.62, ms: 14200, tokensIn: 4100, tokensOut: 2800 },
  tester: { usd: 0.22, ms: 7600, tokensIn: 1600, tokensOut: 480 },
  qa: { usd: 0.18, ms: 5400, tokensIn: 2200, tokensOut: 360 },
  devops: { usd: 0.1, ms: 3100, tokensIn: 700, tokensOut: 180 },
  monitor: { usd: 0.06, ms: 1800, tokensIn: 400, tokensOut: 120 },
};

async function talk(store: Store, run: Run, agent: string, body: string, kind = "text") {
  await store.addMessage({
    runId: run.id,
    userId: run.userId,
    role: "agent",
    agent,
    body,
    kind,
    simulated: run.simulated,
  });
}

async function recordSpend(store: Store, run: Run, agent: string) {
  const line = SPEND[agent];
  if (!line) return;
  run.agentSpend = { ...(run.agentSpend ?? {}), [agent]: line.usd };
  run.costUsd = Number(Object.values(run.agentSpend).reduce((sum, value) => sum + value, 0).toFixed(2));
  run.tokensIn += line.tokensIn;
  run.tokensOut += line.tokensOut;
  await store.addSpend({
    userId: run.userId,
    integrationId: run.integrationId,
    runId: run.id,
    agent,
    durationMs: line.ms,
    tokensIn: line.tokensIn,
    tokensOut: line.tokensOut,
    costUsd: line.usd,
    simulated: run.simulated,
  });
  const model = ROSTER.find((item) => item.id === agent)?.model ?? null;
  await store.appendAudit({
    userId: run.userId,
    runId: run.id,
    agent,
    model,
    tool: "record_spend",
    args: { durationMs: line.ms, tokensIn: line.tokensIn, tokensOut: line.tokensOut },
    decision: `${agent} recorded spend`,
    costUsd: line.usd,
  });
  await store.addMemory({
    userId: run.userId,
    agent,
    integrationId: run.integrationId,
    runId: run.id,
    body: `${agent} finished a step on ${await integrationLabel(store, run)}.`,
  });
}

export async function startProductRun(
  store: Store,
  input: {
    userId: string;
    owner: string;
    approval: "auto" | "ask";
    source: RunProduct["source"];
    docsUrl: string;
    name: string;
    live?: boolean;
  },
): Promise<Run> {
  const halted = await store.halt(input.userId);
  const integrationId = randomUUID();
  const name = input.name.trim();
  const product = buildProduct(input.approval, input.source, "brief", name);
  const plan = simulationPlan("demo-happy");
  plan.files.push({ name: "usage.ts", body: USAGE, simulated: true });
  plan.files.push({ name: "users.test.ts", body: TEST, simulated: true });
  const live = input.live === true;
  const run: Run = {
    id: randomUUID(),
    userId: input.userId,
    integrationId,
    state: halted ? "HALTED" : "INTAKE",
    scenario: "product",
    mode: input.approval === "ask" ? "manual" : "auto",
    spec: {
      app: "Calendly",
      name,
      host: "api.calendly.com",
      endpoints: product.endpoints,
      simulated: !live,
    },
    design: { trd: "See the TRD document.", hld: "Browser to Nest to the sandbox.", lld: product.auth },
    plan,
    sandbox: { ok: !halted, simulated: !live, logs: [] },
    records: [],
    costUsd: 0,
    tokensIn: 0,
    tokensOut: 0,
    testLoops: 0,
    qaLoops: 0,
    toolCalls: 0,
    g1: null,
    g2: null,
    error: halted ? "Kill switch is on." : null,
    simulated: !live,
    steps: [step("orchestrator", "Asked clarifying questions before the plan.", "INTAKE")],
    product,
    createdAt: new Date().toISOString(),
  };
  if (!live) {
    product.pr = integrationPullRequest(name, "open");
    product.commits = [];
  }
  await store.saveIntegration({
    id: integrationId,
    userId: input.userId,
    app: "Calendly",
    name,
    docsUrl: input.docsUrl,
    status: halted ? "Halted" : "Building",
    owner: input.owner,
    lastSync: null,
    host: "api.calendly.com",
    activeVersionId: null,
  });
  await store.saveRun(run);
  if (halted) {
    await notify(store, input.userId, integrationId, "error", "halted", `Run stopped for ${name}.`);
    return run;
  }
  await recordSpend(store, run, "orchestrator");
  await talk(
    store,
    run,
    "orchestrator",
    `I read the docs for ${name}. This is a Calendly integration. Before I plan it, four questions. Which data should we sync: users, memberships, or both? Which scopes do you want? How often should it sync? And should I wait for you before build, merge, and production, or run those automatically?`,
  );
  await talk(
    store,
    run,
    "orchestrator",
    `I will default to user review for ${name} unless you say automatic. Reply in your own words, or press Ready to build when the defaults are fine: users and memberships, read scopes, every hour.`,
  );
  if (!live) {
    await talk(store, run, "orchestrator", integrationPrCard(name), "pr");
    await notify(store, run.userId, integrationId, "info", "pr", integrationAlert(name));
  }
  await store.saveRun(run);
  return run;
}

async function scriptedReady(store: Store, run: Run): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  run.sandbox = { ok: true, simulated: run.simulated, logs: product.sandboxLogs };
  await recordSpend(store, run, "doc-reader");
  run.steps.push(step("doc-reader", "Read the docs. Auth is a bearer token. Reads are GET /users/me and GET /organization_memberships.", "SPEC"));
  await talk(
    store,
    run,
    "doc-reader",
    "Read the Calendly docs. Auth is a bearer token on Authorization. Reads are GET /users/me and GET /organization_memberships. Pages use next_page_token.",
    "activity",
  );
  await store.addDecision({
    userId: run.userId,
    agent: "doc-reader",
    integrationId: run.integrationId,
    runId: run.id,
    decision: "Bearer token for the Calendly reads",
    reason: "The docs use one key for GET /users/me and GET /organization_memberships.",
  });
  const fields = credentialFieldsFromDocs(`${product.source.text}\n${product.auth}`);
  const integrationForCreds = await store.getIntegration(run.userId, run.integrationId);
  const credHost = integrationForCreds?.host ?? "api.calendly.com";
  const label = integrationForCreds?.name?.trim() || integrationForCreds?.app || "this integration";
  await talk(store, run, "orchestrator", credentialAsk(label, fields));
  await talk(store, run, "orchestrator", credentialCardBody(credHost, fields), "credential");
  await recordSpend(store, run, "architect");
  run.steps.push(step("architect", "Wrote the plan and the TRD.", "DESIGN"));
  await talk(store, run, "architect", "Wrote the TRD. Read-only users and memberships, hourly sync, sandbox first.", "activity");
  await talk(store, run, "orchestrator", `Plan and TRD are ready for ${label}.`, "plan");
  product.gate = "plan";
  run.state = "G1";
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (integration) {
    integration.status = "Waiting approval";
    await store.saveIntegration(integration);
  }
  if (run.product) {
    run.product.hld = HLD;
    run.product.lld = LLD;
    run.product.docApproval = { trd: "Architect", hld: "Architect", lld: "Architect" };
  }
  await notify(store, run.userId, run.integrationId, "info", "plan", `Plan ready for ${label}.`);
  if (product.approval === "auto") return scriptedBuild(store, run, true);
  await talk(store, run, "orchestrator", `Approve the plan for ${label}, or tell me what to change.`);
  await notify(store, run.userId, run.integrationId, "warning", "approval", `${label} needs approval before the plan continues.`);
  await store.saveRun(run);
  return run;
}

function proofCard() {
  return {
    sandbox: "Page 1 and page 2 both returned 200.",
    request: "GET /organization_memberships?count=20",
    response: "200. pagination.next_page_token on page 1, empty on page 2.",
    records: ROWS.length,
    checks: [
      { name: "Typed client", pass: true },
      { name: "Auth header", pass: true },
      { name: "Users and usage", pass: true },
      { name: "Pagination", pass: true },
      { name: "Retries and rate limits", pass: true },
      { name: "Errors and logging", pass: true },
    ],
    rows: ROWS.slice(0, 4),
  };
}

async function scriptedBuild(store: Store, run: Run, automatic: boolean): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  await recordSpend(store, run, "developer");
  run.steps.push(step("developer", "Wrote the typed client, auth, pagination, retries, and usage reader.", "BUILD"));
  await talk(store, run, "developer", "Wrote the typed client, auth, pagination, retries, and usage reader.", "activity");
  await store.addLesson({
    userId: run.userId,
    agent: "developer",
    integrationId: run.integrationId,
    runId: run.id,
    problem: "A first pass looked for page numbers.",
    fix: "Follow pagination.next_page_token until it is empty.",
    rule: "Calendly paginates with next_page_token.",
  });
  await talk(store, run, "orchestrator", "Developer learned: Calendly paginates with next_page_token.", "lesson");
  await recordSpend(store, run, "tester");
  run.steps.push(step("tester", "Sandbox UAT passed. Page 2 returned the remaining memberships.", "TEST"));
  await talk(store, run, "tester", "Sandbox UAT passed. Page 2 returned the remaining memberships.", "activity");
  await talk(store, run, "orchestrator", JSON.stringify(proofCard()), "uat");
  await recordSpend(store, run, "qa");
  run.steps.push(step("qa", "Diff is read-only. No secret in the patch. Quality gate passed.", "REVIEW"));
  await talk(store, run, "qa", "Diff is read-only. No secret in the patch. Quality gate passed.", "activity");
  await recordSpend(store, run, "devops");
  const label = await integrationLabel(store, run);
  if (run.simulated) {
    product.pr = integrationPullRequest(label, "open");
    product.commits = [];
  } else {
    product.pr = pull("open", label);
  }
  product.gate = "merge";
  run.state = "MERGE";
  run.g1 = "approve";
  run.steps.push(step("devops", "Checks passed.", "MERGE"));
  await talk(store, run, "devops", "Handing the checks to the Orchestrator.", "handoff");
  if (run.simulated) await rememberPullRequest(store, run);
  else await talk(store, run, "orchestrator", JSON.stringify(product.pr), "pr");
  await talk(store, run, "orchestrator", "Checks passed. Approve the merge when you are ready.");
  if (!run.simulated) await notify(store, run.userId, run.integrationId, "info", "pr", `Checks passed for ${await integrationLabel(store, run)}.`);
  if (automatic) return scriptedMerge(store, run, true);
  await store.saveRun(run);
  return run;
}

async function scriptedMerge(store: Store, run: Run, automatic: boolean): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  const label = await integrationLabel(store, run);
  if (run.simulated) {
    product.pr = integrationPullRequest(label, "merged");
    product.commits = [];
  } else {
    product.pr = pull("merged", label);
  }
  product.gate = "promote";
  run.state = "G2";
  run.product = product;
  run.steps.push(step("devops", "Merge approved on Nest. Production still needs approval.", "G2"));
  await talk(store, run, "devops", "Handing the merge approval to the Orchestrator.", "handoff");
  if (run.simulated) await rememberPullRequest(store, run);
  else await talk(store, run, "orchestrator", JSON.stringify({ ...product.pr, commits: product.commits }), "pr");
  await talk(store, run, "orchestrator", "Merge approved on Nest. Approve production to publish version 2 and start the hourly sync.");
  await notify(store, run.userId, run.integrationId, "info", "merged", `Merge approved on Nest for ${await integrationLabel(store, run)}.`);
  if (automatic) return scriptedPromote(store, run);
  await notify(store, run.userId, run.integrationId, "warning", "approval", `${await integrationLabel(store, run)} needs approval before production.`);
  await store.saveRun(run);
  return run;
}

async function scriptedPromote(store: Store, run: Run): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  run.g2 = "approve";
  run.state = "MONITOR";
  run.error = null;
  await recordSpend(store, run, "monitor");
  run.steps.push(step("monitor", "Watching production syncs.", "MONITOR"));
  await publish(store, run);
  await talk(
    store,
    run,
    "monitor",
    `Sync is healthy. ${ROWS.length} rows, success rate 98%, p95 140 ms. Next sync in 15 minutes.`,
    "activity",
  );
  await talk(
    store,
    run,
    "orchestrator",
    `${await integrationLabel(store, run)} is live on version 2. Ask me about sync health, row counts, or why a row looks wrong. I can also start a change from here.`,
  );
  await notify(store, run.userId, run.integrationId, "info", "promoted", `${await integrationLabel(store, run)} is in production.`);
  await store.saveRun(run);
  return run;
}

async function publish(store: Store, run: Run) {
  const now = new Date().toISOString();
  if (run.product) {
    run.product.gate = "done";
    const label = await integrationLabel(store, run);
    if (run.simulated) {
      run.product.pr = integrationPullRequest(label, "merged");
      run.product.commits = [];
    } else {
      run.product.pr = pull("merged", label);
    }
    run.product.rows = ROWS;
    run.product.monitor = liveMonitor(now);
    if (run.simulated) await rememberPullRequest(store, run);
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
  const versions = await store.listVersions(run.userId, run.integrationId);
  const previous = versions.find((version) => version.tag === "v1")?.id ?? randomUUID();
  const current = versions.find((version) => version.tag === "v2")?.id ?? randomUUID();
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

export async function raiseBudgetHold(store: Store, run: Run): Promise<Run> {
  const hold = {
    agent: "developer",
    plannedUsd: 0.62,
    actualUsd: 0.84,
    extraUsd: 0.22,
    reason: "Retries after a long document.",
    resumeState: run.state,
  };
  run.budgetHold = hold;
  run.state = "NEEDS_HUMAN";
  await talk(store, run, "orchestrator", JSON.stringify(hold), "budget");
  await notify(store, run.userId, run.integrationId, "warning", "spend", `Developer is over the plan by $0.22 on ${await integrationLabel(store, run)}.`);
  await store.saveRun(run);
  return run;
}

export async function decideProduct(store: Store, run: Run, action: ProductAction, actor: string, note = ""): Promise<Run> {
  if (!run.product) throw new GatewayError("This run has no plan.", "gate");
  if (await store.halt(run.userId)) {
    run.state = "HALTED";
    run.error = "Kill switch is on.";
    await store.saveRun(run);
    return run;
  }
  if (action === "resume-budget") {
    if (!run.budgetHold) throw new GatewayError("No agent is over budget.", "gate");
    run.state = run.budgetHold.resumeState;
    run.budgetHold = null;
    await talk(store, run, "orchestrator", "Resumed. The extra cost is accepted.");
    await store.saveRun(run);
    return run;
  }
  if (action === "reduce-budget") {
    await talk(
      store,
      run,
      "orchestrator",
      "To spend less I can switch that agent to its free fallback, trim the docs, or stop after one retry. Tell me which.",
    );
    await store.saveRun(run);
    return run;
  }
  if (action === "ready") {
    if (run.product.gate !== "brief" && run.product.gate !== "credential") {
      throw new GatewayError("The brief is not waiting.", "gate");
    }
    if (!run.simulated) return liveReady(store, run);
    return scriptedReady(store, run);
  }
  if (action === "reject") {
    run.state = "NEEDS_HUMAN";
    run.error = `${actor} rejected the run.`;
    run.steps.push(step("orchestrator", `${actor} rejected the run.`, "NEEDS_HUMAN"));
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
    if (run.state !== "G1" || run.product.gate !== "plan") throw new GatewayError("The plan is not waiting.", "gate");
    if (!run.simulated) return liveBuild(store, run);
    return scriptedBuild(store, run, false);
  }
  if (action === "approve-merge") {
    if (run.product.gate !== "merge") throw new GatewayError("There is no pull request waiting.", "gate");
    if (!run.simulated) return liveMerge(store, run);
    return scriptedMerge(store, run, false);
  }
  if (run.product.gate !== "promote" && run.state !== "G2") throw new GatewayError("Promotion is not waiting.", "gate");
  return scriptedPromote(store, run);
}

async function liveReady(store: Store, run: Run): Promise<Run> {
  const stored = await store.readProviderKey(run.userId);
  if (!process.env.OPENROUTER_API_KEY && !stored) {
    await talk(
      store,
      run,
      "orchestrator",
      "Add an OpenRouter key in Settings, then press Ready to build again. I will not ask for that key in the chat.",
    );
    await store.saveRun(run);
    return run;
  }
  const secrets = await store.listSecrets(run.userId);
  const integrationForCreds = await store.getIntegration(run.userId, run.integrationId);
  const credHost = integrationForCreds?.host ?? "api.calendly.com";
  const label = integrationForCreds?.name?.trim() || integrationForCreds?.app || "this integration";
  const fields = credentialFieldsFromDocs(`${run.product?.source.text ?? ""}\n${run.product?.auth ?? ""}`);
  const missing = fields.filter(
    (field) =>
      !secrets.some(
        (secret) =>
          secret.host === `${credHost}#${field.id}` ||
          ((field.id === "token" || field.id === "api-key") && secret.host === credHost),
      ),
  );
  if (missing.length) {
    await talk(store, run, "orchestrator", credentialAsk(label, missing));
    await talk(store, run, "orchestrator", credentialCardBody(credHost, fields), "credential");
    if (run.product) run.product.gate = "credential";
    await store.saveRun(run);
    return run;
  }
  await talk(store, run, "orchestrator", `Ready to build ${label}. I have the OpenRouter key and the API key.`);
  if (run.product) {
    run.product.hld = HLD;
    run.product.lld = LLD;
    run.product.docApproval = { trd: "Architect", hld: "Architect", lld: "Architect" };
    run.product.gate = "plan";
  }
  run.state = "G1";
  await talk(store, run, "orchestrator", "Approve the plan to build, or tell me what to change.");
  await store.saveRun(run);
  return run;
}

async function liveBuild(store: Store, run: Run): Promise<Run> {
  if (!process.env.GITHUB_TOKEN) {
    await talk(
      store,
      run,
      "orchestrator",
      "The server needs GITHUB_TOKEN before I can open a pull request on nest-integrations-demo/integrations. I will not invent a pull request URL.",
    );
    await store.saveRun(run);
    return run;
  }
  const { publishIntegrationPullRequest } = await import("./github");
  const files = ((run.plan as { files?: Array<{ name: string; body: string }> }).files ?? []).map((file) => ({
    path: file.name,
    content: file.body,
  }));
  const { qualityGaps } = await import("./quality");
  const gaps = qualityGaps(files.map((file) => file.content).join("\n"));
  if (gaps.length > 0) {
    await store.addLesson({
      userId: run.userId,
      agent: "developer",
      integrationId: run.integrationId,
      runId: run.id,
      problem: `Quality gate missed ${gaps.join(", ")}.`,
      fix: "Regenerate the client until every check passes.",
      rule: "Do not open a pull request until the quality gate passes.",
    });
    await talk(store, run, "orchestrator", `Developer learned: the quality gate still needs ${gaps.join(", ")}. I am sending it back.`);
    await store.saveRun(run);
    return run;
  }
  const opened = await publishIntegrationPullRequest({
    title: "Read Calendly users and memberships",
    body: "Read-only Calendly users and memberships.",
    files,
  });
  if (run.product) {
    run.product.pr = {
      ...run.product.pr,
      number: opened.number,
      status: "open",
      url: opened.url,
      branch: opened.branch,
    };
    run.product.gate = "merge";
    run.product.commits = [
      {
        id: opened.sha,
        url: `https://github.com/nest-integrations-demo/integrations/commit/${opened.sha}`,
        agent: "Developer",
        reason: "Open the read-only Calendly client",
        at: new Date().toISOString(),
      },
    ];
    run.delivery = { prUrl: opened.url, number: opened.number, headSha: opened.sha, mergeSha: null, ci: "pending" };
  }
  run.state = "MERGE";
  run.g1 = "approve";
  await talk(store, run, "orchestrator", JSON.stringify(run.product?.pr), "pr");
  await talk(store, run, "orchestrator", `Pull request ${opened.url} is open. Approve the merge when you are ready.`);
  await store.saveRun(run);
  return run;
}

async function liveMerge(store: Store, run: Run): Promise<Run> {
  const delivery = run.delivery;
  if (!delivery || !process.env.GITHUB_TOKEN) {
    await talk(store, run, "orchestrator", "There is no GitHub pull request to merge yet.");
    await store.saveRun(run);
    return run;
  }
  const { mergeIntegrationPullRequest } = await import("./github");
  const merged = await mergeIntegrationPullRequest(delivery.number);
  if (run.product) {
    run.product.pr = { ...run.product.pr, status: "merged", mergeSha: merged.sha, url: delivery.prUrl };
    run.product.commits = [
      ...(run.product.commits ?? []),
      {
        id: merged.sha,
        url: `https://github.com/nest-integrations-demo/integrations/commit/${merged.sha}`,
        agent: "DevOps",
        reason: "Merge the read-only client",
        at: new Date().toISOString(),
      },
    ];
    run.product.gate = "promote";
    run.delivery = { ...delivery, mergeSha: merged.sha, ci: "pass" };
  }
  run.state = "G2";
  await talk(store, run, "orchestrator", `Merged ${delivery.prUrl} at ${merged.sha}. Approve production when you are ready.`);
  await store.saveRun(run);
  return run;
}

export function productRows(): ProductRow[] {
  return ROWS;
}
