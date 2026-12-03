import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

const email = process.env.SEED_ADMIN_EMAIL ?? "";
const password = process.env.SEED_ADMIN_PASSWORD ?? "";

test("the seeded admin signs in, and sign-up is gone", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in to Nest" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create one" })).toHaveCount(0);
  await expect(page.getByLabel("Work email")).toHaveValue("");
  await page.screenshot({ path: "/opt/cursor/artifacts/login-1440.png" });
  const missing = await page.request.get("/sign-up");
  expect(missing.status()).toBe(404);
  const blocked = await page.request.post("/api/auth/sign-up/email", {
    data: { email: "other@example.com", password: "correct-horse", name: "Other" },
  });
  expect(blocked.status()).toBe(400);

  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await expect(page.getByTestId("profile-menu")).toContainText("Darsh Dave");
  await expect(page.getByTestId("workspace")).toHaveText("CloudEagle · admin");
  await page.screenshot({ path: "/opt/cursor/artifacts/dashboard-1440.png" });
  await expect(page.getByTestId("ai-mode")).toHaveCount(0);
  await expect(page.getByText("Demo API")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-1440.png" });
  const skipTour = page.getByTestId("tour-skip");
  if (await skipTour.count()) await skipTour.click();
  await page.getByRole("link", { name: "Open" }).click();
  await page.getByTestId("canvas-tab-github").click();
  await expect(page.getByTestId("pr-link")).toHaveAttribute("href", /\/pull\/1$/);
  await expect(page.getByTestId("chat-pr-link")).toHaveAttribute("href", /\/pull\/1$/);
  await expect(page.getByTestId("ci-link")).toHaveAttribute("href", /actions\/runs\/47067407362$/);
  await expect(page.getByTestId("credential-card")).toContainText("API key");
  await expect(page.getByTestId("credential-card")).toContainText("Workspace ID");
  await expect(page.getByTestId("credential-add")).toHaveCount(0);
  await expect(page.getByTestId("pull-request").getByTestId("pr-history")).toContainText("Live");
  await expect(page.getByTestId("run-chat")).toContainText("Doc Reader");
  await expect(page.getByTestId("run-chat")).toContainText("Handoff to the Orchestrator");
  await expect(page.getByTestId("run-chat")).toContainText("Handoff from the Orchestrator");
  await page.goto("/integrations");

  await page.getByRole("link", { name: "Settings" }).first().click();
  await expect(page.getByText("No key saved")).toBeVisible();

  await page.getByRole("link", { name: "Integrations" }).first().click();
  await page.getByTestId("integrate-new").first().click();
  await page.waitForURL("**/new**");
  const create = page.locator("form").filter({ has: page.getByTestId("start-run") });
  await expect(create.getByTestId("integration-name")).toHaveValue("");
  await expect(create.getByTestId("approval-ask")).toBeChecked();
  await create.getByTestId("integration-name").fill("Calendly sales");
  await create.getByTestId("source-text").click();
  await create.getByTestId("docs-text").fill("Calendly API\nGET /users/me\nGET /organization_memberships\nBearer token.\n");
  await create.getByTestId("approval-auto").check();
  await create.getByTestId("start-run").click();
  await page.waitForURL("**/integrations/**");
  const calendlyUrl = page.url();
  await expect(page.getByTestId("run-chat")).toContainText("Ready to build", { timeout: 20_000 });
  await page.getByTestId("ready-to-build").click();
  await expect(page.getByTestId("run-chat")).toContainText("Add an OpenRouter key in Settings", { timeout: 20_000 });
  await expect(page.getByTestId("credential-input")).toHaveCount(0);
  await page.getByRole("link", { name: "Settings" }).first().click();
  const providerEarly = page.locator("[data-tour=token]");
  await providerEarly.getByLabel("OpenRouter API key").fill("sk-or-test-key-1234");
  await providerEarly.getByRole("button", { name: "Save", exact: true }).click();
  await expect(providerEarly.getByTestId("provider-key-hint")).toHaveText("••••1234");
  await page.goto(calendlyUrl);
  await page.getByTestId("ready-to-build").click();
  await expect(page.getByTestId("run-chat")).toContainText("used to read users and memberships", { timeout: 20_000 });
  await page.getByTestId("credential-input").fill("calendly-vendor-9911");
  await page.getByTestId("credential-save").click();
  await expect(page.getByTestId("run-chat")).toContainText("Waiting for GitHub access to open the pull request. Ask your admin to connect GitHub in Settings.", { timeout: 20_000 });
  await expect(page.getByTestId("run-chat")).not.toContainText("GITHUB_TOKEN");
  await expect(page.getByTestId("canvas-tab-documents")).toBeVisible();
  await page.getByTestId("canvas-tab-documents").click();
  await expect(page.getByTestId("trd")).toContainText("Safeguards");
  await page.getByTestId("canvas-tab-github").click();
  await expect(page.getByTestId("pull-request")).not.toContainText("Demo API");
  await page.getByTestId("integrate-new").first().click();
  await page.waitForURL("**/new**");
  const second = page.locator("form").filter({ has: page.getByTestId("start-run") });
  await expect(second.getByTestId("integration-name")).toHaveValue("");
  await expect(second.getByLabel("API docs URL")).toHaveValue("");
  await expect(page.getByText("ada@acme.com")).toHaveCount(0);
  await expect(page.locator("header:visible").getByTestId("notification-count")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/run-g1.png" });

  await page.getByRole("link", { name: "Settings" }).first().click();
  const provider = page.locator("[data-tour=token]");
  await expect(provider.getByTestId("provider-key-hint")).toHaveText("••••1234");
  await page.locator("header:visible").getByTestId("theme-toggle").click();
  await page.screenshot({ path: "/opt/cursor/artifacts/settings-dark.png" });
});

