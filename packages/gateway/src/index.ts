import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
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

export function assertPublicHost(host: string): void {
  if (!host || host.includes("/") || host.includes(":") || privateHost.test(host) || host === "169.254.169.254") {
    throw new GatewayError(`Host ${host || "(empty)"} is not allowed.`, "host");
  }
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

export function encryptToken(plain: string, keyMaterial: string): string {
  if (!keyMaterial) throw new GatewayError("TOKEN_ENCRYPTION_KEY is not configured.", "encryption");
  const key = createHash("sha256").update(keyMaterial).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, data]).toString("base64");
}

export function decryptToken(payload: string, keyMaterial: string): string {
  if (!keyMaterial) throw new GatewayError("TOKEN_ENCRYPTION_KEY is not configured.", "encryption");
  const key = createHash("sha256").update(keyMaterial).digest();
  const raw = Buffer.from(payload, "base64");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

export function tokenHint(plain: string): string {
  const tail = plain.slice(-4);
  return tail ? `••••${tail}` : "••••";
}

export function stripHtml(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export interface DocsResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export interface DocsFetch {
  (url: string, init?: { redirect?: "manual"; signal?: AbortSignal }): Promise<DocsResponse>;
}

const SPEC_DOWNLOAD_MAX = 2_000_000;

export function condenseSpec(raw: string): string {
  const serverMatch = raw.match(/"url"\s*:\s*"(https:\/\/[^"]+)"|url:\s*(https:\/\/\S+)/);
  const server = (serverMatch?.[1] || serverMatch?.[2] || "").replace(/\/$/, "");
  const paths = new Set<string>();
  let current: string | null = null;
  for (const line of raw.split("\n")) {
    const path = /^ {2}(\/[^:\s]+):\s*$/.exec(line);
    if (path) {
      current = path[1];
      continue;
    }
    if (current && /^ {4}get:/.test(line)) paths.add(current);
  }
  for (const match of raw.matchAll(/"(\/[^"]+)"\s*:\s*\{[^{}]*"get"/g)) paths.add(match[1]);
  return [...paths]
    .slice(0, 40)
    .map((path) => `GET ${server}${path}`)
    .join("\n");
}

export async function fetchDocs(url: string, fetchImpl: DocsFetch = fetch): Promise<string> {
  const page = await loadPage(url, fetchImpl);
  const linked = page.text.match(/https:\/\/[^"'<>\s]+(?:openapi|swagger)[^"'<>\s]*\.(?:json|yaml|yml)/i);
  if (!linked) return page.text;
  try {
    const target = validateDocsUrl(linked[0]);
    if (target.hostname !== page.finalUrl.hostname) return page.text;
    const spec = condenseSpec(await loadRaw(target.toString(), fetchImpl));
    if (!spec) return page.text;
    return `${page.text}\n${spec}`.slice(0, DOCS_MAX_CHARS);
  } catch {
    return page.text;
  }
}

function markdownAlternate(header: string | null, base: URL): string | null {
  if (!header) return null;
  for (const part of header.split(",")) {
    if (!/text\/markdown/i.test(part)) continue;
    const match = part.match(/<([^>]+)>/);
    if (!match) continue;
    const next = new URL(match[1], base);
    if (next.protocol === "https:" && next.hostname === base.hostname) return next.toString();
  }
  return null;
}

async function loadPage(url: string, fetchImpl: DocsFetch, hops = 0): Promise<{ finalUrl: URL; text: string }> {
  const response = await readResponse(url, fetchImpl, hops);
  const type = response.headers.get("content-type") ?? "";
  const markdown =
    !type.includes("markdown") && !response.finalUrl.pathname.endsWith(".md")
      ? markdownAlternate(response.headers.get("link"), response.finalUrl)
      : null;
  if (markdown && markdown !== response.finalUrl.toString()) return loadPage(markdown, fetchImpl, hops);
  const text = stripHtml(response.raw);
  if (text.length > DOCS_MAX_CHARS) {
    throw new GatewayError(`Docs are ${text.length} chars. Cap is ${DOCS_MAX_CHARS}.`, "docs-size");
  }
  return { finalUrl: response.finalUrl, text };
}

async function loadRaw(url: string, fetchImpl: DocsFetch, hops = 0): Promise<string> {
  const response = await readResponse(url, fetchImpl, hops);
  if (response.raw.length > SPEC_DOWNLOAD_MAX) {
    throw new GatewayError(`Spec download is over ${SPEC_DOWNLOAD_MAX} chars.`, "docs-size");
  }
  return response.raw;
}

async function readResponse(
  url: string,
  fetchImpl: DocsFetch,
  hops: number,
): Promise<{ finalUrl: URL; headers: DocsResponse["headers"]; raw: string }> {
  const parsed = validateDocsUrl(url);
  const response = await fetchImpl(parsed.toString(), {
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status >= 300 && response.status < 400) {
    if (hops >= 3) throw new GatewayError("Docs URL redirected too many times.", "docs-url");
    const location = response.headers.get("location");
    if (!location) throw new GatewayError("Docs URL redirected without a location.", "docs-url");
    return readResponse(new URL(location, parsed).toString(), fetchImpl, hops + 1);
  }
  if (response.status < 200 || response.status >= 300) {
    throw new GatewayError(`Docs URL returned ${response.status}.`, "docs-url");
  }
  return { finalUrl: parsed, headers: response.headers, raw: await response.text() };
}

export function usingOpenRouter(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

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
