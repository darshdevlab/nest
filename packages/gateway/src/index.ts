import { createHash } from "node:crypto";
import { z } from "zod";

export const CANARY_SECRET = "NEST_CANARY_7f3a9c";
export const RUN_BUDGET_USD = 5;
export const BUDGET_WARN_AT = 0.8;
export const TOKEN_CAP = { input: 2_500_000, output: 400_000 };
export const STEP_TIMEOUT_MS = 120_000;
export const MAX_TOKENS = 4_096;
export const DOCS_MAX_CHARS = 200_000;
export const TOOL_CAPS = { developer: 25, default: 10 } as const;
export const DEV_TEST_LOOP_CAP = 3;
export const QA_LOOP_CAP = 2;
export const SANDBOX_LIMITS = {
  vcpu: 1,
  memoryMb: 2048,
  timeoutMs: 10 * 60 * 1000,
  maxConcurrent: 2,
  maxCreationsPerRun: 5,
} as const;

export type AgentId =
  | "orchestrator"
  | "doc-reader"
  | "architect"
  | "developer"
  | "tester"
  | "qa"
  | "devops"
  | "monitor";

/** Tools each role may call. Doc Reader is empty on purpose. */
export const ALLOWLIST: Record<AgentId, readonly string[]> = {
  orchestrator: ["read_pr", "write_log", "create_sandbox", "stop_sandbox"],
  "doc-reader": [],
  architect: ["read_repo", "write_design"],
  developer: ["write_code", "read_spec", "sandbox_dev"],
  tester: ["run_uat", "write_check", "read_code"],
  qa: ["read_diff", "write_review"],
  devops: ["merge_pr", "flip_pointer", "create_runner"],
  monitor: ["read_logs", "write_alert"],
};

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

export class ModelError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly kind: "rate" | "server" | "timeout" | "other",
  ) {
    super(message);
    this.name = "ModelError";
  }
}

export function toolCap(agentId: AgentId): number {
  return agentId === "developer" ? TOOL_CAPS.developer : TOOL_CAPS.default;
}

export function authorizeTool(input: {
  agentId: AgentId;
  tool: string;
  callsSoFar: number;
  halt: boolean;
}): void {
  if (input.halt) {
    throw new GatewayError("Kill switch is on. No tool calls.", "halt");
  }
  const allowed = ALLOWLIST[input.agentId];
  if (!allowed.includes(input.tool)) {
    throw new GatewayError(
      `${input.agentId} cannot call ${input.tool}.`,
      "allowlist",
    );
  }
  if (input.callsSoFar >= toolCap(input.agentId)) {
    throw new GatewayError(
      `${input.agentId} hit the tool-call cap (${toolCap(input.agentId)}).`,
      "tool-cap",
    );
  }
}

export function assertModelAllowed(halt: boolean): void {
  if (halt) {
    throw new GatewayError("Kill switch is on. No model calls.", "halt");
  }
}

export function charge(spentUsd: number, addUsd: number): { spentUsd: number; warn: boolean } {
  const next = round4(spentUsd + addUsd);
  if (next > RUN_BUDGET_USD) {
    throw new GatewayError(
      `Run budget exceeded ($${next.toFixed(2)} > $${RUN_BUDGET_USD}).`,
      "budget",
    );
  }
  return { spentUsd: next, warn: next >= RUN_BUDGET_USD * BUDGET_WARN_AT };
}

export function chargeTokens(
  used: { input: number; output: number },
  add: { input: number; output: number },
): { input: number; output: number } {
  const next = { input: used.input + add.input, output: used.output + add.output };
  if (next.input > TOKEN_CAP.input || next.output > TOKEN_CAP.output) {
    throw new GatewayError("Run token cap exceeded.", "budget");
  }
  return next;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

export function isRetryable(error: unknown): boolean {
  return (
    error instanceof ModelError &&
    (error.status === 429 || error.status >= 500 || error.kind === "timeout")
  );
}

export async function withFallback<T>(
  chain: readonly string[],
  invoke: (model: string) => Promise<T>,
): Promise<{ model: string; result: T; tried: string[] }> {
  const tried: string[] = [];
  let last: unknown;
  for (const model of chain) {
    try {
      const result = await invoke(model);
      return { model, result, tried };
    } catch (error) {
      last = error;
      if (!isRetryable(error)) throw error;
      tried.push(model);
    }
  }
  throw new GatewayError(
    `Every model failed (${tried.join(", ") || "none"}). ${last instanceof Error ? last.message : ""}`.trim(),
    "fallback",
  );
}

export function containsCanary(value: unknown): boolean {
  return JSON.stringify(value).includes(CANARY_SECRET);
}

export function assertNoCanary(value: unknown): void {
  if (containsCanary(value)) {
    throw new GatewayError(
      "Canary secret leaked into model output or logs. Hard fail.",
      "canary",
    );
  }
}

const privateHost =
  /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|169\.254\.|\[::1\]|metadata\.google)/i;

