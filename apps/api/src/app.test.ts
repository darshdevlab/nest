import { encryptToken } from "@nest/gateway";
import { beforeEach, describe, expect, it } from "vitest";
import { app, latestQueryStat } from "./app";
import { resetAuth } from "./auth";
import { provisionCredential } from "./seed";
import { getBackend, resetBackend } from "./store";

beforeEach(() => {
  resetBackend();
  resetAuth();
});

async function signIn(email: string): Promise<string> {
  const { db } = await getBackend();
  await provisionCredential(db, { email, password: "correct-horse", name: "Ada Tester" });
  const response = await app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1:3210" },
    body: JSON.stringify({ email, password: "correct-horse" }),
  });
  expect(response.status).toBe(200);
  const setCookie = response.headers.getSetCookie?.() ?? [];
  return setCookie.map((cookie) => cookie.split(";")[0]).join("; ");
}

describe("api", () => {
  it("refuses public sign-up", async () => {
    const response = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:3210" },
      body: JSON.stringify({ email: "new@example.com", password: "correct-horse", name: "New" }),
    });
    expect(response.status).toBe(400);
  });

  it("signs in the seeded CloudEagle admin", async () => {
    process.env.SEED_ADMIN_EMAIL = "darsh.dave@cloudeagle.ai";
    process.env.SEED_ADMIN_PASSWORD = "darsh2210";
    process.env.SEED_ADMIN_NAME = "Darsh Dave";
    process.env.SEED_ADMIN_ORG = "CloudEagle";
    resetBackend();
    resetAuth();
    try {
      const health = await app.request("/api/health");
      expect(health.status).toBe(200);
      const response = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://127.0.0.1:3210" },
        body: JSON.stringify({ email: "darsh.dave@cloudeagle.ai", password: "darsh2210" }),
      });
      expect(response.status).toBe(200);
      const cookie = (response.headers.getSetCookie?.() ?? []).map((item) => item.split(";")[0]).join("; ");
      const session = await app.request("/api/session", { headers: { cookie } });
      expect(await session.json()).toMatchObject({
        email: "darsh.dave@cloudeagle.ai",
        name: "Darsh Dave",
        organization: "CloudEagle",
        role: "admin",
      });
    } finally {
      delete process.env.SEED_ADMIN_EMAIL;
      delete process.env.SEED_ADMIN_PASSWORD;
      delete process.env.SEED_ADMIN_NAME;
      delete process.env.SEED_ADMIN_ORG;
    }
  });

  it("requires a session and starts with an empty account", async () => {
    const anon = await app.request("/api/integrations");
    expect(anon.status).toBe(401);
    const cookie = await signIn(`ada-${Date.now()}@example.com`);
    const list = await app.request("/api/integrations", { headers: { cookie } });
    expect(list.status).toBe(200);
    const rows = (await list.json()) as Array<{ app: string; sample?: boolean }>;
    expect(rows.map((row) => row.app)).toEqual(["Demo API"]);
    expect(rows[0]?.sample).toBe(true);
    await app.request("/api/account/simulation", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    const live = await app.request("/api/integrations", { headers: { cookie } });
    expect(await live.json()).toEqual([]);
    const health = await app.request("/api/health");
    expect(await health.json()).toMatchObject({ llm: "mock", database: "pglite" });
  });

  it("signs out and ends the session", async () => {
    const cookie = await signIn(`out-${Date.now()}@example.com`);
    const response = await app.request("/api/auth/sign-out", {
      method: "POST",
      headers: { cookie, origin: "http://127.0.0.1:3210", "content-type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    const session = await app.request("/api/session", { headers: { cookie } });
    expect(session.status).toBe(401);
  });

  it("remembers the tour and the simulation toggle", async () => {
    const cookie = await signIn(`tour-${Date.now()}@example.com`);
    const before = await app.request("/api/session", { headers: { cookie } });
    expect(await before.json()).toMatchObject({ tourCompleted: false, simulation: true });
    const saved = await app.request("/api/account/tour", {
      method: "POST",
      headers: { cookie, origin: "http://127.0.0.1:3210", "content-type": "application/json" },
      body: JSON.stringify({ completed: true }),
    });
    expect(saved.status).toBe(200);
    const off = await app.request("/api/account/simulation", {
      method: "POST",
      headers: { cookie, origin: "http://127.0.0.1:3210", "content-type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    expect(off.status).toBe(200);
    const after = await app.request("/api/session", { headers: { cookie } });
    expect(await after.json()).toMatchObject({ tourCompleted: true, simulation: false });
  });

  it("rejects a wrong password", async () => {
    const email = `ada-${Date.now()}@example.com`;
    await signIn(email);
    const response = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:3210" },
      body: JSON.stringify({ email, password: "not-the-password" }),
    });
    expect(response.ok).toBe(false);
  });

  it("keeps one account from reading another", async () => {
    const first = await signIn(`one-${Date.now()}@example.com`);
    const second = await signIn(`two-${Date.now()}@example.com`);
    const created = await app.request("/api/integrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: first },
      body: JSON.stringify({
        docsUrl: "https://developer.calendly.com/api-docs",
        docsBody: "Calendly\nGET https://api.calendly.com/organization_memberships\n",
      }),
    });
    expect(created.status).toBe(200);
    const run = (await created.json()) as { id: string; state: string; integrationId: string };
    expect(run.state).toBe("G1");
    const hidden = await app.request(`/api/runs/${run.id}`, { headers: { cookie: second } });
    expect(hidden.status).toBe(404);
    const otherList = await app.request("/api/integrations", { headers: { cookie: second } });
    expect((await otherList.json()) as Array<{ app: string }>).toEqual([expect.objectContaining({ app: "Demo API", sample: true })]);
  });

  it("reseeds the Demo API sample onto the real pull request", async () => {
    const cookie = await signIn(`sample-${Date.now()}@example.com`);
    const list = await app.request("/api/integrations", { headers: { cookie } });
    const rows = (await list.json()) as Array<{ id: string; app: string }>;
    const demo = rows.find((row) => row.app === "Demo API");
    expect(demo).toBeTruthy();
    const detail = await app.request(`/api/integrations/${demo?.id}`, { headers: { cookie } });
    const body = await detail.json() as {
      product: { pr: { url: string; number: number; mergeSha: string; ciUrl: string }; commits: Array<{ id: string; url: string }> };
      alerts: Array<{ message: string }>;
      chats: Array<{ kind?: string; body: string }>;
    };
    expect(body.product.pr).toMatchObject({
      number: 1,
      url: "https://github.com/nest-integrations-demo/integrations/pull/1",
      mergeSha: "27b25526759fd541a732b9770d117cc9430006e9",
      ciUrl: "https://github.com/nest-integrations-demo/integrations/actions/runs/47067407362",
    });
    expect(body.product.commits.map((commit) => commit.id)).toEqual([
      "4cd831a55b5a04210e6adfa62ba3cc9fa619c06c",
      "851370d56dfd614f670818656a708ec3024136a9",
      "03aa4ca44b65b1c6d7386d24262605bb90db4d91",
      "f75cba2eed95797fb897816d5f05ff211f804885",
      "f64c1ebffc023a1e9d69c6896bbb5a7c98809581",
    ]);
    expect(JSON.stringify(body)).not.toContain("pull/12");
    expect(JSON.stringify(body)).not.toContain("a11ce001");
    expect(body.alerts.some((alert) => alert.message.includes("Pull request merged") && alert.message.includes("/pull/1"))).toBe(true);
    expect(body.alerts.some((alert) => /\bsample\b/i.test(alert.message))).toBe(false);
    const patches = JSON.stringify((body.product as { pr: { files?: Array<{ patch: string }> } }).pr.files ?? []);
    expect(patches).not.toMatch(/\bsample\b|Test mode|dummy/i);
    const card = body.chats.find((message) => message.kind === "credential");
    expect(card?.body).toContain("Workspace ID");
    const runId = (body as { runId?: string }).runId;
    const saved = await app.request(`/api/runs/${runId}/credential`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        fields: [
          { id: "api-key", label: "API key", value: "sample-live-key-9911" },
          { id: "workspace-id", label: "Workspace ID", value: "workspace-acme-42" },
        ],
      }),
    });
    expect(saved.status).toBe(200);
    const savedBody = JSON.stringify(await saved.json());
    expect(savedBody).not.toContain("sample-live-key-9911");
    expect(savedBody).not.toContain("workspace-acme-42");
    expect(savedBody).toContain("••••9911");
    expect(savedBody).toContain("••••e-42");
  });

  it("stores a customer token as ciphertext and never returns it", async () => {
    const cookie = await signIn(`token-${Date.now()}@example.com`);
    const saved = await app.request("/api/secrets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ host: "api.calendly.com", token: "pat-live-token" }),
    });
    expect(saved.status).toBe(200);
    const body = JSON.stringify(await saved.json());
    expect(body).not.toContain("pat-live-token");
    expect(body).toContain("••••");
    expect(body).not.toContain(encryptToken("pat-live-token", "different-key"));
  });

  it("refuses a private docs host and a missing encryption key is not required to sign up", async () => {
    const cookie = await signIn(`edge-${Date.now()}@example.com`);
    const blocked = await app.request("/api/integrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ docsUrl: "https://169.254.169.254/latest/meta-data" }),
    });
    expect(blocked.status).toBe(400);
    const localhost = await app.request("/api/integrations", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ docsUrl: "http://127.0.0.1/docs" }),
    });
    expect(localhost.status).toBe(400);
  });

  it("toggles the kill switch for the signed-in account", async () => {
    const cookie = await signIn(`halt-${Date.now()}@example.com`);
    const on = await app.request("/api/system/halt", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ halt: true }),
    });
    expect(await on.json()).toEqual({ halt: true });
  });

  it("starts on user review until the account switches to automatic", async () => {
    const cookie = await signIn(`review-${Date.now()}@example.com`);
    const initial = await app.request("/api/system/halt", { headers: { cookie } });
    expect(await initial.json()).toMatchObject({ halt: false, review: "always" });
    const always = await app.request("/api/system/review", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ review: "always" }),
    });
    expect(await always.json()).toEqual({ review: "always" });
  });

  it("accepts a product flow in test mode and rejects a bad document", async () => {
    const cookie = await signIn(`product-${Date.now()}@example.com`);
    const headers = { "content-type": "application/json", cookie };
    const missing = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({ flow: "product", approval: "auto" }),
    });
    expect(missing.status).toBe(400);
    expect((await missing.json()).error).toContain("Add a docs URL");
    const bad = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({ flow: "product", docsUrl: "not a url" }),
    });
    expect(bad.status).toBe(400);
    const unreachable = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({ flow: "product", docsUrl: "https://unreachable.example/docs" }),
    });
    expect(unreachable.status).toBe(400);
    expect((await unreachable.json()).error).toContain("could not be reached");
    const junk = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({ flow: "product", docsText: "{not json" }),
    });
    expect(junk.status).toBe(400);
    expect((await junk.json()).error).toContain("could not be parsed");
    const created = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({
        flow: "product",
        approval: "ask",
        name: "Calendly product",
        docsText: "Calendly API documentation for GET /users/me and memberships.",
      }),
    });
    expect(created.status).toBe(200);
    const run = (await created.json()) as { id: string; state: string; integrationId: string };
    expect(run.state).toBe("INTAKE");
    const ready = await app.request(`/api/runs/${run.id}/product`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "ready" }),
    });
    expect(ready.status).toBe(200);
    expect((await ready.json()).state).toBe("INTAKE");
    await app.request("/api/provider-key", {
      method: "POST",
      headers,
      body: JSON.stringify({ key: "sk-or-test-key-9911" }),
    });
    const readyAgain = await app.request(`/api/runs/${run.id}/product`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "ready" }),
    });
    expect(readyAgain.status).toBe(200);
    expect((await readyAgain.json()).state).toBe("NEEDS_TOKEN");
    const saved = await app.request(`/api/runs/${run.id}/credential`, {
      method: "POST",
      headers,
      body: JSON.stringify({ token: "calendly-key-9911" }),
    });
    expect(saved.status).toBe(200);
    expect((await saved.json()).run.state).toBe("G1");
    const planned = await app.request(`/api/runs/${run.id}/product`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "approve-plan" }),
    });
    expect(planned.status).toBe(200);
    expect((await planned.json()).state).toBe("NEEDS_GITHUB");
    const detail = await app.request(`/api/integrations/${run.integrationId}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const body = (await detail.json()) as { product: { trd: string }; runs: unknown[] };
    expect(body.product.trd).toContain("Safeguards");
    expect(body.runs).toHaveLength(1);
  });

  it("opens the same product chat in live mode and asks for the Settings key", async () => {
    const cookie = await signIn(`live-${Date.now()}@example.com`);
    const headers = { "content-type": "application/json", cookie };
    await app.request("/api/account/simulation", {
      method: "POST",
      headers,
      body: JSON.stringify({ enabled: false }),
    });
    const opened = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({ flow: "product", name: "Calendly live", docsUrl: "https://developer.calendly.com/api-docs" }),
    });
    expect(opened.status).toBe(200);
    const created = (await opened.json()) as { id: string; state: string };
    expect(created.state).toBe("INTAKE");
    const ready = await app.request(`/api/runs/${created.id}/product`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "ready" }),
    });
    expect(ready.status).toBe(200);
    const chat = await app.request(`/api/runs/${created.id}`, { headers: { cookie } });
    const body = (await chat.json()) as { messages: Array<{ body: string }> };
    expect(body.messages.some((message) => message.body.includes("Add an OpenRouter key in Settings"))).toBe(true);
    const live = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({ docsUrl: "https://developer.calendly.com/api-docs" }),
    });
    expect(live.status).toBe(200);
    expect((await live.json()).state).toBe("NEEDS_KEY");
  });

  it("reports a zero cost meter", async () => {
    const cookie = await signIn(`cost-${Date.now()}@example.com`);
    const cost = await app.request("/api/cost", { headers: { cookie } });
    expect(await cost.json()).toEqual({ spentUsd: 0, capUsd: 5, simulated: true });
  });

  it("keeps two names for one service, deletes one by name, and restores the sample", async () => {
    const cookie = await signIn(`names-${Date.now()}@example.com`);
    const headers = { "content-type": "application/json", cookie };
    const docs = "Calendly API documentation for GET /users/me and organization memberships.";
    const open = (name: string) =>
      app.request("/api/integrations", {
        method: "POST",
        headers,
        body: JSON.stringify({ flow: "product", approval: "ask", docsText: docs, name }),
      });
    const first = await open("Calendly sales");
    expect(first.status).toBe(200);
    const salesRun = (await first.json()) as { userId: string; integrationId: string };
    const second = await open("Calendly support");
    expect(second.status).toBe(200);
    const duplicate = await open("calendly sales");
    expect(duplicate.status).toBe(400);
    expect((await duplicate.json()).error).toContain("already in use");
    const { store } = await getBackend();
    await store.saveSecret(salesRun.userId, "api.calendly.com", "cipher", "••••cret");
    await store.saveSecret(salesRun.userId, "api.calendly.com#api-key", "cipher-key", "••••key1");
    const listed = (await (await app.request("/api/integrations", { headers: { cookie } })).json()) as Array<{
      id: string;
      app: string;
      name: string;
      sample?: boolean;
    }>;
    const sales = listed.find((row) => row.name === "Calendly sales");
    const support = listed.find((row) => row.name === "Calendly support");
    expect(sales?.app).toBe("Calendly");
    expect(support?.app).toBe("Calendly");
    const other = await signIn(`other-${Date.now()}@example.com`);
    const stolen = await app.request(`/api/integrations/${sales?.id}`, {
      method: "DELETE",
      headers: { cookie: other, "content-type": "application/json" },
      body: JSON.stringify({ name: "Calendly sales" }),
    });
    expect(stolen.status).toBe(404);
    const wrong = await app.request(`/api/integrations/${sales?.id}`, {
      method: "DELETE",
      headers,
      body: JSON.stringify({ name: "Calendly support" }),
    });
    expect(wrong.status).toBe(400);
    const removed = await app.request(`/api/integrations/${sales?.id}`, {
      method: "DELETE",
      headers,
      body: JSON.stringify({ name: "Calendly sales" }),
    });
    expect(removed.status).toBe(200);
    const after = (await (await app.request("/api/integrations", { headers: { cookie } })).json()) as Array<{
      id: string;
      name: string;
      sample?: boolean;
    }>;
    expect(after.some((row) => row.name === "Calendly sales")).toBe(false);
    expect(after.some((row) => row.name === "Calendly support")).toBe(true);
    const secrets = (await (await app.request("/api/secrets", { headers: { cookie } })).json()) as Array<{ host: string }>;
    expect(secrets.some((secret) => secret.host === "api.calendly.com")).toBe(true);
    const audit = (await (await app.request("/api/audit", { headers: { cookie } })).json()) as Array<{ decision: string }>;
    expect(audit.some((event) => event.decision.includes("Calendly sales"))).toBe(true);
    const alerts = (await (await app.request("/api/alerts", { headers: { cookie } })).json()) as Array<{ message: string }>;
    expect(alerts.some((alert) => alert.message.includes("Calendly sales"))).toBe(true);
    const demo = after.find((row) => row.sample);
    expect(demo?.name).toBe("Demo API");
    const gone = await app.request(`/api/integrations/${demo?.id}`, {
      method: "DELETE",
      headers,
      body: JSON.stringify({ name: "Demo API" }),
    });
    expect(gone.status).toBe(200);
    const hidden = (await (await app.request("/api/session", { headers: { cookie } })).json()) as { simulation: boolean };
    expect(hidden.simulation).toBe(true);
    const withoutSample = (await (await app.request("/api/integrations", { headers: { cookie } })).json()) as Array<{ sample?: boolean }>;
    expect(withoutSample.some((row) => row.sample)).toBe(false);
    const restore = await app.request("/api/sample/restore", { method: "POST", headers, body: "{}" });
    expect(restore.status).toBe(200);
    const back = (await (await app.request("/api/integrations", { headers: { cookie } })).json()) as Array<{ name: string; sample?: boolean }>;
    expect(back.some((row) => row.sample && row.name === "Demo API")).toBe(true);
    expect(back.some((row) => row.name === "Calendly support")).toBe(true);
  });

  it("keeps session reads small after the one time seed", async () => {
    const cookie = await signIn(`budget-${Date.now()}@example.com`);
    const warmed = await app.request("/api/session", { headers: { cookie } });
    expect(warmed.status).toBe(200);
    const again = await app.request("/api/session", { headers: { cookie } });
    expect(again.status).toBe(200);
    expect(latestQueryStat.queries).toBeGreaterThan(0);
    expect(latestQueryStat.queries).toBeLessThanOrEqual(6);
    expect(latestQueryStat.writes).toBe(0);
  });

  it("lets a Live integration reuse the Test key for the same vendor", async () => {
    const cookie = await signIn(`reuse-${Date.now()}@example.com`);
    const docs = {
      flow: "product",
      approval: "ask",
      docsUrl: "https://developer.calendly.com/api-docs",
      docsText: "Calendly API\nGET /users/me\nGET /organization_memberships",
    };
    const testCreated = await app.request("/api/integrations", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ ...docs, name: "Calendly" }),
    });
    expect(testCreated.status).toBe(200);
    const testRun = (await testCreated.json()) as { id: string; integrationId: string };
    const saved = await app.request(`/api/runs/${testRun.id}/credential`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ fields: [{ id: "api-key", label: "Calendly API key", value: "calendly-live-token-6LFA" }] }),
    });
    expect(saved.status).toBe(200);
    const savedBody = JSON.stringify(await saved.json());
    expect(savedBody).not.toContain("calendly-live-token-6LFA");
    await app.request("/api/account/simulation", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    const liveCreated = await app.request("/api/integrations", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ ...docs, name: "Calendly Live" }),
    });
    expect(liveCreated.status).toBe(200);
    const liveRun = (await liveCreated.json()) as { id: string; integrationId: string };
    expect(liveRun.integrationId).toBeTruthy();
    const detailResponse = await app.request(`/api/integrations/${liveRun.integrationId}`, { headers: { cookie } });
    expect(detailResponse.status).toBe(200);
    const detail = (await detailResponse.json()) as {
      savedCredential?: boolean;
      reusableKey?: { sourceName: string; hint: string } | null;
      error?: string;
    };
    expect(detail.savedCredential).toBe(false);
    expect(detail.reusableKey).toMatchObject({ sourceName: "Calendly", hint: "••••6LFA" });
    const reused = await app.request(`/api/integrations/${liveRun.integrationId}/reuse-key`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(reused.status).toBe(200);
    const reusedBody = JSON.stringify(await reused.json());
    expect(reusedBody).not.toContain("calendly-live-token-6LFA");
    expect(reusedBody).toContain("••••6LFA");
    const after = await (await app.request(`/api/integrations/${liveRun.integrationId}`, { headers: { cookie } })).json() as {
      savedCredential?: boolean;
      reusableKey?: { sourceName: string; hint: string } | null;
    };
    expect(after.savedCredential).toBe(true);
    expect(after.reusableKey).toBeNull();
  });
});

describe("revoke", () => {
  it("deletes a saved key, never returns it, and writes an audit line", async () => {
    const email = `revoke-${Date.now()}@example.com`;
    const { db, store } = await getBackend();
    await provisionCredential(db, { email, password: "correct-horse", name: "Ada Tester" });
    const response = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:3210" },
      body: JSON.stringify({ email, password: "correct-horse" }),
    });
    const { user } = (await response.json()) as { user: { id: string } };
    const cookie = (response.headers.getSetCookie?.() ?? []).map((item) => item.split(";")[0]).join("; ");
    const headers = { cookie, "content-type": "application/json", origin: "http://127.0.0.1:3210" };
    await store.saveSecret(user.id, "api.example.com", "cipher-text", "••••ab12");
    const before = (await (await app.request("/api/secrets", { headers: { cookie } })).json()) as Array<Record<string, unknown>>;
    expect(before).toContainEqual(expect.objectContaining({ host: "api.example.com", hint: "••••ab12" }));
    expect(JSON.stringify(before)).not.toContain("cipher-text");
    const removed = await app.request(`/api/secrets/${encodeURIComponent("api.example.com")}`, { method: "DELETE", headers });
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as Array<{ host: string }>).some((row) => row.host === "api.example.com")).toBe(false);
    const audit = (await (await app.request("/api/audit", { headers: { cookie } })).json()) as Array<{ tool: string | null; decision: string }>;
    expect(audit.some((row) => row.tool === "revoke_secret" && row.decision.includes("api.example.com"))).toBe(true);
  });
});
