import { randomUUID } from "node:crypto";
import type { Alert, ProductRow, Run, RunProduct, Store } from "@nest/db";
import { GatewayError, decryptToken } from "@nest/gateway";
import {
  ARCHITECT_SYSTEM,
  DEVELOPER_SYSTEM,
  DOC_READER_SYSTEM,
  agentModels,
  callModel,
  gatherDocs,
  ModelChainError,
  REPAIR_ESCALATION,
  normaliseSpec,
  parseFiles,
  sanitiseGeneratedFiles,
  runInSandbox,
  staticReview,
  type LiveDesign,
  type LiveFile,
  type LiveSpec,
  type ModelCall,
  type SandboxReport,
} from "./live";
import { credentialCardBody, credentialFieldsFromDocs, integrationSecretHost, integrationTokenHosts, isTokenFieldId, missingCredentialFields, reusableVendorSecret, testOnlyIntegrationIds, TOKEN_FIELD_IDS, type CredentialField, type VendorIntegrationRef } from "./credentials";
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

function pull(status: "open" | "merged", label: string, documented?: Array<{ method: string; path: string }>): RunProduct["pr"] {
  const subject = documented ? subjectFrom(documented) : "users and memberships";
  const named = integrationPullRequest(label, status, subject);
  const files = documented
    ? [
        {
          name: "reads.ts",
          patch: `@@ -0,0 +1,${Math.max(documented.length, 1) + 1} @@\n+export function read(token) {\n${(documented.length ? documented : [{ path: "/" }]).map((item) => `+  return get("${item.path}", token);`).join("\n")}\n+}`,
        },
      ]
    : [
        { name: "users.ts", patch: "@@ -1,2 +1,4 @@\n export function listUsers(token) {\n   return calendlyGet(\"/users/me\", token);\n }\n+export function listMemberships(token) {\n+  return calendlyGet(\"/organization_memberships\", token);\n+}" },
        { name: "usage.ts", patch: "@@ -0,0 +1,3 @@\n+export function usage(user) {\n+  return { logins: user.logins, events: user.events };\n+}" },
      ];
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
    files,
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
  return parsedEndpoints(text).length > 0;
}

function docsAreCalendly(text: string) {
  return /calendly/i.test(text);
}

