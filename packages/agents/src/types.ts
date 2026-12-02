/** Canonical agent ids. Names in the UI are never abbreviated. */
export type AgentId =
  | "orchestrator"
  | "doc-reader"
  | "architect"
  | "developer"
  | "tester"
  | "qa"
  | "devops"
  | "monitor";

export interface AgentDefinition {
  id: AgentId;
  name: string;
  /** OpenRouter model id. Recorded for the roster; this slice never calls it. */
  model: string;
  fallbacks: readonly string[];
  responsibility: string;
  /**
   * Doc Reader is the only agent that would see raw docs, and it gets no tools.
   * Every other role would call tools only through the Tool Gateway.
   */
  tools: "none" | "gateway";
}

export type RunState =
  | "INTAKE"
  | "SPEC"
  | "DESIGN"
  | "G1"
  | "BUILD"
  | "TEST"
  | "REVIEW"
  | "G2"
  | "MERGE"
  | "ACTIVATE"
  | "MONITOR"
  | "NEEDS_HUMAN"
  | "HALTED";

export interface AgentTurnRequest {
  agentId: AgentId;
  /** Plain instruction for the stub. Raw API docs are not forwarded. */
  input: string;
}

export interface AgentTurnResult {
  stub: true;
  agentId: AgentId;
  model: string;
  message: string;
}

export interface ToolCall {
  agentId: AgentId;
  tool: string;
  args: Record<string, unknown>;
}

export interface ToolDecision {
  allowed: false;
  reason: string;
}
