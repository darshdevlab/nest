import type { ModelMessage } from "ai";

/**
 * OpenRouter prompt caching.
 * Anthropic, OpenAI GPT-5.6 and newer, and Gemini take an explicit cache
 * breakpoint. Moonshot and DeepSeek cache on their own, so those calls do
 * not send a breakpoint. Other free fallbacks are left alone.
 */
export function promptCacheControl(model: string): { type: "ephemeral" } | undefined {
  const [vendor, name = ""] = model.split("/");
  if (vendor === "anthropic") return { type: "ephemeral" };
  if (vendor === "openai" && /^gpt-(?:5\.6|6)/.test(name)) return { type: "ephemeral" };
  if (vendor === "google" && name.startsWith("gemini")) return { type: "ephemeral" };
  return undefined;
}

export function openRouterMessages(model: string, system: string, user: string): ModelMessage[] {
  const cache = promptCacheControl(model);
  const marked = cache
    ? { providerOptions: { openrouter: { cacheControl: cache } } }
    : {};
  return [
    { role: "system", content: system, ...marked },
    { role: "user", content: user, ...marked },
  ];
}