test("sign-in, kill switch, and layouts from 375 to 3840", async ({ page }) => {
  await page.goto("/");
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await page.getByRole("link", { name: "Audit & spend" }).first().click();
  await expect(page.getByTestId("kill-switch")).toHaveCount(0);
  await expect(page.getByTestId("spend-total")).toBeVisible();
  await expect(page.getByTestId("cost-meter")).toContainText("$2.50");
  await page.screenshot({ path: "/opt/cursor/artifacts/kill-switch.png" });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.screenshot({ path: "/opt/cursor/artifacts/login-375.png" });
  const again = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await again.getByLabel("Work email").fill(email);
  await again.getByLabel("Password").fill(password);
  await again.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-375.png" });

  await page.setViewportSize({ width: 3840, height: 2160 });
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-3840.png" });
  await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
});

test("sign out from the sidebar returns to login", async ({ page }) => {
  async function signIn() {
    await page.goto("/");
    const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
    await signin.getByLabel("Work email").fill(email);
    await signin.getByLabel("Password").fill(password);
    await signin.getByTestId("sign-in").click();
    await page.waitForURL("**/integrations");
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn();
  const footer = page.getByTestId("profile-menu");
  await expect(footer).toContainText("Darsh Dave");
  await expect(footer).not.toContainText(email);
  await expect(footer).toContainText("CloudEagle · admin");
  await expect(page.getByTestId("account-menu")).toHaveCount(0);
  await expect(page.getByTestId("profile-menu-panel")).toHaveCount(0);
  await expect(page.getByTestId("take-tour")).toBeVisible();
  await expect(page.getByTestId("sign-out")).toBeVisible();
  await expect(page).toHaveURL(/\/integrations$/);

  const signedOut = page.waitForResponse(
    (response) => response.url().includes("/api/auth/sign-out") && response.request().method() === "POST",
  );
  await page.getByTestId("sign-out").click();
  const signedOutResponse = await signedOut;
  expect(signedOutResponse.status()).toBe(200);
  expect(signedOutResponse.request().postData()).toBe("{}");
  await expect(page.getByRole("heading", { name: "Sign in to Nest" })).toBeVisible();
  await expect(page).toHaveURL("/");

  await page.goto("/integrations");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Sign in to Nest" })).toBeVisible();
  await page.goto("/settings");
  await expect(page).toHaveURL("/");
  const session = await page.request.get("/api/session");
  expect(session.status()).toBe(401);

  await page.setViewportSize({ width: 375, height: 812 });
  await signIn();
  await page.getByTestId("nav-menu").click();
  const drawer = page.getByTestId("nav-drawer");
  await expect(drawer.getByTestId("profile-menu")).toContainText("Darsh Dave");
  await expect(drawer.getByTestId("profile-menu")).not.toContainText(email);
  await expect(drawer.getByTestId("take-tour")).toBeVisible();
  await expect(drawer.getByTestId("sign-out")).toBeVisible();
  await drawer.getByTestId("sign-out").click();
  await expect(page.getByRole("heading", { name: "Sign in to Nest" })).toBeVisible();
  await page.goto("/runs/missing");
  await expect(page).toHaveURL("/");
});

test("test mode toggles off, survives reload, and toggles on", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await expect(page.getByTestId("test-mode-state")).toHaveText("Test");
  await expect(page.getByTestId("test-mode-badge")).toBeVisible();
  await expect(page.locator("[data-mode=test]")).toBeVisible();
  await expect(page.locator("header:visible").getByTestId("test-mode-pill")).toHaveCount(0);

  await page.getByTestId("mode-live").click();
  await page.getByTestId("confirm-live").click();
  await expect(page.getByTestId("test-mode-state")).toHaveText("Live");
  await expect(page.locator("[data-mode=live]")).toBeVisible();
  await expect(page.getByText("Demo API")).toHaveCount(0);
  await expect(page.getByTestId("test-mode-badge")).toHaveCount(0);
  await expect(page.getByTestId("live-mode-hint")).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId("test-mode-state")).toHaveText("Live");

  await page.goto("/settings");
  await expect(page.getByTestId("run-cap")).toHaveValue("2.50");
  await expect(page.getByTestId("test-mode-state")).toHaveText("Live");
  await page.getByTestId("mode-test").click();
  await page.getByTestId("confirm-test").click();
  await expect(page.getByTestId("test-mode-state")).toHaveText("Test");
});

