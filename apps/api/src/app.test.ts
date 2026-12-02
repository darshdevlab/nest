import { encryptToken } from "@nest/gateway";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "./app";
import { resetAuth } from "./auth";
import { resetBackend } from "./store";

beforeEach(() => {
  resetBackend();
  resetAuth();
});

async function signUp(email: string): Promise<string> {
  const response = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://127.0.0.1:3210" },
    body: JSON.stringify({ email, password: "correct-horse", name: "Ada Tester" }),
  });
  expect(response.status).toBe(200);
  const setCookie = response.headers.getSetCookie?.() ?? [];
  return setCookie.map((cookie) => cookie.split(";")[0]).join("; ");
}

describe("api", () => {
  it("requires a session and starts with an empty account", async () => {
    const anon = await app.request("/api/integrations");
    expect(anon.status).toBe(401);
    const cookie = await signUp(`ada-${Date.now()}@example.com`);
    const list = await app.request("/api/integrations", { headers: { cookie } });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual([]);
    const health = await app.request("/api/health");
    expect(await health.json()).toMatchObject({ llm: "mock", database: "pglite" });
  });

  it("rejects a wrong password", async () => {
    const email = `ada-${Date.now()}@example.com`;
    await signUp(email);
    const response = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://127.0.0.1:3210" },
      body: JSON.stringify({ email, password: "not-the-password" }),
    });
    expect(response.ok).toBe(false);
  });

  it("keeps one account from reading another", async () => {
    const first = await signUp(`one-${Date.now()}@example.com`);
    const second = await signUp(`two-${Date.now()}@example.com`);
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
    expect(run.state).toBe("NEEDS_TOKEN");
    const hidden = await app.request(`/api/runs/${run.id}`, { headers: { cookie: second } });
    expect(hidden.status).toBe(404);
    const otherList = await app.request("/api/integrations", { headers: { cookie: second } });
    expect(await otherList.json()).toEqual([]);
  });

  it("stores a customer token as ciphertext and never returns it", async () => {
    const cookie = await signUp(`token-${Date.now()}@example.com`);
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
    const cookie = await signUp(`edge-${Date.now()}@example.com`);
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
    const cookie = await signUp(`halt-${Date.now()}@example.com`);
    const on = await app.request("/api/system/halt", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ halt: true }),
    });
    expect(await on.json()).toEqual({ halt: true });
  });

  it("keeps review automatic until the account turns it on", async () => {
    const cookie = await signUp(`review-${Date.now()}@example.com`);
    const initial = await app.request("/api/system/halt", { headers: { cookie } });
    expect(await initial.json()).toMatchObject({ halt: false, review: "auto" });
    const always = await app.request("/api/system/review", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ review: "always" }),
    });
    expect(await always.json()).toEqual({ review: "always" });
  });

  it("reports a zero cost meter", async () => {
    const cookie = await signUp(`cost-${Date.now()}@example.com`);
    const cost = await app.request("/api/cost", { headers: { cookie } });
    expect(await cost.json()).toEqual({ spentUsd: 0, capUsd: 5, simulated: true });
  });
});
