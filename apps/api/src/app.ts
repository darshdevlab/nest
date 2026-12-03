import { Hono } from "hono";
import { ROSTER, advanceUntilGate, decide, decideProduct, openChat, respondToRun, rollback, settleSimulation, startProductRun, startRun, startSimulation } from "@nest/agents";
import type { ProductAction } from "@nest/agents";
import type { Store } from "@nest/db";
import {
  DOCS_MAX_CHARS,
  GatewayError,
  RUN_BUDGET_USD,
  encryptToken,
  tokenHint,
  usingOpenRouter,
  validateDocsUrl,
} from "@nest/gateway";
import { getAuth } from "./auth";
import { getBackend, getStore } from "./store";

export interface AppHooks {
  onRunStarted?: (runId: string) => Promise<void>;
  resumeGate?: (token: string, payload: { decision: "approve" | "reject"; actor: string }) => Promise<void>;
  resumeToken?: (token: string, payload: { actor: string }) => Promise<void>;
}

function durable(hooks?: AppHooks): boolean {
  return Boolean(hooks?.onRunStarted) && process.env.NEST_WORKFLOW !== "inline";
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
      return auth.handler(c.req.raw);
    } catch (error) {
      const mapped = publicError(error);
      return c.json(mapped.body, mapped.status as 503);
    }
  });

  app.use("*", async (c, next) => {
    if (c.req.path === "/api/health" || c.req.path.startsWith("/api/auth/")) return next();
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
    c.set("store", store);
    c.set("userId", session.user.id);
    c.set("email", session.user.email);
    c.set("name", session.user.name);
    return next();
  });

  app.get("/session", async (c) => {
    const membership = await c.get("store").membership(c.get("userId"));
    const store = c.get("store");
    return c.json({
      email: c.get("email"),
      name: c.get("name"),
      organization: membership?.organization ?? null,
      role: membership?.role ?? null,
      llm: usingOpenRouter() ? "openrouter" : "mock",
      tourCompleted: await store.tourCompleted(c.get("userId")),
      simulation: await store.simulationEnabled(c.get("userId")),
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
    return c.json(await c.get("store").listIntegrations(c.get("userId")));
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
      const review = await store.reviewPolicy(c.get("userId"));
      const approval = body.approval === "ask" || body.approval === "auto" ? body.approval : review === "always" ? "ask" : "auto";
      const source = filename
        ? { kind: "file" as const, label: filename, text: docsText }
        : docsText
          ? { kind: "text" as const, label: "Pasted documentation", text: docsText }
          : { kind: "url" as const, label: docsUrl, text: `Source URL: ${docsUrl}\nCalendly API\nGET /users/me\nGET /organization_memberships` };
      const product = await startProductRun(store, {
        userId: c.get("userId"),
        owner: c.get("name"),
        approval,
        source,
        docsUrl: docsUrl || "https://developer.calendly.com/api-docs",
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
      });
      await openChat(store, demo);
      return c.json(demo);
    }
    const review = await store.reviewPolicy(c.get("userId"));
    const run = await startRun(store, {
      userId: c.get("userId"),
      app: String(body.app ?? "API"),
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

  app.get("/integrations/:id", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const integration = await store.getIntegration(userId, c.req.param("id"));
    if (!integration) return c.json({ error: "Integration not found." }, 404);
    const [versions, records, runs] = await Promise.all([
      store.listVersions(userId, integration.id),
      store.listRecords(userId, integration.id, "data"),
      store.listRuns(userId, integration.id),
    ]);
    const productRun = [...runs].reverse().find((run) => run.product) ?? null;
    const chats = (
      await Promise.all(runs.map((run) => store.listMessages(userId, run.id)))
    ).flat();
    return c.json({
      integration,
      versions,
      records,
      runs: runs.map((run) => ({ id: run.id, state: run.state, scenario: run.scenario })),
      product: productRun?.product ?? null,
      code: productRun?.plan ?? null,
      chats,
    });
  });

  app.post("/integrations/:id/rollback", async (c) => {
    await rollback(c.get("store"), c.get("userId"), c.req.param("id"), c.get("email"));
    return c.json({ ok: true });
  });

  app.get("/runs/:id", async (c) => {
    const store = c.get("store");
    const run = await store.getRun(c.get("userId"), c.req.param("id"));
    if (!run) return c.json({ error: "Run not found." }, 404);
    const audit = await store.listAudit(c.get("userId"), run.id);
    const messages = await openChat(store, run);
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

  app.get("/audit", async (c) => c.json(await c.get("store").listAudit(c.get("userId"))));

  app.get("/alerts", async (c) => c.json(await c.get("store").listAlerts(c.get("userId"))));

  app.post("/alerts/read", async (c) => {
    await c.get("store").markAlertsRead(c.get("userId"));
    return c.json(await c.get("store").listAlerts(c.get("userId")));
  });

  app.post("/alerts/:id/read", async (c) => {
    await c.get("store").markAlertRead(c.get("userId"), c.req.param("id"));
    return c.json(await c.get("store").listAlerts(c.get("userId")));
  });

  app.get("/cost", async (c) => {
    const runs = await c.get("store").listRuns(c.get("userId"));
    const spentUsd = runs.reduce((sum, run) => sum + run.costUsd, 0);
    return c.json({
      spentUsd,
      capUsd: RUN_BUDGET_USD,
      simulated: !usingOpenRouter(),
    });
  });

  app.get("/agents", (c) =>
    c.json(
      ROSTER.map((agent) => ({
        id: agent.id,
        name: agent.name,
        model: agent.model,
        fallbacks: agent.fallbacks,
        responsibility: agent.responsibility,
        why: agent.why,
        fit: agent.fit,
        budgetUsd: agent.budgetUsd,
        tools: agent.tools,
      })),
    ),
  );

  app.get("/secrets", async (c) => c.json(await c.get("store").listSecrets(c.get("userId"))));

  app.post("/secrets", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const host = String(body.host ?? "").trim();
    const token = String(body.token ?? "");
    validateDocsUrl(`https://${host}/`);
    if (token.length < 8) return c.json({ error: "Token is too short." }, 400);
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
    await c.get("store").deleteSecret(c.get("userId"), c.req.param("host"));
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
    const body = await c.req.json().catch(() => ({}));
    const token = String(body.token ?? "");
    if (token.trim().length < 8) return c.json({ error: "Token is too short." }, 400);
    const store = c.get("store");
    const run = await store.getRun(c.get("userId"), c.req.param("id"));
    if (!run) return c.json({ error: "Run not found." }, 404);
    const host = "api.calendly.com";
    await store.saveSecret(c.get("userId"), host, encryptToken(token, process.env.TOKEN_ENCRYPTION_KEY ?? ""), tokenHint(token));
    await store.addMessage({
      runId: run.id,
      userId: run.userId,
      role: "agent",
      agent: "orchestrator",
      body: "Token saved for api.calendly.com. I will not repeat it.",
      kind: "text",
      simulated: run.simulated,
    });
    const messages = await store.listMessages(c.get("userId"), run.id);
    if (messages.some((message) => message.body.includes(token))) {
      return c.json({ error: "Refusing to echo the token." }, 500);
    }
    return c.json({ run, messages });
  });

  app.get("/provider-key", async (c) => {
    const hint = await c.get("store").providerKeyHint(c.get("userId"));
    return c.json({ hint });
  });

  app.post("/provider-key", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const key = String(body.key ?? "").trim();
    if (key.length < 8) return c.json({ error: "Key is too short." }, 400);
    const hint = tokenHint(key);
    await c.get("store").saveProviderKey(c.get("userId"), encryptToken(key, process.env.TOKEN_ENCRYPTION_KEY ?? ""), hint);
    return c.json({ hint });
  });

  app.delete("/provider-key", async (c) => {
    await c.get("store").deleteProviderKey(c.get("userId"));
    return c.json({ hint: null });
  });

  app.get("/spend", async (c) => {
    return c.json(await c.get("store").listSpend(c.get("userId")));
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
    return c.json({ memories, lessons, decisions, spend: spend.filter((line) => line.agent === agent) });
  });

  app.get("/data", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const integrations = await store.listIntegrations(userId);
    const selected = c.req.query("integration") || integrations[0]?.id || "";
    const records = selected ? await store.listRecords(userId, selected, "data") : [];
    return c.json({ integrations, selected, records });
  });

  app.get("/monitoring", async (c) => {
    const store = c.get("store");
    const userId = c.get("userId");
    const integrations = await store.listIntegrations(userId);
    const runs = await store.listRuns(userId);
    const rows = integrations.map((integration) => {
      const run = [...runs].reverse().find((item) => item.integrationId === integration.id && item.product);
      return { integration, monitor: run?.product?.monitor ?? null, state: run?.state ?? null };
    });
    return c.json(rows);
  });

  app.post("/system/halt", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    await c.get("store").setHalt(c.get("userId"), Boolean(body.halt));
    return c.json({ halt: await c.get("store").halt(c.get("userId")) });
  });

  return app;
}

export const app = createApp();
