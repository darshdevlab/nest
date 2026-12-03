import { describe, expect, it, vi } from "vitest";
import { mkdtemp, writeFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { callModel, contractBaseUrl, contractListPath, contractPageMethod, emptyReadDetail, fetchInputUrl, gatherDocs, ModelChainError, normaliseSpec, paginationContractTest, paginationFixtureResponse, parseFiles, sanitiseGeneratedFiles, staticReview, DEVELOPER_SYSTEM } from "./live";

const execFileAsync = promisify(execFile);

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

describe("callModel fallback chain", () => {
  const files = "=== FILE: client.ts ===\nexport const ok = 1;\n=== END FILE ===";

  function reply(model: string, content: string, finish_reason?: string) {
    return new Response(
      JSON.stringify({
        model,
        choices: [{ message: { content }, finish_reason }],
        usage: { prompt_tokens: 1, completion_tokens: content ? 2 : 0, cost: 0 },
      }),
      { status: 200 },
    );
  }

  it("treats an empty or no-file-blocks completion as a failed attempt and tries the next model", async () => {
    const seen: string[] = [];
    const fake = (async (_url: string, init: { body: string }) => {
      const model = JSON.parse(init.body).model as string;
      seen.push(model);
      if (model === "qwen/qwen3-coder") return reply(model, "", undefined);
      return reply(model, files, "stop");
    }) as unknown as typeof fetch;
    const call = await callModel({
      apiKey: "k",
      models: ["qwen/qwen3-coder", "moonshotai/kimi-k3.1-pro"],
      system: "s",
      user: "u",
      maxTokens: 10,
      fetchImpl: fake,
      parse: parseFiles,
    });
    expect(seen).toEqual(["qwen/qwen3-coder", "moonshotai/kimi-k3.1-pro"]);
    expect(call.model).toBe("moonshotai/kimi-k3.1-pro");
    expect(call.data.files[0]?.name).toBe("client.ts");
  });

  it("does not abort the rest of the chain when one model is skipped as out of time", async () => {
    const seen: string[] = [];
    let now = 1_000_000;
    const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
    const fake = (async (_url: string, init: { body: string }) => {
      const model = JSON.parse(init.body).model as string;
      seen.push(model);
      if (model === "qwen/qwen3-coder") {
        now += 55_000;
        return reply(model, "", undefined);
      }
      if (model === "deepseek/deepseek-v4.1-flash-1017") {
        throw new Error("DeepSeek should have been skipped as out of time");
      }
      return reply(model, files, "stop");
    }) as unknown as typeof fetch;
    try {
      const call = await callModel({
        apiKey: "k",
        models: ["qwen/qwen3-coder", "deepseek/deepseek-v4.1-flash-1017", "moonshotai/kimi-k3.1-pro", "openai/gpt-6.1-terra"],
        system: "s",
        user: "u",
        maxTokens: 10,
        fetchImpl: fake,
        parse: parseFiles,
        budgetMs: 60_000,
      });
      expect(seen).toEqual(["qwen/qwen3-coder", "moonshotai/kimi-k3.1-pro"]);
      expect(call.model).toBe("moonshotai/kimi-k3.1-pro");
    } finally {
      spy.mockRestore();
    }
  });

  it("lists every skipped and attempted model when the chain fails", async () => {
    const seen: string[] = [];
    let now = 1_000_000;
    const spy = vi.spyOn(Date, "now").mockImplementation(() => now);
    const fake = (async (_url: string, init: { body: string }) => {
      const model = JSON.parse(init.body).model as string;
      seen.push(model);
      if (model === "qwen/qwen3-coder") {
        now += 55_000;
        return reply(model, "", undefined);
      }
      return reply(model, "no files here", "stop");
    }) as unknown as typeof fetch;
    try {
      await expect(
        callModel({
          apiKey: "k",
          models: ["qwen/qwen3-coder", "deepseek/deepseek-v4.1-flash-1017", "moonshotai/kimi-k3.1-pro"],
          system: "s",
          user: "u",
          maxTokens: 10,
          fetchImpl: fake,
          parse: parseFiles,
          budgetMs: 60_000,
        }),
      ).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(ModelChainError);
        const message = error instanceof Error ? error.message : "";
        expect(message).toContain("Every model in the chain failed");
        expect(message).toContain("qwen/qwen3-coder: No file blocks found (0 chars, finish unknown)");
        expect(message).toContain("deepseek/deepseek-v4.1-flash-1017: skipped, out of time");
        expect(message).toContain("moonshotai/kimi-k3.1-pro: No file blocks found");
        return true;
      });
      expect(seen).toEqual(["qwen/qwen3-coder", "moonshotai/kimi-k3.1-pro"]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("developer pagination prompt", () => {
  it("requires the client to follow a rel=next Link header or request page 2", () => {
    expect(DEVELOPER_SYSTEM).toContain('rel="next"');
    expect(DEVELOPER_SYSTEM).toContain("Followed page 2");
    expect(DEVELOPER_SYSTEM).toContain("second distinct request");
    expect(DEVELOPER_SYSTEM).not.toMatch(/[\u2013\u2014]/);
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
  const input = { number: 1, sha: "abc", branch: "nest/x", token: "t", requireWorkflow: "Nest integrations" };
  function fetchFor(payloads: Record<string, unknown>) {
    return async (url: string) => {
      if (String(url).includes("/check-runs")) {
        return new Response(JSON.stringify({ check_runs: payloads.check_runs ?? [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ workflow_runs: payloads.workflow_runs ?? [] }), { status: 200 });
    };
  }
  it("waits for the Nest workflow, fails on any red run, and passes only when all are green", async () => {
    const { readPullRequestChecks, formatCheckSummary } = await import("./github");
    const demoOnly = await readPullRequestChecks(input, fetchFor({ workflow_runs: [{ name: "Demo API sample", head_sha: "abc", status: "completed", conclusion: "success" }] }));
    expect(demoOnly.status).toBe("pending");
    expect(demoOnly.checks.some((check) => check.name === "Nest integrations" && check.status === "pending")).toBe(true);
    const running = await readPullRequestChecks(input, fetchFor({
      workflow_runs: [
        { name: "Nest integrations", head_sha: "abc", status: "in_progress", conclusion: null },
        { name: "Demo API sample", head_sha: "abc", status: "completed", conclusion: "success" },
      ],
    }));
    expect(running.status).toBe("pending");
    const red = await readPullRequestChecks(input, fetchFor({
      workflow_runs: [
        { name: "Nest integrations", head_sha: "abc", status: "completed", conclusion: "failure", html_url: "https://ci/nest" },
        { name: "Demo API sample", head_sha: "abc", status: "completed", conclusion: "success", html_url: "https://ci/demo" },
      ],
      check_runs: [
        { name: "check", head_sha: "abc", status: "completed", conclusion: "failure", html_url: "https://ci/job" },
        { name: "items-empty", head_sha: "abc", status: "completed", conclusion: "success" },
      ],
    }));
    expect(red.status).toBe("fail");
    expect(red.ciUrl).toBe("https://ci/nest");
    expect(red.checks).toEqual([
      { name: "Nest integrations", status: "fail" },
      { name: "Demo API sample", status: "pass" },
    ]);
    expect(formatCheckSummary(red.checks, red.status)).toBe("Nest integrations failed. Demo API sample passed.");
    const green = await readPullRequestChecks(input, fetchFor({
      workflow_runs: [
        { name: "Nest integrations", head_sha: "abc", status: "completed", conclusion: "success", html_url: "https://ci" },
        { name: "Demo API sample", head_sha: "abc", status: "completed", conclusion: "success" },
      ],
    }));
    expect(green).toEqual({
      ciUrl: "https://ci",
      status: "pass",
      checks: [
        { name: "Nest integrations", status: "pass" },
        { name: "Demo API sample", status: "pass" },
      ],
    });
  });

  it("treats a failed check job as a failed run even when a sibling workflow passed", async () => {
    const { readPullRequestChecks } = await import("./github");
    const mixed = await readPullRequestChecks(input, fetchFor({
      workflow_runs: [{ name: "Demo API sample", head_sha: "abc", status: "completed", conclusion: "success" }],
      check_runs: [
        { name: "items-empty", head_sha: "abc", status: "completed", conclusion: "success" },
        { name: "check", head_sha: "abc", status: "completed", conclusion: "failure" },
      ],
    }));
    expect(mixed.status).toBe("fail");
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

describe("pagination contract harness", () => {
  it("reads string, URL, and Request inputs without assuming a .url property on URL", () => {
    const href = "https://api.github.com/items?page=2";
    expect(fetchInputUrl(href)).toBe(href);
    expect(fetchInputUrl(new URL(href))).toBe(href);
    expect(fetchInputUrl(new Request(href))).toBe(href);
  });

  it("keeps the documented GitHub base URL instead of a fake host", () => {
    expect(contractBaseUrl("https://api.github.com/")).toBe("https://api.github.com");
    const source = paginationContractTest("https://api.github.com");
    expect(source).toContain('baseUrl: "https://api.github.com"');
    expect(source).not.toContain("api.example.com");
    expect(source).toContain("instanceof URL");
    expect(source).toContain('rel="next"');
    expect(source).toContain("{ id: 3 }");
    expect(source).toContain("[{ id: 1 }, { id: 2 }, { id: 3 }]");
    expect(source).toContain('paginate("/users")');
    expect(source).not.toContain('paginate("/items")');
  });

  it("picks an allowed list path from the generated client instead of /items", () => {
    const clientSource = `
export class ApiClient {
  validateUrl(path: string) {
    const allowed = ["/users", "/user", "/orgs/{org}/members"];
    if (!allowed.some((item) => path === item || path.startsWith(item + "/"))) {
      throw new TypeError("Path is not an approved endpoint");
    }
  }
  paginate<T>(path: string): Promise<T[]> { return Promise.resolve([]); }
}
`;
    expect(contractListPath("https://api.github.com", { clientSource })).toBe("/users");
    expect(paginationContractTest("https://api.github.com", { clientSource })).toContain('paginate("/users")');
    expect(paginationContractTest("https://api.github.com", { clientSource })).not.toContain('paginate("/items")');
    expect(contractListPath("https://api.github.com", {
      clientSource: `validateUrl(path: string) { const allowed = ["/user", "/orgs/{org}/members"]; }`,
    })).toBe("/orgs/acme/members");
    expect(contractListPath("https://api.calendly.com", {
      endpoints: [
        { path: "/users/me", list: false, method: "GET" },
        { path: "/organization_memberships", list: true, method: "GET" },
      ],
    })).toBe("/organization_memberships");
    expect(contractPageMethod(`export class ApiClient {
  collect<T>(path: string): Promise<T[]> { return Promise.resolve([]); }
}`)).toBe("collect");
    expect(contractPageMethod(`export class ApiClient {
  paginate<T>(path: string): Promise<T[]> { return Promise.resolve([]); }
}`)).toBe("paginate");
  });

  it("serves a Link header on page 1 and a third item on page 2", async () => {
    const page1 = paginationFixtureResponse("https://api.github.com/items");
    expect(page1.headers.get("link")).toMatch(/<https:\/\/api\.github\.com\/items\?page=2>; rel="next"/);
    expect(await page1.json()).toEqual([{ id: 1 }, { id: 2 }]);
    const page2 = paginationFixtureResponse(new URL("https://api.github.com/items?page=2"));
    expect(await page2.json()).toEqual([{ id: 3 }]);
  });

  it("typechecks the injected test under tsc strict against a generated-style ApiClient", async () => {
    const dir = await mkdtemp(join(tmpdir(), "nest-pagination-"));
    try {
      const client = `export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  constructor(options: { token: string; baseUrl?: string; fetch?: typeof fetch; maxRetries?: number; sleep?: (ms: number) => Promise<void> }) {
    if (options.baseUrl && options.baseUrl !== "https://api.github.com") {
      throw new Error("Base URL must be https://api.github.com");
    }
    this.baseUrl = options.baseUrl ?? "https://api.github.com";
    this.fetchImpl = options.fetch ?? fetch;
  }
  buildUrl(path: string): string {
    if (/^https?:\\/\\//i.test(path)) return path;
    return new URL(path.replace(/^\\//, ""), this.baseUrl + "/").toString();
  }
  validateUrl(path: string): string {
    const href = this.buildUrl(path);
    const pathname = new URL(href).pathname;
    const allowed = ["/users", "/user", "/orgs/{org}/members"];
    const ok = allowed.some((pattern) => {
      if (pathname === pattern) return true;
      if (!pattern.includes("{") && pathname.startsWith(pattern + "/")) return true;
      const wildcarded = pattern.replace(/\\{[^}]+\\}/g, "\\u0000");
      const escaped = wildcarded.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&").replace(/\\u0000/g, "[^/]+");
      return new RegExp("^" + escaped + "$").test(pathname);
    });
    if (!ok) throw new TypeError("Path is not an approved endpoint");
    return href;
  }
  async paginate<T>(path: string): Promise<T[]> {
    const items: T[] = [];
    let next: string | null = this.validateUrl(path);
    while (next) {
      const response = await this.fetchImpl(next);
      const body = (await response.json()) as T[];
      items.push(...body);
      const link = response.headers.get("link") ?? "";
      const match = link.match(/<([^>]+)>;\\s*rel="next"/);
      next = match?.[1] ?? null;
      if (next) this.validateUrl(next);
    }
    return items;
  }
}
`;
      expect(contractListPath("https://api.github.com", { clientSource: client })).toBe("/users");
      await writeFile(join(dir, "package.json"), "{\"type\":\"module\",\"private\":true}");
      await writeFile(join(dir, "client.ts"), client);
      await writeFile(join(dir, "pagination.test.ts"), paginationContractTest("https://api.github.com", { clientSource: client }));
      await writeFile(
        join(dir, "allowlist.test.ts"),
        `import { describe, expect, it } from "vitest";
import { ApiClient } from "./client.ts";

describe("validateUrl", () => {
  it("rejects a path that is not an approved endpoint", async () => {
    const client = new ApiClient({ token: "t", baseUrl: "https://api.github.com", fetch: async () => new Response("[]"), maxRetries: 0, sleep: async () => {} });
    await expect(client.paginate("/items")).rejects.toThrow(/Path is not an approved endpoint/);
  });
});
`,
      );
      await writeFile(
        join(dir, "vitest-shim.d.ts"),
        `declare module "vitest" {
  export const describe: (name: string, fn: () => void) => void;
  export const it: (name: string, fn: () => void | Promise<void>) => void;
  export const expect: { <T>(value: T): { resolves: { toEqual: (expected: unknown) => Promise<void> }; rejects: { toThrow: (expected: unknown) => Promise<void> } } };
}
`,
      );
      await writeFile(join(dir, "tsconfig.json"), JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          strict: true,
          noEmit: true,
          allowImportingTsExtensions: true,
          verbatimModuleSyntax: true,
          skipLibCheck: true,
          lib: ["ES2022", "DOM"],
        },
        include: ["*.ts", "*.d.ts"],
      }));
      const tsc = join(process.cwd(), "node_modules/typescript/bin/tsc");
      try {
        await execFileAsync(tsc, ["-p", "tsconfig.json", "--pretty", "false"], { cwd: dir });
      } catch (error) {
        const result = error as { stdout?: string | Buffer; stderr?: string | Buffer; message: string };
        const out = `${result.stdout?.toString() ?? ""}\n${result.stderr?.toString() ?? ""}`.trim();
        throw new Error(out || result.message);
      }
      await symlink(join(process.cwd(), "node_modules"), join(dir, "node_modules"));
      const vitest = join(process.cwd(), "node_modules/vitest/vitest.mjs");
      try {
        await execFileAsync(process.execPath, [vitest, "run", "--root", dir, "pagination.test.ts", "allowlist.test.ts", "--reporter=dot"], {
          cwd: dir,
          env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
        });
      } catch (error) {
        const result = error as { stdout?: string | Buffer; stderr?: string | Buffer; message: string };
        const out = `${result.stdout?.toString() ?? ""}\n${result.stderr?.toString() ?? ""}`.trim();
        throw new Error(out || result.message);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
