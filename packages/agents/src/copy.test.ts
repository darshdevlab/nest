import { describe, expect, it } from "vitest";
import { sanitizeStoredText, sanitizeUserCopy } from "./copy";
import { planPullDetail } from "./sample-pr";

describe("sanitizeUserCopy", () => {
  it("rewrites the older Calendly lines into product language", () => {
    expect(sanitizeUserCopy("Handing the checks to the Orchestrator. Test mode does not open a GitHub pull request.")).toBe(
      "Handing the checks to the Orchestrator.",
    );
    expect(sanitizeUserCopy("Checks passed. Test mode does not open a GitHub pull request. Approve the merge when you are ready.")).toBe(
      "Checks passed. Approve the merge when you are ready.",
    );
    expect(sanitizeUserCopy("Calendly personal access token")).toBe("Calendly API key");
    expect(sanitizeUserCopy("Calendly needs a personal access token. Paste it in the card below.")).toBe(
      "Calendly needs an API key. Paste it in the card below.",
    );
    expect(sanitizeUserCopy("Auth is a personal access token on Authorization: Bearer")).toBe(
      "Auth is a bearer token on Authorization.",
    );
  });

  it("rewrites a stored credential card without touching the host", () => {
    const body = JSON.stringify({
      host: "api.calendly.com",
      fields: [{ id: "token", label: "Calendly personal access token", endpoints: ["GET /users/me"] }],
    });
    const next = JSON.parse(sanitizeStoredText(body)) as { host: string; fields: Array<{ label: string }> };
    expect(next.host).toBe("api.calendly.com");
    expect(next.fields[0]?.label).toBe("Calendly API key");
  });

  it("leaves a clean sentence unchanged", () => {
    const clean = "Handing the checks to the Orchestrator.";
    expect(sanitizeUserCopy(clean)).toBe(clean);
    expect(sanitizeStoredText(clean)).toBe(clean);
  });

  it("names the Calendly support pull request on its own branch", () => {
    expect(planPullDetail("Calendly support")).toBe(
      "Read Calendly support users and memberships on nest/calendly-support-read. Merge when the gates pass.",
    );
  });
});
