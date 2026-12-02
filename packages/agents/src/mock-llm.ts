import type { AgentId } from "@nest/gateway";
import type { Scenario } from "@nest/db";

export interface ModelUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface MockInput {
  scenario: Scenario;
  testLoops: number;
  qaLoops: number;
  docsText: string;
  injectionFlagged: boolean;
}

const GOOD_PLAN = {
  files: [
    {
      path: "src/client.ts",
      source:
        "export async function listUsers(get: (path: string) => Promise<unknown>) {\n  return get('/users');\n}\n",
    },
  ],
  calls: [
    { method: "GET", path: "/users" },
    { method: "GET", path: "/users" },
  ],
};

export function mockOutput(agent: AgentId, input: MockInput): unknown {
  switch (agent) {
    case "doc-reader":
      return {
        app: "Calendly",
        host: "api.calendly.com",
        auth: "bearer",
        pagination: "cursor",
        endpoints: [
          { method: "GET", path: "/users" },
          { method: "GET", path: "/scheduled_events" },
        ],
      };
    case "architect":
      return {
        trd: "Read Calendly users and event counts into the CloudEagle licence model.",
        hld: "Doc Reader spec, Developer GET client, Tester sandbox, human G2.",
        lld: "Cursor pagination, bearer auth injected by the gateway, strict record schema.",
        reuse: ["paginate", "proxyGet", "mapCalendlyUser"],
      };
    case "developer":
      if (input.scenario === "fix-loop" && input.testLoops === 0) {
        return {
          files: [{ path: "src/client.ts", source: "export const method = 'POST';" }],
          calls: [{ method: "POST", path: "/users" }],
        };
      }
      return GOOD_PLAN;
    case "qa":
      if (input.scenario === "qa-reject" && input.qaLoops < 2) {
        return { approve: false, notes: "Copied SDK pagination instead of importing it." };
      }
      return { approve: true, notes: "Read-only client. Reuse score accepted." };
    case "tester":
      return { approve: true, notes: "Sandbox result is authoritative." };
    case "devops":
      return { approve: true, notes: "Flip the active pointer after the human gate." };
    case "monitor":
      return { approve: true, notes: input.injectionFlagged ? "Docs were flagged." : "Sync healthy." };
    case "orchestrator":
      return { approve: true, notes: "Continue." };
    default:
      return { approve: false, notes: "Unknown agent." };
  }
}

export function mockUsage(agent: AgentId, model: string): ModelUsage {
  const table: Record<AgentId, ModelUsage> = {
    orchestrator: { model, inputTokens: 800, outputTokens: 120, costUsd: 0.003 },
    "doc-reader": { model, inputTokens: 1500, outputTokens: 200, costUsd: 0.001 },
    architect: { model, inputTokens: 1200, outputTokens: 400, costUsd: 0.012 },
    developer: { model, inputTokens: 2000, outputTokens: 600, costUsd: 0.01 },
    tester: { model, inputTokens: 700, outputTokens: 80, costUsd: 0.001 },
    qa: { model, inputTokens: 900, outputTokens: 100, costUsd: 0.002 },
    devops: { model, inputTokens: 300, outputTokens: 40, costUsd: 0.0002 },
    monitor: { model, inputTokens: 400, outputTokens: 40, costUsd: 0.0001 },
  };
  return table[agent];
}
