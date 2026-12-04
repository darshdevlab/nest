import { afterEach, describe, expect, it } from "vitest";
import { liveRunCapUsd, setRunCapResolver } from "./product";

describe("live run cap", () => {
  afterEach(() => setRunCapResolver(null));
  it("uses the Settings per-run cap", async () => {
    setRunCapResolver(async () => ({ runCapUsd: 1, safetyCeilingUsd: 5 }));
    expect(await liveRunCapUsd("u1")).toBe(1);
  });
  it("never goes above the safety ceiling", async () => {
    setRunCapResolver(async () => ({ runCapUsd: 4, safetyCeilingUsd: 2 }));
    expect(await liveRunCapUsd("u1")).toBe(2);
  });
  it("falls back to 1.50 when budgets cannot be read", async () => {
    setRunCapResolver(async () => { throw new Error("db down"); });
    expect(await liveRunCapUsd("u1")).toBe(1.5);
    setRunCapResolver(null);
    expect(await liveRunCapUsd("u1")).toBe(1.5);
  });
});
