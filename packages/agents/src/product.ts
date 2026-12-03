import { randomUUID } from "node:crypto";
import type { Alert, ProductRow, Run, RunProduct, Store } from "@nest/db";
import { GatewayError } from "@nest/gateway";
import { credentialCardBody, credentialFieldsFromDocs, integrationSecretHost, type CredentialField } from "./credentials";
import { integrationPullRequest, planPullDetail } from "./sample-pr";
import { ROSTER } from "./roster";
import { simulationPlan } from "./simulate";

export type ProductAction = "ready" | "approve-plan" | "request-changes" | "approve-merge" | "approve-promote" | "reject" | "resume-budget" | "reduce-budget";

const OPENROUTER_SENTENCE = "Add an OpenRouter key in Settings, then press Ready to build again.";
export const GITHUB_WAIT = "Waiting for GitHub access to open the pull request. Ask your admin to connect GitHub in Settings.";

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
    nextSync: "Every hour",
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

function docsLookRead(text: string) {
  return /\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s+\//i.test(text);
}

const UNREAD_DOCS = "Docs have not been read yet.";

async function fetchDocs(url: string): Promise<string | null> {
  if (!/^https:\/\//i.test(url)) return null;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      redirect: "follow",
      headers: { accept: "text/plain, text/html" },
    });
    if (!response.ok) return null;
    const text = await response.text();
    const stripped = text
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return stripped.slice(0, 12000) || null;
  } catch {
    return null;
  }
}

function buildProduct(approval: "auto" | "ask", source: RunProduct["source"], gate: RunProduct["gate"], label: string): RunProduct {
  const unread = !docsLookRead(source.text);
  return {
    approval,
    gate,
    source,
    trd: unread ? UNREAD_DOCS : TRD,
    planSteps: unread ? [] : planSteps(label),
    endpoints: unread
      ? []
      : [
          { method: "GET", path: "/users/me" },
          { method: "GET", path: "/organization_memberships" },
        ],
    auth: unread ? "" : "Bearer token in the Tool Gateway",
    pagination: unread ? "" : "Cursor pages, count 20",
    fields: unread ? [] : ["email", "seat", "role", "last active", "logins", "events"],
    risk: unread ? "" : "Read only. No POST, PUT, PATCH, or DELETE.",
    hld: unread ? "" : HLD,
    lld: unread ? "" : LLD,
    docApproval: null,
    commits: [],
    pr: pull(gate === "done" || gate === "promote" ? "merged" : "open", label),
    monitor: gate === "done" ? liveMonitor(new Date().toISOString()) : quietMonitor(),
    rows: gate === "done" ? ROWS : [],
    samples: [],
    sandboxLogs: [],
  };
}

