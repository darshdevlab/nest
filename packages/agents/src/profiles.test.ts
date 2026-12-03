import { describe, expect, it } from "vitest";
import { ARCHITECT_SYSTEM, DEVELOPER_SYSTEM, DOC_READER_SYSTEM } from "./live";
import { CONNECTIONS, GUARDRAILS, MCP_STATEMENT, MODEL_TOOL_STATEMENT, PROFILES } from "./profiles";
import { ROSTER } from "./roster";

describe("agent profiles", () => {
  it("covers every roster agent, in roster order", () => {
    expect(PROFILES.map((profile) => profile.id)).toEqual(ROSTER.map((agent) => agent.id));
  });

  it("shows the exact prompt the runtime sends", () => {
    const text = (id: string) => PROFILES.find((profile) => profile.id === id)?.prompt.text;
    expect(text("doc-reader")).toBe(DOC_READER_SYSTEM);
    expect(text("architect")).toBe(ARCHITECT_SYSTEM);
    expect(text("developer")).toBe(DEVELOPER_SYSTEM);
    expect(text("orchestrator")).toContain("Never agree to skip the sandbox");
  });

  it("only points at guardrails that exist", () => {
    const ids = new Set(GUARDRAILS.map((guardrail) => guardrail.id));
    for (const profile of PROFILES) for (const id of profile.guardrails) expect(ids.has(id)).toBe(true);
  });

  it("never contains em or en dashes", () => {
    const blob = JSON.stringify({ PROFILES, GUARDRAILS, CONNECTIONS, MCP_STATEMENT, MODEL_TOOL_STATEMENT });
    expect(blob).not.toMatch(/[\u2013\u2014]/);
  });

  it("keeps the developer chain and the escalation model", () => {
    const developer = PROFILES.find((profile) => profile.id === "developer");
    expect(developer?.model).toBe("qwen/qwen3-coder");
    expect(developer?.liveChain).toEqual(["qwen/qwen3-coder", "deepseek/deepseek-v4.1-flash-1017", "moonshotai/kimi-k3.1-pro"]);
    expect(developer?.escalation).toBe("openai/gpt-6.1-terra");
  });
});
