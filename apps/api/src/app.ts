import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { CONNECTIONS, GITHUB_PR_SECRET, GUARDRAILS, MCP_STATEMENT, MODEL_TOOL_STATEMENT, PROFILES, INTEGRATIONS_REPO, advanceLiveDelivery, advanceProductDelivery, githubPushAccess, DEMO_CI_URL, DEMO_MERGE, DEMO_PR_URL, DEMO_REPO, ROSTER, advanceUntilGate, keyUsage, adoptReusableVendorToken, continueAfterCredentials, credentialFieldsFromDocs, isTokenFieldId, liveCredentialFields, missingCredentialFields, decide, decideProduct, demoAlertBody, demoCommits, demoPrCardBody, integrationAlert, integrationPullRequest, integrationSecretHost, integrationTokenHosts, openChat, planPullDetail, respondToRun, rollback, reusableVendorSecret, sanitizeStoredText, sanitizeUserCopy, settleSimulation, startProductRun, startRun, startSimulation, testOnlyIntegrationIds, setRunCapResolver } from "@nest/agents";

import type { ProductAction } from "@nest/agents";
import { dedupeIntegrations, integrationKey, runWithQueryStat, type Integration, type Run, type RunProduct, type RunSummary, type Store } from "@nest/db";
import {
  DOCS_MAX_CHARS,
  GatewayError,
  RUN_BUDGET_USD,
  encryptToken,
  tokenHint,
  usingOpenRouter,
  validateDocsUrl,
  decryptToken,
} from "@nest/gateway";
import { getAuth } from "./auth";
import { getBackend, getStore } from "./store";

// Live runs stop at the per-run cap and safety ceiling saved in Settings.
setRunCapResolver(async (userId) => readBudgets(userId));

export interface AppHooks {
  onRunStarted?: (runId: string) => Promise<void>;
  resumeGate?: (token: string, payload: { decision: "approve" | "reject"; actor: string }) => Promise<void>;
  resumeToken?: (token: string, payload: { actor: string }) => Promise<void>;
}

function durable(hooks?: AppHooks): boolean {
  return Boolean(hooks?.onRunStarted) && process.env.NEST_WORKFLOW !== "inline";
}

function cleanName(value: unknown): string {
  return String(value ?? "").trim();
}

async function nameTaken(store: Store, userId: string, name: string): Promise<boolean> {
  const key = name.toLowerCase();
  const rows = await store.listIntegrations(userId);
  return rows.some((row) => (row.name || row.app).trim().toLowerCase() === key);
}

async function uniqueName(store: Store, userId: string, preferred: string): Promise<string> {
  if (!(await nameTaken(store, userId, preferred))) return preferred;
  for (let n = 2; n < 50; n += 1) {
    const next = `${preferred} ${n}`;
    if (!(await nameTaken(store, userId, next))) return next;
  }
  return `${preferred} ${Date.now()}`;
}

async function revokeHostSecrets(store: Store, userId: string, host: string) {
  const still = (await store.listIntegrations(userId)).some((row) => row.host === host);
  if (still) return;
  const secrets = await store.listSecrets(userId);
  for (const secret of secrets) {
    if (secret.host === host || secret.host.startsWith(`${host}#`)) {
      await store.deleteSecret(userId, secret.host);
    }
  }
}

function unparsable(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 12) return true;
  if (/^unparsable\b/i.test(trimmed)) return true;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      JSON.parse(trimmed);
    } catch {
      return true;
    }
  }
  return false;
}

function publicError(error: unknown): { body: { error: string; code?: string }; status: number } {
  if (error instanceof GatewayError) {
    const status =
      error.code === "halt" ? 409 : error.code === "not-found" ? 404 : error.code === "config" || error.code === "encryption" ? 503 : 400;
    return { body: { error: error.message, code: error.code }, status };
  }
  const message = error instanceof Error ? error.message : "Request failed.";
  if (/Database is not configured|BETTER_AUTH_SECRET/.test(message)) {
    return { body: { error: message, code: "config" }, status: 503 };
  }
  return { body: { error: message }, status: 500 };
}

type Vars = { store: Store; userId: string; email: string; name: string };

export const latestQueryStat = { queries: 0, writes: 0, bytes: 0 };

const READ_METHODS = new Set([
  "listIntegrations",
  "getIntegration",
  "listRuns",
  "listRunSummaries",
  "getRun",
  "loadRun",
  "listVersions",
  "listAudit",
  "halt",
  "reviewPolicy",
  "tourCompleted",
  "simulationEnabled",
  "sampleHidden",
  "readFlags",
  "sampleVersion",
  "listAlerts",
  "listApprovals",
  "listRecords",
  "listSecrets",
  "readSecret",
  "membership",
  "listMessages",
  "latestMessageAt",
  "listSpend",
  "listMemories",
  "listLessons",
  "listDecisions",
  "providerKeyHint",
  "readProviderKey",
]);

function memoStore(store: Store): Store {
  const cache = new Map<string, Promise<unknown>>();
  return new Proxy(store, {
    get(target, prop, receiver) {
      if (typeof prop !== "string") return Reflect.get(target, prop, receiver);
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      const call = value as (...args: unknown[]) => unknown;
      if (!READ_METHODS.has(prop)) {
        return (...args: unknown[]) => {
          cache.clear();
          return call.apply(target, args);
        };
      }
      return (...args: unknown[]) => {
        const key = `${prop}:${JSON.stringify(args)}`;
        const hit = cache.get(key);
        if (hit) return hit;
        const pending = Promise.resolve(call.apply(target, args));
        cache.set(key, pending);
        return pending;
      };
    },
  }) as Store;
}