function credentialAsk(label: string, fields: CredentialField[]): string {
  const names = fields.map((field) => field.label).join(" and ");
  const why = fields.map((field) => `${field.label}, ${field.purpose}`).join(". ");
  const pronoun = fields.length > 1 ? "them" : "it";
  const paste = fields.length > 1 ? "each one" : "it";
  return `${label} needs ${names}. ${why}. Paste ${paste} in the card. I store ${pronoun} encrypted and I will never repeat ${pronoun}.`;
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
  await store.appendAudit({
    userId: run.userId,
    runId: run.id,
    agent,
    model: null,
    tool: "local_step",
    args: {},
    decision: `${agent} finished a local step. No model call was billed.`,
    costUsd: 0,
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
    status: halted ? "Halted" : "Starting",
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
  const readLine = docsLookRead(input.source.text)
    ? `I read the docs for ${name}.`
    : `I have the docs link for ${name}. I have not read that page yet.`;
  await talk(
    store,
    run,
    "orchestrator",
    `${readLine} This is a Calendly integration. Before I plan it, four questions. Which data should we sync: users, memberships, or both? Which scopes do you want? How often should it sync? And should I wait for you before build, merge, and production, or run those automatically?`,
  );
  await talk(
    store,
    run,
    "orchestrator",
    `I will default to user review for ${name} unless you say automatic. Reply in your own words, or press Ready to build when the defaults are fine: users and memberships, read scopes, every hour.`,
  );
  await store.saveRun(run);
  return run;
}

async function hasProviderKey(store: Store, run: Run): Promise<boolean> {
  const stored = await store.readProviderKey(run.userId);
  return Boolean(stored);
}

async function scriptedReady(store: Store, run: Run): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  if (!(await hasProviderKey(store, run))) {
    const messages = await store.listMessages(run.userId, run.id);
    if (!messages.some((message) => message.body.includes("Add an OpenRouter key in Settings"))) {
      await talk(store, run, "orchestrator", OPENROUTER_SENTENCE);
    }
    product.gate = "brief";
    run.state = "INTAKE";
    await store.saveRun(run);
    return run;
  }
  if (!docsLookRead(product.source.text)) {
    const url = product.source.kind === "url" ? product.source.label : "";
    const fetched = url ? await fetchDocs(url) : null;
    const messages = await store.listMessages(run.userId, run.id);
    if (!fetched || !docsLookRead(fetched)) {
      if (!messages.some((message) => message.body.includes("I have not read that docs page yet"))) {
        await talk(store, run, "orchestrator", "I have not read that docs page yet. Paste the documentation, then press Ready to build again.");
      }
      product.trd = UNREAD_DOCS;
      product.hld = "";
      product.lld = "";
      product.endpoints = [];
      product.planSteps = [];
      product.gate = "brief";
      run.state = "INTAKE";
      await store.saveRun(run);
      return run;
    }
    product.source = { ...product.source, text: fetched };
    product.trd = TRD;
    product.hld = HLD;
    product.lld = LLD;
    product.endpoints = [
      { method: "GET", path: "/users/me" },
      { method: "GET", path: "/organization_memberships" },
    ];
    product.auth = "Bearer token in the Tool Gateway";
    product.pagination = "Cursor pages, count 20";
    product.risk = "Read only. No POST, PUT, PATCH, or DELETE.";
    if (!product.planSteps.length) product.planSteps = planSteps(await integrationLabel(store, run));
  }
  run.sandbox = { ok: false, simulated: run.simulated, logs: [] };
  const fields = credentialFieldsFromDocs(`${product.source.text}\n${product.auth}`);
  const integrationForCreds = await store.getIntegration(run.userId, run.integrationId);
  const credHost = integrationForCreds?.host ?? "api.calendly.com";
  const label = integrationForCreds?.name?.trim() || integrationForCreds?.app || "this integration";
  const reads = product.endpoints.map((item) => `${item.method} ${item.path}`).join(" and ");
  const authLine = /personal access token/i.test(product.source.text)
    ? "Auth is a personal access token."
    : /client id/i.test(product.source.text) && /client secret/i.test(product.source.text)
      ? "Auth is OAuth with a client id and a client secret."
      : "Auth is a bearer token on Authorization.";
  if (!run.steps.some((item) => item.agent === "doc-reader")) {
    await recordSpend(store, run, "doc-reader");
    run.steps.push(step("doc-reader", `Read the docs. ${authLine} Reads are ${reads}.`, "SPEC"));
    await talk(
      store,
      run,
      "doc-reader",
      `Read the ${label} docs. ${authLine} Reads are ${reads}. Pages use next_page_token.`,
      "activity",
    );
    await store.addDecision({
      userId: run.userId,
      agent: "doc-reader",
      integrationId: run.integrationId,
      runId: run.id,
      decision: `${authLine} for ${label}`,
      reason: `The docs list ${reads}.`,
    });
  }
  const passwordTail = (process.env.SEED_ADMIN_PASSWORD ?? "").slice(-4);
  const secrets = (await store.listSecrets(run.userId)).filter((secret) => {
    if (passwordTail.length < 4) return true;
    return !secret.hint.endsWith(passwordTail);
  });
  const missing = fields.filter(
    (field) =>
      !secrets.some(
        (secret) =>
          secret.host === integrationSecretHost(run.integrationId, field.id),
      ),
  );
  if (missing.length) {
    if (product.gate !== "credential") {
      await talk(store, run, "orchestrator", credentialAsk(label, missing));
      await talk(store, run, "orchestrator", credentialCardBody(credHost, fields), "credential");
      product.gate = "credential";
      run.state = "NEEDS_TOKEN";
    }
    await store.saveRun(run);
    return run;
  }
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
    run.product.docApproval = null;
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
  product.gate = "build";
  product.docApproval = { trd: "Architect", hld: "Architect", lld: "Architect" };
  run.state = "BUILD";
  run.g1 = "approve";
  const building = await store.getIntegration(run.userId, run.integrationId);
  if (building) {
    building.status = "Building";
    await store.saveIntegration(building);
  }
  await store.saveRun(run);
  if (!run.steps.some((item) => item.state === "BUILD")) {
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
  }
  const opened = await openRealPullRequest(store, run);
  if (!opened) {
    await store.saveRun(run);
    return run;
  }
  if (automatic) return scriptedMerge(store, run, true);
  await store.saveRun(run);
  return run;
}

async function scriptedMerge(store: Store, run: Run, automatic: boolean): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  const delivery = run.delivery;
  if (!delivery?.prUrl || !process.env.GITHUB_TOKEN) {
    await talk(store, run, "orchestrator", "There is no GitHub pull request to merge yet.");
    await store.saveRun(run);
    return run;
  }
  const { mergeIntegrationPullRequest } = await import("./github");
  const merged = await mergeIntegrationPullRequest(delivery.number);
  const label = await integrationLabel(store, run);
  product.pr = {
    ...product.pr,
    title: product.pr.title || `Read ${label} users and memberships`,
    status: "merged",
    url: delivery.prUrl,
    mergeSha: merged.sha,
  };
  product.commits = [
    ...(product.commits ?? []),
    {
      id: merged.sha,
      url: `https://github.com/nest-integrations-demo/integrations/commit/${merged.sha}`,
      agent: "devops",
      reason: "Merge the read-only client",
      at: new Date().toISOString(),
    },
  ];
  product.gate = "promote";
  run.state = "G2";
  run.delivery = { ...delivery, mergeSha: merged.sha, ci: "pass" };
  run.steps.push(step("devops", "Merge approved on Nest. Production still needs approval.", "G2"));
  await talk(store, run, "devops", "Handing the merge approval to the Orchestrator.", "handoff");
  await rememberPullRequest(store, run);
  await talk(store, run, "orchestrator", `Merged ${delivery.prUrl} at ${merged.sha}. Approve production when you are ready.`);
  await notify(store, run.userId, run.integrationId, "info", "merged", `Merged ${delivery.prUrl} for ${label}.`);
  if (automatic) return scriptedPromote(store, run);
  await notify(store, run.userId, run.integrationId, "warning", "approval", `${label} needs approval before production.`);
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
    if (run.product.pr.url) {
      run.product.pr = { ...run.product.pr, status: "merged" };
      await rememberPullRequest(store, run);
    }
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
  return scriptedReady(store, run);
}

