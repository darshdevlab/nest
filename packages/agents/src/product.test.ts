import { resetMemoryStore } from "@nest/db";
import { encryptToken } from "@nest/gateway";
import { afterEach, describe, expect, it, vi } from "vitest";
import { integrationSecretHost } from "./credentials";
import { GITHUB_PR_SECRET, adoptReusableVendorToken, continueAfterCredentials, decideProduct, prepareSandboxRetry, raiseBudgetHold, resolveGithubToken, sandboxFailureMessage, startProductRun } from "./product";

const publishIntegrationPullRequest = vi.fn();
const mergeIntegrationPullRequest = vi.fn();
const readPullRequestChecks = vi.fn();

vi.mock("./github", () => ({
  publishIntegrationPullRequest: (...args: unknown[]) => publishIntegrationPullRequest(...args),
  mergeIntegrationPullRequest: (...args: unknown[]) => mergeIntegrationPullRequest(...args),
  readPullRequestChecks: (...args: unknown[]) => readPullRequestChecks(...args),
  formatCheckSummary: (checks: Array<{ name: string; status: string }> = []) =>
    checks.map((check) => `${check.name} ${check.status === "pass" ? "passed" : check.status === "fail" ? "failed" : "is still running"}`).join(". ") + (checks.length ? "." : ""),
  INTEGRATIONS_REPO: "nest-integrations-demo/integrations",
}));

const userId = "user_test";
const source = {
  kind: "url" as const,
  label: "https://developer.calendly.com/api-docs",
  text: "Calendly API\nGET /users/me\nGET /organization_memberships",
};

async function saveKey(store: ReturnType<typeof resetMemoryStore>, integrationId: string) {
  await store.saveSecret(userId, integrationSecretHost(integrationId, "api-key"), "cipher", "••••9911");
}

async function saveProvider(store: ReturnType<typeof resetMemoryStore>) {
  await store.saveProviderKey(userId, "cipher", "••••9911");
}

