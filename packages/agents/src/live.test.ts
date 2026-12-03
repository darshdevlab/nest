import { describe, expect, it } from "vitest";
import { callModel, emptyReadDetail, gatherDocs, normaliseSpec, parseFiles, sanitiseGeneratedFiles, staticReview } from "./live";

describe("live agents", () => {
  it("reads cost and tokens from the OpenRouter usage report and falls back on failure", async () => {
    const seen: string[] = [];
    const fake = (async (_url: string, init: { body: string }) => {
      const model = JSON.parse(init.body).model as string;
      seen.push(model);
      if (model === "bad/model") return new Response(JSON.stringify({ error: { message: "down" } }), { status: 503 });
      return new Response(
        JSON.stringify({ model, choices: [{ message: { content: '```json\n{"ok":true}\n```' } }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0012 } }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const call = await callModel<{ ok: boolean }>({ apiKey: "k", models: ["bad/model", "good/model"], system: "s", user: "u", maxTokens: 10, fetchImpl: fake });
    expect(seen).toEqual(["bad/model", "good/model"]);
    expect(call).toMatchObject({ model: "good/model", data: { ok: true }, costUsd: 0.0012, tokensIn: 10, tokensOut: 5 });
  });

  it("follows the markdown alternate and llms.txt index, skipping write pages", async () => {
    const pages: Record<string, string> = {
      "https://docs.test/intro": '<html><head><link rel="alternate" type="text/markdown" href="https://docs.test/intro.md"></head></html>',
      "https://docs.test/intro.md": "# Intro",
      "https://docs.test/llms.txt": "- [Get current user](https://docs.test/me.md): Users\n- [Delete user](https://docs.test/del.md): Users\n- [Pagination](https://docs.test/pages.md): Conventions",
      "https://docs.test/me.md": "GET /users/me",
      "https://docs.test/pages.md": "next_page_token",
    };
    const fake = (async (url: string) =>
      pages[url] ? new Response(pages[url], { status: 200, headers: { "content-type": url.endsWith("intro") ? "text/html" : "text/markdown" } }) : new Response("", { status: 404 })) as unknown as typeof fetch;
    const docs = await gatherDocs("https://docs.test/intro", fake);
    expect(docs.pages).toEqual(["https://docs.test/intro.md", "https://docs.test/me.md", "https://docs.test/pages.md"]);
    expect(docs.text).not.toContain("del.md");
  });

  it("says when the first docs page returns an HTTP error", async () => {
    const fake = (async () => new Response("missing", { status: 404 })) as unknown as typeof fetch;
    await expect(gatherDocs("https://docs.test/missing", fake)).rejects.toThrow(/returned 404/);
  });

  it("follows a markdown Link header after a redirect", async () => {
    const fake = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "https://docs.test/old") {
        return new Response('<html>overview</html>', {
          status: 200,
          headers: {
            "content-type": "text/html",
            link: '</intro.md>; rel="alternate"; type="text/markdown"',
          },
        });
      }
      if (url === "https://docs.test/intro.md" || url === "https://docs.test/old/intro.md") {
        return new Response("# Intro\nGET /users/me", { status: 200, headers: { "content-type": "text/markdown" } });
      }
      if (url === "https://docs.test/llms.txt") return new Response("", { status: 404 });
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;
    const docs = await gatherDocs("https://docs.test/old", fake);
    expect(docs.pages[0]).toBe("https://docs.test/intro.md");
    expect(docs.text).toContain("GET /users/me");
  });

  it("keeps only GET endpoints and flags write calls in review", () => {
    const spec = normaliseSpec(
      { baseUrl: "https://api.x.com/", endpoints: [{ method: "GET", path: "users", purpose: "", list: true, requiredQuery: [], example: {} }, { method: "POST", path: "/users", purpose: "", list: false, requiredQuery: [], example: {} }], pagination: { style: "cursor", requestParam: "page_token", nextField: "pagination.next_page_token", countParam: "count", maxCount: 100 } },
      "X",
    );
    expect(spec.host).toBe("api.x.com");
    expect(spec.endpoints.map((item) => item.path)).toEqual(["/users"]);
    const review = staticReview([{ name: "client.ts", body: 'fetch(u, { method: "POST" }); if (s === 429) {} next_page_token' }], spec);
    expect(review.find((check) => check.name === "Read only")?.pass).toBe(false);
    expect(review.find((check) => check.name === "Pagination")?.pass).toBe(true);
  });

  it("parses file blocks from the Developer", () => {
    const out = parseFiles("=== FILE: client.ts ===\nexport const a = 1;\n=== END FILE ===\n=== FILE: gen/sync.ts ===\n```ts\nexport const b = 2;\n```\n=== END FILE ===\n=== NOTES ===\nShort notes.");
    expect(out.files).toEqual([{ name: "client.ts", body: "export const a = 1;\n" }, { name: "sync.ts", body: "export const b = 2;\n" }]);
    expect(out.notes).toBe("Short notes.");
    expect(() => parseFiles("nothing")).toThrow();
  });
});

describe("authHeaderName", () => {
  it("keeps only a valid header name for the sandbox injection rule", async () => {
    const { authHeaderName } = await import("./live");
    expect(authHeaderName("Authorization: Bearer <TOKEN>")).toBe("authorization");
    expect(authHeaderName("X-Api-Key")).toBe("x-api-key");
    expect(authHeaderName("")).toBe("authorization");
    expect(authHeaderName("!!!")).toBe("authorization");
  });
});

describe("pull request checks", () => {
  const runs = (list: Array<Record<string, unknown>>) => async () => new Response(JSON.stringify({ workflow_runs: list }), { status: 200 });
  it("waits for the Nest workflow, fails on any red run, and passes only when all are green", async () => {
    const { readPullRequestChecks } = await import("./github");
    const input = { number: 1, sha: "abc", branch: "nest/x", token: "t", requireWorkflow: "Nest integrations" };
    const demoOnly = await readPullRequestChecks(input, runs([{ name: "Demo", status: "completed", conclusion: "success" }]));
    expect(demoOnly.checks[0].status).toBe("pending");
    const running = await readPullRequestChecks(input, runs([{ name: "Nest integrations", status: "in_progress", conclusion: null }, { name: "Demo", status: "completed", conclusion: "success" }]));
    expect(running.checks[0].status).toBe("pending");
    const red = await readPullRequestChecks(input, runs([{ name: "Nest integrations", status: "completed", conclusion: "failure" }]));
    expect(red.checks[0].status).toBe("fail");
    const green = await readPullRequestChecks(input, runs([{ name: "Nest integrations", status: "completed", conclusion: "success", html_url: "https://ci" }, { name: "Demo", status: "completed", conclusion: "success" }]));
    expect(green).toEqual({ ciUrl: "https://ci", checks: [{ name: "Nest integrations", status: "pass" }] });
  });
});


describe("sanitiseGeneratedFiles", () => {
  it("removes a Logger self-import so tsc does not raise TS2440", () => {
    const files = sanitiseGeneratedFiles([
      {
        name: "client.ts",
        body: 'import { Logger, ApiError } from "./client.ts";\nexport interface Logger { info(msg: string): void }\nexport class ApiError extends Error { status = 1; body: unknown }\n',
      },
    ]);
    expect(files[0]?.body).not.toMatch(/import\s*\{[^}]*Logger/);
    expect(files[0]?.body).toContain("export interface Logger");
    expect(files[0]?.body).toContain("import { ApiError } from \"./client.ts\"");
  });

  it("strips a pagination test whose title claims a Link header", () => {
    const files = sanitiseGeneratedFiles([
      {
        name: "client.test.ts",
        body: `import { expect, it } from "vitest";
it("sends the auth header", async () => { expect(1).toBe(1); });
it("should handle pagination with Link header", async () => {
  expect([{ id: 1 }, { id: 2 }]).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
});
`,
      },
    ]);
    expect(files[0]?.body).toContain("sends the auth header");
    expect(files[0]?.body).not.toContain("pagination with Link header");
    expect(files[0]?.body).not.toContain("id: 3");
  });
});

describe("emptyReadDetail", () => {
  it("says the read worked when no users were mapped", () => {
    expect(emptyReadDetail(0)).toBe("The read worked and no records were found.");
    expect(emptyReadDetail(2)).toBe("2 users");
  });
});