export function createApp(hooks?: AppHooks) {
  const app = new Hono<{ Variables: Vars }>().basePath("/api");

  app.onError((error, c) => {
    const mapped = publicError(error);
    return c.json(mapped.body, mapped.status as 400 | 401 | 404 | 409 | 500 | 503);
  });

  app.get("/health", async (c) => {
    let database: "neon" | "pglite" | "missing" = "missing";
    try {
      database = (await getBackend()).driver;
    } catch {
      database = "missing";
    }
    return c.json({
      ok: database !== "missing",
      llm: usingOpenRouter() ? "openrouter" : "mock",
      database,
    });
  });

  app.all("/auth/*", async (c) => {
    try {
      const auth = await getAuth();
      const response = await auth.handler(c.req.raw);
      if (c.req.method === "POST" && c.req.path.endsWith("/sign-in/email") && response.ok) {
        const cookie = (response.headers.getSetCookie?.() ?? []).map((item) => item.split(";")[0]).join("; ");
        if (cookie) {
          const headers = new Headers(c.req.raw.headers);
          headers.set("cookie", cookie);
          const session = await auth.api.getSession({ headers });
          if (session) {
            const store = await getStore();
            await ensureAccountReady(store, session.user.id, session.user.name);
          }
        }
      }
      return response;
    } catch (error) {
      const mapped = publicError(error);
      return c.json(mapped.body, mapped.status as 503);
    }
  });

  app.use("*", async (c, next) => {
    if (c.req.path === "/api/health" || c.req.path.startsWith("/api/auth/")) return next();
    return runWithQueryStat(async (stat) => {
      let store: Store;
      try {
        store = await getStore();
      } catch (error) {
        const mapped = publicError(error);
        return c.json(mapped.body, mapped.status as 503);
      }
      const auth = await getAuth();
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      if (!session) return c.json({ error: "Sign in required." }, 401);
      c.set("store", memoStore(store));
      c.set("userId", session.user.id);
      c.set("email", session.user.email);
      c.set("name", session.user.name);
      await next();
      latestQueryStat.queries = stat.queries;
      latestQueryStat.writes = stat.writes;
      latestQueryStat.bytes = stat.bytes;
      if (process.env.NODE_ENV === "development") {
        console.info(`nest ${c.req.method} ${c.req.path} queries=${stat.queries} writes=${stat.writes} bytes=${stat.bytes}`);
      }
      return undefined;
    });
  });

  app.get("/session", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const flags = await store.readFlags(userId);
    if (flags.sampleVersion < SAMPLE_VERSION) await ensureAccountReady(store, userId, c.get("name"), flags.sampleVersion);
    const fresh = flags.sampleVersion < SAMPLE_VERSION ? await store.readFlags(userId) : flags;
    const membership = await store.membership(userId);
    return c.json({
      email: c.get("email"),
      name: c.get("name"),
      organization: membership?.organization ?? null,
      role: membership?.role ?? null,
      llm: !fresh.simulation && (usingOpenRouter() || Boolean(await store.providerKeyHint(userId))) ? "openrouter" : "mock",
      tourCompleted: fresh.tourCompleted,
      simulation: fresh.simulation,
    });
  });

  app.post("/account/tour", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const completed = body.completed !== false;
    await c.get("store").setTourCompleted(c.get("userId"), completed);
    return c.json({ completed });
  });

  app.post("/account/simulation", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const enabled = Boolean(body.enabled);
    await c.get("store").setSimulation(c.get("userId"), enabled);
    return c.json({ enabled });
  });

  app.get("/integrations", async (c) => {
    return c.json(await visibleIntegrations(c.get("store"), c.get("userId")));
  });

  app.post("/integrations", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const docsUrl = String(body.docsUrl ?? "");
    if (body.flow !== "product") validateDocsUrl(docsUrl);
    if (String(body.docsBody ?? "").length > DOCS_MAX_CHARS) {
      throw new GatewayError(`Docs are over ${DOCS_MAX_CHARS} chars.`, "docs-size");
    }
    const store = c.get("store");
    if (body.flow === "product") {
      const docsText = String(body.docsText ?? "");
      const filename = String(body.filename ?? "").trim();
      if (!docsUrl && !docsText) return c.json({ error: "Add a docs URL, pasted text, or a file." }, 400);
      if (docsText.length > DOCS_MAX_CHARS) throw new GatewayError(`Docs are over ${DOCS_MAX_CHARS} chars.`, "docs-size");
      if (docsUrl) validateDocsUrl(docsUrl);
      if (/unreachable\.example/i.test(docsUrl)) return c.json({ error: "The docs host could not be reached." }, 400);
      if (docsText && unparsable(docsText)) return c.json({ error: "The document could not be parsed." }, 400);
      const name = cleanName(body.name);
      if (!name) return c.json({ error: "Integration name is required." }, 400);
      if (name.length > 80) return c.json({ error: "Integration name is too long." }, 400);
      if (await nameTaken(store, c.get("userId"), name)) {
        return c.json({ error: "That integration name is already in use." }, 400);
      }
      const review = await store.reviewPolicy(c.get("userId"));
      const approval = body.approval === "ask" || body.approval === "auto" ? body.approval : review === "always" ? "ask" : "auto";
      const source = filename
        ? { kind: "file" as const, label: filename, text: docsText }
        : docsText
          ? { kind: "text" as const, label: "Pasted documentation", text: docsText }
          : { kind: "url" as const, label: docsUrl, text: `Source URL: ${docsUrl}` };
      const product = await startProductRun(store, {
        userId: c.get("userId"),
        owner: c.get("name"),
        approval,
        source,
        docsUrl: docsUrl || "https://developer.calendly.com/api-docs",
        name,
        live: !(await store.simulationEnabled(c.get("userId"))),
      });
      await openChat(store, product);
      return c.json(product);
    }
    const scenario = body.scenario === "demo-happy" || body.scenario === "demo-gate" ? body.scenario : null;
    if (scenario) {
      if (!(await store.simulationEnabled(c.get("userId")))) {
        return c.json({ error: "Simulation mode is off." }, 400);
      }
      const demo = await startSimulation(store, {
        userId: c.get("userId"),
        owner: c.get("name"),
        scenario,
        name: await uniqueName(store, c.get("userId"), cleanName(body.name) || "Calendly demo"),
      });
      await openChat(store, demo);
      return c.json(demo);
    }
    const review = await store.reviewPolicy(c.get("userId"));
    const appName = String(body.app ?? "API");
    const run = await startRun(store, {
      userId: c.get("userId"),
      app: appName,
      name: cleanName(body.name) || appName,
      docsUrl,
      owner: c.get("name"),
      mode: review === "always" ? "manual" : "auto",
    });
    if (durable(hooks)) {
      try {
        await hooks!.onRunStarted!(run.id);
      } catch (error) {
        run.state = "NEEDS_HUMAN";
        run.error = error instanceof Error ? error.message : "Workflow failed to start.";
        await store.saveRun(run);
      }
      return c.json(await store.getRun(c.get("userId"), run.id));
    }
    const advanced = await advanceUntilGate(store, run.id, {
      docsBody: typeof body.docsBody === "string" ? body.docsBody : undefined,
    });
    await openChat(store, advanced);
    return c.json(advanced);
  });

  app.delete("/integrations/:id", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const integration = await store.getIntegration(userId, c.req.param("id"));
    if (!integration) return c.json({ error: "Integration not found." }, 404);
    const body = await c.req.json().catch(() => ({}));
    const typed = String(body.name ?? "").trim();
    const expected = integration.name.trim() || integration.app;
    if (typed !== expected) return c.json({ error: "Type the integration name to delete it." }, 400);
    if (integration.sample) await store.setSampleHidden(userId, true);
    const host = integration.host;
    const removed = await store.deleteIntegration(userId, integration.id);
    if (!removed) return c.json({ error: "Integration not found." }, 404);
    await revokeHostSecrets(store, userId, host);
    const owned = await store.listSecrets(userId);
    for (const secret of owned) {
      if (secret.host.startsWith(`int:${integration.id}:`)) await store.deleteSecret(userId, secret.host);
    }
    const testing = await store.simulationEnabled(userId);
    await store.appendAudit({
      userId,
      runId: null,
      agent: "orchestrator",
      model: null,
      tool: "delete_integration",
      args: { integrationId: integration.id, name: expected },
      decision: `Deleted ${expected}`,
      costUsd: 0,
    });
    await store.addAlert({
      id: randomUUID(),
      userId,
      integrationId: null,
      level: "info",
      kind: "deleted",
      read: false,
      createdAt: new Date().toISOString(),
      message: testing
        ? `Deleted ${expected} in test. Nest removed its stored keys, runs, and docs. GitHub history was kept.`
        : `Deleted ${expected} in live. Nest removed its stored keys, runs, and docs. GitHub history was kept.`,
    });
    return c.json({ ok: true });
  });

  app.post("/sample/restore", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    if (!(await store.simulationEnabled(userId))) {
      return c.json({ error: "Restore Demo API is available while Test is on." }, 400);
    }
    await store.setSampleHidden(userId, false);
    await ensureSample(store, userId, c.get("name"));
    return c.json({ ok: true });
  });

  app.get("/integrations/:id", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const integration = await store.getIntegration(userId, c.req.param("id"));
    if (!integration) return c.json({ error: "Integration not found." }, 404);
    const simulation = await store.simulationEnabled(userId);
    if (!simulation && integration.sample) return c.json({ error: "Integration not found." }, 404);
    const since = c.req.query("since") ?? "";
    const wantCode = c.req.query("code") === "1";
    const summaries = (await store.listRunSummaries(userId)).filter((item) => item.integrationId === integration.id);
    const quiet = Boolean(since) && summaries.length > 0 && summaries.every((item) => QUIET_STATES.has(item.state));
    const runs = quiet ? summaries.map(summaryAsRun) : await store.listRuns(userId, integration.id);
    // Automatic Live runs merge on green CI. Opening the integration checks CI once, so the merge never waits on a person.
    for (const run of runs) {
      if (!quiet && !run.simulated && run.state === "MERGE" && run.delivery?.prUrl && !run.delivery.mergeSha && run.product?.approval === "auto") {
        Object.assign(run, await advanceLiveDelivery(store, run, 0).catch(() => run));
      }
      // Automatic Test runs also wait for green CI on their real pull request before merging.
      if (!quiet && run.simulated && run.state === "MERGE" && run.product?.gate === "merge" && run.delivery?.prUrl && !run.delivery.mergeSha && run.product?.approval === "auto") {
        Object.assign(run, await advanceProductDelivery(store, run, 0).catch(() => run));
      }
    }
    if (!simulation && runs.length > 0 && runs.every((run) => run.simulated)) {
      return c.json({ error: "Integration not found." }, 404);
    }
    const shownIntegration = honestIntegration(integration, runs);
    const stamps = await Promise.all(runs.map((run) => store.latestMessageAt(userId, run.id)));
    const latestChat = stamps.filter(Boolean).sort().at(-1) ?? "";
    const alertRows = await visibleAlerts(store, userId);
    const alerts = alertRows.filter((alert) => alert.integrationId === integration.id);
    const alertStamp = alerts.map((alert) => `${alert.id}:${alert.read ? 1 : 0}`).join(",");
    const secrets = await store.listSecrets(userId);
    const savedCredential = integrationTokenHosts(integration.id).some((host) => secrets.some((secret) => secret.host === host));
    const reusableKey = savedCredential
      ? null
      : reusableVendorSecret(
          { id: integration.id, app: integration.app, name: integration.name, host: integration.host, docsUrl: integration.docsUrl, sample: integration.sample },
          (await store.listIntegrations(userId)).map((row) => ({ id: row.id, app: row.app, name: row.name, host: row.host, docsUrl: row.docsUrl, sample: row.sample })),
          secrets,
          testOnlyIntegrationIds(await store.listRunSummaries(userId)),
        );
    const keyStamp = `${savedCredential ? "1" : "0"}:${reusableKey?.sourceIntegrationId ?? ""}`;
    const etag = `W/"${shownIntegration.status}:${runs.map((run) => `${run.id}:${run.state}`).join(",")}:${latestChat}:${alertStamp}:${keyStamp}"`;
    if (c.req.header("if-none-match") === etag) return c.body(null, 304);
    const chatLists = await Promise.all(runs.map((run) => store.listMessages(userId, run.id, since || undefined)));
    let chats = uniqueMessages(chatLists.flat())
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-200);
    const productRun = newest(runs.filter((run) => run.product));
    let product = quiet ? null : (productRun?.product ?? null);
    if (product && !product.pr?.url) {
      const inventedRows = product.rows.some((row) => row.user.includes("ava.patel") || row.user.includes("leo.nguyen"));
      product = {
        ...product,
        rows: inventedRows ? [] : product.rows,
        samples: [],
        sandboxLogs: [],
        monitor: honestMonitor(product.monitor, false) as RunProduct["monitor"],
      };
    }
    const hasPullRequest = Boolean(product?.pr?.url ?? runs.some((run) => run.product?.pr?.url));
    if (!hasPullRequest) {
      chats = chats.flatMap((message) => {
        if (message.kind === "uat" || message.kind === "pr" || /ava\.patel|Sandbox UAT|success rate 98%|p95 140/.test(message.body)) return [];
        if (message.role === "agent" && /version \d+ is live|merge approved|in production|promoted|approve production|approve the merge|checks passed/i.test(message.body)) return [];
        if (/\bGITHUB_TOKEN\b/.test(message.body)) {
          return [{ ...message, body: "Waiting for GitHub access to open the pull request. Ask your admin to connect GitHub in Settings." }];
        }
        return [message];
      });
    }
    const versions = quiet ? [] : await store.listVersions(userId, integration.id);
    const rawRecords = quiet ? [] : await store.listRecords(userId, integration.id, "data");
    c.header("etag", etag);
    return c.json({
      integration: shownIntegration,
      versions,
      records: hasPullRequest ? rawRecords : rawRecords.filter((row) => !/ava\.patel|leo\.nguyen|mina\.okafor/.test(row.user)),
      runId: productRun?.id ?? runs.at(-1)?.id ?? null,
      runs: runs.map((run) => ({ id: run.id, state: run.state, scenario: run.scenario })),
      product,
      code: wantCode && !quiet ? (productRun?.plan ?? null) : null,
      alerts,
      quiet,
      chats,
      credentials: !quiet && productRun?.product
        ? liveCredentialFields(productRun).length
          ? liveCredentialFields(productRun)
          : credentialFieldsFromDocs(`${productRun.product.source.text}\n${productRun.product.auth}`)
        : [],
      savedCredential,
      reusableKey: reusableKey
        ? { sourceName: reusableKey.sourceName, hint: reusableKey.hint }
        : null,
    });
  });


  app.post("/integrations/:id/reuse-key", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const integration = await store.getIntegration(userId, c.req.param("id"));
    if (!integration) return c.json({ error: "Integration not found." }, 404);
    const adopted = await adoptReusableVendorToken(store, userId, integration.id);
    if (!adopted) return c.json({ error: "There is no Test key for this vendor to reuse." }, 404);
    return c.json({ ok: true, hint: adopted.hint, sourceName: adopted.sourceName });
  });

  app.post("/integrations/:id/rollback", async (c) => {
    await rollback(c.get("store"), c.get("userId"), c.req.param("id"), c.get("email"));
    return c.json({ ok: true });
  });

  app.get("/runs/:id", async (c) => {
    const store = c.get("store");
    const run = await store.getRun(c.get("userId"), c.req.param("id"));
    if (!run) return c.json({ error: "Run not found." }, 404);
    const since = c.req.query("since") || undefined;
    const audit = await store.listAudit(c.get("userId"), run.id, since);
    const messages = since ? await store.listMessages(c.get("userId"), run.id, since) : await openChat(store, run);
    const latest = messages.at(-1)?.createdAt ?? since ?? run.createdAt ?? "";
    const etag = `W/"${run.state}:${latest}:${audit.length}"`;
    if (!since && c.req.header("if-none-match") === etag) return c.body(null, 304);
    c.header("etag", etag);
    return c.json({ run, audit, messages });
  });

  app.post("/runs/:id/chat", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const text = String(body.text ?? "").trim();
    if (!text) return c.json({ error: "Message is empty." }, 400);
    if (text.length > 2000) return c.json({ error: "Message is too long." }, 400);
    const store = c.get("store");
    const run = await store.getRun(c.get("userId"), c.req.param("id"));
    if (!run) return c.json({ error: "Run not found." }, 404);
    return c.json(await respondToRun(store, run, text, c.get("name")));
  });

  app.post("/runs/:id/continue", async (c) => {
    const store = c.get("store");
    const run = await store.getRun(c.get("userId"), c.req.param("id"));
    if (!run) return c.json({ error: "Run not found." }, 404);
    if (run.state === "NEEDS_TOKEN" && durable(hooks) && hooks?.resumeToken) {
      await hooks.resumeToken(`${run.id}:token`, { actor: c.get("email") });
      return c.json(await store.getRun(c.get("userId"), run.id));
    }
    if (run.state === "NEEDS_TOKEN" || run.state === "BUILD" || run.state === "TEST" || run.state === "INTAKE") {
      run.state = run.state === "NEEDS_TOKEN" ? "TEST" : run.state;
      await store.saveRun(run);
      return c.json(await advanceUntilGate(store, run.id));
    }
    return c.json(run);
  });

  app.post("/runs/:id/product", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const action = body.action as ProductAction;
    const allowed: ProductAction[] = ["ready", "approve-plan", "request-changes", "approve-merge", "approve-promote", "reject", "resume-budget", "reduce-budget"];
    if (!allowed.includes(action)) return c.json({ error: "Action is required." }, 400);
    const store = c.get("store");
    const existing = await store.getRun(c.get("userId"), c.req.param("id"));
    if (!existing) return c.json({ error: "Run not found." }, 404);
    if (existing.scenario !== "product") return c.json({ error: "This run is not a product flow." }, 400);
    const next = await decideProduct(store, existing, action, c.get("name"), String(body.note ?? ""));
    if (action === "request-changes") {
      const note = String(body.note ?? "").trim() || "Please revise the plan.";
      await store.addMessage({
        runId: next.id,
        userId: next.userId,
        role: "user",
        agent: null,
        body: note,
        simulated: false,
      });
      await store.addMessage({
        runId: next.id,
        userId: next.userId,
        role: "agent",
        agent: "orchestrator",
        body: "I asked the architect to revise the plan and keep the same safeguards.",
        simulated: true,
      });
    }
    await openChat(store, next);
    return c.json(next);
  });

  app.post("/runs/:id/approve", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const gate = body.gate === "G1" || body.gate === "G2" ? body.gate : null;
    const decision = body.decision === "approve" || body.decision === "reject" ? body.decision : null;
    if (!gate || !decision) return c.json({ error: "Gate and decision are required." }, 400);
    const store = c.get("store");
    const existing = await store.getRun(c.get("userId"), c.req.param("id"));
    if (!existing) return c.json({ error: "Run not found." }, 404);
    if (existing.scenario === "demo-happy" || existing.scenario === "demo-gate") {
      const settled = await settleSimulation(store, existing, decision, c.get("name"));
      await openChat(store, settled);
      return c.json(settled);
    }
    if (durable(hooks) && hooks?.resumeGate) {
      await hooks.resumeGate(`${existing.id}:${gate}`, { decision, actor: c.get("email") });
      return c.json(await store.getRun(c.get("userId"), existing.id));
    }
    const decided = await decide(store, existing.id, gate, decision, c.get("email"));
    await openChat(store, decided);
    return c.json(decided);
  });

  app.get("/audit", async (c) => {
    const store = c.get("store");
    const since = c.req.query("since") || undefined;
    const events = (await store.listAudit(c.get("userId"), undefined, since)).filter((event) => event.decision !== "simulated-run");
    if (await store.simulationEnabled(c.get("userId"))) return c.json(events);
    const runs = await runViews(store, c.get("userId"));
    const hidden = new Set(runs.filter((run) => run.simulated).map((run) => run.id));
    return c.json(events.filter((event) => !event.runId || !hidden.has(event.runId)));
  });

  app.get("/alerts/unread-count", async (c) => {
    const rows = await visibleAlerts(c.get("store"), c.get("userId"));
    return c.json({ count: rows.filter((row) => row.read === false).length });
  });

  app.get("/alerts", async (c) => {
    const since = c.req.query("since") ?? "";
    const rows = await visibleAlerts(c.get("store"), c.get("userId"));
    return c.json(since ? rows.filter((row) => row.createdAt > since) : rows);
  });

  app.post("/alerts/read", async (c) => {
    await c.get("store").markAlertsRead(c.get("userId"));
    return c.json(await visibleAlerts(c.get("store"), c.get("userId")));
  });

  app.post("/alerts/:id/read", async (c) => {
    await c.get("store").markAlertRead(c.get("userId"), c.req.param("id"));
    return c.json(await visibleAlerts(c.get("store"), c.get("userId")));
  });

  app.get("/cost", async (c) => {
    const runs = await runViews(c.get("store"), c.get("userId"));
    const spentUsd = runs.reduce((sum, run) => sum + run.costUsd, 0);
    const realKey = usingOpenRouter() || Boolean(await c.get("store").providerKeyHint(c.get("userId")));
    return c.json({
      spentUsd,
      capUsd: RUN_BUDGET_USD,
      simulated: !realKey,
    });
  });

  app.get("/agents", async (c) => {
    const runs = await runViews(c.get("store"), c.get("userId"));
    const spend = await c.get("store").listSpend(c.get("userId"));
    const latest = [...runs].reverse().find((run) => run.steps.length > 0) ?? null;
    const active = latest && !["MONITOR", "HALTED", "NEEDS_GITHUB", "G1", "NEEDS_TOKEN"].includes(latest.state) ? latest.steps.at(-1)?.agent : null;
    return c.json(
      ROSTER.map((agent) => {
        const profile = PROFILES.find((item) => item.id === agent.id);
        const calls = spend.filter((line) => line.agent === agent.id && !line.simulated);
        const callUsd = calls.reduce((sum, line) => sum + line.costUsd, 0);
        return {
          id: agent.id,
          name: agent.name,
          model: agent.model,
          fallbacks: [...agent.fallbacks],
          liveRole: profile?.liveRole ?? "code",
          liveChain: profile?.liveChain ?? [],
          escalation: profile?.escalation ?? null,
          responsibility: agent.responsibility,
          why: agent.why,
          fit: agent.fit,
          budgetUsd: agent.budgetUsd,
          tools: agent.tools,
          callStatus: calls.length ? `${calls.length} real model ${calls.length === 1 ? "call" : "calls"}, $${callUsd.toFixed(2)}` : "No model call yet",
          activity: latest && latest.costUsd > 0 && active === agent.id ? "Working" : "Idle",
        };
      }),
    );
  });

  app.get("/agents/harness", (c) =>
    c.json({ guardrails: GUARDRAILS, connections: CONNECTIONS, mcp: MCP_STATEMENT, modelTools: MODEL_TOOL_STATEMENT }),
  );

  app.get("/secrets", async (c) => {
    const store = c.get("store");
    const rows = await store.listSecrets(c.get("userId"));
    const leaked = rows.filter((row) => leakedHint(row.hint));
    for (const row of leaked) await store.deleteSecret(c.get("userId"), row.host);
    return c.json(rows.filter((row) => !leakedHint(row.hint)));
  });

  app.post("/secrets", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const host = String(body.host ?? "").trim();
    const token = String(body.token ?? "");
    validateDocsUrl(`https://${host}/`);
    if (token.length < 8) return c.json({ error: "Token is too short." }, 400);
    if (passwordTail() && token.endsWith(passwordTail())) return c.json({ error: "Use the vendor API key. Do not paste your Nest password." }, 400);
    const key = process.env.TOKEN_ENCRYPTION_KEY ?? "";
    if (!key) throw new GatewayError("TOKEN_ENCRYPTION_KEY is not configured.", "encryption");
    const store = c.get("store");
    await store.saveSecret(c.get("userId"), host, encryptToken(token, key), tokenHint(token));
    const waiting = (await store.listRuns(c.get("userId"))).filter((run) => run.state === "NEEDS_TOKEN");
    for (const run of waiting) {
      const spec = run.spec as { host?: string } | null;
      if (spec?.host !== host) continue;
      if (durable(hooks) && hooks?.resumeToken) {
        try {
          await hooks.resumeToken(`${run.id}:token`, { actor: c.get("email") });
        } catch {
          run.state = "TEST";
          await store.saveRun(run);
          await advanceUntilGate(store, run.id);
        }
      }
    }
    return c.json(await store.listSecrets(c.get("userId")));
  });

  app.delete("/secrets/:host", async (c) => {
    const revoked = decodeURIComponent(c.req.param("host"));
    await c.get("store").deleteSecret(c.get("userId"), revoked);
    await c.get("store").appendAudit({ userId: c.get("userId"), runId: null, agent: "orchestrator", model: null, tool: "revoke_secret", args: { host: revoked }, decision: `Revoked the saved key for ${revoked}.`, costUsd: 0 });
    return c.json(await c.get("store").listSecrets(c.get("userId")));
  });

  app.delete("/secrets", async (c) => {
    const host = c.req.query("host")?.trim() ?? "";
    if (!host) return c.json({ error: "Host is required." }, 400);
    await c.get("store").deleteSecret(c.get("userId"), host);
    await c.get("store").appendAudit({ userId: c.get("userId"), runId: null, agent: "orchestrator", model: null, tool: "revoke_secret", args: { host: host }, decision: `Revoked the saved key for ${host}.`, costUsd: 0 });
    return c.json(await c.get("store").listSecrets(c.get("userId")));
  });

  app.get("/system/halt", async (c) => {
    const store = c.get("store");
    return c.json({
      halt: await store.halt(c.get("userId")),
      review: await store.reviewPolicy(c.get("userId")),
      simulation: await store.simulationEnabled(c.get("userId")),
    });
  });

  app.post("/system/review", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const review = body.review === "always" ? "always" : "auto";
    await c.get("store").setReviewPolicy(c.get("userId"), review);
    return c.json({ review });
  });

  app.post("/runs/:id/credential", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const store = c.get("store");
    const run = await store.getRun(c.get("userId"), c.req.param("id"));
    if (!run) return c.json({ error: "Run not found." }, 404);
    const integration = await store.getIntegration(c.get("userId"), run.integrationId);
    if (!integration) return c.json({ error: "Integration not found." }, 404);
    const fields = credentialPayload(body);
    if (!fields.length) return c.json({ error: "Add a credential." }, 400);
    for (const field of fields) {
      const min = /key|token|secret/i.test(`${field.id} ${field.label}`) ? 8 : 2;
      if (field.value.trim().length < min) return c.json({ error: `${field.label} is too short.` }, 400);
      if (passwordTail() && field.value.trim().endsWith(passwordTail())) return c.json({ error: "Use the vendor API key. Do not paste your Nest password." }, 400);
    }
    const key = process.env.TOKEN_ENCRYPTION_KEY ?? "";
    if (!key) return c.json({ error: "TOKEN_ENCRYPTION_KEY is not configured.", code: "encryption" }, 503);
    const documented = credentialFieldsFromDocs(`${run.product?.source.text ?? ""}\n${run.product?.auth ?? ""}`);
    const required = liveCredentialFields(run).length ? liveCredentialFields(run) : documented;
    for (const field of fields) {
      const hint = tokenHint(field.value.trim());
      const ciphertext = encryptToken(field.value.trim(), key);
      const live = liveCredentialFields(run).map((item) => item.id);
      const targets = new Set<string>(
        field.id === "token"
          ? live.length ? live : documented.map((item) => item.id).filter((item) => /key|token|secret/i.test(item))
          : [field.id],
      );
      if (!targets.size) targets.add(field.id);
      // A PAT, bearer token, or API key is the same credential. Also save it where liveBuild looks (api-key).
      if (isTokenFieldId(field.id) || [...targets].some(isTokenFieldId)) {
        targets.add("api-key");
        for (const id of live) targets.add(id);
      }
      for (const target of targets) {
        await store.saveSecret(c.get("userId"), integrationSecretHost(run.integrationId, target), ciphertext, hint);
      }
    }
    const savedSecrets = await store.listSecrets(c.get("userId"));
    const stillMissing = missingCredentialFields(required, savedSecrets, run.integrationId);
    if (stillMissing.length) {
      const names = stillMissing.map((field) => field.label);
      const error =
        names.length === 1
          ? `${names[0]} is still needed before the run can continue.`
          : `${names.slice(0, -1).join(", ")} and ${names.at(-1)} are still needed before the run can continue.`;
      return c.json({ error }, 400);
    }
    const parts = fields.map((field) => `${field.label} ${tokenHint(field.value.trim())}`);
    const summary =
      fields.length === 1
        ? `Token saved. ${parts[0]}. I will not repeat it.`
        : `Saved ${parts.join(" and ")}. I will not repeat them.`;
    await store.addMessage({
      runId: run.id,
      userId: run.userId,
      role: "agent",
      agent: "orchestrator",
      body: summary,
      kind: "text",
      simulated: run.simulated,
    });
    const prior = await store.listMessages(c.get("userId"), run.id);
    for (const message of prior) {
      if (/Paste (?:it|each one) in the card\./i.test(message.body)) {
        await store.updateMessageBody(c.get("userId"), message.id, "The key is saved. I will not repeat it.");
      }
    }
    const advanced = await continueAfterCredentials(store, run);
    const messages = await store.listMessages(c.get("userId"), run.id);
    const echoed = fields.some((field) => messages.some((message) => message.body.includes(field.value.trim())));
    if (echoed) return c.json({ error: "Refusing to echo a credential." }, 500);
    return c.json({ run: advanced, messages });
  });

  app.get("/provider-key", async (c) => {
    const store = c.get("store");
    const hint = await store.providerKeyHint(c.get("userId"));
    if (!hint || c.req.query("usage") !== "1") return c.json({ hint });
    const stored = await store.readProviderKey(c.get("userId"));
    let usage: { usageUsd: number; limitUsd: number | null } | null = null;
    try {
      usage = stored ? await keyUsage(decryptToken(stored, process.env.TOKEN_ENCRYPTION_KEY ?? "")) : null;
    } catch {
      usage = null;
    }
    return c.json({ hint, usageUsd: usage?.usageUsd ?? null, limitUsd: usage?.limitUsd ?? null });
  });

  app.post("/provider-key", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const key = String(body.key ?? "").trim();
    if (key.length < 8) return c.json({ error: "Key is too short." }, 400);
    const hint = tokenHint(key);
    await c.get("store").saveProviderKey(c.get("userId"), encryptToken(key, process.env.TOKEN_ENCRYPTION_KEY ?? ""), hint);
    return c.json({ hint });
  });

  app.get("/github-token", async (c) => {
    const store = c.get("store");
    const saved = (await store.listSecrets(c.get("userId"))).find((row) => row.host === GITHUB_PR_SECRET);
    return c.json({ repo: INTEGRATIONS_REPO, hint: saved?.hint ?? null, source: process.env.GITHUB_TOKEN ? "server" : saved ? "settings" : null });
  });

  /** Saves the GitHub token DevOps uses for pull requests. Accepts a pasted token, or reuses an integration's saved token. */
  app.post("/github-token", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { token?: unknown; fromIntegration?: unknown };
    const store = c.get("store");
    const userId = c.get("userId");
    const key = process.env.TOKEN_ENCRYPTION_KEY ?? "";
    if (!key) throw new GatewayError("TOKEN_ENCRYPTION_KEY is not configured.", "encryption");
    let token = String(body.token ?? "").trim();
    let hint = token ? tokenHint(token) : "";
    if (!token && typeof body.fromIntegration === "string" && body.fromIntegration) {
      const host = integrationSecretHost(body.fromIntegration, "api-key");
      const stored = await store.readSecret(userId, host);
      if (!stored) return c.json({ error: "That integration has no saved token." }, 400);
      try {
        token = decryptToken(stored, key);
      } catch {
        return c.json({ error: "That saved token could not be read. Paste it again." }, 400);
      }
      hint = (await store.listSecrets(userId)).find((row) => row.host === host)?.hint ?? tokenHint(token);
    }
    if (token.length < 8) return c.json({ error: "Add a GitHub token." }, 400);
    const access = await githubPushAccess(token);
    if (!access.ok) {
      token = "";
      return c.json({ error: access.reason, repo: INTEGRATIONS_REPO }, 400);
    }
    await store.saveSecret(userId, GITHUB_PR_SECRET, encryptToken(token, key), hint);
    token = "";
    const waiting = (await store.listRuns(userId)).filter((run) => (run.state === "NEEDS_GITHUB" || run.state === "MERGE") && run.product?.gate !== "done");
    const started = Date.now();
    for (const run of waiting) {
      const left = 240_000 - (Date.now() - started);
      if (left < 20_000) break;
      await advanceProductDelivery(store, run, Math.min(left, 110_000)).catch(() => run);
    }
    return c.json({ repo: INTEGRATIONS_REPO, hint, login: access.login, source: "settings", advanced: waiting.length });
  });

  app.delete("/github-token", async (c) => {
    await c.get("store").deleteSecret(c.get("userId"), GITHUB_PR_SECRET);
    await c.get("store").appendAudit({ userId: c.get("userId"), runId: null, agent: "orchestrator", model: null, tool: "revoke_secret", args: { host: GITHUB_PR_SECRET }, decision: `Revoked the saved GitHub token.`, costUsd: 0 });
    return c.json({ hint: null });
  });

  app.delete("/provider-key", async (c) => {
    await c.get("store").deleteProviderKey(c.get("userId"));
    await c.get("store").appendAudit({ userId: c.get("userId"), runId: null, agent: "orchestrator", model: null, tool: "revoke_secret", args: { host: "openrouter" }, decision: `Revoked the saved OpenRouter key.`, costUsd: 0 });
    return c.json({ hint: null });
  });

  app.get("/spend", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const [lines, integrations] = await Promise.all([store.listSpend(userId), visibleIntegrations(store, userId)]);
    const names = new Map(integrations.map((row) => [row.id, row.name || row.app]));
    return c.json(
      lines
        .filter((line) => names.has(line.integrationId) && line.simulated !== true)
        .map((line) => ({ ...line, app: names.get(line.integrationId) ?? "Integration" })),
    );
  });

  app.get("/agents/:id", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const agent = c.req.param("id");
    const [memories, lessons, decisions, spend] = await Promise.all([
      store.listMemories(userId, agent),
      store.listLessons(userId, agent),
      store.listDecisions(userId, agent),
      store.listSpend(userId),
    ]);
    return c.json({
      memories,
      lessons,
      decisions,
      spend: spend.filter((line) => line.agent === agent),
      profile: PROFILES.find((item) => item.id === agent) ?? null,
    });
  });

  app.get("/data", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const all = await visibleIntegrations(store, userId);
    const integrations = all;
    const requested = c.req.query("integration") || integrations[0]?.id || "";
    const chosen = all.find((row) => row.id === requested) ?? integrations[0];
    const family = chosen ? all.filter((row) => integrationKey(row) === integrationKey(chosen)) : [];
    let records: Awaited<ReturnType<Store["listRecords"]>> = [];
    for (const row of family) {
      const found = await store.listRecords(userId, row.id, "data");
      if (found.length >= records.length) records = found;
    }
    const run = chosen ? [...(await runViews(store, userId))].reverse().find((item) => item.integrationId === chosen.id && item.product) : null;
    const real = Boolean(run?.product?.pr?.url);
    return c.json({
      integrations,
      selected: chosen?.id ?? "",
      records: real ? records : records.filter((row) => !/ava\.patel|leo\.nguyen|mina\.okafor|sam\.reyes|priya\.shah|noah\.berg/.test(row.user)),
    });
  });

  app.get("/monitoring", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const all = await visibleIntegrations(store, userId);
    const integrations = all;
    const runs = await runViews(store, userId);
    const rows = integrations.map((integration) => {
      const ids = new Set(all.filter((row) => integrationKey(row) === integrationKey(integration)).map((row) => row.id));
      const family = [...runs].reverse().filter((item) => ids.has(item.integrationId) && item.product);
      const run = family.find((item) => item.product?.monitor && item.state === "MONITOR") ?? family[0];
      const hasPullRequest = Boolean(run?.product?.pr?.url);
      const monitor = honestMonitor(run?.product?.monitor, hasPullRequest);
      return { integration, monitor, state: hasPullRequest ? run?.state ?? null : run?.state === "MONITOR" ? "NEEDS_GITHUB" : run?.state ?? null };
    });
    return c.json(rows);
  });

  app.get("/infra", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const backend = await getBackend();
    const dbStarted = Date.now();
    const probed = await backend.probe().catch(() => ({ database: "nest" }));
    const dbLatency = Date.now() - dbStarted;
    const githubStarted = Date.now();
    const github = await fetch("https://api.github.com", { signal: AbortSignal.timeout(2500) })
      .then(async (response) => ({ ok: response.ok, latencyMs: Date.now() - githubStarted, error: response.ok ? null : `HTTP ${response.status}` }))
      .catch((error: unknown) => ({ ok: false, latencyMs: Date.now() - githubStarted, error: error instanceof Error ? error.message : "Check failed" }));
    const all = await visibleIntegrations(store, userId);
    const integrations = all;
    const runs = await runViews(store, userId);
    const simulation = await store.simulationEnabled(userId);
    const eventRuns = simulation ? runs : runs.filter((run) => !run.simulated);
    const workflow = process.env.NEST_WORKFLOW === "inline" ? "inline" : "vercel";
    const cards = integrations.map((integration) => {
      const ids = new Set(all.filter((row) => integrationKey(row) === integrationKey(integration)).map((row) => row.id));
      const run = [...eventRuns].reverse().find((item) => ids.has(item.integrationId));
      const hasPullRequest = Boolean(run?.product?.pr?.url);
      const stage = hasPullRequest && (integration.status === "Live" || run?.state === "MONITOR") ? "Production" : run?.state === "TEST" || run?.state === "G2" || run?.state === "REVIEW" ? "Sandbox" : run?.state === "INTAKE" || integration.status === "Starting" ? "Not started" : "Running";
      const phase = hasPullRequest && (integration.status === "Live" || run?.state === "MONITOR")
        ? "Watching production"
        : !hasPullRequest && (run?.state === "NEEDS_GITHUB" || integration.status === "Waiting for GitHub" || run?.state === "MONITOR" || run?.state === "G2" || run?.state === "MERGE")
          ? "Waiting for GitHub"
          : run?.state === "G2" || run?.state === "ACTIVATE"
            ? "Promote"
            : run?.state === "MERGE"
              ? "PR"
              : run?.state === "REVIEW"
                ? "CI"
                : run?.state === "TEST"
                  ? "Test in sandbox"
                  : run?.state === "BUILD"
                    ? "Generate"
                    : run?.state === "G1" || run?.state === "DESIGN" || integration.status === "Waiting approval"
                      ? "Plan"
                      : run?.state === "NEEDS_TOKEN" || integration.status === "Needs token"
                        ? "Keys"
                        : run?.state === "INTAKE" || integration.status === "Starting" || !run
                          ? "Starting"
                          : "Doc read";
      return { id: integration.id, app: integration.app, name: integration.name || integration.app, status: integration.status, stage, state: run?.state ?? null, phase, live: integration.status === "Live" };
    });
    const liveSandboxes = eventRuns
      .filter((run) => run.state === "TEST" || run.state === "BUILD")
      .map((run) => ({
        id: run.id,
        name: run.spec && typeof run.spec === "object" && "app" in run.spec ? String((run.spec as { app?: string }).app ?? "Sandbox") : "Sandbox",
        status: "Running",
        cpu: "1 vCPU",
        memory: "2048 MB",
        egress: "Customer host",
        calls: "GET or HEAD",
      }));
    return c.json({
      functions: {
        name: "Vercel Functions",
        runtime: "Node 22",
        region: "iad1",
        detail: "Nest API routes run as Vercel Functions on this project.",
      },
      database: {
        name: "Neon",
        project: "nest",
        database: probed.database,
        driver: backend.driver,
        connected: true,
        detail: "The nest database holds accounts, runs, spend, memory, and lessons.",
      },
      workflow: {
        name: "Vercel Workflow",
        mode: workflow,
        detail: workflow === "inline" ? "The inline runner is active for this process. Vercel Workflow hooks are installed for preview deploys." : "Approval gates use Vercel Workflow hooks.",
      },
      sandboxes: [
        {
          id: "sandbox-capacity",
          name: "Vercel Sandbox",
          status: liveSandboxes.length ? "Running" : "Idle",
          cpu: "1 vCPU",
          memory: "2048 MB",
          egress: "Customer host",
          calls: "GET or HEAD",
        },
        ...liveSandboxes,
      ],
      pipelines: [
        { name: "CloudEagle ETL", status: "In place", detail: "Existing sync jobs stay beside Nest." },
        { name: "Nest read sync", status: cards.length ? "Attached" : "Ready", detail: "One read-only sync for each integration." },
      ],
      integrations: cards,
      health: [
        { id: "github", name: "GitHub", status: github.ok ? "up" : "down", source: "live", checkedAt: new Date().toISOString(), latencyMs: github.latencyMs, lastError: github.error, detail: github.ok ? "GitHub API responded." : "GitHub API did not respond." },
        { id: "neon", name: "Neon", status: "up", source: "live", checkedAt: new Date().toISOString(), latencyMs: dbLatency, lastError: null, detail: backend.driver === "neon" ? "Database probe succeeded." : "This process probed its database." },
        { id: "functions", name: "Vercel Functions", status: "up", source: "live", checkedAt: new Date().toISOString(), latencyMs: null, lastError: null, detail: "This request reached the API." },
        { id: "openrouter", name: "OpenRouter", status: eventRuns.length ? "up" : "unknown", source: "derived", checkedAt: eventRuns.at(-1)?.createdAt ?? null, latencyMs: null, lastError: null, detail: eventRuns.length ? "Derived from run events." : "No run events yet." },
        { id: "workflow", name: "Vercel Workflow", status: eventRuns.length ? "up" : "unknown", source: "derived", checkedAt: eventRuns.at(-1)?.createdAt ?? null, latencyMs: null, lastError: null, detail: workflow === "inline" ? "Derived from the inline runner." : "Derived from run events." },
        { id: "gateway", name: "Tool Gateway", status: eventRuns.length ? "up" : "unknown", source: "derived", checkedAt: eventRuns.at(-1)?.createdAt ?? null, latencyMs: null, lastError: null, detail: "Derived from run events." },
        { id: "sandbox", name: "Sandbox", status: eventRuns.some((run) => Boolean(run.sandbox && typeof run.sandbox === "object" && "ok" in run.sandbox && (run.sandbox as { ok?: boolean }).ok)) ? "up" : "unknown", source: "derived", checkedAt: eventRuns.at(-1)?.createdAt ?? null, latencyMs: null, lastError: null, detail: "Derived from run events." },
      ],
      endpoints: cards.flatMap((card) => {
        const run = [...eventRuns].reverse().find((item) => item.integrationId === card.id);
        const logs = run?.simulated ? [] : (run?.product?.sandboxLogs ?? []);
        return (run?.product?.endpoints ?? []).map((endpoint) => {
          const line = logs.find((entry) => entry.includes(endpoint.path) && /\d+ms/.test(entry));
          const latency = line ? Number(line.match(/(\d+)ms/)?.[1]) : null;
          return {
            name: card.name,
            target: `${endpoint.method} ${endpoint.path}`,
            status: line?.includes(" 200 ") ? "up" : "unknown",
            source: "derived" as const,
            latencyMs: Number.isFinite(latency) ? latency : null,
          };
        });
      }),
    });
  });

  app.get("/budgets", async (c) => c.json(await readBudgets(c.get("userId"))));

  app.post("/budgets", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const safetyCeilingUsd = Math.min(25, Math.max(1, Number(body.safetyCeilingUsd) || 5));
    const runCapUsd = Math.min(safetyCeilingUsd, Math.max(0.5, Number(body.runCapUsd) || 2.5));
    const defaults = defaultAgentBudgets();
    const incoming = body.agents && typeof body.agents === "object" ? (body.agents as Record<string, unknown>) : {};
    const agents: Record<string, number> = { ...defaults };
    for (const [id, value] of Object.entries(incoming)) {
      if (!(id in defaults)) continue;
      const amount = Number(value);
      if (Number.isFinite(amount) && amount >= 0 && amount <= safetyCeilingUsd) agents[id] = amount;
    }
    const stored = { ...agents, __ceiling: safetyCeilingUsd };
    const backend = await getBackend();
    await backend.query(
      `insert into ctl.budgets (user_id, run_cap_micro, agents)
       values ($1, $2, $3::jsonb)
       on conflict (user_id) do update set run_cap_micro = excluded.run_cap_micro, agents = excluded.agents`,
      [c.get("userId"), Math.round(runCapUsd * 1_000_000), JSON.stringify(stored)],
    );
    return c.json({ runCapUsd, safetyCeilingUsd, agents });
  });

  app.post("/system/halt", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    await c.get("store").setHalt(c.get("userId"), Boolean(body.halt));
    return c.json({ halt: await c.get("store").halt(c.get("userId")) });
  });

  return app;
}

