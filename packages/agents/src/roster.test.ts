import { describe, expect, it } from "vitest";
import { openRouterMessages, promptCacheControl } from "./cache";
import { CALENDLY_RUN_ESTIMATE, ROSTER } from "./roster";

const models: Record<string, string> = {
  orchestrator: "openai/gpt-6.1-terra",
  "doc-reader": "anthropic/claude-haiku-5.5",
  architect: "openai/gpt-6.2-sol",
  developer: "moonshotai/kimi-k3.1-pro",
  tester: "openai/gpt-6.1-terra",
  qa: "google/gemini-4-hydrogen",
  devops: "openai/gpt-6-luna",
  monitor: "deepseek/deepseek-v4.1-flash-1017",
};

describe("roster", () => {
  it("uses the approved model mix and keeps a free fallback", () => {
    expect(ROSTER.map((agent) => agent.id)).toEqual(Object.keys(models));
    for (const agent of ROSTER) {
      expect(agent.model).toBe(models[agent.id]);
      expect(agent.fallbacks).not.toContain(agent.model);
      expect(agent.fallbacks.some((item) => item.endsWith(":free"))).toBe(true);
    }
  });

  it("states the Calendly run estimate without a dash", () => {
    expect(CALENDLY_RUN_ESTIMATE).toContain("About $1.96 per Calendly run.");
    expect(CALENDLY_RUN_ESTIMATE).toContain("About $1.30 with caching.");
    expect(CALENDLY_RUN_ESTIMATE).toContain("This is an estimate.");
    expect(CALENDLY_RUN_ESTIMATE).not.toMatch(/[—–]/);
  });

  it("turns on a cache breakpoint only where OpenRouter takes one", () => {
    expect(promptCacheControl("anthropic/claude-haiku-5.5")).toEqual({ type: "ephemeral" });
    expect(promptCacheControl("openai/gpt-6.1-terra")).toEqual({ type: "ephemeral" });
    expect(promptCacheControl("openai/gpt-6.2-sol")).toEqual({ type: "ephemeral" });
    expect(promptCacheControl("openai/gpt-6-luna")).toEqual({ type: "ephemeral" });
    expect(promptCacheControl("google/gemini-4-hydrogen")).toEqual({ type: "ephemeral" });
    expect(promptCacheControl("google/gemma-4-31b-it:free")).toBeUndefined();
    expect(promptCacheControl("moonshotai/kimi-k3.1-pro")).toBeUndefined();
    expect(promptCacheControl("deepseek/deepseek-v4.1-flash-1017")).toBeUndefined();
    expect(promptCacheControl("baidu/ernie-5.5-flash-preview:free")).toBeUndefined();
    expect(promptCacheControl("nvidia/nemotron-3.5-lightning:free")).toBeUndefined();
  });

  it("marks supported calls with the OpenRouter cache breakpoint", () => {
    const cached = openRouterMessages("anthropic/claude-haiku-5.5", "Stay on this integration.", "Read the docs.");
    expect(cached[0]?.providerOptions).toEqual({ openrouter: { cacheControl: { type: "ephemeral" } } });
    expect(cached[1]?.providerOptions).toEqual({ openrouter: { cacheControl: { type: "ephemeral" } } });
    const automatic = openRouterMessages("moonshotai/kimi-k3.1-pro", "Stay on this integration.", "Write the client.");
    expect(automatic[0]?.providerOptions).toBeUndefined();
    expect(automatic[1]?.providerOptions).toBeUndefined();
  });
});
