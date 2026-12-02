import { describe, expect, it } from "vitest";
import type { FetchLike, FetchResponse } from "./index";
import {
  AuthError,
  RateLimitError,
  mapCalendlyUser,
  paginate,
  proxyGet,
  rejectWrite,
  resetSandboxPool,
  runSandbox,
} from "./index";

function response(status: number, body: unknown, headers: Record<string, string> = {}): FetchResponse {
  return {
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  };
}

describe("pagination", () => {
  it("walks a cursor until the last page", async () => {
    const rows = await paginate<string>((cursor) => {
      if (cursor === null) return Promise.resolve({ items: ["one"], next: "page-2" });
      if (cursor === "page-2") return Promise.resolve({ items: ["two"], next: null });
      return Promise.resolve({ items: [], next: null });
    });
    expect(rows).toEqual(["one", "two"]);
  });

  it("returns an empty page", async () => {
    const rows = await paginate(() => Promise.resolve({ items: [], next: null }));
    expect(rows).toEqual([]);
  });

  it("stops a cursor loop", async () => {
    await expect(paginate(() => Promise.resolve({ items: [], next: "loop" }))).rejects.toThrow(
      /Cursor loop/,
    );
  });
});

describe("customer API errors", () => {
  it("surfaces 401 and 403", async () => {
    await expect(
      proxyGet({
        url: "https://api.calendly.com/users",
        allowHosts: ["api.calendly.com"],
        fetchImpl: async () => response(401, {}),
      }),
    ).rejects.toBeInstanceOf(AuthError);
    await expect(
      proxyGet({
        url: "https://api.calendly.com/users",
        allowHosts: ["api.calendly.com"],
        fetchImpl: async () => response(403, {}),
      }),
    ).rejects.toThrow(/403/);
  });

  it("reads Retry-After on 429 and retries once", async () => {
    let calls = 0;
    const fetchImpl: FetchLike = async () => {
      calls += 1;
      if (calls === 1) return response(429, {}, { "retry-after": "0" });
      return response(200, { ok: true });
    };
    const body = await proxyGet({
      url: "https://api.calendly.com/users",
      allowHosts: ["api.calendly.com"],
      fetchImpl,
      retry: async (retryAfter) => {
        expect(retryAfter).toBe("0");
        return fetchImpl("https://api.calendly.com/users", { method: "GET" });
      },
    });
    expect(body).toEqual({ ok: true });
  });

  it("throws RateLimitError when the retry is still 429", async () => {
    const fetchImpl: FetchLike = async () => response(429, {}, { "retry-after": "30" });
    await expect(
      proxyGet({
        url: "https://api.calendly.com/users",
        allowHosts: ["api.calendly.com"],
        fetchImpl,
        retry: async () => response(429, {}, { "retry-after": "30" }),
      }),
    ).rejects.toBeInstanceOf(RateLimitError);
  });
});

describe("egress and writes", () => {
  it("blocks a host that is not allowlisted", async () => {
    await expect(
      proxyGet({
        url: "https://evil.example/users",
        allowHosts: ["api.calendly.com"],
        fetchImpl: async () => response(200, {}),
      }),
    ).rejects.toThrow(/evil.example/);
  });

  it("blocks write methods before they hit the wire", () => {
    expect(() => rejectWrite("POST", "/users")).toThrow(/GET-only/);
    expect(() => rejectWrite("DELETE", "/users/1")).toThrow(/DELETE/);
    expect(() => rejectWrite("GET", "/users")).not.toThrow();
  });
});

describe("standard model", () => {
  it("drops unknown Calendly fields", () => {
    const record = mapCalendlyUser({
      email: "member@example.com",
      organization: "Example",
      updated_at: "2026-12-01T10:00:00Z",
      event_count: 12,
      extra: "nope",
    });
    expect(record).toEqual({
      app: "Calendly",
      user: "member@example.com",
      licence: "Example",
      lastActive: "2026-12-01T10:00:00Z",
      usage: 12,
    });
    expect(record).not.toHaveProperty("extra");
  });
});

describe("sandbox runner", () => {
  it("runs a GET plan against the allowlisted host", async () => {
    resetSandboxPool();
    const result = await runSandbox({
      plan: {
        files: [{ path: "client.ts", source: "export const method = 'GET';" }],
        calls: [{ method: "GET", path: "/users" }],
      },
      allowHost: "api.calendly.com",
      creationsSoFar: 0,
      fetchImpl: async () =>
        response(200, {
          collection: [
            {
              email: "member@example.com",
              organization: "Example",
              updated_at: "2026-12-01T10:00:00Z",
              event_count: 3,
            },
          ],
        }),
    });
    expect(result.ok).toBe(true);
    expect(result.records).toHaveLength(1);
  });

  it("fails a write plan without calling the host", async () => {
    resetSandboxPool();
    let called = false;
    const result = await runSandbox({
      plan: { files: [], calls: [{ method: "POST", path: "/users" }] },
      allowHost: "api.calendly.com",
      creationsSoFar: 0,
      fetchImpl: async () => {
        called = true;
        return response(200, {});
      },
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/GET-only/);
    expect(called).toBe(false);
  });

  it("refuses a third concurrent sandbox", async () => {
    resetSandboxPool();
    const hold: Array<(value: FetchResponse) => void> = [];
    const fetchImpl: FetchLike = () =>
      new Promise((resolve) => {
        hold.push(resolve);
      });
    const plan = { files: [], calls: [{ method: "GET" as const, path: "/users" }] };
    const first = runSandbox({ plan, allowHost: "api.calendly.com", creationsSoFar: 0, fetchImpl });
    const second = runSandbox({ plan, allowHost: "api.calendly.com", creationsSoFar: 1, fetchImpl });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await expect(
      runSandbox({ plan, allowHost: "api.calendly.com", creationsSoFar: 2, fetchImpl }),
    ).rejects.toThrow(/2 sandboxes/);
    for (const done of hold) {
      done(response(200, { collection: [] }));
    }
    await Promise.all([first, second]);
    resetSandboxPool();
  });
});
