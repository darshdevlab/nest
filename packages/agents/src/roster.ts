import type { AgentDefinition } from "./types";

/**
 * Default mix for a Calendly run. About $1.96, about $1.30 with caching.
 * This is an estimate. Free fallbacks stay in the chain.
 */
export const CALENDLY_RUN_ESTIMATE =
  "About $1.96 per Calendly run. About $1.30 with caching. This is an estimate.";

export const MODEL_RUN_CAP_USD = 2;

export const ROSTER: readonly AgentDefinition[] = [
  {
    id: "orchestrator",
    name: "Orchestrator",
    model: "openai/gpt-6.1-terra",
    fallbacks: ["baidu/ernie-5.5-flash-preview:free"],
    responsibility:
      "Plans the run, routes work, watches spend, and is the only agent who talks to you.",
    why: "A fast instruction follower that can stay in the chat for the whole run without blowing the plan cap.",
    fit: "Best at planning, gates, and short replies. Larger models would spend the cap on conversation.",
    budgetUsd: 0.22,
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
    why: "Haiku reads long docs quickly and cheaply, which is most of this role.",
    fit: "Best at extraction. The architect model would be wasted on a first pass of the docs.",
    budgetUsd: 0.08,
    tools: "none",
  },
  {
    id: "architect",
    name: "Architect",
    model: "openai/gpt-6.2-sol",
    fallbacks: ["baidu/ernie-5.5-flash-preview:free"],
    responsibility: "Writes the TRD, HLD and LLD, and scores reuse against the SDK.",
    why: "Sol is the strongest structured writer in this mix, and the design is the document people approve.",
    fit: "Best at TRD, data model, and risk. A small model drops fields and safeguards.",
    budgetUsd: 0.48,
    tools: "gateway",
  },
  {
    id: "developer",
    name: "Developer",
    model: "qwen/qwen3-coder",
    fallbacks: ["deepseek/deepseek-v4.1-flash-1017", "moonshotai/kimi-k3.1-pro", "baidu/ernie-5.5-flash-preview:free"],
    responsibility:
      "Generates the client, auth, pagination, errors and logging, then opens a PR.",
    why: "Qwen3 Coder is a code specialist that answers directly without long hidden reasoning, so a full client lands in about a minute for a few cents.",
    fit: "Best at a typed client with pagination, retries, and logging. Kimi K3.1 Pro stays as a fallback: in live tests it took over two minutes and about $0.11 per attempt, and its first answer did not parse.",
    budgetUsd: 0.62,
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
    why: "Terra checks the sandbox result carefully and stays inside a small budget.",
    fit: "Best at pass or fail against the spec. It does not need the architect model.",
    budgetUsd: 0.22,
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
    why: "Gemini reviews a diff with a low rate and a long context window.",
    fit: "Best at spotting writes, secret leaks, and missing pagination. A code model would redo the diff instead of judging it.",
    budgetUsd: 0.18,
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
    why: "Luna handles the short deploy and merge steps without a premium code model.",
    fit: "Best at release steps and rollback. The developer model is already spent on the client.",
    budgetUsd: 0.1,
    tools: "gateway",
  },
  {
    id: "monitor",
    name: "Monitor",
    model: "deepseek/deepseek-v4.1-flash-1017",
    fallbacks: ["openai/gpt-6-luna", "nvidia/nemotron-3.5-lightning:free"],
    responsibility: "Watches syncs and reports failures to the Orchestrator.",
    why: "DeepSeek flash is inexpensive enough to check syncs after launch.",
    fit: "Best at short health checks. A frontier model would dominate the bill for a status line.",
    budgetUsd: 0.06,
    tools: "gateway",
  },
] as const;
