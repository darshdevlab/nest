import { describe, expect, it } from "vitest";
import { publishIntegrationPullRequest } from "./github";
import { qualityGaps } from "./quality";

describe("quality gate", () => {
  it("accepts a typed read client and names what is missing", () => {
    const source = `export async function calendlyGet(path: string, token: string) {
      const response = await fetch("https://api.calendly.com" + path, { headers: { authorization: "Bearer " + token } });
      if (response.status === 429) throw new Error("rate limit");
      console.log(path, response.status);
      return response.json();
    }
    export function listUsers(token: string) { return calendlyGet("/users/me", token); }
    export function usage(user: { logins: number }) { return user.logins; }
    export function next(page: { next_page_token?: string }) { return page.next_page_token; }`;
    expect(qualityGaps(source)).toEqual([]);
    expect(qualityGaps("export const ok = 1")).toEqual(
      expect.arrayContaining(["auth", "users", "pagination", "logging"]),
    );
  });
});

describe("github publisher", () => {
  it("opens a pull request through the git data api", async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      const payload = url.endsWith("/git/ref/heads/main")
        ? { object: { sha: "abc123" } }
        : url.includes("/git/commits/abc123")
          ? { tree: { sha: "tree0" } }
          : url.endsWith("/git/blobs")
            ? { sha: "blob1" }
            : url.endsWith("/git/trees")
              ? { sha: "tree1" }
              : url.endsWith("/git/commits")
                ? { sha: "commit1" }
                : url.endsWith("/git/refs")
                  ? { ref: "refs/heads/nest/calendly-read-commit1" }
                  : { number: 7, html_url: "https://github.com/nest-integrations-demo/integrations/pull/7" };
      return new Response(JSON.stringify(payload), { status: 201 });
    };
    const previous = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = "test-token";
    const opened = await publishIntegrationPullRequest(
      { title: "Read Calendly", body: "Read only", files: [{ path: "src/calendly.ts", content: "export const ok = 1;" }] },
      fetchImpl,
    );
    process.env.GITHUB_TOKEN = previous;
    expect(opened).toMatchObject({ number: 7, url: "https://github.com/nest-integrations-demo/integrations/pull/7", sha: "commit1" });
    expect(calls.some((call) => call.startsWith("POST") && call.includes("/pulls"))).toBe(true);
  });
});