function parsedEndpoints(text: string): Array<{ method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD"; path: string }> {
  const seen = new Set<string>();
  const list: Array<{ method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD"; path: string }> = [];
  const pattern = /\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(?:https?:\/\/[^/\s]+)?(\/[A-Za-z0-9_./{}-]*)/gi;
  for (const match of text.matchAll(pattern)) {
    const method = (match[1] ?? "GET").toUpperCase() as "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
    const path = (match[2] ?? "").replace(/[.,;]+$/, "");
    if (!path || path === "/") continue;
    const key = `${method} ${path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ method, path });
  }
  return list;
}

function subjectFrom(endpoints: Array<{ method: string; path: string }>) {
  if (!endpoints.length) return "the documented calls";
  return endpoints.map((item) => `${item.method} ${item.path}`).join(" and ");
}

function serviceFromDocs(text: string, name: string) {
  if (docsAreCalendly(text)) return "Calendly";
  const match = text.match(/\b([A-Z][A-Za-z0-9]*(?:[ \t]+[A-Z][A-Za-z0-9]*){0,2}) API\b/);
  const found = match?.[1]?.trim() ?? "";
  if (found && !/^(GET|POST|PUT|PATCH|DELETE|HEAD)$/i.test(found)) return found;
  return name.trim() || "API";
}

function hostFromDocs(text: string, app: string) {
  if (docsAreCalendly(text)) return "api.calendly.com";
  const url = text.match(/https?:\/\/((?:[a-z0-9-]+\.)+[a-z]{2,})/i);
  const host = url?.[1]?.replace(/^www\./i, "") ?? "";
  if (host && !/example\.com$/i.test(host) && !/calendly/i.test(host)) return host;
  const slug = app.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24) || "customer";
  return `${slug}.api`;
}

function docsProduct(name: string, text: string) {
  const endpoints = parsedEndpoints(text);
  const reads = subjectFrom(endpoints);
  const writes = endpoints.some((item) => item.method !== "GET" && item.method !== "HEAD");
  const auth = /bearer/i.test(text)
    ? "Bearer token on Authorization."
    : /api key/i.test(text)
      ? "API key named in the docs."
      : "The credential named in the docs.";
  const pagination = /next_page|page_token|cursor/i.test(text)
    ? "Follow the page token described in the docs."
    : "Use the paging described in the docs.";
  const risk = writes
    ? "The docs list a write. Confirm it before any call leaves the sandbox."
    : "Read only. The docs do not list a write.";
  const lines = endpoints.map((item) => `- ${item.method} ${item.path}`).join("\n") || "- None listed in the docs.";
  return {
    endpoints,
    auth,
    pagination,
    risk,
    fields: [] as string[],
    trd: `# ${name}\n\n## Scope\n${reads}.\n\n## Endpoints\n${lines}\n\n## Auth\n${auth}\n\n## Pagination\n${pagination}\n\n## Safeguards\n${risk} The connector stays inside Nest.`,
    hld: `# ${name}\n\n## Browser\nThe person works in Nest.\n\n## Nest\nThe Orchestrator runs the agents. The Tool Gateway holds the credential from the docs.\n\n## Data\nRows land in Neon.`,
    lld: `# ${name}\n\n## Client\nTyped functions for ${reads}.\n\n## Auth\n${auth}\n\n## Errors\n401 stops the run. The token is redacted in logs.`,
  };
}

function planStepsFor(label: string, reads: string): RunProduct["planSteps"] {
  return [
    { agent: "doc-reader", title: "Read the docs", detail: `Pull ${reads}.` },
    { agent: "architect", title: "Write the design", detail: "Auth, paging, and safeguards from the supplied docs." },
    { agent: "developer", title: "Write the client", detail: "A typed client for the documented calls." },
    { agent: "tester", title: "Run the sandbox", detail: "Exercise the documented calls." },
    { agent: "qa", title: "Review the diff", detail: "No calls beyond the docs, and no secrets in the files." },
    { agent: "devops", title: "Open the pull request", detail: planPullDetail(label, reads) },
    { agent: "monitor", title: "Watch syncs", detail: "Last sync, success rate, p95 latency, and sync history." },
  ];
}

function clientFiles(endpoints: Array<{ method: string; path: string }>) {
  const reads = endpoints.filter((item) => item.method === "GET" || item.method === "HEAD");
  const calls = (reads.length ? reads : [{ path: "/" }]).map((item) => `  return get("${item.path}", token);`).join("\n");
  return [
    {
      name: "client.ts",
      body: `export async function get(path: string, token: string) {\n  const response = await fetch(path, {\n    method: "GET",\n    headers: { authorization: "Bearer " + token },\n  });\n  if (!response.ok) throw new Error("The call failed.");\n  return response.json();\n}\n`,
      simulated: true as const,
    },
    {
      name: "reads.ts",
      body: `export function read(token: string) {\n${calls}\n}\n`,
      simulated: true as const,
    },
  ];
}

const UNREAD_DOCS = "Docs have not been read yet.";

function buildProduct(approval: "auto" | "ask", source: RunProduct["source"], gate: RunProduct["gate"], label: string): RunProduct {
  const unread = !docsLookRead(source.text);
  const calendly = docsAreCalendly(source.text);
  const fromDocs = !unread && !calendly ? docsProduct(label, source.text) : null;
  const endpoints = unread ? [] : calendly
    ? [
        { method: "GET" as const, path: "/users/me" },
        { method: "GET" as const, path: "/organization_memberships" },
      ]
    : fromDocs?.endpoints ?? [];
  return {
    approval,
    gate,
    source,
    trd: unread ? UNREAD_DOCS : calendly ? TRD : fromDocs?.trd ?? UNREAD_DOCS,
    planSteps: unread ? [] : calendly ? planSteps(label) : planStepsFor(label, subjectFrom(endpoints)),
    endpoints,
    auth: unread ? "" : calendly ? "Bearer token in the Tool Gateway" : fromDocs?.auth ?? "",
    pagination: unread ? "" : calendly ? "Cursor pages, count 20" : fromDocs?.pagination ?? "",
    fields: unread ? [] : calendly ? ["email", "seat", "role", "last active", "logins", "events"] : fromDocs?.fields ?? [],
    risk: unread ? "" : calendly ? "Read only. No POST, PUT, PATCH, or DELETE." : fromDocs?.risk ?? "",
    hld: unread ? "" : calendly ? HLD : fromDocs?.hld ?? "",
    lld: unread ? "" : calendly ? LLD : fromDocs?.lld ?? "",
    docApproval: null,
    commits: [],
    pr: pull(gate === "done" || gate === "promote" ? "merged" : "open", label, calendly && !unread ? undefined : endpoints),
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
  const calendlyDocs = docsAreCalendly(input.source.text);
  const appName = serviceFromDocs(input.source.text, name);
  const host = hostFromDocs(input.source.text, appName);
  const plan = simulationPlan("demo-happy");
  if (calendlyDocs) {
    plan.files.push({ name: "usage.ts", body: USAGE, simulated: true });
    plan.files.push({ name: "users.test.ts", body: TEST, simulated: true });
  } else {
    plan.files = clientFiles(product.endpoints);
    const reads = subjectFrom(product.endpoints);
    plan.gates = plan.gates.map((gate) => ({
      ...gate,
      why: gate.why.replaceAll("api.calendly.com", "the host in the docs").replaceAll("Calendly", appName),
      evidence: gate.evidence
        .replaceAll("api.calendly.com", "the host in the docs")
        .replaceAll("GET /users/me, GET /organization_memberships", reads)
        .replaceAll("Simulated GET /users/me returned 200.", `Simulated ${reads} returned 200.`),
    }));
  }
  const live = input.live === true;
  const run: Run = {
    id: randomUUID(),
    userId: input.userId,
    integrationId,
    state: halted ? "HALTED" : "INTAKE",
    scenario: "product",
    mode: input.approval === "ask" ? "manual" : "auto",
    spec: {
      app: appName,
      name,
      host,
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
    app: appName,
    name,
    docsUrl: input.docsUrl,
    status: halted ? "Halted" : "Starting",
    owner: input.owner,
    lastSync: null,
    host,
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
  const reads = calendlyDocs ? "users, memberships, or both" : subjectFrom(product.endpoints);
  const defaults = calendlyDocs ? "users and memberships, read scopes, every hour" : `${subjectFrom(product.endpoints)}, read scopes, every hour`;
  const lead = calendlyDocs ? `${readLine} This is a Calendly integration.` : readLine;
  await talk(
    store,
    run,
    "orchestrator",
    `${lead} Before I plan it, four questions. Which data should we sync: ${reads}? Which scopes do you want? How often should it sync? And should I wait for you before build, merge, and production, or run those automatically?`,
  );
  await talk(
    store,
    run,
    "orchestrator",
    `I will default to user review for ${name} unless you say automatic. Reply in your own words, or press Ready to build when the defaults are fine: ${defaults}.`,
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
    const url = product.source.kind === "url" ? product.source.label.trim() : "";
    const messages = await store.listMessages(run.userId, run.id);
    const sayOnce = async (needle: string, body: string) => {
      if (!messages.some((message) => message.body.includes(needle))) {
        await talk(store, run, "orchestrator", body);
      }
    };
    const unread = async () => {
      product.trd = UNREAD_DOCS;
      product.hld = "";
      product.lld = "";
      product.endpoints = [];
      product.planSteps = [];
      product.gate = "brief";
      run.state = "INTAKE";
      await store.saveRun(run);
      return run;
    };
    if (!url) {
      await sayOnce(
        "There is no docs URL on this integration",
        "There is no docs URL on this integration. Paste a https documentation URL or the API reference, then press Ready to build again.",
      );
      return unread();
    }
    let fetched = "";
    try {
      fetched = (await gatherDocs(url)).text;
    } catch (error) {
      const reason = error instanceof Error && error.message.trim() ? error.message.trim() : "The docs host could not be reached.";
      await sayOnce("I could not read the docs", `I could not read the docs at ${url}. ${reason}`);
      return unread();
    }
    if (!docsLookRead(fetched)) {
      await sayOnce(
        "found no API endpoints listed",
        `I read the docs at ${url} but found no API endpoints listed. Paste the API reference, then press Ready to build again.`,
      );
      return unread();
    }
    product.source = { ...product.source, text: fetched };
    const labelForDocs = await integrationLabel(store, run);
    if (docsAreCalendly(fetched)) {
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
      if (!product.planSteps.length) product.planSteps = planSteps(labelForDocs);
    } else {
      const built = docsProduct(labelForDocs, fetched);
      product.trd = built.trd;
      product.hld = built.hld;
      product.lld = built.lld;
      product.endpoints = built.endpoints;
      product.auth = built.auth;
      product.pagination = built.pagination;
      product.risk = built.risk;
      product.fields = built.fields;
      if (!product.planSteps.length) product.planSteps = planStepsFor(labelForDocs, subjectFrom(built.endpoints));
    }
  }
  run.sandbox = { ok: false, simulated: run.simulated, logs: [] };
  const fields = credentialFieldsFromDocs(`${product.source.text}\n${product.auth}`);
  const integrationForCreds = await store.getIntegration(run.userId, run.integrationId);
  const label = integrationForCreds?.name?.trim() || integrationForCreds?.app || "this integration";
  const credHost = integrationForCreds?.host || hostFromDocs(product.source.text, integrationForCreds?.app || label);
  const reads = product.endpoints.map((item) => `${item.method} ${item.path}`).join(" and ");
  const authLine = /personal access token/i.test(product.source.text)
    ? "Auth is a personal access token."
    : /client id/i.test(product.source.text) && /client secret/i.test(product.source.text)
      ? "Auth is OAuth with a client id and a client secret."
      : "Auth is a bearer token on Authorization.";
  if (!run.steps.some((item) => item.agent === "doc-reader")) {
    await recordSpend(store, run, "doc-reader");
    run.steps.push(step("doc-reader", `Read the docs. ${authLine} Reads are ${reads}.`, "SPEC"));
    const paging = docsAreCalendly(product.source.text) ? "Pages use next_page_token." : "Paging follows the supplied docs.";
    await talk(
      store,
      run,
      "doc-reader",
      `Read the ${label} docs. ${authLine} Reads are ${reads}. ${paging}`,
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
  const missing = missingCredentialFields(fields, secrets, run.integrationId);
  if (missing.length) {
    if (product.gate !== "credential") {
      await talk(store, run, "orchestrator", credentialAsk(label, missing));
      await talk(store, run, "orchestrator", credentialCardBody(credHost, missing), "credential");
      product.gate = "credential";
      run.state = "NEEDS_TOKEN";
    }
    await store.saveRun(run);
    return run;
  }
  await recordSpend(store, run, "architect");
  run.steps.push(step("architect", "Wrote the plan and the TRD.", "DESIGN"));
  const designLine = docsAreCalendly(product.source.text)
    ? "Wrote the TRD. Read-only users and memberships, hourly sync, sandbox first."
    : `Wrote the TRD from the supplied docs. ${product.risk} Hourly sync, sandbox first.`;
  await talk(store, run, "architect", designLine, "activity");
  await talk(store, run, "orchestrator", `Plan and TRD are ready for ${label}.`, "plan");
  product.gate = "plan";
  run.state = "G1";
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (integration) {
    integration.status = "Waiting approval";
    await store.saveIntegration(integration);
  }
  if (run.product) {
    if (docsAreCalendly(run.product.source.text)) {
      run.product.hld = HLD;
      run.product.lld = LLD;
    }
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
    if (docsAreCalendly(`${product.source.text}\n${product.trd}`)) {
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
    } else {
      await store.addLesson({
        userId: run.userId,
        agent: "developer",
        integrationId: run.integrationId,
        runId: run.id,
        problem: "A first pass added calls that were not in the docs.",
        fix: "Call only the paths listed in the supplied docs.",
        rule: "Use only the endpoints in the supplied docs.",
      });
      await talk(store, run, "orchestrator", "Developer learned: use only the endpoints in the supplied docs.", "lesson");
    }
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

/**
 * Reads every check on the pull request head. Returns true only when all of them passed.
 * A failed check stops the run, a pending one keeps it at the merge step. Fails closed when the
 * head commit or branch is unknown.
 */
async function ciAllowsMerge(store: Store, run: Run, token: string, automatic: boolean, label: string): Promise<boolean> {
  const product = run.product;
  const delivery = run.delivery;
  if (!product || !delivery?.prUrl) return false;
  if (!product.pr.branch || !delivery.headSha) {
    run.state = "NEEDS_HUMAN";
    run.error = `I could not read the CI checks for ${delivery.prUrl}, so I did not merge it.`;
    await talk(store, run, "devops", run.error, "activity");
    await store.saveRun(run);
    return false;
  }
  const { readPullRequestChecks, formatCheckSummary } = await import("./github");
  const previous = delivery.ci;
  const latest = await readPullRequestChecks({
    number: delivery.number,
    sha: delivery.headSha,
    branch: product.pr.branch,
    token,
    requireWorkflow: "Nest integrations",
  });
  const listed = latest.checks.length ? latest.checks : [{ name: "CI", status: latest.status }];
  const summary = formatCheckSummary(listed, latest.status);
  product.pr = { ...product.pr, ciUrl: latest.ciUrl ?? product.pr.ciUrl, checks: listed };
  run.delivery = { ...delivery, ci: latest.status };
  if (latest.status === "pass") return true;
  if (latest.status === "fail") {
    run.state = "NEEDS_HUMAN";
    run.error = `CI failed on ${delivery.prUrl}. ${summary}`;
    const failing = await store.getIntegration(run.userId, run.integrationId);
    if (failing) {
      failing.status = "Failing";
      await store.saveIntegration(failing);
    }
    await talk(store, run, "devops", `CI failed on ${delivery.prUrl}. ${summary} I did not merge it.`, "activity");
    await notify(store, run.userId, run.integrationId, "warning", "ci", `CI failed for ${label}.`);
  } else {
    run.state = "MERGE";
    product.gate = "merge";
    if (!automatic || previous !== "pending") {
      await talk(store, run, "orchestrator", `CI is still running on ${delivery.prUrl}. ${summary} I will merge it once every check has passed.`);
    }
  }
  await rememberPullRequest(store, run);
  await store.saveRun(run);
  return false;
}

async function scriptedMerge(store: Store, run: Run, automatic: boolean): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  const delivery = run.delivery;
  const token = await resolveGithubToken(store, run.userId);
  if (!delivery?.prUrl || !token) {
    await talk(store, run, "orchestrator", "There is no GitHub pull request to merge yet.");
    await store.saveRun(run);
    return run;
  }
  const { mergeIntegrationPullRequest } = await import("./github");
  const label = await integrationLabel(store, run);
  // Test runs open a real pull request too, so they merge on green CI only, like Live runs.
  if (!(await ciAllowsMerge(store, run, token, automatic, label))) return run;
  let merged: { sha: string };
  try {
    merged = await mergeIntegrationPullRequest(delivery.number, fetch, token);
  } catch (error) {
    run.state = "NEEDS_HUMAN";
    run.error = `GitHub did not merge ${delivery.prUrl}: ${error instanceof Error ? error.message : "unknown error"}`;
    await talk(store, run, "devops", run.error, "activity");
    await store.saveRun(run);
    return run;
  }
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
  const published = await store.getIntegration(run.userId, run.integrationId);
  await store.replaceRecords(
    run.userId,
    run.integrationId,
    "data",
    ROWS.map((row) => ({
      id: randomUUID(),
      integrationId: run.integrationId,
      schema: "data" as const,
      app: published?.app || "API",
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
    if ((run.state === "NEEDS_GITHUB" || run.state === "MERGE") && run.product.gate !== "done") {
      return advanceProductDelivery(store, run);
    }
    const stalledLive = !run.simulated && ["SPEC", "DESIGN", "BUILD", "TEST", "NEEDS_HUMAN"].includes(run.state) && run.product.gate !== "done";
    if (run.product.gate !== "brief" && run.product.gate !== "credential" && !stalledLive) {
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

/* ---------------- Live runs: real agents ---------------- */

interface LiveState {
  pages: string[];
  spec?: LiveSpec;
  design?: LiveDesign;
  files?: LiveFile[];
  review?: Array<{ name: string; pass: boolean; detail: string }>;
  contract?: SandboxReport;
  liveRead?: SandboxReport;
  /** Why the last live read failed, fed to the Developer on the next repair. Never holds the token. */
  liveFailure?: string;
  /** Last sandbox typecheck, vitest, and contract failure lines, kept across a repair-cap retry. */
  lastSandboxFailures?: string[];
  loops: number;
  models: Record<string, string>;
  /** The per-run cap that applied at the last check, in USD. */
  capUsd?: number;
}

/** Used only when no account budget can be read. The account's Settings cap normally decides. */
const LIVE_RUN_CAP_USD = 1.5;
type RunCapResolver = (userId: string) => Promise<{ runCapUsd: number; safetyCeilingUsd: number } | null>;
let runCapResolver: RunCapResolver | null = null;
/** The API registers this so Live runs stop at the per-run cap and safety ceiling saved in Settings. */
export function setRunCapResolver(resolver: RunCapResolver | null) {
  runCapResolver = resolver;
}
export async function liveRunCapUsd(userId: string): Promise<number> {
  const budgets = runCapResolver ? await runCapResolver(userId).catch(() => null) : null;
  if (!budgets) return LIVE_RUN_CAP_USD;
  const cap = Math.min(Number(budgets.runCapUsd) || LIVE_RUN_CAP_USD, Number(budgets.safetyCeilingUsd) || 5);
  return Number(cap.toFixed(2));
}
/** Vercel Sandbox or Tool Gateway errors. The generated code cannot fix these. */
const PLATFORM_ERROR = /did not start|Token leaked|Sandbox failed|Status code \d+ is not ok|injection rule|network policy|usage limit/i;

function liveState(run: Run): LiveState {
  const design = (run.design ?? {}) as { live?: LiveState };
  if (!design.live) {
    design.live = { pages: [], loops: 0, models: {} };
    run.design = design;
  }
  return design.live;
}

async function providerKey(store: Store, run: Run): Promise<string | null> {
  const stored = await store.readProviderKey(run.userId);
  if (!stored) return null;
  try {
    return decryptToken(stored, process.env.TOKEN_ENCRYPTION_KEY ?? "");
  } catch {
    return null;
  }
}

async function charge<T>(store: Store, run: Run, agent: string, call: ModelCall<T>, what: string) {
  run.costUsd = Number((run.costUsd + call.costUsd).toFixed(6));
  run.tokensIn += call.tokensIn;
  run.tokensOut += call.tokensOut;
  run.agentSpend = { ...(run.agentSpend ?? {}), [agent]: Number((((run.agentSpend ?? {})[agent] ?? 0) + call.costUsd).toFixed(6)) };
  liveState(run).models[agent] = call.model;
  await store.addSpend({
    userId: run.userId,
    integrationId: run.integrationId,
    runId: run.id,
    agent,
    durationMs: call.ms,
    tokensIn: call.tokensIn,
    tokensOut: call.tokensOut,
    costUsd: call.costUsd,
    simulated: false,
  });
  await store.appendAudit({
    userId: run.userId,
    runId: run.id,
    agent,
    model: call.model,
    tool: "model_call",
    args: { tokensIn: call.tokensIn, tokensOut: call.tokensOut, ms: call.ms },
    decision: `${what} Real OpenRouter call, $${call.costUsd.toFixed(4)}.`,
    costUsd: call.costUsd,
  });
  run.steps.push({ id: randomUUID(), agent, state: run.state, message: what, model: call.model });
}

async function chargeFailure(store: Store, run: Run, agent: string, error: unknown) {
  if (!(error instanceof ModelChainError) || error.costUsd <= 0) return;
  await charge(store, run, agent, { model: "failed chain", data: null, costUsd: error.costUsd, tokensIn: error.tokensIn, tokensOut: error.tokensOut, ms: 0 }, "Model output was unusable. The cost still counts.");
}

async function liveStop(store: Store, run: Run, message: string): Promise<Run> {
  run.state = "NEEDS_HUMAN";
  run.error = message;
  if (run.product && run.product.gate !== "credential") run.product.gate = "brief";
  await talk(store, run, "orchestrator", message);
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (integration) {
    integration.status = "Failing";
    await store.saveIntegration(integration);
  }
  await store.saveRun(run);
  return run;
}

async function overCap(run: Run) {
  const cap = await liveRunCapUsd(run.userId);
  liveState(run).capUsd = cap;
  return run.costUsd >= cap;
}

function capLine(run: Run) {
  return `$${(liveState(run).capUsd ?? LIVE_RUN_CAP_USD).toFixed(2)}`;
}

function liveCredentialField(spec: LiveSpec): CredentialField {
  const label = /personal access token/i.test(spec.auth.howToGet) ? `${spec.service} personal access token` : `${spec.service} API token`;
  return {
    id: "api-key",
    label,
    hint: "Paste it here. Nest encrypts it and never shows it again.",
    purpose: `used to read ${spec.endpoints.map((item) => item.path).join(", ")}`,
    endpoints: spec.endpoints.map((item) => `GET ${item.path}`),
  };
}


function asVendorRef(row: { id: string; app: string; name: string; host: string; docsUrl: string; sample?: boolean }): VendorIntegrationRef {
  return { id: row.id, app: row.app, name: row.name, host: row.host, docsUrl: row.docsUrl, sample: row.sample };
}

export async function adoptReusableVendorToken(store: Store, userId: string, integrationId: string) {
  const current = await store.getIntegration(userId, integrationId);
  if (!current) return null;
  const integrations = await store.listIntegrations(userId);
  const secrets = await store.listSecrets(userId);
  const runs = await store.listRunSummaries(userId);
  const reusable = reusableVendorSecret(
    asVendorRef(current),
    integrations.map(asVendorRef),
    secrets,
    testOnlyIntegrationIds(runs),
  );
  if (!reusable) return null;
  const ciphertext = await store.readSecret(userId, reusable.host);
  if (!ciphertext) return null;
  const targets = new Set<string>([reusable.fieldId, "api-key", ...TOKEN_FIELD_IDS]);
  for (const fieldId of targets) {
    if (!isTokenFieldId(fieldId) && fieldId !== reusable.fieldId) continue;
    await store.saveSecret(userId, integrationSecretHost(integrationId, fieldId), ciphertext, reusable.hint);
  }
  return { ciphertext, sourceName: reusable.sourceName, hint: reusable.hint };
}

/** The one credential a Live run reads, so the Keys panel and the API save where liveBuild looks. */
export function liveCredentialFields(run: Run): CredentialField[] {
  const spec = ((run.design ?? {}) as { live?: LiveState }).live?.spec;
  return !run.simulated && spec ? [liveCredentialField(spec)] : [];
}

function filesAsPatches(files: LiveFile[]) {
  return files.map((file) => ({
    name: file.name,
    patch: `@@ -0,0 +1,${file.body.split("\n").length} @@\n${file.body.split("\n").map((line) => `+${line}`).join("\n")}`,
  }));
}

async function liveReady(store: Store, run: Run): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  const apiKey = await providerKey(store, run);
  if (!apiKey) {
    const messages = await store.listMessages(run.userId, run.id);
    if (!messages.some((message) => message.body.includes("Add an OpenRouter key in Settings"))) {
      await talk(store, run, "orchestrator", OPENROUTER_SENTENCE);
    }
    product.gate = "brief";
    run.state = "INTAKE";
    await store.saveRun(run);
    return run;
  }
  const state = liveState(run);
  const label = await integrationLabel(store, run);
  if (state.files?.length) return liveBuild(store, run);
  run.error = null;
  if (!state.spec) {
    run.state = "SPEC";
    let docsText = product.source.kind === "url" ? "" : product.source.text;
    if (product.source.kind === "url") {
      try {
        const gathered = await gatherDocs(product.source.label);
        docsText = gathered.text;
        state.pages = gathered.pages;
      } catch (error) {
        return liveStop(store, run, `I could not read the docs at ${product.source.label}. ${error instanceof Error ? error.message : ""}`.trim());
      }
    }
    if (await overCap(run)) return liveStop(store, run, `This run reached its ${capLine(run)} per-run cap from Settings. I stopped before the Doc Reader.`);
    let call: ModelCall<Partial<LiveSpec>>;
    try {
      call = await callModel<Partial<LiveSpec>>({
        apiKey,
        models: agentModels("doc-reader"),
        system: DOC_READER_SYSTEM,
        user: `Integration name: ${label}\nDocs pages read: ${state.pages.join(", ") || "pasted text"}\n\n${docsText}`,
        maxTokens: 9000,
      });
    } catch (error) {
      await chargeFailure(store, run, "doc-reader", error);
      return liveStop(store, run, `Doc Reader failed. ${error instanceof Error ? error.message : ""}`);
    }
    const spec = normaliseSpec(call.data, label);
    if (!spec.baseUrl || !spec.endpoints.length) {
      await charge(store, run, "doc-reader", call, "Read the docs but found no GET endpoints.");
      return liveStop(store, run, "The Doc Reader found no read endpoints in those docs. Paste the API reference and press Ready to build again.");
    }
    state.spec = spec;
    product.source = { ...product.source, text: docsText.slice(0, 20000) };
    product.endpoints = spec.endpoints.map((item) => ({ method: "GET", path: item.path }));
    product.auth = `${spec.auth.scheme} token on ${spec.auth.header}`;
    product.pagination = spec.pagination.style === "none" ? "No pagination" : `${spec.pagination.style}: ${spec.pagination.nextField || "Link header"} via ${spec.pagination.requestParam || "next link"}`;
    product.risk = "Read only. GET requests only, through the Tool Gateway.";
    await charge(store, run, "doc-reader", call, `Read ${state.pages.length} docs pages into a typed spec.`);
    const reads = spec.endpoints.map((item) => `GET ${item.path}`).join(", ");
    await talk(
      store,
      run,
      "doc-reader",
      `Read ${state.pages.length} pages of the ${spec.service} docs. Base URL ${spec.baseUrl}. Auth is a ${spec.auth.scheme} token on ${spec.auth.header}. Reads: ${reads}. Pagination: ${product.pagination}. Rate limit: ${spec.rateLimit.notes || "429 with " + spec.rateLimit.retryAfterHeader}. Real model call on ${call.model}, $${call.costUsd.toFixed(4)}.`,
      "activity",
    );
    await store.addDecision({
      userId: run.userId,
      agent: "doc-reader",
      integrationId: run.integrationId,
      runId: run.id,
      decision: `Read ${reads} for ${label}`,
      reason: spec.notes.slice(0, 300) || `The docs list ${reads}.`,
    });
    const integration = await store.getIntegration(run.userId, run.integrationId);
    if (integration) {
      integration.host = spec.host || integration.host;
      integration.app = spec.service || integration.app;
      await store.saveIntegration(integration);
    }
    await store.saveRun(run);
  }
  if (!state.design) {
    run.state = "DESIGN";
    if (await overCap(run)) return liveStop(store, run, `This run reached its ${capLine(run)} per-run cap from Settings. I stopped before the Architect.`);
    let call: ModelCall<Partial<LiveDesign>>;
    try {
      call = await callModel<Partial<LiveDesign>>({
        apiKey,
        models: agentModels("architect"),
        system: ARCHITECT_SYSTEM,
        user: JSON.stringify({ integration: label, spec: { ...state.spec, endpoints: state.spec!.endpoints.map(({ example: _example, ...rest }) => rest) } }),
        maxTokens: 3500,
      });
    } catch (error) {
      await chargeFailure(store, run, "architect", error);
      return liveStop(store, run, `Architect failed. ${error instanceof Error ? error.message : ""}`);
    }
    const design: LiveDesign = {
      trd: String(call.data.trd ?? ""),
      hld: String(call.data.hld ?? ""),
      lld: String(call.data.lld ?? ""),
      risk: String(call.data.risk ?? product.risk),
      planSteps: Array.isArray(call.data.planSteps) ? call.data.planSteps.slice(0, 8).map((item) => ({ agent: String(item.agent ?? "developer"), title: String(item.title ?? ""), detail: String(item.detail ?? "") })) : [],
    };
    state.design = design;
    product.trd = design.trd;
    product.hld = design.hld;
    product.lld = design.lld;
    product.risk = design.risk || product.risk;
    if (design.planSteps.length) product.planSteps = design.planSteps;
    run.design = { ...(run.design as object), trd: design.trd, hld: design.hld, lld: design.lld, live: state };
    await charge(store, run, "architect", call, "Wrote the TRD, HLD and LLD.");
    await talk(store, run, "architect", `Wrote the TRD, HLD and LLD for ${label}. ${design.risk} Real model call on ${call.model}, $${call.costUsd.toFixed(4)}.`, "activity");
    await talk(store, run, "orchestrator", `Plan and TRD are ready for ${label}.`, "plan");
  }
  product.gate = "plan";
  run.state = "G1";
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (integration) {
    integration.status = "Waiting approval";
    await store.saveIntegration(integration);
  }
  product.docApproval = null;
  await notify(store, run.userId, run.integrationId, "info", "plan", `Plan ready for ${label}.`);
  if (product.approval === "auto") return liveBuild(store, run);
  await talk(store, run, "orchestrator", `Approve the plan for ${label}, or tell me what to change.`);
  await store.saveRun(run);
  return run;
}

/** Reset a repair-cap stop so Ready to build re-runs the current sandbox harness on the last files. */
export function prepareSandboxRetry(state: {
  files?: unknown[];
  contract?: { ok?: boolean; checks?: Array<{ name: string; pass: boolean; detail: string }>; error?: string | null };
  loops: number;
  liveFailure?: string;
}): boolean {
  const cap = state.liveFailure ? 5 : 3;
  if (state.files?.length && state.contract && state.contract.ok !== true && state.loops >= cap) {
    state.loops = 0;
    state.contract = undefined;
    return true;
  }
  return false;
}

export function sandboxFailureDetails(
  failures: string[],
  contract?: { checks?: Array<{ name: string; pass: boolean; detail: string }>; error?: string | null } | null,
  extras: string[] = [],
): string[] {
  const details: string[] = [];
  const seen = new Set<string>();
  const push = (item?: string | null) => {
    const text = String(item ?? "").replace(/\s+/g, " ").trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    details.push(text);
  };
  for (const item of failures) push(item);
  for (const item of extras) push(item);
  for (const check of contract?.checks ?? []) {
    if (!check.pass) push(`${check.name} (${check.detail || "failed"})`);
  }
  push(contract?.error ?? null);
  return details;
}

/** Always include the real failure text. Never end this sentence at a bare colon. */
export function sandboxFailureMessage(
  loops: number,
  failures: string[],
  contract?: { checks?: Array<{ name: string; pass: boolean; detail: string }>; error?: string | null } | null,
  extras: string[] = [],
): string {
  const text = sandboxFailureDetails(failures, contract, extras).join("; ").slice(0, 800) || "the last sandbox run reported failures without a detailed message.";
  return `Sandbox tests still fail after ${loops} repair loops: ${text}`;
}

async function liveBuild(store: Store, run: Run, deadline = Date.now() + 280_000): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  const state = liveState(run);
  const spec = state.spec;
  const label = await integrationLabel(store, run);
  if (!spec || !state.design) return liveReady(store, run);
  const apiKey = await providerKey(store, run);
  if (!apiKey) return liveStop(store, run, OPENROUTER_SENTENCE);
  run.g1 = "approve";
  run.error = null;
  product.docApproval = { trd: "Architect", hld: "Architect", lld: "Architect" };
  const building = await store.getIntegration(run.userId, run.integrationId);
  if (building) {
    building.status = "Building";
    await store.saveIntegration(building);
  }
  // Older runs sent sandbox platform errors (not code bugs) to the Developer. If the code itself passed every
  // contract check, keep it and go straight back to the live read instead of paying for another repair.
  if (state.liveFailure && PLATFORM_ERROR.test(state.liveFailure) && state.contract?.checks.length && state.contract.checks.every((check) => check.pass)) {
    state.contract = { ...state.contract, ok: true };
    state.liveFailure = undefined;
  }
  prepareSandboxRetry(state);
  let failures: string[] = state.liveFailure ? [`Live read against the real API failed: ${state.liveFailure}`] : [];
  if (!failures.length && state.contract && state.contract.ok !== true) {
    failures = sandboxFailureDetails([], state.contract, state.lastSandboxFailures);
  } else if (!failures.length) {
    failures = sandboxFailureDetails([], null, state.lastSandboxFailures);
  }
  while (!state.contract?.ok) {
    if (state.files?.length && state.contract && state.loops >= (state.liveFailure ? 5 : 3)) {
      return liveStop(store, run, sandboxFailureMessage(state.loops, failures, state.contract, state.lastSandboxFailures));
    }
    if (!state.files?.length || state.contract) {
      run.state = "BUILD";
      if (deadline - Date.now() < 120_000) {
        await store.saveRun(run);
        return liveStop(store, run, "The Developer needs a fresh request window. Press Ready to build to continue from the last good step.");
      }
      if (await overCap(run)) return liveStop(store, run, `This run reached its ${capLine(run)} per-run cap from Settings. I stopped before the Developer.`);
      const repair = state.files?.length && state.contract
        ? `\n\nYour previous files failed these sandbox checks. Fix them and return all four files again.\nFailures: ${failures.join("; ")}\nIf Followed page 2 failed, paginate did not request the next page. After each list response, if the Link header has rel="next", follow that URL or request the same list path with that query, for example page=2. Do not stop after one page when a next page exists.\nPrevious files:\n${JSON.stringify(state.files)}`
        : "";
      let call: ModelCall<{ files?: LiveFile[]; notes?: string }>;
      try {
        call = await callModel<{ files?: LiveFile[]; notes?: string }>({
          apiKey,
          models: state.loops >= 1 && state.contract ? [REPAIR_ESCALATION, ...agentModels("developer")] : agentModels("developer"),
          system: DEVELOPER_SYSTEM,
          user: `Spec:\n${JSON.stringify(spec)}\n\nLLD:\n${state.design.lld}${repair}`,
          maxTokens: 10000,
          parse: parseFiles,
          budgetMs: Math.max(30_000, deadline - Date.now() - 60_000),
        });
      } catch (error) {
        await chargeFailure(store, run, "developer", error);
        return liveStop(store, run, `Developer failed. ${error instanceof Error ? error.message : ""}`);
      }
      const files = sanitiseGeneratedFiles(
        (call.data.files ?? [])
          .filter((file) => typeof file?.name === "string" && typeof file?.body === "string")
          .map((file) => ({ name: file.name.replace(/^.*\//, ""), body: file.body })),
      );
      if (state.contract) state.loops += 1;
      state.files = files;
      state.contract = undefined;
      await charge(store, run, "developer", call, state.loops ? `Repaired the client, loop ${state.loops}.` : "Wrote the typed client, resources, sync, and tests.");
      await talk(
        store,
        run,
        "developer",
        `${state.loops ? `Repair loop ${state.loops}. ` : ""}Wrote ${files.map((file) => file.name).join(", ")} (${files.reduce((sum, file) => sum + file.body.split("\n").length, 0)} lines). Real model call on ${call.model}, $${call.costUsd.toFixed(4)}.`,
        "activity",
      );
      run.plan = { ...(run.plan as object), files: files.map((file) => ({ ...file, simulated: false })) };
      product.samples = files.map((file) => ({ name: file.name, body: file.body }));
      product.pr = { ...product.pr, files: filesAsPatches(files) };
      await store.saveRun(run);
    }
    run.state = "TEST";
    state.review = staticReview(state.files!, spec);
    const report = await runInSandbox({ files: state.files!, spec, mode: "contract" });
    state.contract = report;
    product.sandboxLogs = [...report.logs.slice(-12), ...(report.error ? [`error ${report.error}`] : [])];
    const failed = sandboxFailureDetails(
      [...report.checks.filter((check) => !check.pass).map((check) => `${check.name} (${check.detail})`), ...(report.error ? [report.error] : [])],
      report,
    );
    const staticFailed = state.review.filter((check) => !check.pass).map((check) => `${check.name} (${check.detail})`);
    failures = sandboxFailureDetails(failed, report, staticFailed);
    state.lastSandboxFailures = failures;
    if (report.error && /credentials are not available|Sandbox failed|quota|limit/i.test(report.error) && !report.checks.length) {
      return liveStop(store, run, `Vercel Sandbox did not start: ${report.error}`);
    }
    if (staticFailed.length && report.ok) report.ok = false;
    await store.appendAudit({
      userId: run.userId,
      runId: run.id,
      agent: "tester",
      model: null,
      tool: "sandbox_contract",
      args: { checks: report.checks, review: state.review },
      decision: report.ok ? "Contract tests passed in Vercel Sandbox." : `Contract tests failed: ${failures.join("; ").slice(0, 300)}`,
      costUsd: 0,
    });
    run.steps.push(step("tester", report.ok ? "Contract tests passed in Vercel Sandbox." : "Contract tests failed in Vercel Sandbox.", "TEST"));
    await talk(
      store,
      run,
      "tester",
      report.ok
        ? `Ran the generated code in Vercel Sandbox with no network, against responses shaped from the docs. ${report.checks.map((check) => `${check.name}: pass`).join(". ")}. QA review: ${state.review.map((check) => `${check.name} ${check.pass ? "pass" : "fail"}`).join(", ")}.`
        : `Sandbox contract tests failed: ${failures.join("; ").slice(0, 500)}. Sending it back to the Developer.`,
      "activity",
    );
    await store.saveRun(run);
  }
  const field = liveCredentialField(spec);
  let ciphertext = null as string | null;
  for (const host of integrationTokenHosts(run.integrationId)) {
    ciphertext = await store.readSecret(run.userId, host);
    if (ciphertext) break;
  }
  if (!ciphertext) {
    const adopted = await adoptReusableVendorToken(store, run.userId, run.integrationId);
    if (adopted) {
      ciphertext = adopted.ciphertext;
      await talk(store, run, "orchestrator", `I reused the key already saved on the Test integration ${adopted.sourceName}. I will not repeat it.`);
    }
  }
  if (!ciphertext) {
    if (product.gate !== "credential") {
      await talk(store, run, "orchestrator", credentialAsk(label, [field]));
      await talk(store, run, "orchestrator", credentialCardBody(spec.host, [field]), "credential");
    }
    product.gate = "credential";
    run.state = "NEEDS_TOKEN";
    const waiting = await store.getIntegration(run.userId, run.integrationId);
    if (waiting) {
      waiting.status = "Needs token";
      await store.saveIntegration(waiting);
    }
    await store.saveRun(run);
    return run;
  }
  return liveVerify(store, run, ciphertext, deadline);
}

async function liveVerify(store: Store, run: Run, ciphertext: string, deadline: number): Promise<Run> {
  const product = run.product;
  const state = liveState(run);
  if (!product || !state.spec || !state.files?.length) return run;
  const label = await integrationLabel(store, run);
  let token = "";
  try {
    token = decryptToken(ciphertext, process.env.TOKEN_ENCRYPTION_KEY ?? "");
  } catch {
    return liveStop(store, run, "The saved token could not be decrypted. Paste it again in the card.");
  }
  run.state = "TEST";
  const report = await runInSandbox({ files: state.files, spec: state.spec, mode: "live", token });
  token = "";
  state.liveRead = report;
  product.sandboxLogs = [...report.logs.slice(-15), ...(report.error ? [`error ${report.error}`] : [])];
  await store.appendAudit({
    userId: run.userId,
    runId: run.id,
    agent: "tester",
    model: null,
    tool: "sandbox_live_read",
    args: { counts: report.counts, checks: report.checks },
    decision: report.ok
      ? report.users.length
        ? `Live read passed: ${report.users.length} users.`
        : "The live read worked and no records were found."
      : `Live read failed: ${report.error ?? "no users"}`,
    costUsd: 0,
  });
  const liveError = report.error ?? report.checks.filter((check) => !check.pass).map((check) => check.detail).join(", ");
  // A 401 means the token is wrong. Anything else that the real API returned is a code problem the Developer can fix.
  const codeProblem = !report.ok && Boolean(report.error) && !/HTTP 401/i.test(liveError) && !PLATFORM_ERROR.test(liveError) && state.loops < 5 && !(await overCap(run));
  if (codeProblem) {
    state.liveFailure = `${liveError}. Recent requests: ${report.logs.slice(-8).join(" | ")}`.slice(0, 1200);
    state.contract = { ...(state.contract ?? report), ok: false };
    await talk(store, run, "tester", `The live read against ${state.spec.host} failed: ${liveError.slice(0, 300)}. Sending it back to the Developer with the real response.`, "activity");
    await store.saveRun(run);
    return liveBuild(store, run, deadline);
  }
  if (!report.ok) {
    product.gate = "credential";
    run.state = "NEEDS_TOKEN";
    await store.saveRun(run);
    return liveStop(store, run, `The live read in Vercel Sandbox failed: ${report.error ?? "The generated code failed a live check."}. Check the token and press Ready to build again.`);
  }
  state.liveFailure = undefined;
  if (!report.users.length) {
    await talk(store, run, "tester", "The live read worked and no records were found. The run can continue.", "activity");
  }
  // Count usage per user id, and per email only when the API gave one, so blank emails never pool everyone's usage.
  const usageByUser = new Map<string, number>();
  for (const row of report.usage) {
    const keys = [`id:${String(row.userId ?? "")}`, ...(row.email ? [`email:${String(row.email).toLowerCase()}`] : [])];
    for (const key of keys) usageByUser.set(key, (usageByUser.get(key) ?? 0) + Number(row.value ?? 0));
  }
  const usageFor = (user: { id?: unknown; email?: unknown }) =>
    usageByUser.get(`id:${String(user.id ?? "")}`) ?? (user.email ? usageByUser.get(`email:${String(user.email).toLowerCase()}`) : undefined) ?? 0;
  const rows: ProductRow[] = report.users.map((user, index) => ({
    id: String(user.id ?? `row-${index}`),
    user: String(user.email || user.name || user.id || "unknown"),
    licence: "Seat",
    role: String(user.role ?? "member"),
    lastActive: user.lastActive ? String(user.lastActive) : "",
    logins: 0,
    events: usageFor(user),
  }));
  product.rows = rows;
  run.records = rows.map((row) => ({ user: row.user, licence: row.licence, usage: row.events, lastActive: row.lastActive, role: row.role, events: row.events }));
  await store.replaceRecords(
    run.userId,
    run.integrationId,
    "data",
    rows.map((row) => ({
      id: randomUUID(),
      integrationId: run.integrationId,
      schema: "data" as const,
      app: state.spec?.service || "API",
      user: row.user,
      licence: `${row.licence} · ${row.role}`,
      lastActive: row.lastActive,
      usage: row.events,
    })),
  );
  run.sandbox = { ok: true, simulated: false, logs: product.sandboxLogs };
  run.steps.push(step("tester", `Live read passed in Vercel Sandbox: ${rows.length} users.`, "TEST"));
  await talk(
    store,
    run,
    "tester",
    `Live read passed in Vercel Sandbox. The generated code read ${Object.entries(report.counts).map(([key, value]) => `${value} ${key}`).join(", ") || `${rows.length} users`} from ${state.spec.host}. The token was injected by the sandbox firewall and never entered the sandbox.`,
    "activity",
  );
  await notify(store, run.userId, run.integrationId, "info", "sandbox", `${label} read real data in the sandbox.`);
  await store.saveRun(run);
  const opened = await openRealPullRequest(store, run);
  await store.saveRun(run);
  if (!opened) return run;
  const githubToken = await resolveGithubToken(store, run.userId);
  if (!githubToken) return run;
  return liveAutoMerge(store, run, githubToken, Math.min(deadline, Date.now() + 200_000));
}

async function liveMerge(store: Store, run: Run): Promise<Run> {
  const token = await resolveGithubToken(store, run.userId);
  if (!token) {
    await talk(store, run, "orchestrator", GITHUB_WAIT);
    return run;
  }
  return liveMergeWith(store, run, token, false);
}

/** Where Nest keeps the user's GitHub token for pull requests. Encrypted like every other secret. */
export const GITHUB_PR_SECRET = "nest:github-pr";

/** The token DevOps uses for pull requests: the one saved in Settings, then the server env. */
export async function resolveGithubToken(store: Store, userId: string): Promise<string | null> {
  const stored = await store.readSecret(userId, GITHUB_PR_SECRET);
  if (stored) {
    try {
      const token = decryptToken(stored, process.env.TOKEN_ENCRYPTION_KEY ?? "");
      if (token) return token;
    } catch {
      // The saved token could not be read. Fall through to the server token if one exists.
    }
  }
  return process.env.GITHUB_TOKEN || null;
}

function integrationSlug(label: string) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "integration";
}

/** Waits for the pull request checks, then merges when they pass and the run is automatic. */
async function liveAutoMerge(store: Store, run: Run, token: string, deadline: number): Promise<Run> {
  const product = run.product;
  const delivery = run.delivery;
  if (!product || !delivery?.prUrl || !product.pr.branch) return run;
  const { readPullRequestChecks, formatCheckSummary } = await import("./github");
  const label = await integrationLabel(store, run);
  let status: "pass" | "fail" | "pending" = "pending";
  let ciUrl: string | null = product.pr.ciUrl ?? null;
  let listed: Array<{ name: string; status: "pass" | "fail" | "pending" }> = product.pr.checks ?? [];
  let summary = formatCheckSummary(listed, status);
  for (;;) {
    const checks = await readPullRequestChecks({ number: delivery.number, sha: delivery.headSha, branch: product.pr.branch, token, requireWorkflow: "Nest integrations" });
    status = checks.status;
    listed = checks.checks.length ? checks.checks : [{ name: "CI", status }];
    ciUrl = checks.ciUrl ?? ciUrl;
    summary = formatCheckSummary(listed, status);
    if (status === "pass" || status === "fail" || Date.now() + 10_000 > deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  product.pr = { ...product.pr, ciUrl, checks: listed };
  run.delivery = { ...delivery, ci: status };
  await rememberPullRequest(store, run);
  if (status === "fail") {
    run.state = "NEEDS_HUMAN";
    run.error = `CI failed on ${delivery.prUrl}. ${summary}`;
    const failing = await store.getIntegration(run.userId, run.integrationId);
    if (failing) {
      failing.status = "Failing";
      await store.saveIntegration(failing);
    }
    await talk(store, run, "devops", `CI failed on ${delivery.prUrl}. ${summary} I did not merge it.${ciUrl ? ` Logs: ${ciUrl}` : ""}`, "activity");
    await notify(store, run.userId, run.integrationId, "warning", "ci", `CI failed for ${label}.`);
    await store.saveRun(run);
    return run;
  }
  if (status !== "pass") {
    run.state = "MERGE";
    const waiting = await store.getIntegration(run.userId, run.integrationId);
    if (waiting) {
      waiting.status = "Waiting for GitHub";
      await store.saveIntegration(waiting);
    }
    await store.saveRun(run);
    return run;
  }
  if (product.approval !== "auto") {
    await talk(store, run, "orchestrator", `CI passed on ${delivery.prUrl}. ${summary} Approve the merge when you are ready.`);
    await store.saveRun(run);
    return run;
  }
  return liveMergeWith(store, run, token, true);
}

async function liveMergeWith(store: Store, run: Run, token: string, automatic: boolean): Promise<Run> {
  const product = run.product;
  const delivery = run.delivery;
  if (!product || !delivery?.prUrl) return run;
  const { mergeIntegrationPullRequest, readPullRequestChecks, formatCheckSummary } = await import("./github");
  const label = await integrationLabel(store, run);
  if (!product.pr.branch || !delivery.headSha) {
    // Fail closed: never merge without reading the checks on the head commit.
    run.state = "NEEDS_HUMAN";
    run.error = `I could not read the CI checks for ${delivery.prUrl}, so I did not merge it.`;
    await talk(store, run, "devops", run.error, "activity");
    await store.saveRun(run);
    return run;
  }
  {
    const latest = await readPullRequestChecks({
      number: delivery.number,
      sha: delivery.headSha,
      branch: product.pr.branch,
      token,
      requireWorkflow: "Nest integrations",
    });
    const listed = latest.checks.length ? latest.checks : [{ name: "CI", status: latest.status }];
    const summary = formatCheckSummary(listed, latest.status);
    product.pr = { ...product.pr, ciUrl: latest.ciUrl ?? product.pr.ciUrl, checks: listed };
    run.delivery = { ...delivery, ci: latest.status };
    if (latest.status !== "pass") {
      if (latest.status === "fail") {
        run.state = "NEEDS_HUMAN";
        run.error = `CI failed on ${delivery.prUrl}. ${summary}`;
        const failing = await store.getIntegration(run.userId, run.integrationId);
        if (failing) {
          failing.status = "Failing";
          await store.saveIntegration(failing);
        }
        await talk(store, run, "devops", `CI failed on ${delivery.prUrl}. ${summary} I did not merge it.${latest.ciUrl ? ` Logs: ${latest.ciUrl}` : ""}`, "activity");
        await notify(store, run.userId, run.integrationId, "warning", "ci", `CI failed for ${label}.`);
      } else {
        run.state = "MERGE";
        await talk(store, run, "orchestrator", `CI is still running on ${delivery.prUrl}. ${summary} I will not merge until every required check has passed.`);
      }
      await rememberPullRequest(store, run);
      await store.saveRun(run);
      return run;
    }
  }
  let merged: { sha: string };
  try {
    merged = await mergeIntegrationPullRequest(delivery.number, fetch, token);
  } catch (error) {
    run.state = "NEEDS_HUMAN";
    run.error = `GitHub did not merge ${delivery.prUrl}: ${error instanceof Error ? error.message : "unknown error"}`;
    await talk(store, run, "devops", run.error, "activity");
    await store.saveRun(run);
    return run;
  }
  product.pr = { ...product.pr, status: "merged", url: delivery.prUrl, mergeSha: merged.sha };
  product.commits = [
    ...(product.commits ?? []),
    { id: merged.sha, url: `https://github.com/nest-integrations-demo/integrations/commit/${merged.sha}`, agent: "devops", reason: automatic ? "Merged automatically after CI passed" : "Merged after approval", at: new Date().toISOString() },
  ];
  run.delivery = { ...delivery, mergeSha: merged.sha, ci: "pass" };
  run.steps.push(step("devops", `Merged ${delivery.prUrl} at ${merged.sha.slice(0, 7)}.`, "G2"));
  const checkSummary = formatCheckSummary(product.pr.checks ?? [], "pass");
  await talk(store, run, "devops", `CI passed. ${checkSummary} Merged ${delivery.prUrl} at ${merged.sha.slice(0, 7)}.`, "activity");
  await notify(store, run.userId, run.integrationId, "info", "merged", `Merged ${delivery.prUrl} for ${label}.`);
  return livePromote(store, run);
}

/** Live promotion keeps the real rows from the live read. Nothing here is sample data. */
async function livePromote(store: Store, run: Run): Promise<Run> {
  const product = run.product;
  if (!product) return run;
  const now = new Date().toISOString();
  const label = await integrationLabel(store, run);
  const rows = product.rows ?? [];
  run.g2 = "approve";
  run.state = "MONITOR";
  run.error = null;
  product.gate = "done";
  product.monitor = {
    lastSync: now,
    successRate: 1,
    latencyP95: 0,
    recordsSynced: rows.length,
    errorRate: 0,
    nextSync: "Every hour",
    history: [{ at: now, status: "ok", latencyMs: 0, records: rows.length }],
    series: [rows.length],
  };
  await rememberPullRequest(store, run);
  const versions = await store.listVersions(run.userId, run.integrationId);
  const current = versions.find((version) => version.active)?.id ?? randomUUID();
  await store.saveVersion({ id: current, integrationId: run.integrationId, tag: "v1", active: true, plan: run.plan });
  await store.activateVersion(run.userId, run.integrationId, current);
  const integration = await store.getIntegration(run.userId, run.integrationId);
  if (integration) {
    integration.status = "Live";
    integration.lastSync = now;
    await store.saveIntegration(integration);
  }
  run.steps.push(step("monitor", `Live with ${rows.length} real records.`, "MONITOR"));
  await talk(store, run, "orchestrator", `${label} is merged and live with ${rows.length} real ${rows.length === 1 ? "record" : "records"} from the last read.`);
  await notify(store, run.userId, run.integrationId, "info", "promoted", `${label} is live.`);
  await store.saveRun(run);
  return run;
}

/** Moves a Test or Live run past the GitHub step when a token is already present. */
export async function advanceProductDelivery(store: Store, run: Run, budgetMs = 200_000): Promise<Run> {
  if (!run.product) return run;
  if (!run.simulated) return advanceLiveDelivery(store, run, budgetMs);
  const token = await resolveGithubToken(store, run.userId);
  if (!token) return run;
  if ((run.state === "NEEDS_GITHUB" || run.product.gate === "github") && !run.delivery?.prUrl) {
    const opened = await openRealPullRequest(store, run);
    if (!opened) {
      await store.saveRun(run);
      return run;
    }
    if (run.product.approval === "auto") return scriptedMerge(store, run, true);
    await store.saveRun(run);
    return run;
  }
  if (run.product.gate === "merge" && run.delivery?.prUrl && !run.delivery.mergeSha && run.product.approval === "auto") {
    return scriptedMerge(store, run, true);
  }
  return run;
}

/** Moves a Live run past the GitHub step when it can: opens the PR once a token exists, then merges on green CI. */
export async function advanceLiveDelivery(store: Store, run: Run, budgetMs = 200_000): Promise<Run> {
  if (run.simulated || !run.product) return run;
  const token = await resolveGithubToken(store, run.userId);
  if (!token) return run;
  const deadline = Date.now() + budgetMs;
  if (run.state === "NEEDS_GITHUB" && !run.delivery?.prUrl) {
    const opened = await openRealPullRequest(store, run);
    await store.saveRun(run);
    if (!opened) return run;
  }
  if ((run.state === "MERGE" || run.state === "NEEDS_GITHUB") && run.delivery?.prUrl && !run.delivery.mergeSha) {
    return liveAutoMerge(store, run, token, deadline);
  }
  return run;
}

async function openRealPullRequest(store: Store, run: Run): Promise<boolean> {
  const product = run.product;
  if (!product) return false;
  if (product.pr.url && product.gate === "merge") return true;
  const label = await integrationLabel(store, run);
  const githubToken = await resolveGithubToken(store, run.userId);
  if (!githubToken) {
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
  // Test and Live both use the repo's Nest integrations workflow, so the token never needs workflow scope.
  const folder = `integrations/${integrationSlug(label)}/`;
  const files = ((run.plan as { files?: Array<{ name: string; body: string }> }).files ?? []).map((file) => ({
    path: `${folder}${file.name}`,
    content: file.body,
  }));
  const named = integrationPullRequest(label, "open");
  let opened: { number: number; url: string; sha: string; branch: string };
  try {
    opened = await publishIntegrationPullRequest({
      title: named.title,
      body: docsAreCalendly(product.source.text) ? `Read-only ${label} users and memberships.` : `Read-only ${label}: ${subjectFrom(product.endpoints)}.`,
      files,
      branch: named.branch,
      token: githubToken,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message.replace(/ghp_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+/g, "••••").slice(0, 200) : "unknown error";
    run.state = "NEEDS_GITHUB";
    run.error = `GitHub did not accept the pull request: ${detail}`;
    product.gate = "github";
    const blocked = await store.getIntegration(run.userId, run.integrationId);
    if (blocked && !product.pr.url) {
      blocked.status = "Waiting for GitHub";
      await store.saveIntegration(blocked);
    }
    await talk(store, run, "devops", run.error, "activity");
    await talk(store, run, "orchestrator", `${run.error} The token in Settings was used. Fix the GitHub error, then press Continue.`);
    return false;
  }
  const checks = await readPullRequestChecks({ number: opened.number, sha: opened.sha, branch: opened.branch, token: githubToken, requireWorkflow: "Nest integrations" });
  const listed = checks.checks.length ? checks.checks : [{ name: "CI", status: checks.status }];
  const patches = files.map((file) => ({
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
    checks: listed,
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
  run.delivery = { prUrl: opened.url, number: opened.number, headSha: opened.sha, mergeSha: null, ci: checks.status };
  run.state = "MERGE";
  run.g1 = "approve";
  await recordSpend(store, run, "devops");
  run.steps.push(step("devops", "Opened the pull request.", "MERGE"));
  await talk(store, run, "devops", "Handing the checks to the Orchestrator.", "handoff");
  await talk(store, run, "orchestrator", JSON.stringify({ ...product.pr, gate: "merge", commits: product.commits }), "pr");
  const { formatCheckSummary } = await import("./github");
  const ciStatus = checks.status === "pass" ? "passing" : checks.status === "fail" ? "failing" : "pending";
  const ciSummary = formatCheckSummary(listed, checks.status);
  await talk(
    store,
    run,
    "orchestrator",
    product.approval === "auto" && !run.simulated
      ? "Pull request opened. I will merge it as soon as CI passes."
      : "Pull request ready. Open the GitHub tab to review it, then approve the merge when you are ready.",
  );
  await notify(
    store,
    run.userId,
    run.integrationId,
    "info",
    "pr",
    JSON.stringify({
      title: "Pull request ready",
      body: `${label} pull request is ready. CI is ${ciStatus}. ${ciSummary}`,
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
  /* live runs continue in liveBuild once a token exists */
  return scriptedReady(store, run);
}

export function productRows(): ProductRow[] {
  return ROWS;
}
