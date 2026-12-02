import { describe, expect, it } from "vitest";
import { runVercelSandbox, type SandboxHandle } from "./vercel";

describe("vercel sandbox", () => {
  it("fails closed when Vercel credentials are missing", async () => {
    const previousOidc = process.env.VERCEL_OIDC_TOKEN;
    const previousToken = process.env.VERCEL_TOKEN;
    const previousVercel = process.env.VERCEL;
    delete process.env.VERCEL_OIDC_TOKEN;
    delete process.env.VERCEL_TOKEN;
    delete process.env.VERCEL;
    const result = await runVercelSandbox({
      host: "api.calendly.com",
      token: "pat-secret-value",
      app: "Calendly",
      creationsSoFar: 0,
      plan: { files: [], calls: [{ method: "GET", path: "/users/me" }] },
    });
    if (previousOidc) process.env.VERCEL_OIDC_TOKEN = previousOidc;
    if (previousToken) process.env.VERCEL_TOKEN = previousToken;
    if (previousVercel) process.env.VERCEL = previousVercel;
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/credentials are not available/);
    expect(result.records).toEqual([]);
  });

  it("allowlists only the customer host, injects the token outside the process, and maps rows", async () => {
    let policy: { allow: Record<string, Array<{ transform?: Array<{ headers: Record<string, string> }> }>> } | null =
      null;
    const create = async (options: {
      timeout: number;
      resources: { vcpus: number };
      networkPolicy: unknown;
    }): Promise<SandboxHandle> => {
      policy = options.networkPolicy as typeof policy;
      return {
        networkPolicy: options.networkPolicy,
        env: {},
        async run() {
          return {
            exitCode: 0,
            stderr: "",
            stdout: JSON.stringify({
              ok: true,
              logs: ["200 GET /organization_memberships"],
              bodies: [
                {
                  collection: [
                    {
                      role: "admin",
                      user: { email: "member@example.com", updated_at: "2026-12-01T00:00:00Z" },
                    },
                  ],
                },
              ],
            }),
          };
        },
        async stop() {},
      };
    };
    const result = await runVercelSandbox({
      host: "api.calendly.com",
      token: "pat-secret-value",
      app: "Calendly",
      creationsSoFar: 0,
      plan: { files: [], calls: [{ method: "GET", path: "/organization_memberships" }] },
      create,
    });
    expect(result.ok).toBe(true);
    expect(result.records[0]?.user).toBe("member@example.com");
    expect(result.records[0]?.usage).toBe(0);
    expect(Object.keys(policy?.allow ?? {})).toEqual(["api.calendly.com"]);
    expect(JSON.stringify(policy)).toContain("pat-secret-value");
    expect(JSON.stringify(result)).not.toContain("pat-secret-value");
  });

  it("does not call the sandbox for a write plan", async () => {
    let created = false;
    const result = await runVercelSandbox({
      host: "api.calendly.com",
      token: "pat-secret-value",
      app: "Calendly",
      creationsSoFar: 0,
      plan: { files: [], calls: [{ method: "POST", path: "/users" }] },
      create: async () => {
        created = true;
        throw new Error("should not create");
      },
    });
    expect(created).toBe(false);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/GET-only/);
  });
});