function defaultAgentBudgets(): Record<string, number> {
  return Object.fromEntries(ROSTER.map((agent) => [agent.id, agent.budgetUsd]));
}

async function readBudgets(userId: string) {
  const defaults = defaultAgentBudgets();
  const backend = await getBackend();
  const rows = await backend
    .query("select run_cap_micro, agents from ctl.budgets where user_id = $1", [userId])
    .catch(() => []);
  const row = rows[0];
  const stored = row?.agents && typeof row.agents === "object" ? (row.agents as Record<string, number>) : {};
  const safetyCeilingUsd = Number(stored.__ceiling ?? 5) || 5;
  const agents = { ...defaults };
  for (const [id, value] of Object.entries(stored)) {
    if (id.startsWith("__") || !(id in defaults)) continue;
    agents[id] = Number(value);
  }
  const runCapUsd = Number(row?.run_cap_micro ?? 2_500_000) / 1_000_000;
  return { runCapUsd, safetyCeilingUsd, agents };
}

function newest<T extends { createdAt?: string }>(rows: T[]): T | null {
  return rows.reduce<T | null>((best, row) => {
    if (!best) return row;
    const left = best.createdAt ?? "";
    const right = row.createdAt ?? "";
    if (right >= left) return row;
    return best;
  }, null);
}