describe("product flow", () => {
  it("asks for the documented key, then stops without inventing a pull request", async () => {
    const store = resetMemoryStore();
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    expect(started.state).toBe("INTAKE");
    expect(started.product?.gate).toBe("brief");
    const messages = await store.listMessages(userId, started.id);
    expect(messages.some((message) => message.kind === "pr")).toBe(false);
    const blocked = await decideProduct(store, started, "ready", "Tester");
    expect(blocked.state).toBe("INTAKE");
    expect((await store.listMessages(userId, blocked.id)).some((message) => message.body.includes("Add an OpenRouter key in Settings"))).toBe(true);
    await saveProvider(store);
    const waiting = await decideProduct(store, blocked, "ready", "Tester");
    expect(waiting.state).toBe("NEEDS_TOKEN");
    expect(waiting.product?.gate).toBe("credential");
    const asked = await store.listMessages(userId, waiting.id);
    expect(asked.some((message) => message.body.includes("Calendly API key, used to read users and memberships"))).toBe(true);
    expect(asked.some((message) => message.kind === "pr")).toBe(false);
    await saveKey(store, waiting.integrationId);
    const other = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly other",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    const otherReady = await decideProduct(store, other, "ready", "Tester");
    expect(otherReady.state).toBe("NEEDS_TOKEN");
    const { continueAfterCredentials } = await import("./product");
    const run = await continueAfterCredentials(store, waiting);
    expect(run.simulated).toBe(true);
    expect(run.state).toBe("NEEDS_GITHUB");
    expect(run.product?.gate).toBe("github");
    expect(run.product?.pr.url ?? null).toBeNull();
    expect(run.product?.trd).toContain("## Safeguards");
    const after = await store.listMessages(userId, run.id);
    expect(after.some((message) => message.body.includes("Waiting for GitHub access to open the pull request. Ask your admin to connect GitHub in Settings."))).toBe(true);
    expect(after.some((message) => message.body.includes("GITHUB_TOKEN"))).toBe(false);
    expect(run.product?.docApproval).toEqual({ trd: "Architect", hld: "Architect", lld: "Architect" });
    const names = (run.plan as { files: Array<{ name: string }> }).files.map((file) => file.name);
    expect(names).toEqual(
      expect.arrayContaining(["client.ts", "auth.ts", "users.ts", "usage.ts", "pagination.ts", "errors.ts", "logging.ts", "users.test.ts"]),
    );
    expect(run.product?.rows).toEqual([]);
    const alerts = await store.listAlerts(userId);
    expect(alerts.map((alert) => alert.kind)).toEqual(expect.arrayContaining(["plan"]));
    expect(alerts.map((alert) => alert.kind)).not.toEqual(expect.arrayContaining(["sync", "token"]));
  });

  it("creates a second Calendly integration when the name is different", async () => {
    const store = resetMemoryStore();
    const first = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    await decideProduct(store, first, "ready", "Tester");
    const second = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly support",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    expect(second.integrationId).not.toBe(first.integrationId);
    const rows = await store.listIntegrations(userId);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.app)).toEqual(["Calendly", "Calendly"]);
    expect(rows.map((row) => row.name).sort()).toEqual(["Calendly sales", "Calendly support"]);
    const messages = await store.listMessages(userId, second.id);
    expect(messages.some((message) => message.body.includes("Calendly support") && message.body.includes("four questions"))).toBe(true);
  });

  it("asks before the plan, the merge, and promotion", async () => {
    const store = resetMemoryStore();
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "ask",
      source,
      docsUrl: source.label,
    });
    expect(started.state).toBe("INTAKE");
    await saveProvider(store);
    await saveKey(store, started.integrationId);
    const run = await decideProduct(store, started, "ready", "Tester");
    expect(run.state).toBe("G1");
    expect(run.product?.rows).toEqual([]);
    expect(run.product?.docApproval).toBeNull();
    const planned = await decideProduct(store, run, "approve-plan", "Tester");
    expect(planned.state).toBe("NEEDS_GITHUB");
    expect(planned.product?.pr.url ?? null).toBeNull();
    expect(planned.product?.pr.branch).toBe("nest/calendly-sales-read");
    const told = await store.listMessages(userId, planned.id);
    expect(told.some((message) => message.body.includes("Waiting for GitHub access to open the pull request. Ask your admin to connect GitHub in Settings."))).toBe(true);
    expect(told.some((message) => message.body.includes("GITHUB_TOKEN"))).toBe(false);
    expect(planned.product?.rows).toEqual([]);
    const integration = await store.getIntegration(userId, planned.integrationId);
    expect(integration?.status).toBe("Waiting for GitHub");
  });

  it("keeps a rejected plan and a change request off production", async () => {
    const store = resetMemoryStore();
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "ask",
      source: { kind: "text", label: "Pasted documentation", text: source.text },
      docsUrl: source.label,
    });
    await saveProvider(store);
    await saveKey(store, started.integrationId);
    const run = await decideProduct(store, started, "ready", "Tester");
    const revised = await decideProduct(store, run, "request-changes", "Tester", "Also pull last active date");
    expect(revised.state).toBe("G1");
    expect(revised.product?.trd).toContain("Also pull last active date");
    expect(started.product?.planSteps.find((step) => step.agent === "devops")?.detail).toBe(
      "Read Calendly sales users and memberships on nest/calendly-sales-read. Merge when the gates pass.",
    );
    const rejected = await decideProduct(store, revised, "reject", "Tester");
    expect(rejected.state).toBe("NEEDS_HUMAN");
    expect(await store.listRecords(userId, rejected.integrationId, "data")).toEqual([]);
  });

  it("keeps a pasted API on its own docs", async () => {
    const store = resetMemoryStore();
    const widgets = {
      kind: "text" as const,
      label: "Pasted text",
      text: "Widgets API\nGET /v1/widgets\nAuth: Widgets API key on Authorization: Bearer.\n",
    };
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Audit8 Widgets",
      approval: "ask",
      source: widgets,
      docsUrl: "",
    });
    const integration = await store.getIntegration(userId, started.integrationId);
    const blob = [
      integration?.app,
      integration?.host,
      started.product?.trd,
      started.product?.hld,
      started.product?.lld,
      ...(await store.listMessages(userId, started.id)).map((message) => message.body),
    ].join("\n");
    expect(blob.toLowerCase()).not.toContain("calendly");
    expect(started.product?.trd).toContain("/v1/widgets");
    expect(started.product?.endpoints).toEqual([{ method: "GET", path: "/v1/widgets" }]);
    expect(integration?.app).toBe("Widgets");
  });

  it("pauses when an agent is over the plan and can resume", async () => {
    const store = resetMemoryStore();
    const run = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "ask",
      source,
      docsUrl: source.label,
    });
    const held = await raiseBudgetHold(store, run);
    expect(held.state).toBe("NEEDS_HUMAN");
    expect(held.budgetHold).toMatchObject({ agent: "developer", extraUsd: 0.22 });
    const messages = await store.listMessages(userId, held.id);
    expect(messages.some((message) => message.kind === "budget" && message.body.includes("0.22"))).toBe(true);
    const resumed = await decideProduct(store, held, "resume-budget", "Tester");
    expect(resumed.budgetHold).toBeNull();
    expect(resumed.state).toBe("INTAKE");
    const reduced = await decideProduct(store, resumed, "reduce-budget", "Tester");
    const after = await store.listMessages(userId, reduced.id);
    expect(after.some((message) => message.body.includes("free fallback"))).toBe(true);
  });

  it("reads Calendly docs that list GET https://api.calendly.com paths", async () => {
    const store = resetMemoryStore();
    const docsUrl = "https://developer.calendly.com/api-docs/4b402d5ab3edd-calendly-developer";
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "auto",
      source: { kind: "url", label: docsUrl, text: `Source URL: ${docsUrl}` },
      docsUrl,
    });
    expect(started.product?.trd).toBe("Docs have not been read yet.");
    const saved = await store.getIntegration(userId, started.integrationId);
    expect(saved?.docsUrl).toBe(docsUrl);
    await saveProvider(store);
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("4b402d5ab3edd")) {
        return new Response(
          '<html><head><link rel="alternate" type="text/markdown" href="https://developer.calendly.com/api-docs/overview/api/reference.md"></head><body>Introduction</body></html>',
          { status: 200, headers: { "content-type": "text/html" } },
        );
      }
      if (url.endsWith("/reference.md")) {
        return new Response("# Introduction", { status: 200, headers: { "content-type": "text/markdown" } });
      }
      if (url.endsWith("/llms.txt")) {
        return new Response(
          "- [Get current user](https://developer.calendly.com/api-docs/calendly-api/users/get-current-user.md): Users",
          { status: 200, headers: { "content-type": "text/plain" } },
        );
      }
      if (url.endsWith("get-current-user.md")) {
        return new Response("GET https://api.calendly.com/users/me\n", { status: 200, headers: { "content-type": "text/markdown" } });
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;
    try {
      const ready = await decideProduct(store, started, "ready", "Tester");
      expect(ready.state).toBe("NEEDS_TOKEN");
      expect(ready.product?.gate).toBe("credential");
      expect(ready.product?.source.text).toContain("GET https://api.calendly.com/users/me");
      expect(ready.product?.endpoints).toEqual([
        { method: "GET", path: "/users/me" },
        { method: "GET", path: "/organization_memberships" },
      ]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("says why a docs fetch failed instead of asking to paste blindly", async () => {
    const store = resetMemoryStore();
    const docsUrl = "https://developer.calendly.com/api-docs/missing";
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "auto",
      source: { kind: "url", label: docsUrl, text: `Source URL: ${docsUrl}` },
      docsUrl,
    });
    await saveProvider(store);
    const original = globalThis.fetch;
    globalThis.fetch = (async () => new Response("missing", { status: 404 })) as typeof fetch;
    try {
      const ready = await decideProduct(store, started, "ready", "Tester");
      expect(ready.state).toBe("INTAKE");
      expect(ready.product?.gate).toBe("brief");
      const bodies = (await store.listMessages(userId, ready.id)).map((message) => message.body).join("\n");
      expect(bodies).toContain("I could not read the docs at https://developer.calendly.com/api-docs/missing.");
      expect(bodies).toContain("The docs URL returned 404.");
      expect(bodies).not.toContain("I have not read that docs page yet");
    } finally {
      globalThis.fetch = original;
    }
  });

  it("stops a product run when the kill switch is on", async () => {
    const store = resetMemoryStore();
    await store.setHalt(userId, true);
    const run = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "auto",
      source,
      docsUrl: source.label,
    });
    expect(run.state).toBe("HALTED");
    expect(run.product?.rows).toEqual([]);
  });

  it("reuses a saved Keys-tab token instead of asking for a client id or a key per endpoint", async () => {
    const store = resetMemoryStore();
    const messy = {
      kind: "url" as const,
      label: "https://docs.github.com/en/rest",
      text: [
        "GitHub REST API",
        "Authenticate with a personal access token. You can also create an OAuth app with a client id and client secret.",
        "Each endpoint needs its own key.",
        "GET /user",
        "GET /orgs/{org}/members",
        "GET /repos/{owner}/{repo}",
      ].join("\n"),
    };
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Test GitHub",
      approval: "ask",
      source: messy,
      docsUrl: messy.label,
    });
    await saveProvider(store);
    await saveKey(store, started.integrationId);
    const ready = await decideProduct(store, started, "ready", "Tester");
    expect(ready.state).toBe("G1");
    expect(ready.product?.gate).toBe("plan");
    const bodies = (await store.listMessages(userId, ready.id)).map((message) => message.body).join("\n");
    expect(bodies).not.toContain("Client ID");
    expect(bodies).not.toContain("Needs an API token");
    expect(bodies).not.toContain("GET /user API key");
  });

  it("clears Needs an API token after the chat card saves a personal access token", async () => {
    const store = resetMemoryStore();
    const messy = {
      kind: "url" as const,
      label: "https://docs.github.com/en/rest",
      text: [
        "GitHub REST API",
        "Authenticate with a personal access token. You can also create an OAuth app with a client id and client secret.",
        "Each endpoint needs its own key.",
        "GET /user",
        "GET /orgs/{org}/members",
      ].join("\n"),
    };
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Test GitHub",
      approval: "ask",
      source: messy,
      docsUrl: messy.label,
    });
    await saveProvider(store);
    const waiting = await decideProduct(store, started, "ready", "Tester");
    expect(waiting.state).toBe("NEEDS_TOKEN");
    const asked = await store.listMessages(userId, waiting.id);
    const card = asked.find((message) => message.kind === "credential");
    expect(card).toBeTruthy();
    const parsed = JSON.parse(card!.body) as { fields: Array<{ id: string; label: string }> };
    expect(parsed.fields.map((field) => field.id)).toEqual(["personal-access-token"]);
    expect(asked.some((message) => message.body.includes("Client ID"))).toBe(false);
    await store.saveSecret(userId, integrationSecretHost(waiting.integrationId, "personal-access-token"), "cipher", "••••cYxC");
    const continued = await continueAfterCredentials(store, waiting);
    expect(continued.state).toBe("G1");
    expect(continued.product?.gate).toBe("plan");
  });
});