test("the tour and a simulated gate failure", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await page.request.post("/api/account/tour", { data: { completed: false } });
  await page.reload();
  await expect(page.getByTestId("tour-title")).toHaveText("Integrations");
  await expect(page.getByTestId("tour-progress")).toHaveText("Step 1 of 9");
  await expect(page.getByTestId("tour-highlight")).toBeVisible();
  await page.getByTestId("tour-next").click();
  await expect(page.getByTestId("tour-title")).toHaveText("Integration chat");
  await page.getByTestId("tour-next").click();
  await expect(page.getByTestId("tour-title")).toHaveText("Data");
  await expect(page).toHaveURL(/\/data$/);
  await page.getByTestId("tour-back").click();
  await expect(page.getByTestId("tour-title")).toHaveText("Integration chat");
  await page.getByTestId("tour-skip").click();
  await expect(page.getByTestId("tour")).toHaveCount(0);

  await page.goto("/integrations");
  await expect(page.getByTestId("tour")).toHaveCount(0);
  await page.getByTestId("take-tour").click();
  await expect(page.getByTestId("tour-title")).toHaveText("Integrations");
  await page.getByTestId("tour-skip").click();

  await page.goto("/army");
  await expect(page.getByRole("heading", { name: "Doc Reader" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Doc Reader agent" })).toBeVisible();
  await page.getByTestId("agent-card-developer").click();
  await expect(page.getByTestId("agent-modal")).toContainText("Model and why");
  await expect(page.getByTestId("harness-prompt")).toContainText("You are the Developer agent in Nest");
  await expect(page.getByTestId("harness-tools")).toContainText("No agent has function calling");
  await expect(page.getByTestId("harness-connections")).toContainText("Nest uses no MCP servers");
  await page.getByTestId("agent-close").click();
  await expect(page.getByTestId("agent-modal")).toHaveCount(0);
  const armyCard = (name: string) =>
    page.locator(".rounded-2xl").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(armyCard("Orchestrator")).toContainText("No model call yet");
  await expect(armyCard("Doc Reader")).toContainText("No model call yet");
  await expect(armyCard("Orchestrator")).toContainText("openai/gpt-6.1-terra");
  await expect(armyCard("Monitor")).toContainText("No model call yet");

  await page.getByTestId("army-tab-guardrails").click();
  await expect(page.getByTestId("army-guardrails")).toContainText("Enforced on Live runs");
  await expect(page.getByTestId("army-guardrails")).toContainText("Not implemented");
  await page.getByTestId("army-tab-connections").click();
  await expect(page.getByTestId("army-connections")).toContainText("Vercel Sandbox");

  const session = await page.request.get("/api/session");
  if (!(await session.json()).simulation) {
    const enabled = await page.request.post("/api/account/simulation", { data: { enabled: true } });
    expect(enabled.ok()).toBeTruthy();
  }

  const halt = await page.request.get("/api/system/halt");
  expect(halt.ok()).toBeTruthy();
  if ((await halt.json()).halt) {
    const cleared = await page.request.post("/api/system/halt", { data: { halt: false } });
    expect(cleared.ok()).toBeTruthy();
    expect((await cleared.json()).halt).toBe(false);
  }

  const gated = await page.request.post("/api/integrations", {
    data: { scenario: "demo-gate", docsUrl: "https://developer.calendly.com/api-docs" },
  });
  expect(gated.ok()).toBeTruthy();
  const gatedRun = (await gated.json()) as { id: string };
  await page.goto(`/runs/${gatedRun.id}`);
  await expect(page.getByTestId("test-mode-state")).toHaveText("Test");
  await expect(page.getByTestId("run-state")).toHaveText("Waiting to promote");
  await expect(page.getByTestId("guardrail-spend")).toContainText("Needs a person");
  await expect(page.getByText("Generated output")).toBeVisible();
  await expect(page.getByTestId("run-timeline")).toContainText("orchestrator");
  await expect(page.getByTestId("run-timeline").getByRole("img", { name: "Orchestrator agent" }).first()).toBeVisible();
  await page.getByTestId("approve-g2").click();
  await expect(page.getByTestId("run-state")).toHaveText("Watching production");
  await expect(page.getByTestId("guardrail-spend")).toContainText("Passed");
});

test("a simulated run chats, takes a change, and declines an off-topic question", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  const skip = page.getByTestId("tour-skip");
  if (await skip.isVisible()) await skip.click();
  const session = await page.request.get("/api/session");
  if (!(await session.json()).simulation) {
    const enabled = await page.request.post("/api/account/simulation", { data: { enabled: true } });
    expect(enabled.ok()).toBeTruthy();
  }
  const happy = await page.request.post("/api/integrations", {
    data: { scenario: "demo-happy", docsUrl: "https://developer.calendly.com/api-docs" },
  });
  expect(happy.ok()).toBeTruthy();
  const happyRun = (await happy.json()) as { id: string };
  await page.goto(`/runs/${happyRun.id}`);
  const chat = page.getByTestId("run-chat");
  await expect(chat).toContainText("Which endpoints should I sync");
  await page.getByTestId("chat-input").fill("Sync GET /users/me");
  await page.getByTestId("chat-send").click();
  await expect(chat).toContainText("I will sync /users/me. Only that read leaves the sandbox.");
  await page.getByTestId("chat-input").fill("also pull last active date");
  await page.getByTestId("chat-send").click();
  await expect(chat).toContainText("Developer will pull last active date");
  await expect(page.getByTestId("run-timeline")).toContainText("Pull last active date into the client.");
  await page.getByTestId("chat-input").fill("What is the weather today?");
  await page.getByTestId("chat-send").click();
  await expect(chat).toContainText("outside this integration");
});

async function dismissTour(page: import("@playwright/test").Page) {
  const skip = page.getByTestId("tour-skip");
  const appeared = await skip.waitFor({ state: "visible", timeout: 2500 }).then(() => true).catch(() => false);
  if (!appeared) return;
  await skip.click();
  await expect(page.getByTestId("tour")).toHaveCount(0);
}

async function signInAdmin(page: import("@playwright/test").Page) {
  await page.goto("/");
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await dismissTour(page);
  const secrets = await page.request.get("/api/secrets");
  const saved = (await secrets.json()) as Array<{ host: string }>;
  for (const secret of saved) {
    await page.request.delete(`/api/secrets/${encodeURIComponent(secret.host)}`);
  }
}

test("ask mode pauses for the plan, the merge, and promotion", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAdmin(page);
  const halt = await page.request.get("/api/system/halt");
  if ((await halt.json()).halt) {
    await page.request.post("/api/system/halt", { data: { halt: false } });
  }
  const session = await page.request.get("/api/session");
  if (!(await session.json()).simulation) {
    await page.request.post("/api/account/simulation", { data: { enabled: true } });
  }
  await page.goto("/new");
  const create = page.locator("form").filter({ has: page.getByTestId("start-run") });
  await create.getByTestId("integration-name").fill("Calendly ask");
  await create.getByTestId("source-text").click();
  await create.getByTestId("docs-text").fill("Calendly API documentation for GET /users/me and organization memberships.");
  await create.getByTestId("approval-ask").check();
  await create.getByTestId("start-run").click();
  await page.waitForURL("**/integrations/**");
  await dismissTour(page);
  await expect(page.getByTestId("run-chat")).toContainText("four questions");
  await page.getByTestId("ready-to-build").click();
  await expect(page.getByTestId("run-state")).toHaveText("Needs an API token");
  await page.getByTestId("credential-input").fill("calendly-pat-secret-value");
  await page.getByTestId("credential-save").click();
  await expect(page.getByTestId("run-chat")).toContainText("Token saved");
  await expect(page.getByText("calendly-pat-secret-value")).toHaveCount(0);
  await expect(page.getByTestId("run-state")).toHaveText("Waiting for spec review", { timeout: 20_000 });
  await page.getByTestId("change-note").fill("Also pull last active date");
  await page.getByTestId("request-changes").click();
  await page.getByTestId("canvas-tab-documents").click();
  await expect(page.getByTestId("trd")).toContainText("Also pull last active date");
  await expect(page.getByTestId("run-chat")).toContainText("Also pull last active date");
  await page.getByTestId("approve-plan").click();
  await expect(page.getByTestId("run-chat")).toContainText("Waiting for GitHub access to open the pull request", { timeout: 20_000 });
  await expect(page.getByTestId("run-state")).not.toHaveText("Waiting for spec review");
  await page.getByTestId("canvas-tab-github").click();
  await expect(page.getByTestId("pull-request")).not.toContainText("Demo API");
  await expect(page.getByTestId("pull-request")).not.toContainText("#1");
});