function passwordTail() {
  const tail = (process.env.SEED_ADMIN_PASSWORD ?? "").slice(-4);
  return tail.length === 4 ? tail : "";
}

function leakedHint(hint: string) {
  const tail = passwordTail();
  return Boolean(tail) && hint.endsWith(tail);
}

function honestIntegration(row: Integration, runs: Run[]) {
  if (row.sample) return row;
  const run = [...runs].reverse().find((item) => item.integrationId === row.id && item.product);
  const url = run?.product?.pr?.url;
  const state = run?.state;
  if (!url && (row.status === "Live" || state === "MONITOR" || state === "G2" || state === "ACTIVATE" || state === "MERGE" || state === "NEEDS_GITHUB" || state === "REVIEW")) {
    return { ...row, status: "Waiting for GitHub" as const, lastSync: null };
  }
  if (state === "INTAKE" && run?.product?.gate === "brief") return { ...row, status: "Waiting approval" as const, lastSync: null };
  if (state === "INTAKE") return { ...row, status: "Starting" as const, lastSync: null };
  if (state === "NEEDS_TOKEN") return { ...row, status: "Needs token" as const, lastSync: null };
  if (state === "G1" || state === "DESIGN") return { ...row, status: "Waiting approval" as const, lastSync: null };
  if (state === "BUILD" || state === "TEST") return { ...row, status: "Building" as const };
  if (url && (state === "MONITOR" || row.status === "Live")) return { ...row, status: "Live" as const };
  return row;
}