describe("GitHub token for Test pull requests", () => {
  const originalGithub = process.env.GITHUB_TOKEN;

  afterEach(() => {
    publishIntegrationPullRequest.mockReset();
    mergeIntegrationPullRequest.mockReset();
    readPullRequestChecks.mockReset();
    if (originalGithub === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = originalGithub;
  });

  function withoutServerToken() {
    delete process.env.GITHUB_TOKEN;
  }

  async function planReady(store: ReturnType<typeof resetMemoryStore>) {
    const started = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly sales",
      approval: "ask",
      source,
      docsUrl: source.label,
    });
    await saveProvider(store);
    await saveKey(store, started.integrationId);
    return decideProduct(store, started, "ready", "Tester");
  }

  async function saveGithub(store: ReturnType<typeof resetMemoryStore>, token = "ghp_settings_token_NQaz") {
    await store.saveSecret(
      userId,
      GITHUB_PR_SECRET,
      encryptToken(token, process.env.TOKEN_ENCRYPTION_KEY ?? ""),
      "••••NQaz",
    );
  }

  function mockOpen() {
    publishIntegrationPullRequest.mockResolvedValue({
      number: 8,
      url: "https://github.com/nest-integrations-demo/integrations/pull/8",
      sha: "abcdef1234567890",
      branch: "nest/calendly-sales-read",
    });
    readPullRequestChecks.mockResolvedValue({
      ciUrl: "https://github.com/nest-integrations-demo/integrations/actions",
      status: "pending",
      checks: [{ name: "Nest integrations", status: "pending" }],
    });
  }

  it("prefers the Settings token over a server token", async () => {
    const store = resetMemoryStore();
    await saveGithub(store, "ghp_settings_token_NQaz");
    process.env.GITHUB_TOKEN = "ghp_server_token_xxxx";
    const resolved = await resolveGithubToken(store, userId);
    expect(resolved).toBe("ghp_settings_token_NQaz");
  });

  it("opens a Test pull request with the Settings token and the repo workflow folder", async () => {
    const store = resetMemoryStore();
    await saveGithub(store);
    mockOpen();
    withoutServerToken();
    const planned = await planReady(store);
    const opened = await decideProduct(store, planned, "approve-plan", "Tester");
    expect(opened.state).toBe("MERGE");
    expect(opened.product?.pr.url).toBe("https://github.com/nest-integrations-demo/integrations/pull/8");
    expect(publishIntegrationPullRequest).toHaveBeenCalledTimes(1);
    const input = publishIntegrationPullRequest.mock.calls[0][0] as { token: string; files: Array<{ path: string }> };
    expect(input.token).toBe("ghp_settings_token_NQaz");
    expect(input.files.every((file) => file.path.startsWith("integrations/calendly-sales/"))).toBe(true);
    expect(input.files.some((file) => file.path.includes(".github/workflows"))).toBe(false);
  });

  it("does not merge a Test pull request while CI is pending or failed, and merges once it passes", async () => {
    const store = resetMemoryStore();
    await saveGithub(store);
    mockOpen();
    withoutServerToken();
    mergeIntegrationPullRequest.mockReset();
    mergeIntegrationPullRequest.mockResolvedValue({ sha: "fedcba9876543210" });
    const planned = await planReady(store);
    const opened = await decideProduct(store, planned, "approve-plan", "Tester");
    expect(opened.state).toBe("MERGE");
    const pending = await decideProduct(store, opened, "approve-merge", "Tester");
    expect(mergeIntegrationPullRequest).not.toHaveBeenCalled();
    expect(pending.state).toBe("MERGE");
    expect(pending.product?.pr.status).toBe("open");
    readPullRequestChecks.mockResolvedValue({
      ciUrl: "https://github.com/nest-integrations-demo/integrations/actions/runs/1",
      status: "fail",
      checks: [{ name: "Nest integrations", status: "fail" }],
    });
    const failed = await decideProduct(store, pending, "approve-merge", "Tester");
    expect(mergeIntegrationPullRequest).not.toHaveBeenCalled();
    expect(failed.state).toBe("NEEDS_HUMAN");
    readPullRequestChecks.mockResolvedValue({
      ciUrl: "https://github.com/nest-integrations-demo/integrations/actions/runs/2",
      status: "pass",
      checks: [{ name: "Nest integrations", status: "pass" }],
    });
    failed.state = "MERGE";
    failed.product!.gate = "merge";
    const merged = await decideProduct(store, failed, "approve-merge", "Tester");
    expect(mergeIntegrationPullRequest).toHaveBeenCalledTimes(1);
    expect(merged.product?.pr.status).toBe("merged");
    expect(merged.product?.pr.checks.every((check) => check.status === "pass")).toBe(true);
  });

  it("shows the GitHub error when a token is present but the push fails", async () => {
    const store = resetMemoryStore();
    await saveGithub(store);
    publishIntegrationPullRequest.mockRejectedValue(
      new Error("Refusing to allow a Personal Access Token to create or update a workflow without the workflow scope"),
    );
    withoutServerToken();
    const planned = await planReady(store);
    const blocked = await decideProduct(store, planned, "approve-plan", "Tester");
    expect(blocked.state).toBe("NEEDS_GITHUB");
    expect(blocked.product?.pr.url ?? null).toBeNull();
    const told = await store.listMessages(userId, blocked.id);
    expect(told.some((message) => message.body.includes("workflow scope"))).toBe(true);
    expect(told.some((message) => message.body.includes("Ask your admin to connect GitHub in Settings."))).toBe(false);
  });

  it("retries a Test run from Continue once the Settings token is saved", async () => {
    const store = resetMemoryStore();
    const planned = await planReady(store);
    const waiting = await decideProduct(store, planned, "approve-plan", "Tester");
    expect(waiting.state).toBe("NEEDS_GITHUB");
    expect(publishIntegrationPullRequest).not.toHaveBeenCalled();
    await saveGithub(store);
    mockOpen();
    withoutServerToken();
    const opened = await decideProduct(store, waiting, "ready", "Tester");
    expect(opened.state).toBe("MERGE");
    expect(opened.product?.pr.url).toBe("https://github.com/nest-integrations-demo/integrations/pull/8");
    expect(publishIntegrationPullRequest.mock.calls[0][0]).toMatchObject({ token: "ghp_settings_token_NQaz" });
  });

  it("copies the Test vendor key onto a Live integration without exposing the secret", async () => {
    const store = resetMemoryStore();
    const testing = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly",
      approval: "ask",
      source,
      docsUrl: source.label,
    });
    await store.saveSecret(userId, integrationSecretHost(testing.integrationId, "api-key"), "cipher-calendly-key", "••••6LFA");
    const live = await startProductRun(store, {
      userId,
      owner: "Tester",
      name: "Calendly Live",
      approval: "ask",
      source,
      docsUrl: source.label,
      live: true,
    });
    const adopted = await adoptReusableVendorToken(store, userId, live.integrationId);
    expect(adopted).toMatchObject({ sourceName: "Calendly", hint: "••••6LFA", ciphertext: "cipher-calendly-key" });
    expect(await store.readSecret(userId, integrationSecretHost(live.integrationId, "api-key"))).toBe("cipher-calendly-key");
    const hints = await store.listSecrets(userId);
    expect(JSON.stringify(hints)).toContain("••••6LFA");
    expect(JSON.stringify(hints)).not.toContain("cipher-calendly-key");
  });
});


