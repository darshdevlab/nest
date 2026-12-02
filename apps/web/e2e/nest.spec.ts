import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await expect(page.getByRole("cell", { name: "Calendly" }).first()).toBeVisible();
}

test("happy path publishes Calendly users", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.screenshot({ path: "/opt/cursor/artifacts/login-1440.png" });
  await page.getByTestId("sign-in").click();
  await page.waitForURL("**/integrations");
  await expect(page.getByRole("cell", { name: "Calendly" }).first()).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-1440.png" });

  await page.getByRole("link", { name: "New integration" }).nth(1).click();
  await page.getByLabel("API docs URL").fill("https://developer.calendly.com/api-docs");
  await page.getByTestId("start-run").click();
  await expect(page.getByTestId("run-state")).toHaveText("G2");
  await page.screenshot({ path: "/opt/cursor/artifacts/run-g2.png" });
  await page.getByTestId("approve-g2").click();
  await expect(page.getByTestId("run-state")).toHaveText("MONITOR");
  await expect(page.getByText("ada@acme.com")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/run-monitor.png" });

  await page.getByRole("link", { name: "Open integration" }).click();
  await expect(page.getByTestId("prod-user").first()).toContainText("ada@acme.com");
  await page.getByTestId("rollback").click();
  await expect(page.getByText("v0 · active")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/rollback.png" });
});

test("developer fixes a blocked write, QA can reject, and a human can say no", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "New integration" }).nth(1).click();
  await page.getByLabel("Scenario").selectOption("fix-loop");
  await page.getByTestId("start-run").click();
  await expect(page.getByTestId("run-state")).toHaveText("G2");
  await expect(page.getByText(/Write method POST/)).toBeVisible();

  await page.goto("/new");
  await page.getByLabel("Scenario").selectOption("qa-reject");
  await page.getByTestId("start-run").click();
  await expect(page.getByTestId("run-state")).toHaveText("NEEDS_HUMAN");
  await expect(page.getByText(/Copied SDK/).first()).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/qa-reject.png" });

  await page.goto("/new");
  await page.getByLabel("Scenario").selectOption("human-reject");
  await page.getByTestId("start-run").click();
  await expect(page.getByTestId("run-state")).toHaveText("G2");
  await page.getByTestId("reject-g2").click();
  await expect(page.getByTestId("run-state")).toHaveText("NEEDS_HUMAN");
});

test("halt stops a run that is waiting on the spec", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "New integration" }).nth(1).click();
  await page.getByLabel("Approval mode").selectOption("manual");
  await page.getByTestId("start-run").click();
  await expect(page.getByTestId("run-state")).toHaveText("G1");
  const runUrl = page.url();
  await page.screenshot({ path: "/opt/cursor/artifacts/run-g1.png" });
  await page.getByRole("link", { name: "Audit & spend" }).click();
  await page.getByTestId("kill-switch").click();
  await expect(page.getByText("Halted. Agents will not continue.")).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/kill-switch.png" });
  await page.goto(runUrl);
  await expect(page.getByTestId("run-state")).toHaveText("HALTED");
  await page.goto("/audit");
  await page.getByTestId("kill-switch").click();
  await expect(page.getByText("Off.")).toBeVisible();
});

test("layouts hold at 375 and 3840", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in to Nest" })).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/login-375.png" });
  await signIn(page);
  await expect(page.getByRole("cell", { name: "Calendly" }).first()).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-375.png" });
  await page.setViewportSize({ width: 3840, height: 1600 });
  await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
  await page.screenshot({ path: "/opt/cursor/artifacts/integrations-3840.png" });
});
