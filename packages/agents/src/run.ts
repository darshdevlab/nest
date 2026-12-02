import { ROSTER } from "./roster";
import type {
  AgentId,
  AgentTurnRequest,
  AgentTurnResult,
  ToolCall,
  ToolDecision,
} from "./types";

export function getAgent(id: AgentId) {
  const agent = ROSTER.find((item) => item.id === id);
  if (!agent) {
    throw new Error(`Unknown agent: ${id}`);
  }
  return agent;
}

/**
 * Stub turn. Returns the roster entry and does not call OpenRouter or any other model.
 */
export function runAgentTurn(request: AgentTurnRequest): AgentTurnResult {
  const agent = getAgent(request.agentId);
  return {
    stub: true,
    agentId: agent.id,
    model: agent.model,
    message: `${agent.name} is stubbed in this slice. No model was called.`,
  };
}

/**
 * Tool Gateway stub. Every call is refused so a credential can never be injected.
 */
export function authorizeToolCall(_call: ToolCall): ToolDecision {
  return {
    allowed: false,
    reason:
      "Tool Gateway is not wired in this slice. Keys stay server-side and nothing is pushed to GitHub.",
  };
}
