import { expect, test } from "@playwright/test";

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
  await expect(page.getByText("Darsh Dave")).toBeVisible();
  await expect(page.getByTestId("workspace")).toHaveText("CloudEagle · admin");
  await page.screenshot({ path: "/opt/cursor/artifacts/dashboard-1440.png" });
  await expect(page.getByTestId("ai-mode")).toHaveText("AI: simulated until key added");
  await expect(page.getByText("No integrations yet")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-1440.png" });

  await page.getByRole("link", { name: "Settings" }).first().click();
  await expect(page.getByText("No tokens saved")).toBeVisible();

  await page.locator("a:visible", { hasText: "New integration" }).first().click();
  const create = page.locator("form").filter({ has: page.getByTestId("start-run") });
  await expect(create.getByTestId("approval-auto")).toBeChecked();
  await create.getByLabel("API docs URL").fill("https://developer.calendly.com/api-docs");
  await create.getByTestId("start-run").click();
  await expect(page.getByTestId("run-state")).toHaveText("Watching production", { timeout: 20_000 });
  await expect(page.getByTestId("plan-review")).toBeVisible();
  await expect(page.getByTestId("trd")).toContainText("Safeguards");
  await expect(page.getByTestId("code-viewer")).toContainText("usage.ts");
  await expect(page.getByTestId("sandbox-logs")).toContainText("page 2");
  await expect(page.getByTestId("pull-request")).toContainText("Merged");
  await expect(page.getByTestId("data-table")).toContainText("ava.patel@calendly.example");
  await expect(page.getByTestId("monitoring")).toContainText("Latency p95");
  await expect(page.getByText("Docs URL redirected")).toHaveCount(0);
  await expect(page.getByText("AI: simulated until key added").first()).toBeVisible();
  await expect(page.getByText("ada@acme.com")).toHaveCount(0);
  await expect(page.getByText("First-time admin")).toHaveCount(0);
  await expect(page.locator("header:visible").getByTestId("notification-count")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/run-g1.png" });

  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByLabel("API host").fill("api.calendly.com");
  await page.getByLabel("Personal access token").fill("pat-not-a-real-token");
  await page.getByTestId("save-token").click();
  await expect(page.getByText("••••oken")).toBeVisible();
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
  await page.getByTestId("kill-switch").click();
  await expect(page.getByTestId("kill-switch")).toHaveText("Kill switch on");
  await expect(page.getByTestId("cost-meter")).toContainText("of $5.00");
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
  await expect(footer).toContainText(email);
  await expect(page.getByTestId("take-tour")).toBeVisible();
  await expect(page.getByTestId("sign-out")).toBeVisible();
  await expect(page.getByTestId("profile-menu-panel")).toHaveCount(0);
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
  await expect(page.getByTestId("profile-menu")).toContainText("Darsh Dave");
  await expect(page.getByTestId("profile-menu")).toContainText(email);
  await expect(page.getByTestId("take-tour")).toBeVisible();
  await expect(page.getByTestId("sign-out")).toBeVisible();
  await page.getByTestId("sign-out").click();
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
  await expect(page.getByTestId("test-mode-state")).toHaveText("Test mode on");
  await expect(page.locator("header:visible").getByTestId("simulation-badge")).toBeVisible();

  await page.getByTestId("test-mode").click();
  await expect(page.getByTestId("test-mode-state")).toHaveText("Live mode");
  await expect(page.locator("header:visible").getByTestId("simulation-badge")).toHaveCount(0);
  await expect(page.getByTestId("live-mode-hint")).toHaveText("Add an OpenRouter key to run in live mode.");

  await page.reload();
  await expect(page.getByTestId("test-mode-state")).toHaveText("Live mode");
  await expect(page.locator("header:visible").getByTestId("simulation-badge")).toHaveCount(0);

  await page.goto("/settings");
  await expect(page.getByTestId("simulation-toggle")).toHaveText("Simulation off");
  await page.getByTestId("simulation-toggle").click();
  await expect(page.getByTestId("test-mode-state")).toHaveText("Test mode on");
  await expect(page.locator("header:visible").getByTestId("simulation-badge")).toBeVisible();
  await expect(page.getByTestId("simulation-toggle")).toHaveText("Simulation on");
});

