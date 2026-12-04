import { assertModelAllowed, usingOpenRouter, withFallback, type AgentId } from "@nest/gateway";
import { ROSTER } from "./roster";
import { mockOutput, mockUsage, type MockInput, type ModelUsage } from "./mock-llm";

/** The shared prompt of the Gateway pipeline, which runs only when the server has OPENROUTER_API_KEY. */
export const PIPELINE_SYSTEM = "You are a Nest integration agent. Reply with one JSON object and no markdown.";

export interface Completion {
  model: string;
  output: unknown;
  usage: ModelUsage;
}

function agentChain(agentId: AgentId): string[] {
  const agent = ROSTER.find((item) => item.id === agentId);
  if (!agent) throw new Error(`Unknown agent ${agentId}`);
  return [agent.model, ...agent.fallbacks];
}

export async function complete(input: {
  agentId: AgentId;
  halt: boolean;
  mock: MockInput;
  invoke?: (model: string) => Promise<unknown>;
  apiKey?: string;
}): Promise<Completion> {
  assertModelAllowed(input.halt);
  const chain = agentChain(input.agentId);
  const real = Boolean(input.apiKey) || usingOpenRouter();
  if (!real || input.invoke) {
    const { model, result } = await withFallback(chain, async (modelId) => {
      if (input.invoke) return input.invoke(modelId);
      return mockOutput(input.agentId, input.mock);
    });
    return { model, output: result, usage: mockUsage(input.agentId, model) };
  }
  const { model, result } = await withFallback(chain, (modelId) => callOpenRouter(modelId, input, input.apiKey));
  return { model, output: result, usage: mockUsage(input.agentId, model) };
}

async function callOpenRouter(model: string, input: { agentId: AgentId; mock: MockInput }, apiKey?: string): Promise<unknown> {
  const { createOpenRouter } = await import("@openrouter/ai-sdk-provider");
  const { generateText } = await import("ai");
  const { openRouterMessages } = await import("./cache");
  const provider = createOpenRouter({ apiKey: apiKey || process.env.OPENROUTER_API_KEY });
  const result = await generateText({
    model: provider(model),
    messages: openRouterMessages(
      model,
      PIPELINE_SYSTEM,
      JSON.stringify({ agent: input.agentId, docs: input.mock.docsText.slice(0, 4000) }),
    ),
    maxOutputTokens: 1024,
  });
  return JSON.parse(result.text);
}