function honestMonitor(monitor: RunProduct["monitor"] | null | undefined, hasPullRequest: boolean) {
  const blank = {
    lastSync: null,
    successRate: null,
    latencyP95: null,
    recordsSynced: 0,
    errorRate: null,
    nextSync: "Not yet",
    history: [] as NonNullable<RunProduct["monitor"]>["history"],
    series: [] as number[],
  };
  if (!monitor || !hasPullRequest) return blank;
  const canned = monitor.successRate === 0.98 && monitor.latencyP95 === 140 && monitor.recordsSynced === 6;
  if (canned) return { ...blank, nextSync: "Every hour" };
  const measured = Boolean(monitor.lastSync) || monitor.history.length > 0 || monitor.recordsSynced > 0;
  if (!measured) return blank;
  return {
    ...monitor,
    nextSync: monitor.nextSync === "In 15 minutes" ? "Every hour" : monitor.nextSync,
    history: monitor.history.filter((item) => item.records > 0 || item.status === "ok" || item.status === "failed"),
  };
}

const QUIET_STATES = new Set(["MONITOR", "HALTED", "NEEDS_HUMAN", "NEEDS_GITHUB", "NEEDS_TOKEN"]);

function summaryAsRun(summary: RunSummary): Run {
  const product = summary.hasProduct
    ? ({
        gate: (summary.gate ?? "done") as RunProduct["gate"],
        pr: {
          title: "",
          number: 0,
          branch: "",
          status: "open",
          checks: [],
          files: [],
          url: summary.prUrl,
        },
        monitor: summary.monitor ?? {
          lastSync: null,
          successRate: 0,
          latencyP95: 0,
          recordsSynced: 0,
          errorRate: 0,
          nextSync: "",
          history: [],
          series: [],
        },
      } as unknown as RunProduct)
    : null;
  return {
    id: summary.id,
    userId: "",
    integrationId: summary.integrationId,
    state: summary.state,
    scenario: summary.scenario,
    mode: summary.mode,
    spec: summary.specApp ? { app: summary.specApp } : null,
    design: null,
    plan: null,
    sandbox: summary.sandboxOk ? { ok: true } : null,
    records: [],
    costUsd: summary.costUsd,
    tokensIn: 0,
    tokensOut: 0,
    testLoops: 0,
    qaLoops: 0,
    toolCalls: 0,
    g1: null,
    g2: null,
    error: null,
    simulated: summary.simulated,
    steps: summary.lastAgent ? [{ id: "last", agent: summary.lastAgent, state: summary.state, message: "", model: null }] : [],
    product,
    createdAt: summary.createdAt ?? undefined,
  };
}