describe("sandbox retry after a repair cap", () => {
  it("clears a stored 3-loop failure so Ready can re-run the current harness", () => {
    const state = {
      files: [{ name: "client.ts" }],
      contract: { ok: false, checks: [{ name: "Followed page 2", pass: false, detail: "page=2" }, { name: "Mapped users", pass: false, detail: "0 users" }], error: null },
      loops: 3,
    };
    expect(prepareSandboxRetry(state)).toBe(true);
    expect(state.loops).toBe(0);
    expect(state.contract).toBeUndefined();
  });

  it("does not reset a run that is still inside its repair budget", () => {
    const state = {
      files: [{ name: "client.ts" }],
      contract: { ok: false, checks: [{ name: "Followed page 2", pass: false, detail: "page=2" }], error: null },
      loops: 2,
    };
    expect(prepareSandboxRetry(state)).toBe(false);
    expect(state.loops).toBe(2);
    expect(state.contract).toBeTruthy();
  });

  it("includes the real check text instead of ending at a bare colon", () => {
    const bare = sandboxFailureMessage(3, [], { checks: [{ name: "Followed page 2", pass: false, detail: "page=2" }, { name: "Mapped users", pass: true, detail: "0 users" }], error: null });
    expect(bare).toBe("Sandbox tests still fail after 3 repair loops: Followed page 2 (page=2)");
    expect(bare.endsWith(":")).toBe(false);
    expect(sandboxFailureMessage(3, ["Followed page 2 (page=2)", "Mapped users (0 users)"])).toContain("Followed page 2 (page=2); Mapped users (0 users)");
    expect(sandboxFailureMessage(3, [])).toBe("Sandbox tests still fail after 3 repair loops: the last sandbox run reported failures without a detailed message.");
  });

  it("includes typecheck and vitest text even when the failures array is empty", () => {
    const message = sandboxFailureMessage(3, [], {
      checks: [
        { name: "Typecheck (tsc strict)", pass: false, detail: "gen/pagination.test.ts(7,69): error TS2339: Property 'url' does not exist on type 'URL | Request'." },
        { name: "Generated tests (vitest)", pass: false, detail: "TypeError: Base URL must be https://api.github.com" },
        { name: "Mapped users", pass: true, detail: "The read worked and no records were found." },
      ],
      error: null,
    });
    expect(message.startsWith("Sandbox tests still fail after 3 repair loops: ")).toBe(true);
    expect(message.endsWith(":")).toBe(false);
    expect(message).toContain("Typecheck (tsc strict)");
    expect(message).toContain("TS2339");
    expect(message).toContain("Base URL must be https://api.github.com");
  });

  it("uses saved tester failures when the in-memory list was cleared by a retry reset", () => {
    const message = sandboxFailureMessage(3, [], { checks: [], error: null }, [
      "Typecheck (tsc strict) (gen/client.test.ts(33,3): error TS1128: Declaration or statement expected)",
      "Generated tests (vitest) (Transform failed gen/client.test.ts:33:2: ERROR: Unexpected )",
    ]);
    expect(message).toContain("TS1128");
    expect(message).toContain("Unexpected )");
    expect(message.endsWith(":")).toBe(false);
  });
});
