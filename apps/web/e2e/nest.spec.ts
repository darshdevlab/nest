import { expect, test } from "@playwright/test";

const password = "correct-horse";

test("a new account sees empty screens, then a real docs run stops for a token", async ({ page }) => {
  test.setTimeout(120_000);
  const email = `nest-${Date.now()}@example.com`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in to Nest" })).toBeVisible();
  await expect(page.getByLabel("Work email")).toHaveValue("");
  await page.screenshot({ path: "/opt/cursor/artifacts/login-1440.png" });

  await page.getByRole("link", { name: "Create one" }).click();
  const signup = page.locator("form").filter({ has: page.getByTestId("sign-up") });
  await signup.getByLabel("Name").fill("Ada Tester");
  await signup.getByLabel("Work email").fill(email);
  await signup.getByLabel("Password").fill(password);
  await signup.getByTestId("sign-up").click();
  await page.waitForURL("**/integrations");
  await expect(page.getByTestId("ai-mode")).toHaveText("AI: simulated until key added");
  await expect(page.getByText("No integrations yet")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-1440.png" });

  await page.getByRole("link", { name: "Settings" }).first().click();
  await expect(page.getByText("No tokens saved")).toBeVisible();

  await page.locator("a:visible", { hasText: "New integration" }).first().click();
  const create = page.locator("form").filter({ has: page.getByTestId("start-run") });
  await create.getByLabel("API docs URL").fill("https://developer.calendly.com/api-docs");
  await create.getByTestId("start-run").click();
  await expect(page.getByTestId("run-state")).toHaveText(/G1|NEEDS_HUMAN/, { timeout: 40_000 });
  await expect(page.getByText("Docs URL redirected")).toHaveCount(0);
  await expect(page.getByText("AI: simulated until key added").first()).toBeVisible();
  await expect(page.getByText("ada@acme.com")).toHaveCount(0);
  await page.screenshot({ path: "/opt/cursor/artifacts/run-g1.png" });

  if ((await page.getByTestId("run-state").textContent()) === "G1") {
    await page.getByTestId("approve-g1").click();
    await expect(page.getByTestId("run-state")).toHaveText("NEEDS_TOKEN", { timeout: 40_000 });
    await page.getByRole("link", { name: "Open settings" }).click();
    await page.getByLabel("API host").fill("api.calendly.com");
    await page.getByLabel("Personal access token").fill("pat-not-a-real-token");
    await page.getByTestId("save-token").click();
    await expect(page.getByText("••••oken")).toBeVisible();
    await page.goBack();
    await page.getByTestId("continue-run").click();
    await expect(page.getByTestId("run-state")).toHaveText("NEEDS_HUMAN", { timeout: 40_000 });
    await expect(page.getByRole("alert").filter({ hasText: "credentials are not available" })).toBeVisible();
    await expect(page.getByTestId("record-user")).toHaveCount(0);
  }
});

test("sign-in, kill switch, and layouts from 375 to 3840", async ({ page }) => {
  const email = `layout-${Date.now()}@example.com`;
  await page.goto("/sign-up");
  const signup = page.locator("form").filter({ has: page.getByTestId("sign-up") });
  await signup.getByLabel("Name").fill("Layout Tester");
  await signup.getByLabel("Work email").fill(email);
  await signup.getByLabel("Password").fill(password);
  await signup.getByTestId("sign-up").click();
  await page.waitForURL("**/integrations");
  await page.getByRole("link", { name: "Audit & spend" }).first().click();
  await page.getByTestId("kill-switch").click();
  await expect(page.getByTestId("kill-switch")).toHaveText("Kill switch on");
  await expect(page.getByTestId("cost-meter")).toContainText("$0.0000");
  await page.screenshot({ path: "/opt/cursor/artifacts/kill-switch.png" });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.screenshot({ path: "/opt/cursor/artifacts/login-375.png" });
  const signin = page.locator("form").filter({ has: page.getByTestId("sign-in") });
  await signin.getByLabel("Work email").fill(email);
  await signin.getByLabel("Password").fill(password);
  await signin.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await expect(page.getByText("No integrations yet")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-375.png" });

  await page.setViewportSize({ width: 3840, height: 2160 });
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-3840.png" });
  await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
});

test("SSO does not sign anyone in", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue with SSO" }).click();
  await expect(page.getByText("SSO is not configured.")).toBeVisible();
  await expect(page).toHaveURL("/");
});
