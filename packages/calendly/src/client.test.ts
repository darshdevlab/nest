import { describe, expect, it } from "vitest";
import { CALENDLY_READS, CalendlyError, calendlyGet, readCalendly } from "./index";

describe("calendly client", () => {
  it("reads the current user and memberships with the caller token", async () => {
    const seen: string[] = [];
    const result = await readCalendly("pat-test-token", async (url, init) => {
      seen.push(`${init.method} ${url} ${init.headers.Authorization}`);
      if (url.includes("/users/me")) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ resource: { email: "owner@example.com" } }) };
      }
      const next = url.includes("page_token")
        ? {}
        : { pagination: { next_page: "https://api.calendly.com/organization_memberships?page_token=two" } };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ collection: [{ user: { email: "member@example.com" } }], ...next }),
      };
    });
    expect(CALENDLY_READS.map((call) => call.path)).toEqual(["/users/me", "/organization_memberships"]);
    expect(seen[0]).toContain("Bearer pat-test-token");
    expect(seen.some((line) => line.includes("page_token=two"))).toBe(true);
    expect(result.bodies).toHaveLength(3);
    expect(result.logs[0]).toBe("200 GET /users/me");
  });

  it("stops on a 401 and never calls another host", async () => {
    await expect(
      calendlyGet("/users/me", "pat", async () => ({ ok: false, status: 401, text: async () => "no" })),
    ).rejects.toMatchObject({ status: 401 });
    await expect(calendlyGet("https://evil.example/users/me", "pat", async () => ({ ok: true, status: 200, text: async () => "{}" }))).rejects.toBeInstanceOf(
      CalendlyError,
    );
  });
});