async function liveBuild(store: Store, run: Run): Promise<Run> {
  return scriptedBuild(store, run, false);
}

async function liveMerge(store: Store, run: Run): Promise<Run> {
  return scriptedMerge(store, run, false);
}

const CI_WORKFLOW = `name: Nest CI
on:
  pull_request:
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Check the client files
        run: test -f users.ts && test -f users.test.ts
`;

async function openRealPullRequest(store: Store, run: Run): Promise<boolean> {
  const product = run.product;
  if (!product) return false;
  if (product.pr.url && product.gate === "merge") return true;
  const label = await integrationLabel(store, run);
  if (!process.env.GITHUB_TOKEN) {
    await recordSpend(store, run, "devops");
    run.steps.push(step("devops", "Waiting for GitHub access.", "REVIEW"));
    await talk(store, run, "devops", "Handing the checks to the Orchestrator.", "handoff");
    run.state = "NEEDS_GITHUB";
    product.gate = "github";
    const waiting = await store.getIntegration(run.userId, run.integrationId);
    if (waiting && !product.pr.url) {
      waiting.status = "Waiting for GitHub";
      await store.saveIntegration(waiting);
    }
    await talk(store, run, "orchestrator", GITHUB_WAIT);
    await notify(store, run.userId, run.integrationId, "warning", "github", GITHUB_WAIT);
    return false;
  }
  const { publishIntegrationPullRequest, readPullRequestChecks } = await import("./github");
  const planFiles = ((run.plan as { files?: Array<{ name: string; body: string }> }).files ?? []).map((file) => ({
    path: file.name,
    content: file.body,
  }));
  const files = [...planFiles, { path: ".github/workflows/nest-ci.yml", content: CI_WORKFLOW }];
  const named = integrationPullRequest(label, "open");
  let opened: { number: number; url: string; sha: string; branch: string };
  try {
    opened = await publishIntegrationPullRequest({
      title: named.title,
      body: `Read-only ${label} users and memberships.`,
      files,
      branch: named.branch,
    });
  } catch (error) {
    run.state = "NEEDS_GITHUB";
    product.gate = "github";
    const blocked = await store.getIntegration(run.userId, run.integrationId);
    if (blocked && !product.pr.url) {
      blocked.status = "Waiting for GitHub";
      await store.saveIntegration(blocked);
    }
    await talk(store, run, "orchestrator", GITHUB_WAIT);
    return false;
  }
  const checks = await readPullRequestChecks({ number: opened.number, sha: opened.sha, branch: opened.branch });
  const ciState = checks.checks[0]?.status === "pass" || checks.checks[0]?.status === "fail" ? checks.checks[0].status : "pending";
  const patches = planFiles.map((file) => ({
    name: file.path,
    patch: file.content.split("\n").slice(0, 40).map((line) => `+${line}`).join("\n"),
  }));
  product.pr = {
    ...product.pr,
    title: named.title,
    number: opened.number,
    branch: opened.branch,
    status: "open",
    url: opened.url,
    mergeSha: null,
    ciUrl: checks.ciUrl,
    checks: [{ name: checks.checks[0]?.name ?? "CI", status: ciState }],
    files: patches,
  };
  product.gate = "merge";
  product.commits = [
    {
      id: opened.sha,
      url: `https://github.com/nest-integrations-demo/integrations/commit/${opened.sha}`,
      agent: "developer",
      reason: "Open the read-only client",
      at: new Date().toISOString(),
    },
  ];
  run.delivery = { prUrl: opened.url, number: opened.number, headSha: opened.sha, mergeSha: null, ci: checks.checks[0]?.status === "pass" ? "pass" : "pending" };
  run.state = "MERGE";
  run.g1 = "approve";
  await recordSpend(store, run, "devops");
  run.steps.push(step("devops", "Opened the pull request.", "MERGE"));
  await talk(store, run, "devops", "Handing the checks to the Orchestrator.", "handoff");
  await talk(store, run, "orchestrator", JSON.stringify({ ...product.pr, gate: "merge", commits: product.commits }), "pr");
  const ciStatus = checks.checks[0]?.status === "pass" ? "passing" : "pending";
  await talk(
    store,
    run,
    "orchestrator",
    "Pull request ready. Open the GitHub tab to review it, then approve the merge when you are ready.",
  );
  await notify(
    store,
    run.userId,
    run.integrationId,
    "info",
    "pr",
    JSON.stringify({
      title: "Pull request ready",
      body: `${label} pull request is ready. CI is ${ciStatus}.`,
      links: [
        { label: "View PR", href: opened.url },
        ...(checks.ciUrl ? [{ label: "View CI", href: checks.ciUrl }] : []),
      ],
    }),
  );
  await rememberPullRequest(store, run);
  return true;
}

export async function continueAfterCredentials(store: Store, run: Run): Promise<Run> {
  if (!run.product) return run;
  if (run.product.gate !== "credential" && run.product.gate !== "brief") return run;
  if (!run.simulated) return liveReady(store, run);
  return scriptedReady(store, run);
}

export function productRows(): ProductRow[] {
  return ROWS;
}