test("the tour and a simulated gate failure", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await expect(page.getByTestId("tour-title")).toHaveText("Integrations");
  await expect(page.getByTestId("tour-progress")).toHaveText("Step 1 of 8");
  await expect(page.getByTestId("tour-highlight")).toBeVisible();
  await page.getByTestId("tour-next").click();
  await expect(page.getByTestId("tour-title")).toHaveText("Paste the API docs");
  await expect(page).toHaveURL(/\/new$/);
  await page.getByTestId("tour-back").click();
  await expect(page.getByTestId("tour-title")).toHaveText("Integrations");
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
  await expect(page.getByText("Spend cap $1")).toBeVisible();
  await expect(page.getByTestId("run-cost-estimate")).toHaveText(
    "About $1.96 per Calendly run. About $1.30 with caching. This is an estimate.",
  );
  const armyCard = (name: string) =>
    page.locator(".rounded-2xl").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(armyCard("Orchestrator")).toContainText("openai/gpt-6.1-terra");
  await expect(armyCard("Doc Reader")).toContainText("anthropic/claude-haiku-5.5");
  await expect(armyCard("Architect")).toContainText("openai/gpt-6.2-sol");
  await expect(armyCard("Developer")).toContainText("moonshotai/kimi-k3.1-pro");
  await expect(armyCard("Tester")).toContainText("openai/gpt-6.1-terra");
  await expect(armyCard("QA")).toContainText("google/gemini-4-hydrogen");
  await expect(armyCard("DevOps")).toContainText("openai/gpt-6-luna");
  await expect(armyCard("Monitor")).toContainText("deepseek/deepseek-v4.1-flash-1017");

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

  await page.goto("/new");
  await page.getByTestId("demo-gate").click();
  await page.waitForURL("**/runs/**");
  await expect(page.locator("header:visible").getByTestId("simulation-badge")).toBeVisible();
  await expect(page.getByTestId("run-state")).toHaveText("Waiting to promote");
  await expect(page.getByTestId("guardrail-spend")).toContainText("Needs a person");
  await expect(page.getByText("Simulated output")).toBeVisible();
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
  await page.goto("/new");
  await page.getByTestId("demo-happy").click();
  await page.waitForURL("**/runs/**");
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

async function signInAdmin(page: import("@playwright/test").Page) {
  await page.goto("/");
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  const skip = page.getByTestId("tour-skip");
  if (await skip.isVisible()) {
    await skip.click();
    await expect(page.getByTestId("tour")).toHaveCount(0);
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
  await create.getByTestId("source-text").click();
  await create.getByTestId("docs-text").fill("Calendly API documentation for GET /users/me and organization memberships.");
  await create.getByTestId("approval-ask").check();
  await create.getByTestId("start-run").click();
  await page.waitForURL("**/runs/**");
  await expect(page.getByTestId("run-state")).toHaveText("Waiting for spec review");
  await expect(page.getByTestId("code-viewer")).toHaveCount(0);
  await page.getByTestId("change-note").fill("Also pull last active date");
  await page.getByTestId("request-changes").click();
  await expect(page.getByTestId("trd")).toContainText("Also pull last active date");
  await expect(page.getByTestId("run-chat")).toContainText("Also pull last active date");
  await page.getByTestId("approve-plan").click();
  await expect(page.getByTestId("run-state")).toHaveText("Waiting to merge");
  await expect(page.getByTestId("pull-request")).toContainText("Open");
  await page.getByTestId("merge-pr").click();
  await expect(page.getByTestId("run-state")).toHaveText("Waiting to promote");
  await page.getByTestId("promote-run").click();
  await expect(page.getByTestId("run-state")).toHaveText("Watching production");
  await expect(page.getByTestId("data-table")).toContainText("leo.nguyen@calendly.example");
});

test("a file upload and the error states stay on the form", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAdmin(page);
  await page.goto("/new");
  const skip = page.getByTestId("tour-skip");
  if (await skip.isVisible()) await skip.click();
  const create = page.locator("form").filter({ has: page.getByTestId("start-run") });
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
  await page.waitForURL("**/runs/**");
  await expect(page.getByTestId("run-state")).toHaveText("Watching production");
  await expect(page.getByTestId("docs-tab")).toHaveCount(0);
  await page.getByRole("link", { name: "Open the integration" }).click();
  await expect(page.getByTestId("integration-detail")).toBeVisible();
  await page.getByTestId("tab-docs").click();
  await expect(page.getByTestId("docs-tab")).toContainText("calendly.md");
  await page.getByTestId("tab-monitoring").click();
  await expect(page.getByTestId("integration-detail").getByTestId("monitoring")).toBeVisible();
  await page.getByTestId("tab-chat-history").click();
  await expect(page.getByTestId("chat-history")).toBeVisible();
});

test("live mode without a key stops and asks for one", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAdmin(page);
  await page.request.post("/api/account/simulation", { data: { enabled: false } });
  await page.goto("/new");
  const create = page.locator("form").filter({ has: page.getByTestId("start-run") });
  await create.getByLabel("API docs URL").fill("https://developer.calendly.com/api-docs");
  await create.getByTestId("start-run").click();
  await expect(page.getByTestId("run-state")).toHaveText("Add a key", { timeout: 20_000 });
  await expect(page.getByRole("alert").filter({ hasText: "Add an OpenRouter key to run in live mode." })).toBeVisible();
  await page.request.post("/api/account/simulation", { data: { enabled: true } });
});

test("the integrations list and existing infra share one count", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInAdmin(page);
  await page.goto("/integrations");
  await expect(page.getByTestId("integration-count")).toHaveText(/\d+ apps?/);
  const listed = (await page.getByTestId("integration-count").innerText()).trim().split(" ")[0];
  await page.getByRole("link", { name: "Existing infra" }).first().click();
  await expect(page.getByTestId("infra-count")).toContainText(listed ?? "");
  const cards = await page.getByTestId("infra-card").count();
  expect(String(cards)).toBe(listed);
});

test("mobile width does not overflow and sign-in shows a pending state", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.route("**/api/auth/sign-in/email", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await expect(signin.getByTestId("sign-in")).toHaveText("Signing in");
  await page.unroute("**/api/auth/sign-in/email");
  await page.waitForURL("**/integrations");
  const skip = page.getByTestId("tour-skip");
  if (await skip.isVisible()) await skip.click();
  await page.goto("/new");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  expect(overflow).toBe(true);
  await page.goto("/");
  await page.unroute("**/api/auth/sign-in/email").catch(() => undefined);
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