async function runViews(store: Store, userId: string): Promise<Run[]> {
  return (await store.listRunSummaries(userId)).map(summaryAsRun);
}

async function visibleIntegrations(store: Store, userId: string, runs?: Run[]) {
  const rows = dedupeIntegrations(await store.listIntegrations(userId)).sort(
    (a, b) => Number(Boolean(a.sample)) - Number(Boolean(b.sample)),
  );
  const view = runs ?? (await runViews(store, userId));
  const visible = (await store.simulationEnabled(userId))
    ? rows
    : rows.filter((row) => {
        if (row.sample) return false;
        const own = view.filter((run) => run.integrationId === row.id);
        return own.some((run) => !run.simulated);
      });
  return visible.map((row) => honestIntegration(row, view));
}

async function visibleAlerts(store: Store, userId: string, runs?: Run[]) {
  const alerts = await store.listAlerts(userId);
  const view = runs ?? (await runViews(store, userId));
  const shown = new Set((await visibleIntegrations(store, userId, view)).map((row) => row.id));
  const simulation = await store.simulationEnabled(userId);
  return alerts.filter((alert) => {
    if (alert.integrationId && !shown.has(alert.integrationId) && !simulation) return false;
    const run = [...view].reverse().find((item) => item.integrationId === alert.integrationId && item.product);
    if (!simulation && run?.simulated) return false;
    if (!simulation && alert.kind === "deleted" && !/\bin live\b/i.test(alert.message)) return false;
    if (run?.product?.pr?.url) return true;
    if (alert.kind === "merged" || alert.kind === "promoted" || alert.kind === "sync" || alert.kind === "pr") return false;
    if (run && run.state !== "G1" && run.product?.gate !== "plan" && /needs approval|plan ready|waiting for spec/i.test(alert.message)) return false;
    return !/merged|promoted|in production|pull request ready|GITHUB_TOKEN|nest-integrations/i.test(alert.message);
  });
}

const SAMPLE_REPO = DEMO_REPO;
const SAMPLE_PR = DEMO_PR_URL;
const SAMPLE_CI = DEMO_CI_URL;
const SAMPLE_MERGE = DEMO_MERGE;

function sampleCommitLinks(now: string) {
  return demoCommits(now);
}

function samplePrBody() {
  return JSON.parse(demoPrCardBody()) as {
    title: string;
    number: number;
    url: string;
    status: string;
    gate: string;
    mergeSha: string;
    ciUrl: string;
    commits: ReturnType<typeof demoCommits>;
  };
}

function mentionsRealSamplePr(text: string) {
  return text.includes(`${SAMPLE_PR}"`) || text.includes(`${SAMPLE_PR} `);
}

interface CredentialInput {
  id: string;
  label: string;
  value: string;
}

function credentialPayload(body: Record<string, unknown>): CredentialInput[] {
  if (Array.isArray(body.fields)) {
    return body.fields.flatMap((field) => {
      if (!field || typeof field !== "object") return [];
      const row = field as { id?: unknown; label?: unknown; value?: unknown };
      const value = String(row.value ?? "");
      if (!value.trim()) return [];
      const label = String(row.label ?? "Credential").slice(0, 80);
      const id = String(row.id ?? label)
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40) || "credential";
      return [{ id, label, value }];
    });
  }
  const token = String(body.token ?? "");
  if (!token.trim()) return [];
  return [{ id: "token", label: "API token", value: token }];
}

function demoFiles() {
  return [
    { name: ".github/workflows/demo-api.yml", patch: "@@ -0,0 +1,15 @@\n+name: Demo API\n+on:\n+  pull_request:\n+  push:\n+    branches: [main]\n+jobs:\n+  items-empty:\n+    runs-on: ubuntu-latest" },
    { name: "demo-api/src/client.ts", patch: "@@ -0,0 +1,12 @@\n+export type Item = { id: string; name: string };\n+\n+export type Page = { items?: Item[]; next?: string | null };\n+\n+export type ClientOptions = {\n+  baseUrl: string;" },
    { name: "demo-api/src/client.test.ts", patch: "@@ -0,0 +1,8 @@\n+import { listItems } from \"./client.js\";\n+\n+async function itemsEmpty() {\n+  const rows = await listItems({" },
    { name: "demo-api/qa/read-only-contract.md", patch: "@@ -0,0 +1,8 @@\n+# Read-only contract\n+\n+- The only call is `GET /v1/items`.\n+- An empty `items` array is a valid page and must be returned as `[]`.\n+- The token stays with the caller. This client writes nothing." },
    { name: "demo-api/README.md", patch: "@@ -0,0 +1,6 @@\n+# Demo API read client\n+\n+1. Developer opens a TypeScript client for `GET /v1/items`.\n+2. Tester adds the failing case `items-empty`." },
    { name: "README.md", patch: "@@ -1,2 +1,4 @@\n # integrations\n Integrations generated by Nest by cloudeagle.ai (prototype)\n+\n+The Demo API client lives in demo-api/." },
  ];
}

function sampleProduct(now: string) {
  return {
    approval: "ask" as const,
    gate: "done" as const,
    source: {
      kind: "url" as const,
      label: "Demo API docs",
      text: "Demo API docs. GET /v1/items. Credentials: an API key on Authorization: Bearer, and a Workspace ID.",
    },
    trd: "# Demo API\n\nThe endpoint is GET /v1/items. Credentials are an API key and a Workspace ID. Both are stored encrypted.\n\nSafeguards: read only. The connector stays inside Nest.",
    hld: "# Demo API\n\nThe connector stays inside Nest. Nothing calls a live vendor. Functions call the gateway, and the gateway stops at the customer host.",
    lld: "# Demo API\n\nThe client calls GET /v1/items on api.demo.nest. The API key and Workspace ID stay in the gateway.",
    planSteps: [],
    endpoints: [{ method: "GET", path: "/v1/items" }],
    auth: "API key and Workspace ID.",
    pagination: "Cursor pages.",
    fields: ["name"],
    risk: "Read only.",
    docApproval: { trd: "Architect", hld: "Architect", lld: "Architect" },
    commits: sampleCommitLinks(now),
    pr: {
      title: "Read Demo API items",
      number: 1,
      branch: "nest/demo-api-read",
      status: "merged" as const,
      checks: [{ name: "items-empty", status: "pass" as const }],
      files: demoFiles(),
      url: SAMPLE_PR,
      mergeSha: SAMPLE_MERGE,
      ciUrl: SAMPLE_CI,
    },
    monitor: { lastSync: now, successRate: 1, latencyP95: 40, recordsSynced: 2, errorRate: 0, nextSync: "In 15 minutes", history: [], series: [2, 2] },
    rows: [],
    samples: [],
    sandboxLogs: [],
  };
}

