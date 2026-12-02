import { Hono } from "hono";
import { ROSTER, advance, advanceUntilGate, decide, rollback, startRun } from "@nest/agents";
import type { Scenario, Store } from "@nest/db";
import {
  DOCS_MAX_CHARS,
  GatewayError,
  RUN_BUDGET_USD,
  validateDocsUrl,
} from "@nest/gateway";
import { verifyWorkEmail } from "./better";
import { getStore } from "./store";

const scenarios = new Set<Scenario>(["happy", "fix-loop", "qa-reject", "human-reject"]);

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(/;\s*/)) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index) === name) return decodeURIComponent(part.slice(index + 1));
  }
  return null;
}

function publicError(error: unknown): { body: { error: string; code?: string }; status: number } {
  if (error instanceof GatewayError) {
    const status = error.code === "halt" ? 409 : error.code === "not-found" ? 404 : 400;
    return { body: { error: error.message, code: error.code }, status };
  }
  return { body: { error: error instanceof Error ? error.message : "Request failed." }, status: 500 };
}

async function sessionOf(store: Store, cookieHeader: string | undefined) {
  const id = readCookie(cookieHeader, "nest_session");
  if (!id) return null;
  return store.readSession(id);
}

type Vars = { store: Store; email: string; name: string };

export function createApp() {
  const app = new Hono<{ Variables: Vars }>().basePath("/api");

  app.onError((error, c) => {
    const mapped = publicError(error);
    return c.json(mapped.body, mapped.status as 400 | 401 | 404 | 409 | 500);
  });

  app.get("/health", (c) => c.json({ ok: true, llm: process.env.LLM_MODE === "real" ? "openrouter" : "mock" }));

  app.post("/auth/sign-in", async (c) => {
    const store = await getStore();
    const body = await c.req.json().catch(() => ({}));
    const email = String(body.email ?? "").toLowerCase();
    const password = String(body.password ?? "");
    const user = await store.findUser(email);
    const accepted = user ? await verifyWorkEmail(email, password) : false;
    if (!user || !accepted) {
      return c.json({ error: "Email or password is wrong." }, 401);
    }
    const session = await store.createSession(user);
    c.header(
      "set-cookie",
      `nest_session=${encodeURIComponent(session.id)}; HttpOnly; Path=/; SameSite=Lax`,
    );
    return c.json({ email: session.email, name: session.name });
  });

  app.use("*", async (c, next) => {
    if (c.req.path === "/api/health" || c.req.path === "/api/auth/sign-in") return next();
    const store = await getStore();
    const session = await sessionOf(store, c.req.header("cookie"));
    if (!session) return c.json({ error: "Sign in required." }, 401);
    c.set("store", store);
    c.set("email", session.email);
    c.set("name", session.name);
    return next();
  });

  app.post("/auth/sign-out", async (c) => {
    const store = c.get("store");
    const id = readCookie(c.req.header("cookie"), "nest_session");
    if (id) await store.deleteSession(id);
    c.header("set-cookie", "nest_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax");
    return c.json({ ok: true });
  });

  app.get("/auth/session", (c) => c.json({ email: c.get("email"), name: c.get("name") }));

  app.get("/integrations", async (c) => {
    const store = c.get("store");
    const rows = await store.listIntegrations();
    return c.json({ integrations: rows });
  });

  app.post("/integrations", async (c) => {
    const store = c.get("store");
    const body = await c.req.json().catch(() => ({}));
    const docsUrl = String(body.docsUrl ?? "");
    validateDocsUrl(docsUrl);
    const docsBody = typeof body.docsBody === "string" ? body.docsBody : undefined;
    if (docsBody && docsBody.length > DOCS_MAX_CHARS) {
      throw new GatewayError(`Docs are ${docsBody.length} chars. Cap is ${DOCS_MAX_CHARS}.`, "docs-size");
    }
    const host = new URL(docsUrl).hostname;
    if (host !== "developer.calendly.com") {
      throw new GatewayError("This preview only registers the Calendly demo.", "host");
    }
    const scenario = scenarios.has(body.scenario) ? (body.scenario as Scenario) : "happy";
    const mode = body.mode === "manual" ? "manual" : "auto";
    const run = await startRun(store, {
      app: String(body.app ?? "Calendly"),
      docsUrl,
      scenario,
      mode,
      owner: String(c.get("name")),
    });
    const advanced = await advanceUntilGate(store, run.id, { docsBody });
    return c.json({ run: advanced }, 201);
  });

  app.get("/integrations/:id", async (c) => {
    const store = c.get("store");
    const integration = await store.getIntegration(c.req.param("id"));
    if (!integration) return c.json({ error: "Integration not found." }, 404);
    const versions = await store.listVersions(integration.id);
    const records = await store.listRecords(integration.id, "data");
    const runs = await store.listRuns(integration.id);
    return c.json({ integration, versions, records, runs });
  });

  app.post("/integrations/:id/rollback", async (c) => {
    const store = c.get("store");
    await rollback(store, c.req.param("id"), String(c.get("name")));
    const versions = await store.listVersions(c.req.param("id"));
    return c.json({ versions });
  });

  app.get("/runs/:id", async (c) => {
    const store = c.get("store");
    const run = await store.getRun(c.req.param("id"));
    if (!run) return c.json({ error: "Run not found." }, 404);
    const events = await store.listAudit(run.id);
    return c.json({ run, events });
  });

  app.post("/runs/:id/advance", async (c) => {
    const store = c.get("store");
    const body = await c.req.json().catch(() => ({}));
    const run = await advance(store, c.req.param("id"), {
      docsBody: typeof body.docsBody === "string" ? body.docsBody : undefined,
    });
    return c.json({ run });
  });

  app.post("/runs/:id/approve", async (c) => {
    const store = c.get("store");
    const body = await c.req.json().catch(() => ({}));
    const gate = body.gate === "G1" ? "G1" : body.gate === "G2" ? "G2" : null;
    const decision = body.decision === "reject" ? "reject" : body.decision === "approve" ? "approve" : null;
    if (!gate || !decision) throw new GatewayError("Approval needs a gate and a decision.", "gate");
    const run = await decide(store, c.req.param("id"), gate, decision, String(c.get("name")));
    return c.json({ run });
  });

  app.get("/audit", async (c) => {
    const store = c.get("store");
    const events = await store.listAudit(c.req.query("runId") ?? undefined);
    return c.json({ events });
  });

  app.get("/alerts", async (c) => {
    const store = c.get("store");
    return c.json({ alerts: await store.listAlerts() });
  });

  app.get("/cost", async (c) => {
    const store = c.get("store");
    const runs = await store.listRuns();
    const spentUsd = Math.round(runs.reduce((sum, run) => sum + run.costUsd, 0) * 10000) / 10000;
    return c.json({
      spentUsd,
      capUsd: RUN_BUDGET_USD,
      warn: spentUsd >= RUN_BUDGET_USD * 0.8,
      runs: runs.map((run) => ({ id: run.id, integrationId: run.integrationId, state: run.state, costUsd: run.costUsd })),
    });
  });

  app.get("/agents", (c) =>
    c.json({
      agents: ROSTER.map((agent) => ({
        id: agent.id,
        name: agent.name,
        model: agent.model,
        fallbacks: agent.fallbacks,
        responsibility: agent.responsibility,
        tools: agent.tools,
      })),
    }),
  );

  app.get("/system/flags", async (c) => {
    const store = c.get("store");
    return c.json({ halt: await store.halt() });
  });

  app.post("/system/halt", async (c) => {
    const store = c.get("store");
    const body = await c.req.json().catch(() => ({}));
    await store.setHalt(Boolean(body.halt));
    return c.json({ halt: await store.halt() });
  });

  return app;
}

export const app = createApp();
export type App = ReturnType<typeof createApp>;