test("a file upload and the error states stay on the form", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAdmin(page);
  await page.goto("/new");
  const skip = page.getByTestId("tour-skip");
  if (await skip.isVisible()) await skip.click();
  const create = page.locator("form").filter({ has: page.getByTestId("start-run") });
  await create.getByTestId("integration-name").fill("Calendly file");
  await create.getByLabel("API docs URL").fill("notaurl");
  await create.getByTestId("start-run").click();
  await expect(page.getByTestId("form-error")).toBeVisible();

  await create.getByLabel("API docs URL").fill("https://unreachable.example/docs");
  await create.getByTestId("start-run").click();
  await expect(page.getByTestId("form-error")).toContainText("could not be reached");

  await create.getByTestId("source-text").click();
  await create.getByTestId("docs-text").fill("{not json, this document cannot be parsed at all}");
  await create.getByTestId("start-run").click();
  await expect(page.getByTestId("form-error")).toContainText("could not be parsed");

  await create.getByTestId("source-file").click();
  await create.getByTestId("docs-file").setInputFiles({
    name: "calendly.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Calendly\nGET /users/me\nGET /organization_memberships\nRead only memberships and the current user.\n"),
  });
  await expect(create.getByText("calendly.md")).toBeVisible();
  await create.getByTestId("approval-auto").check();
  await create.getByTestId("start-run").click();
  await page.waitForURL("**/integrations/**");
  await dismissTour(page);
  await page.getByTestId("ready-to-build").click();
  await expect(page.getByTestId("run-chat")).toContainText("Paste", { timeout: 20_000 });
  await page.getByTestId("credential-input").fill("calendly-file-key");
  await page.getByTestId("credential-save").click();
  await expect(page.getByTestId("run-chat")).toContainText("Waiting for GitHub access to open the pull request", { timeout: 20_000 });
  await page.getByTestId("canvas-tab-documents").click();
  await expect(page.getByTestId("docs-panel")).toContainText("calendly.md");
  await page.getByRole("link", { name: "Monitoring" }).first().click();
  await expect(page.getByTestId("monitoring-page")).toBeVisible();
});