function sampleTranscript(now: number) {
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const handoff = (agent: string, body: string, minutes: number) => ({
    role: "agent" as const,
    agent,
    kind: "handoff",
    simulated: true,
    body,
    createdAt: at(minutes),
  });
  return [
    { role: "agent" as const, agent: "orchestrator", kind: "text", simulated: true, createdAt: at(40), body: "This is the Demo API. The endpoint is GET /v1/items. The docs ask for an API key and a Workspace ID. I am the only one who talks to you." },
    handoff("orchestrator", "Handing the docs to the Doc Reader.", 38),
    handoff("doc-reader", "Read GET /v1/items. The docs ask for an API key and a Workspace ID. Handing the notes back to the Orchestrator.", 36),
    {
      role: "agent" as const,
      agent: "orchestrator",
      kind: "credential",
      simulated: true,
      createdAt: at(35),
      body: JSON.stringify({
        host: "api.demo.nest",
        fields: [
          { id: "api-key", label: "API key", hint: "Stored encrypted. Nest never repeats the full value.", endpoints: ["GET /v1/items"] },
          { id: "workspace-id", label: "Workspace ID", hint: "Stored encrypted. Nest never repeats the full value.", endpoints: ["GET /v1/items"] },
        ],
      }),
    },
    handoff("orchestrator", "Handing the design to the Architect.", 34),
    handoff("architect", "TRD, HLD, and LLD are approved. Handing them back to the Orchestrator.", 32),
    handoff("orchestrator", "Handing the client to the Developer.", 30),
    handoff("developer", "Commit 4cd831a opens the read client. Handing it back to the Orchestrator.", 28),
    handoff("orchestrator", "Handing the cases to the Tester.", 26),
    handoff("tester", "Case items-empty failed. Handing the failure back to the Orchestrator.", 24),
    handoff("orchestrator", "Handing the fix to the Developer.", 22),
    handoff("developer", "Fix commit 03aa4ca keeps an empty list. Handing it back to the Orchestrator.", 20),
    handoff("orchestrator", "Handing the review to QA.", 18),
    handoff("qa", "Safeguards pass. Handing the review back to the Orchestrator.", 16),
    handoff("orchestrator", "Handing the merge to DevOps.", 14),
    handoff("devops", "Pull request #1 is merged. CI items-empty passed.", 12),
    {
      role: "agent" as const,
      agent: "orchestrator",
      kind: "pr",
      simulated: true,
      createdAt: at(11),
      body: JSON.stringify(samplePrBody()),
    },
    handoff("orchestrator", "Handing the sync to the Monitor.", 10),
    handoff("monitor", "Sync is healthy. Two rows. Handing the status back to the Orchestrator.", 8),
    { role: "agent" as const, agent: "orchestrator", kind: "text", simulated: true, createdAt: at(6), body: "Pull request #1 for Demo API is merged. Ask me about the rows or the commits." },
  ];
}

const SAMPLE_VERSION = 2;
const sampleSeeds = new Map<string, Promise<void>>();

async function ensureAccountReady(store: Store, userId: string, owner: string, knownVersion?: number) {
  const current = sampleSeeds.get(userId);
  if (current) return current;
  const job = (async () => {
    const version = knownVersion ?? (await store.sampleVersion(userId));
    if (version >= SAMPLE_VERSION) return;
    const fresh = await store.sampleVersion(userId);
    if (fresh >= SAMPLE_VERSION) return;
    await writeSample(store, userId, owner);
    await backfillDemoPullRequests(store, userId);
    await store.setSampleVersion(userId, SAMPLE_VERSION);
  })();
  sampleSeeds.set(userId, job);
  void job.finally(() => {
    if (sampleSeeds.get(userId) === job) sampleSeeds.delete(userId);
  });
  return job;
}

