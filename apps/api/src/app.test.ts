import { resetMemoryStore } from "@nest/db";
import { DOCS_MAX_CHARS } from "@nest/gateway";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";

const app = createApp();

async function signIn() {
  const response = await app.request("/api/auth/sign-in", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "darsh@acme.com", password: "password" }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers.get("set-cookie") ?? "";
  return cookie.split(";")[0] ?? "";
}

beforeEach(() => {
  resetMemoryStore();
});

describe("api", () => {
  it("rejects a route without a session", async () => {
    const response = await app.request("/api/integrations");
    expect(response.status).toBe(401);
  });

  it("rejects a wrong password", async () => {
    const response = await app.request("/api/auth/sign-in", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "darsh@acme.com", password: "nope" }),
    });
    expect(response.status).toBe(401);
  });

  it("lists the seeded integrations after sign-in", async () => {
    const cookie = await signIn();
    const response = await app.request("/api/integrations", { headers: { cookie } });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.integrations.map((row: { app: string }) => row.app)).toEqual([
      "Calendly",
      "Slack",
      "Salesforce",
      "Zoom",
    ]);
  });

  it("rejects an invalid docs URL and an oversized body", async () => {
    const cookie = await signIn();
    const headers = { cookie, "content-type": "application/json" };
    const bad = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({ docsUrl: "http://169.254.169.254/latest" }),
    });
    expect(bad.status).toBe(400);
    const foreign = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({ docsUrl: "https://example.com/docs" }),
    });
    expect(foreign.status).toBe(400);
    const huge = await app.request("/api/integrations", {
      method: "POST",
      headers,
      body: JSON.stringify({
        docsUrl: "https://developer.calendly.com/api-docs",
        docsBody: "a".repeat(DOCS_MAX_CHARS + 1),
      }),
    });
    expect(huge.status).toBe(400);
    const text = await huge.json();
    expect(text.code).toBe("docs-size");
  });

  it("runs Calendly to the production gate and publishes after approval", async () => {
    const cookie = await signIn();
    const created = await app.request("/api/integrations", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ docsUrl: "https://developer.calendly.com/api-docs", scenario: "happy" }),
    });
    expect(created.status).toBe(201);
    const { run } = await created.json();
    expect(run.state).toBe("G2");
    const approved = await app.request(`/api/runs/${run.id}/approve`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ gate: "G2", decision: "approve" }),
    });
    expect(approved.status).toBe(200);
    const live = await approved.json();
    expect(live.run.state).toBe("MONITOR");
    const detail = await app.request(`/api/integrations/${run.integrationId}`, { headers: { cookie } });
    const body = await detail.json();
    expect(body.records.some((record: { user: string }) => record.user === "ada@acme.com")).toBe(true);
    const rolled = await app.request(`/api/integrations/${run.integrationId}/rollback`, {
      method: "POST",
      headers: { cookie },
    });
    expect(rolled.status).toBe(200);
    const versions = await rolled.json();
    expect(versions.versions.some((version: { tag: string; active: boolean }) => version.tag === "v0" && version.active)).toBe(
      true,
    );
  });

  it("halts a manual run before approval", async () => {
    const cookie = await signIn();
    const created = await app.request("/api/integrations", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({
        docsUrl: "https://developer.calendly.com/api-docs",
        mode: "manual",
      }),
    });
    const { run } = await created.json();
    expect(run.state).toBe("G1");
    const halted = await app.request("/api/system/halt", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ halt: true }),
    });
    expect((await halted.json()).halt).toBe(true);
    const again = await app.request(`/api/runs/${run.id}/advance`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: "{}",
    });
    expect((await again.json()).run.state).toBe("HALTED");
  });

  it("returns the roster and the cost meter", async () => {
    const cookie = await signIn();
    const agents = await app.request("/api/agents", { headers: { cookie } });
    const body = await agents.json();
    expect(body.agents).toHaveLength(8);
    expect(body.agents.find((agent: { id: string }) => agent.id === "doc-reader").tools).toBe("none");
    const cost = await app.request("/api/cost", { headers: { cookie } });
    expect((await cost.json()).capUsd).toBe(5);
  });
});
