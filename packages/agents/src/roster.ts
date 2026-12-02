import type { AgentDefinition } from "./types";

/**
 * Quality roster from the 2 Dec 2026 model note.
 * Fallbacks are listed for later wiring. Nothing here is invoked.
 */
export const ROSTER: readonly AgentDefinition[] = [
  {
    id: "orchestrator",
    name: "Orchestrator",
    model: "openai/gpt-6.2-sol",
    fallbacks: ["openai/gpt-6.1-terra", "baidu/ernie-5.5-flash-preview:free"],
    responsibility:
      "Plans the run, routes work, watches the $5 cap, and stops at human gates.",
    tools: "gateway",
  },
  {
    id: "doc-reader",
    name: "Doc Reader",
    model: "anthropic/claude-haiku-5.5",
    fallbacks: [
      "deepseek/deepseek-v4.1-flash-1017",
      "google/gemma-4-31b-it:free",
    ],
    responsibility:
      "Reads API docs into a typed spec. No tools. Raw docs stay in this role.",
    tools: "none",
  },
  {
    id: "architect",
    name: "Architect",
    model: "anthropic/claude-opus-5.5",
    fallbacks: ["openai/gpt-6.2-sol", "baidu/ernie-5.5-flash-preview:free"],
    responsibility: "Writes the TRD, HLD and LLD, and scores reuse against the SDK.",
    tools: "gateway",
  },
  {
    id: "developer",
    name: "Developer",
    model: "anthropic/claude-sonnet-5.5",
    fallbacks: ["moonshotai/kimi-k3.1-pro", "baidu/ernie-5.5-flash-preview:free"],
    responsibility:
      "Generates the client, auth, pagination, errors and logging, then opens a PR.",
    tools: "gateway",
  },
  {
    id: "tester",
    name: "Tester",
    model: "openai/gpt-6.1-terra",
    fallbacks: [
      "deepseek/deepseek-v4.1-flash-1017",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
    ],
    responsibility: "Runs sandbox UAT. Loops back to Developer at most 3 times.",
    tools: "gateway",
  },
  {
    id: "qa",
    name: "QA",
    model: "google/gemini-4-hydrogen",
    fallbacks: [
      "deepseek/deepseek-v4.1-flash-1017",
      "nvidia/nemotron-3-ultra-550b-a55b:free",
    ],
    responsibility: "Reviews the diff for write calls, secret leaks and copied SDK logic.",
    tools: "gateway",
  },
  {
    id: "devops",
    name: "DevOps",
    model: "openai/gpt-6-luna",
    fallbacks: [
      "deepseek/deepseek-v4.1-flash-1017",
      "nvidia/nemotron-3.5-lightning:free",
    ],
    responsibility: "Deploys only after a human prod gate. Can roll the version pointer back.",
    tools: "gateway",
  },
  {
    id: "monitor",
    name: "Monitor",
    model: "deepseek/deepseek-v4.1-flash-1017",
    fallbacks: ["openai/gpt-6-luna", "nvidia/nemotron-3.5-lightning:free"],
    responsibility: "Watches syncs and reports failures to the Orchestrator.",
    tools: "gateway",
  },
] as const;
