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

export const SIMULATED_LABEL = "AI: simulated until key added";

function endpointsFromDocs(text: string): { method: "GET"; path: string }[] {
  const paths = new Set<string>();
  for (const match of text.matchAll(/GET\s+https?:\/\/[^/\s]+(\/[A-Za-z0-9_./{}-]*)/gi)) {
    const path = match[1].split("?")[0].replace(/\/$/, "") || "/";
    if (path.startsWith("/")) paths.add(path);
  }
  for (const match of text.matchAll(/\bGET\s+(\/[A-Za-z0-9_./{}-]+)/g)) {
    paths.add(match[1].split("?")[0].replace(/\/$/, "") || "/");
  }
  return [...paths].slice(0, 8).map((path) => ({ method: "GET" as const, path }));
}

function hostFromDocs(text: string): string {
  const endpoint = text.match(/GET\s+https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/i);
  if (endpoint) return endpoint[1];
  const match = text.match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/i);
  return match?.[1] ?? "";
}

function appFromDocs(text: string, host: string): string {
  if (/calendly/i.test(text) || /calendly/i.test(host)) return "Calendly";
  const label = host.split(".")[0] ?? "";
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : "";
}

export function mockOutput(agent: AgentId, input: MockInput): unknown {
  const host = hostFromDocs(input.docsText);
  const endpoints = endpointsFromDocs(input.docsText);
  const app = appFromDocs(input.docsText, host);
  switch (agent) {
    case "doc-reader":
      return {
        app,
        host,
        auth: "bearer",
        pagination: "cursor",
        endpoints,
      };
    case "architect":
      return {
        trd: `Read ${app || "the API"} into the CloudEagle licence model. Simulated until an OpenRouter key is set.`,
        hld: "Doc Reader spec, Developer GET client, Tester sandbox, human gates G1 and G2.",
        lld: "Cursor pagination, bearer auth injected by the gateway, strict record schema.",
        reuse: ["paginate", "proxyGet"],
      };
    case "developer":
      if (input.scenario === "fix-loop" && input.testLoops === 0) {
        return {
          files: [{ path: "src/client.ts", source: "export const method = 'POST';" }],
          calls: [{ method: "POST", path: endpoints[0]?.path ?? "/users" }],
        };
      }
      return {
        files: [
          {
            path: "src/client.ts",
            source: `export async function list(get) {\n  return get('${endpoints[0]?.path ?? "/"}');\n}\n`,
          },
        ],
        calls: (endpoints.length ? endpoints : [{ method: "GET", path: "/" }]).map((endpoint) => ({
          method: "GET",
          path: endpoint.path,
        })),
      };
    case "qa":
      if (input.scenario === "qa-reject" && input.qaLoops < 2) {
        return { approve: false, notes: "Copied SDK pagination instead of importing it." };
      }
      return { approve: true, notes: "Read-only client. Reuse score accepted. Simulated review." };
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