test("live mode without a key stops and asks for one", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAdmin(page);
  await page.request.delete("/api/provider-key");
  await page.request.post("/api/account/simulation", { data: { enabled: false } });
  await page.goto("/new");
  const create = page.locator("form").filter({ has: page.getByTestId("start-run") });
  await create.getByTestId("integration-name").fill("Calendly live");
  await create.getByLabel("API docs URL").fill("https://developer.calendly.com/api-docs");
  await create.getByTestId("start-run").click();
  await page.waitForURL("**/integrations/**");
  await page.getByTestId("ready-to-build").click();
  await expect(page.getByTestId("run-chat")).toContainText("Add an OpenRouter key in Settings", { timeout: 20_000 });
  await expect(page.getByTestId("ai-mode")).toHaveCount(0);
  await page.request.post("/api/account/simulation", { data: { enabled: true } });
});

test("infra shows the platform instead of a second integration list", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAdmin(page);
  await page.goto("/infra");
  await expect(page.getByTestId("infra-page")).toContainText("Neon");
  await expect(page.getByTestId("infra-page")).toContainText("Vercel");
  await expect(page.getByTestId("infra-card")).toHaveCount(0);
});

test("mobile width does not overflow and sign-in shows a pending state", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/sign-in/email", async (route) => {
    await held;
    await route.continue().catch(() => undefined);
  });
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await expect(signin.getByTestId("sign-in")).toHaveText("Signing in");
  release();
  await page.waitForURL("**/integrations");
  await page.unroute("**/api/auth/sign-in/email");
  const skip = page.getByTestId("tour-skip");
  if (await skip.isVisible()) await skip.click();
  await page.goto("/new");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  expect(overflow).toBe(true);
});

test("a wrong password shows an error", async ({ page }) => {
  await page.goto("/");
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill("not-the-password");
  await signin.getByTestId("sign-in").click();
  await expect(page.getByTestId("sign-in-error")).toBeVisible();
  await expect(page.getByTestId("sign-in")).toHaveText("Sign in");
});

test("email and password is the only sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Continue with SSO" })).toHaveCount(0);
  await expect(page.getByText("SSO is not configured.")).toHaveCount(0);
  await expect(page.getByTestId("sign-in")).toBeVisible();
  await expect(page).toHaveURL("/");
});