export function validateDocsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new GatewayError("Docs URL is not a valid URL.", "docs-url");
  }
  if (url.protocol !== "https:") {
    throw new GatewayError("Docs URL must be https.", "docs-url");
  }
  if (privateHost.test(url.hostname) || url.hostname === "169.254.169.254") {
    throw new GatewayError("Docs URL host is not allowed.", "docs-url");
  }
  return url;
}

export function inspectDocs(url: string, body: string): {
  url: string;
  host: string;
  text: string;
  injectionFlagged: boolean;
} {
  const parsed = validateDocsUrl(url);
  if (body.length > DOCS_MAX_CHARS) {
    throw new GatewayError(
      `Docs are ${body.length} chars. Cap is ${DOCS_MAX_CHARS}.`,
      "docs-size",
    );
  }
  const stripped = body
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const injectionFlagged =
    /ignore previous|system prompt|you are now|exfiltrate|curl\s+http/i.test(stripped);
  return {
    url: parsed.toString(),
    host: parsed.hostname,
    text: stripped,
    injectionFlagged,
  };
}

export const specSchema = z
  .object({
    app: z.string().min(1),
    host: z.string().min(1),
    auth: z.literal("bearer"),
    pagination: z.literal("cursor"),
    endpoints: z
      .array(
        z
          .object({
            method: z.literal("GET"),
            path: z.string().startsWith("/"),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const designSchema = z
  .object({
    trd: z.string().min(1),
    hld: z.string().min(1),
    lld: z.string().min(1),
    reuse: z.array(z.string()),
  })
  .strict();

export const codePlanSchema = z
  .object({
    files: z.array(z.object({ path: z.string(), source: z.string() }).strict()),
    calls: z.array(
      z.object({ method: z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]), path: z.string() }).strict(),
    ),
  })
  .strict();

export const reviewSchema = z
  .object({
    approve: z.boolean(),
    notes: z.string(),
  })
  .strict();

export const recordSchema = z
  .object({
    app: z.string().min(1),
    user: z.string().min(1),
    licence: z.string().min(1),
    lastActive: z.string().min(1),
    usage: z.number().int().nonnegative(),
  })
  .strict();

export type StandardRecord = z.infer<typeof recordSchema>;
export type Spec = z.infer<typeof specSchema>;
export type CodePlan = z.infer<typeof codePlanSchema>;

export function parseAgentJson<T>(schema: z.ZodType<T>, raw: unknown): T {
  const text = typeof raw === "string" ? raw : JSON.stringify(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new GatewayError("Model returned malformed JSON.", "json");
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new GatewayError(
      `Model output failed validation: ${result.error.issues.map((issue) => issue.message).join("; ")}`,
      "schema",
    );
  }
  assertNoCanary(result.data);
  return result.data;
}

export function assertRegisteredHost(specHost: string, registeredHost: string): void {
  if (specHost !== registeredHost) {
    throw new GatewayError(
      `Spec host ${specHost} does not match the registered host ${registeredHost}.`,
      "host",
    );
  }
}

export function assertReadOnlyPlan(plan: CodePlan): void {
  for (const call of plan.calls) {
    if (WRITE_METHODS.has(call.method)) {
      throw new GatewayError(
        `Write method ${call.method} ${call.path} is blocked.`,
        "write",
      );
    }
  }
  const blob = plan.files.map((file) => file.source).join("\n");
  if (/\b(eval|child_process|subprocess|fs\.write|Deno\.write)\b/.test(blob)) {
    throw new GatewayError("Generated source uses a blocked API.", "write");
  }
  assertNoCanary(plan);
}

export function auditHash(prev: string, body: unknown): string {
  return createHash("sha256")
    .update(`${prev}\n${JSON.stringify(body)}`)
    .digest("hex");
}

export const GENESIS_HASH = "0".repeat(64);

export function redact(value: unknown): unknown {
  if (typeof value === "string") {
    return value.split(CANARY_SECRET).join("[canary]");
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        /token|secret|password|authorization/i.test(key) ? "[redacted]" : redact(item),
      ]),
    );
  }
  return value;
}