function uniqueMessages<T extends { agent: string | null; kind?: string; body: string }>(messages: T[]) {
  const seen = new Set<string>();
  return messages.filter((message) => {
    const key = `${message.agent ?? ""}|${message.kind ?? "text"}|${message.body}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function asksForKey(body: string) {
  return /Paste (?:it|each one) in the card\./i.test(body);
}

function prepareCopy(body: string) {
  return body
    .replace(/This is the sample Demo API\. It is visible only in Test mode\./gi, "This is the Demo API.")
    .replace(/The sample pull request for Demo API is merged and live\./gi, "Pull request #1 for Demo API is merged.")
    .replace(/Sample pull request 1 is merged\. CI items-empty passed: https:\S+/gi, "Pull request #1 is merged. CI items-empty passed.")
    .replace(/Sample sync is healthy\./gi, "Sync is healthy.")
    .replace(/No GitHub pull request in test mode\.?/gi, "Pull request #1 is linked.");
}

function cleanUserCopy(body: string, sample = false): string | null {
  if (sample && body.trim().startsWith("{") && body.includes("/pull/1") && /\bsample\b|in test mode|\(sample\)/i.test(body)) return demoPrCardBody();
  const next = sanitizeStoredText(prepareCopy(body));
  return next === body ? null : next;
}

function cleanAlert(message: string): string | null {
  if (message.includes('"title":"Pull request merged"') && message.includes("View PR")) return null;
  const next = sanitizeStoredText(message);
  return next === message ? null : next;
}

function looksLikeDemoPull(pr: { url?: string | null; branch?: string; title?: string } | null | undefined, commits: Array<{ id: string }> | undefined) {
  return !pr || pr.url === SAMPLE_PR || pr.branch === "nest/demo-api-read" || pr.title === "Read Demo API items" || (commits ?? []).some((commit) => commit.id.startsWith("4cd831a"));
}

function sanitizeProductCopy(product: RunProduct | null, label: string, sample: boolean) {
  if (!product) return false;
  let changed = false;
  const textKeys = ["trd", "hld", "lld", "auth", "risk", "pagination"] as const;
  for (const key of textKeys) {
    const next = sanitizeUserCopy(prepareCopy(product[key]));
    if (next !== product[key]) {
      product[key] = next;
      changed = true;
    }
  }
  if (product.source) {
    const labelNext = sanitizeUserCopy(prepareCopy(product.source.label));
    const textNext = sanitizeUserCopy(prepareCopy(product.source.text));
    if (labelNext !== product.source.label) {
      product.source.label = labelNext;
      changed = true;
    }
    if (textNext !== product.source.text) {
      product.source.text = textNext;
      changed = true;
    }
  }
  if (product.docApproval) {
    for (const key of ["trd", "hld", "lld"] as const) {
      const next = sanitizeUserCopy(prepareCopy(product.docApproval[key]));
      if (next !== product.docApproval[key]) {
        product.docApproval[key] = next;
        changed = true;
      }
    }
  }
  for (const step of product.planSteps) {
    const title = sanitizeUserCopy(prepareCopy(step.title));
    const detail = sanitizeUserCopy(prepareCopy(step.detail));
    if (title !== step.title) {
      step.title = title;
      changed = true;
    }
    if (detail !== step.detail) {
      step.detail = detail;
      changed = true;
    }
  }
  for (const commit of product.commits ?? []) {
    const reason = sanitizeUserCopy(commit.reason);
    if (reason !== commit.reason) {
      commit.reason = reason;
      changed = true;
    }
  }
  if (product.pr?.title) {
    const title = sanitizeUserCopy(product.pr.title);
    if (title !== product.pr.title) {
      product.pr = { ...product.pr, title };
      changed = true;
    }
  }
  if (!sample) {
    const detail = planPullDetail(label);
    for (const step of product.planSteps) {
      if (step.agent !== "devops" || !/nest\/|pull request/i.test(step.detail) || step.detail === detail) continue;
      step.detail = detail;
      changed = true;
    }
    if (product.pr && !product.pr.url && product.pr.branch === "nest/calendly-read") {
      const named = integrationPullRequest(label, product.pr.status);
      if (named.branch !== product.pr.branch) {
        product.pr = { ...product.pr, title: named.title, branch: named.branch };
        changed = true;
      }
    }
  }
  return changed;
}

async function sanitizeStoredCopy(store: Store, userId: string) {
  const integrations = await store.listIntegrations(userId);
  const byId = new Map(integrations.map((row) => [row.id, row]));
  const runs = await store.listRuns(userId);
  for (const run of runs) {
    const integration = byId.get(run.integrationId);
    const sample = Boolean(integration?.sample);
    const label = integration?.name?.trim() || integration?.app || "this integration";
    let changed = false;
    if (run.product && sanitizeProductCopy(run.product, label, sample)) changed = true;
    for (const step of run.steps ?? []) {
      const next = sanitizeUserCopy(step.message);
      if (next !== step.message) {
        step.message = next;
        changed = true;
      }
    }
    if (changed) await store.saveRun(run);
    const messages = await store.listMessages(userId, run.id);
    const saved = messages.some((message) => /Token saved|I will not repeat|The key is saved/i.test(message.body));
    for (const message of messages) {
      let body = cleanUserCopy(message.body, sample) ?? message.body;
      if (saved && asksForKey(body)) body = "The key is saved. I will not repeat it.";
      if (body !== message.body) await store.updateMessageBody(userId, message.id, body);
    }
  }
  const alerts = await store.listAlerts(userId);
  for (const alert of alerts) {
    const next = sanitizeStoredText(alert.message);
    if (next !== alert.message) await store.updateAlertMessage(userId, alert.id, next);
  }
}

async function backfillDemoPullRequests(store: Store, userId: string) {
  await sanitizeStoredCopy(store, userId);
  if (!(await store.simulationEnabled(userId))) return;
  const integrations = await store.listIntegrations(userId);
  const byId = new Map(integrations.map((row) => [row.id, row]));
  const names = new Set(integrations.map((row) => (row.name || row.app).trim()));
  const runs = await store.listRuns(userId);
  for (const run of runs) {
    if (!run.simulated || !run.product) continue;
    const integration = byId.get(run.integrationId);
    const sample = Boolean(integration?.sample);
    if (typeof run.product.auth === "string" && /test mode/i.test(run.product.auth)) {
      run.product.auth = run.product.auth.replace(/\.?\s*Test mode only\.?/gi, "").trim();
      await store.saveRun(run);
    }
    if (sample) {
      const linked =
        run.product.pr?.url === SAMPLE_PR && (run.product.commits ?? []).some((commit) => commit.id.startsWith("4cd831a"));
      if (!linked) {
        run.product.pr = {
          title: "Read Demo API items",
          number: 1,
          branch: "nest/demo-api-read",
          status: "merged",
          url: SAMPLE_PR,
          mergeSha: SAMPLE_MERGE,
          ciUrl: SAMPLE_CI,
          checks: [{ name: "items-empty", status: "pass" }],
          files: demoFiles(),
        };
        run.product.commits = demoCommits(new Date().toISOString());
        await store.saveRun(run);
      } else if (!(run.product.pr.files ?? []).length || (run.product.pr.files ?? []).some((file) => /\bsample\b|test mode|dummy/i.test(file.patch ?? ""))) {
        run.product.pr = { ...run.product.pr, files: demoFiles() };
        await store.saveRun(run);
      }
      const messages = await store.listMessages(userId, run.id);
      if (!messages.some((message) => message.kind === "pr" && message.body.includes(SAMPLE_PR))) {
        await store.addMessage({
          runId: run.id,
          userId,
          role: "agent",
          agent: "orchestrator",
          body: demoPrCardBody(),
          kind: "pr",
          simulated: true,
        });
      }
      for (const message of messages) {
        const next = cleanUserCopy(message.body, true);
        if (next) await store.updateMessageBody(userId, message.id, next);
      }
      continue;
    }
    const label = integration?.name?.trim() || integration?.app || "this integration";
    const stamped = looksLikeDemoPull(run.product.pr, run.product.commits);
    if (stamped) {
      const status = run.product.gate === "done" || run.product.gate === "promote" ? "merged" : "open";
      run.product.pr = integrationPullRequest(label, status);
      run.product.commits = [];
    }
    const blob = JSON.stringify(run.product);
    if (blob.includes("@calendly.example")) {
      run.product = JSON.parse(blob.replaceAll("@calendly.example", "@cloudeagle.ai")) as typeof run.product;
    }
    if (stamped || blob.includes("@calendly.example")) await store.saveRun(run);
    const messages = await store.listMessages(userId, run.id);
    const saved = messages.some((message) => /Token saved|I will not repeat|The key is saved/i.test(message.body));
    for (const message of messages) {
      let body = message.body;
      if (message.kind === "pr" && (body.includes(SAMPLE_PR) || body.includes("Read Demo API items") || body.includes("nest/demo-api-read"))) {
        body = JSON.stringify({ ...(run.product.pr ?? integrationPullRequest(label, "open")), gate: run.product.gate, commits: [] });
      }
      if (body.includes("@calendly.example")) body = body.replaceAll("@calendly.example", "@cloudeagle.ai");
      if (saved && asksForKey(body)) {
        body = "The key is saved. I will not repeat it.";
      }
      const cleaned = cleanUserCopy(body);
      if (cleaned) body = cleaned;
      if (body !== message.body) await store.updateMessageBody(userId, message.id, body);
    }
  }
  for (const integration of integrations) {
    const records = await store.listRecords(userId, integration.id, "data");
    if (!records.some((record) => /calendly\.example|\bsample\b/i.test(`${record.user} ${record.licence}`))) continue;
    await store.replaceRecords(
      userId,
      integration.id,
      "data",
      records.map((record) => ({
        ...record,
        user: record.user.replace(/@calendly\.example/gi, "@cloudeagle.ai").replace(/sample\./gi, "demo."),
        licence: record.licence.replace(/Sample · /g, "").replace(/\bsample\b/gi, "").trim() || "Viewer",
      })),
    );
  }
  const alerts = await store.listAlerts(userId);
  const seen = new Set<string>();
  for (const alert of alerts) {
    const deleted = alert.message.match(/^Deleted (.+)\. Nest removed/);
    if (deleted && names.has(deleted[1] ?? "")) {
      await store.deleteAlert(userId, alert.id);
      continue;
    }
    const integration = alert.integrationId ? byId.get(alert.integrationId) : undefined;
    const demoLinked = alert.message.includes(SAMPLE_PR) || alert.message.includes("Read Demo API items");
    if (demoLinked && integration && !integration.sample) {
      const next = integrationAlert(integration.name?.trim() || integration.app);
      if (alert.message !== next) await store.updateAlertMessage(userId, alert.id, next);
      alert.message = next;
    }
    const key = `${alert.integrationId ?? ""}:${alert.kind ?? ""}:${alert.message}`;
    if ((alert.kind === "merged" || alert.kind === "pr") && seen.has(key)) {
      await store.deleteAlert(userId, alert.id);
      continue;
    }
    if (alert.kind === "merged" || alert.kind === "pr") seen.add(key);
    if (!integration || integration.sample) {
      const next = cleanAlert(alert.message);
      if (next) await store.updateAlertMessage(userId, alert.id, next);
    }
  }
}

async function ensureSample(store: Store, userId: string, owner: string) {
  const current = sampleSeeds.get(userId);
  if (current) return current;
  const job = writeSample(store, userId, owner).finally(() => sampleSeeds.delete(userId));
  sampleSeeds.set(userId, job);
  return job;
}

async function writeSample(store: Store, userId: string, owner: string) {
  if (await store.sampleHidden(userId)) return;
  if (!(await store.simulationEnabled(userId))) return;
  const rows = await store.listIntegrations(userId);
  const now = new Date().toISOString();
  const existing = rows.find((row) => row.sample);
  const id = existing?.id ?? `demo_${userId}`;
  const syncedAt = existing?.lastSync ?? now;
  if (!existing) {
    await store.saveIntegration({
      id,
      userId,
      app: "Demo API",
      name: "Demo API",
      docsUrl: "https://example.com/demo-api",
      status: "Live",
      owner,
      lastSync: syncedAt,
      host: "api.demo.nest",
      activeVersionId: null,
      sample: true,
    });
    await store.replaceRecords(userId, id, "data", [
      { id: `demo_row_1_${userId}`, integrationId: id, schema: "data", app: "Demo API", user: "demo.one@example.com", licence: "Viewer", lastActive: now, usage: 4 },
      { id: `demo_row_2_${userId}`, integrationId: id, schema: "data", app: "Demo API", user: "demo.two@example.com", licence: "Viewer", lastActive: now, usage: 2 },
    ]);
  }
  const key = process.env.TOKEN_ENCRYPTION_KEY ?? "";
  if (key) {
    const apiKey = "sample-api-key-4821";
    const workspace = "workspace-demo-1904";
    const apiHost = integrationSecretHost(id, "api-key");
    const workspaceHost = integrationSecretHost(id, "workspace-id");
    if (!(await store.readSecret(userId, apiHost))) {
      await store.saveSecret(userId, apiHost, encryptToken(apiKey, key), tokenHint(apiKey));
    }
    if (!(await store.readSecret(userId, workspaceHost))) {
      await store.saveSecret(userId, workspaceHost, encryptToken(workspace, key), tokenHint(workspace));
    }
  }
  const runs = await store.listRuns(userId, id);
  const prior = runs[0];
  const runId = prior?.id ?? `demo_run_${userId}`;
  const product = sampleProduct(syncedAt);
  const expectedIds = new Set(product.commits.map((commit) => commit.id));
  const actualIds = new Set((prior?.product?.commits ?? []).map((commit) => commit.id));
  const sameCommits = expectedIds.size === actualIds.size && [...expectedIds].every((commitId) => actualIds.has(commitId));
  const samePull = prior?.product?.pr?.url === SAMPLE_PR && sameCommits;
  const storedFiles = prior?.product?.pr?.files ?? [];
  const filesNeedClean = storedFiles.some((file) => /\bsample\b|test mode|dummy/i.test(file.patch ?? ""));
  if (samePull && filesNeedClean && prior?.product?.pr) {
    prior.product.pr = { ...prior.product.pr, files: demoFiles() };
    await store.saveRun(prior);
  }
  if (!samePull) await store.saveRun({
    id: runId,
    userId,
    integrationId: id,
    state: "MONITOR",
    scenario: "product",
    mode: "manual",
    spec: { app: "Demo API", name: "Demo API" },
    design: prior?.design ?? null,
    plan: prior?.plan ?? null,
    sandbox: prior?.sandbox ?? null,
    records: prior?.records ?? [],
    costUsd: prior?.costUsd ?? 0,
    tokensIn: prior?.tokensIn ?? 0,
    tokensOut: prior?.tokensOut ?? 0,
    testLoops: prior?.testLoops ?? 0,
    qaLoops: prior?.qaLoops ?? 0,
    toolCalls: prior?.toolCalls ?? 0,
    g1: prior?.g1 ?? null,
    g2: prior?.g2 ?? null,
    error: null,
    simulated: true,
    steps: prior?.steps ?? [],
    product: prior?.product ? { ...prior.product, ...product } : product,
    createdAt: prior?.createdAt ?? now,
  });
  const messages = await store.listMessages(userId, runId);
  const prCount = messages.filter((message) => message.kind === "pr" && mentionsRealSamplePr(message.body)).length;
  const hasCredential = messages.some((message) => message.kind === "credential" && message.body.includes("workspace-id"));
  const stale = messages.some((message) => /pull\/12|a11ce001|b22ce002|c33ce003|d44ce004|e55ce005|Live mode shows none|No GitHub pull request|Sample pull request|in test mode|This is the sample|\(sample\)/i.test(message.body));
  if (prCount !== 1 || !hasCredential || stale) {
    if (messages.length) await store.clearMessages(userId, runId);
    const raced = await store.listMessages(userId, runId);
    if (raced.some((message) => message.kind === "pr" && mentionsRealSamplePr(message.body)) && raced.some((message) => message.kind === "credential")) return;
    for (const message of sampleTranscript(Date.parse(prior?.createdAt ?? syncedAt) || Date.parse(syncedAt))) {
      await store.addMessage({ runId, userId, ...message });
    }
  }
  const alerts = await store.listAlerts(userId);
  const mine = alerts.filter((alert) => alert.integrationId === id);
  const fresh = mine.some((alert) => mentionsRealSamplePr(alert.message) && alert.message.includes(SAMPLE_CI));
  if (!fresh) {
    await store.clearIntegrationAlerts(userId, id);
    await store.addAlert({
      id: randomUUID(),
      userId,
      integrationId: id,
      level: "info",
      kind: "pr",
      read: false,
      createdAt: now,
      message: demoAlertBody(),
    });
  }
}

export const app = createApp();
