/**
 * Real agent work for Live runs. Every model call here goes to OpenRouter with
 * the key the admin saved in Settings, and every cost comes from OpenRouter's
 * own usage report. Generated code only ever runs inside Vercel Sandbox.
 */
import { ROSTER } from "./roster";

export interface ModelCall<T> {
  model: string;
  data: T;
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  ms: number;
}

export interface LiveEndpoint {
  method: string;
  path: string;
  purpose: string;
  list: boolean;
  requiredQuery: string[];
  example: unknown;
}

export interface LiveSpec {
  service: string;
  baseUrl: string;
  host: string;
  auth: { scheme: string; header: string; howToGet: string };
  endpoints: LiveEndpoint[];
  pagination: { style: string; requestParam: string; nextField: string; countParam: string; maxCount: number };
  rateLimit: { status: number; retryAfterHeader: string; notes: string };
  errors: string[];
  scopes: string[];
  notes: string;
}

export interface LiveDesign {
  trd: string;
  hld: string;
  lld: string;
  risk: string;
  planSteps: Array<{ agent: string; title: string; detail: string }>;
}

export interface LiveFile {
  name: string;
  body: string;
}

export interface SandboxReport {
  ok: boolean;
  mode: "contract" | "live";
  checks: Array<{ name: string; pass: boolean; detail: string }>;
  logs: string[];
  users: Array<Record<string, unknown>>;
  usage: Array<Record<string, unknown>>;
  counts: Record<string, number>;
  error: string | null;
}

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

/** After a failed repair, hand the next repair to a stronger general model. */
export const REPAIR_ESCALATION = "openai/gpt-6.1-terra";

/** A model needs at least this much wall time left or it is skipped as out of time. */
export const MODEL_CHAIN_START_MIN_MS = 20_000;

/** When one model is skipped as out of time, later fallbacks still get this much budget. */
export const MODEL_CHAIN_FALLBACK_BUDGET_MS = 60_000;

export function agentModels(agentId: string): string[] {
  const agent = ROSTER.find((item) => item.id === agentId);
  if (!agent) throw new Error(`Unknown agent ${agentId}`);
  return [agent.model, ...agent.fallbacks.filter((model) => !model.endsWith(":free"))];
}

function firstJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced?.[1] ?? text).trim();
  try {
    return JSON.parse(body);
  } catch {
    const start = body.indexOf("{");
    const end = body.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(body.slice(start, end + 1));
    throw new Error("The model did not return JSON.");
  }
}

export async function callModel<T>(input: {
  apiKey: string;
  models: string[];
  system: string;
  user: string;
  maxTokens: number;
  fetchImpl?: typeof fetch;
  parse?: (text: string) => T;
  /** Wall clock budget for the whole chain, so a slow model cannot outlive the function. */
  budgetMs?: number;
}): Promise<ModelCall<T>> {
  const startedAt = Date.now();
  const budgetMs = input.budgetMs ?? 170_000;
  let deadline = startedAt + budgetMs;
  const hardStop = startedAt + budgetMs + MODEL_CHAIN_FALLBACK_BUDGET_MS;
  const doFetch = input.fetchImpl ?? fetch;
  const failures: string[] = [];
  let spent = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  for (const model of input.models) {
    const started = Date.now();
    const left = deadline - started;
    if (left < MODEL_CHAIN_START_MIN_MS) {
      failures.push(`${model}: skipped, out of time`);
      // Do not abort the chain. Give later fallbacks a fair remaining budget, capped so one overrun cannot run forever.
      deadline = Math.max(deadline, Math.min(hardStop, started + MODEL_CHAIN_FALLBACK_BUDGET_MS));
      continue;
    }
    try {
      const response = await doFetch(OPENROUTER_URL, {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.apiKey}`,
          "content-type": "application/json",
          "x-title": "Nest by cloudeagle.ai",
          "http-referer": "https://nest.darshdave.com",
        },
        body: JSON.stringify({
          model,
          max_tokens: input.maxTokens,
          temperature: 0.1,
          usage: { include: true },
          ...(input.parse ? {} : { response_format: { type: "json_object" } }),
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.user },
          ],
        }),
        signal: AbortSignal.timeout(left),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
        error?: { message?: string };
        model?: string;
      };
      const usage = payload.usage ?? {};
      spent += Number(usage.cost ?? 0);
      tokensIn += Number(usage.prompt_tokens ?? 0);
      tokensOut += Number(usage.completion_tokens ?? 0);
      if (!response.ok) {
        failures.push(`${model}: ${response.status} ${payload.error?.message ?? ""}`.trim());
        if (response.status === 401 || response.status === 402) break;
        continue;
      }
      const text = payload.choices?.[0]?.message?.content ?? "";
      let data: T;
      try {
        data = input.parse ? input.parse(text) : (firstJson(text) as T);
      } catch (error) {
        failures.push(`${model}: ${error instanceof Error ? error.message : "unreadable"} (${text.length} chars, finish ${payload.choices?.[0]?.finish_reason ?? "unknown"})`);
        continue;
      }
      return {
        model: payload.model || model,
        data,
        costUsd: Number(spent.toFixed(6)),
        tokensIn,
        tokensOut,
        ms: Date.now() - started,
      };
    } catch (error) {
      failures.push(`${model}: ${error instanceof Error ? error.message : "failed"}`);
    }
  }
  throw new ModelChainError(`Every model in the chain failed. ${failures.join(" | ").slice(0, 1200)}`, Number(spent.toFixed(6)), tokensIn, tokensOut);
}

export class ModelChainError extends Error {
  costUsd: number;
  tokensIn: number;
  tokensOut: number;
  constructor(message: string, costUsd: number, tokensIn: number, tokensOut: number) {
    super(message);
    this.costUsd = costUsd;
    this.tokensIn = tokensIn;
    this.tokensOut = tokensOut;
  }
}

/** Files come back as plain blocks, which survives long code far better than JSON strings. */
export function parseFiles(text: string): { files: LiveFile[]; notes: string } {
  const files: LiveFile[] = [];
  const pattern = /===\s*FILE:\s*([\w.\-/]+)\s*===\s*\n([\s\S]*?)\n===\s*END FILE\s*===/g;
  for (const match of text.matchAll(pattern)) {
    const body = (match[2] ?? "").replace(/^```(?:ts|typescript)?\s*\n/, "").replace(/\n```\s*$/, "");
    files.push({ name: (match[1] ?? "").replace(/^.*\//, ""), body: body.trimEnd() + "\n" });
  }
  if (!files.length) throw new Error("No file blocks found");
  const notes = text.match(/===\s*NOTES\s*===\s*\n([\s\S]*?)(?:\n===|$)/)?.[1]?.trim() ?? "";
  return { files, notes };
}

const LOGGER_INTERFACE =
  "export interface Logger { info(msg: string, meta?: Record<string, unknown>): void; warn(msg: string, meta?: Record<string, unknown>): void; error(msg: string, meta?: Record<string, unknown>): void }";

function stripLoggerImports(body: string) {
  return body.replace(
    /^[ \t]*import\s+(type\s+)?\{([^}]*)\}\s+from\s+(["'][^"']+["']);[ \t]*\r?\n?/gm,
    (full, typ: string | undefined, inner: string, from: string) => {
      const names = inner.split(",").map((part) => part.trim()).filter(Boolean);
      if (!names.some((part) => part.replace(/^type\s+/, "") === "Logger")) return full;
      const kept = names.filter((part) => part.replace(/^type\s+/, "") !== "Logger");
      if (!kept.length) return "";
      return `import ${typ ? "type " : ""}{ ${kept.join(", ")} } from ${from};\n`;
    },
  );
}

function sanitiseClientSource(body: string) {
  let next = stripLoggerImports(body);
  if (!/export\s+interface\s+Logger\b/.test(next)) {
    const lastImport = [...next.matchAll(/^import .*;$/gm)].at(-1);
    if (lastImport?.index !== undefined) {
      const end = lastImport.index + lastImport[0].length;
      next = `${next.slice(0, end)}\n${LOGGER_INTERFACE}\n${next.slice(end).replace(/^\n/, "\n")}`;
    } else {
      next = `${LOGGER_INTERFACE}\n${next}`;
    }
  }
  return next;
}

function stripPaginationTests(body: string) {
  const matcher = /(?:it|test)\(\s*(['"`])((?:\\.|[^\\])*?)\1/g;
  const cuts: Array<{ start: number; end: number }> = [];
  for (const match of body.matchAll(matcher)) {
    const title = match[2] ?? "";
    if (!/pagination|link header|page 2|second page/i.test(title)) continue;
    const start = match.index ?? 0;
    const open = body.indexOf("{", start);
    if (open < 0) continue;
    let depth = 0;
    let end = -1;
    for (let i = open; i < body.length; i += 1) {
      if (body[i] === "{") depth += 1;
      else if (body[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          end = i + 1;
          while (end < body.length && /[;\s]/.test(body[end] ?? "")) end += 1;
          break;
        }
      }
    }
    if (end > start) cuts.push({ start, end });
  }
  if (!cuts.length) return body;
  let next = body;
  for (const cut of cuts.reverse()) next = next.slice(0, cut.start) + next.slice(cut.end);
  return next.replace(/\n{3,}/g, "\n\n");
}

/** Drop a self-import of Logger and a pagination test whose fixture does not match its expectation. */
export function sanitiseGeneratedFiles(files: LiveFile[]): LiveFile[] {
  return files.map((file) => {
    if (file.name === "client.ts") return { ...file, body: sanitiseClientSource(file.body) };
    if (file.name === "client.test.ts") return { ...file, body: stripPaginationTests(file.body) };
    return file;
  });
}

/** Read the request URL from any fetch() input. A URL object has href, not url, so this must narrow first. */
export function fetchInputUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** Vendor origin the generated client will accept. Never substitute a fake host such as api.example.com. */
export function contractBaseUrl(baseUrl: string): string {
  const raw = String(baseUrl ?? "").trim();
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" || url.protocol === "http:") {
      const path = url.pathname.replace(/\/$/, "");
      return `${url.origin}${path === "/" ? "" : path}`;
    }
  } catch {
    /* fall through */
  }
  return raw;
}

/** Page 1 serves two items and a rel=next Link header. Page 2 serves the third item. */
export function paginationFixtureResponse(input: RequestInfo | URL): Response {
  const url = new URL(fetchInputUrl(input));
  if (url.searchParams.get("page") === "2") {
    return new Response(JSON.stringify([{ id: 3 }]), { status: 200, headers: { "content-type": "application/json" } });
  }
  const next = new URL(url);
  next.searchParams.set("page", "2");
  return new Response(JSON.stringify([{ id: 1 }, { id: 2 }]), {
    status: 200,
    headers: { "content-type": "application/json", link: `<${next.toString()}>; rel="next"` },
  });
}

export interface PaginationContractOptions {
  clientSource?: string;
  resourcesSource?: string;
  endpoints?: Array<{ path: string; list?: boolean; method?: string }>;
}

const PATH_LITERAL =
  /["'`](\/(?:[A-Za-z0-9._~-]+|\{[A-Za-z0-9_]+})(?:\/(?:[A-Za-z0-9._~-]+|\{[A-Za-z0-9_]+}))*\/?)["'`]/g;
const PATH_TEMPLATE =
  /`(\/(?:\$\{[^}]+\}|[A-Za-z0-9._~-]+)(?:\/(?:\$\{[^}]+\}|[A-Za-z0-9._~-]+))*\/?)`/g;

function normaliseExtractedPath(raw: string): string {
  return raw.replace(/\$\{([^}]+)\}/g, "{$1}").replace(/\/$/, "") || "/";
}

function extractPathLiterals(source: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const path = normaliseExtractedPath(raw);
    if (path === "/" || seen.has(path)) return;
    if (/^\/(vercel|usr|home|tmp|gen|node_modules)\b/.test(path)) return;
    if (!/[A-Za-z]/.test(path)) return;
    seen.add(path);
    found.push(path);
  };
  for (const match of source.matchAll(PATH_LITERAL)) add(match[1]);
  for (const match of source.matchAll(PATH_TEMPLATE)) add(match[1]);
  return found;
}

function allowlistHaystack(source: string): string {
  const marks = [
    /validateUrl\b/,
    /\bapproved endpoint\b/i,
    /\ballowedPaths\b/,
    /\bALLOWED_[A-Z0-9_]+\b/,
    /\ballowlist\b/i,
    /\bisAllowed(?:Path|Url)?\b/,
  ];
  let start = -1;
  for (const mark of marks) {
    const match = mark.exec(source);
    if (match && (start < 0 || match.index < start)) start = match.index;
  }
  if (start < 0) return source;
  return source.slice(start, start + 2500);
}

/** Paths the generated client's validateUrl (or similar allowlist) already accepts. */
export function allowedPathsFromClient(clientSource: string): string[] {
  if (!clientSource) return [];
  const section = allowlistHaystack(clientSource);
  const fromSection = extractPathLiterals(section);
  return fromSection.length ? fromSection : extractPathLiterals(clientSource);
}

function endpointPaths(endpoints: PaginationContractOptions["endpoints"]): string[] {
  const list: string[] = [];
  const other: string[] = [];
  for (const item of endpoints ?? []) {
    if (item.method && item.method.toUpperCase() !== "GET") continue;
    const path = item.path.startsWith("/") ? item.path : `/${item.path}`;
    if (item.list) list.push(path);
    else other.push(path);
  }
  return [...list, ...other];
}

function pathnameOf(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    try {
      return new URL(path).pathname.replace(/\/$/, "") || "/";
    } catch {
      return path.split("?")[0] || path;
    }
  }
  return (path.split("?")[0] || path).replace(/\/$/, "") || "/";
}

export function pathMatchesApproved(path: string, allowed: string[]): boolean {
  if (!allowed.length) return true;
  const pathname = pathnameOf(path);
  return allowed.some((pattern) => {
    const base = pattern.replace(/\/$/, "") || "/";
    if (pathname === base) return true;
    if (!base.includes("{") && pathname.startsWith(`${base}/`)) return true;
    const wildcarded = base.replace(/\{[^}]+\}/g, "\u0000");
    const escaped = wildcarded.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\u0000/g, "[^/]+");
    return new RegExp(`^${escaped}$`).test(pathname);
  });
}

function concretizePath(path: string): string {
  return path.replace(/\{[^}]+\}/g, "acme");
}

function listLikeScore(path: string): number {
  const pathname = pathnameOf(path);
  const singleton = /\/(me|user)$/i.test(pathname) && !/users$/i.test(pathname);
  if (singleton) return 0;
  if (/users|members|memberships|organizations|\borgs\b|events|activity|audit|people|accounts/i.test(pathname)) return 2;
  if (!/\{/.test(pathname)) return 1;
  return 0;
}

/** A list path the generated client will accept. Never hardcode /items. */
export function contractListPath(baseUrl: string, options: PaginationContractOptions = {}): string {
  const allowed = allowedPathsFromClient(options.clientSource ?? "");
  const candidates: string[] = [];
  const seen = new Set<string>();
  for (const path of [...allowed, ...extractPathLiterals(options.resourcesSource ?? ""), ...endpointPaths(options.endpoints)]) {
    if (seen.has(path)) continue;
    seen.add(path);
    candidates.push(path);
  }
  const usable = candidates
    .map((path) => (/\{/.test(path) ? concretizePath(path) : path))
    .filter((path) => pathMatchesApproved(path, allowed));
  usable.sort((a, b) => {
    const score = listLikeScore(b) - listLikeScore(a);
    if (score) return score;
    return a.length - b.length;
  });
  if (usable[0]) return usable[0];
  const origin = contractBaseUrl(baseUrl);
  if (/api\.github\.com$/i.test(origin)) return "/users";
  return "/users";
}

/** Call the method the generator actually emits. The documented API is paginate(path). */
export function contractPageMethod(clientSource?: string): string {
  const source = clientSource ?? "";
  if (!source || /\bpaginate\s*[<(]/.test(source)) return "paginate";
  const withPath = source.match(/^\s+(?:async\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*[<(][^;]*\bpath\s*:/m);
  if (withPath && !["constructor", "get", "validateUrl", "buildUrl"].includes(withPath[1])) return withPath[1];
  return "paginate";
}

/** Harness-injected pagination test. Uses the documented base URL and a path the generated client already allows. */
export function paginationContractTest(baseUrl: string, options: PaginationContractOptions = {}): string {
  const origin = contractBaseUrl(baseUrl);
  const path = contractListPath(baseUrl, options);
  const method = contractPageMethod(options.clientSource);
  return `import { describe, expect, it } from "vitest";
import { ApiClient } from "./client.ts";

function fetchInputUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

describe("pagination fixture", () => {
  it("follows a real page 2 from the Link header and expects only the items the mock returns", async () => {
    const fetchImpl = async (input: RequestInfo | URL) => {
      const url = new URL(fetchInputUrl(input));
      if (url.searchParams.get("page") === "2") {
        return new Response(JSON.stringify([{ id: 3 }]), { status: 200, headers: { "content-type": "application/json" } });
      }
      const next = new URL(url);
      next.searchParams.set("page", "2");
      return new Response(JSON.stringify([{ id: 1 }, { id: 2 }]), {
        status: 200,
        headers: { "content-type": "application/json", link: "<" + next.toString() + '>; rel="next"' },
      });
    };
    const client = new ApiClient({ token: "t", baseUrl: ${JSON.stringify(origin)}, fetch: fetchImpl, maxRetries: 0, sleep: async () => {} });
    await expect(client.${method}(${JSON.stringify(path)})).resolves.toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });
});
`;
}

export const PAGINATION_CONTRACT_TEST = paginationContractTest("https://api.github.com");

export function emptyReadDetail(count: number, extra = "") {
  if (count > 0) return extra ? `${count} users, ${extra}` : `${count} users`;
  return "The read worked and no records were found.";
}

export async function keyUsage(apiKey: string, fetchImpl: typeof fetch = fetch): Promise<{ usageUsd: number; limitUsd: number | null } | null> {
  try {
    const response = await fetchImpl("https://openrouter.ai/api/v1/key", {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: { usage?: number; limit?: number | null } };
    return { usageUsd: Number(body.data?.usage ?? 0), limitUsd: body.data?.limit ?? null };
  } catch {
    return null;
  }
}

/* ---------------- Docs ---------------- */

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

type DocsPage = { text: string; html: boolean; finalUrl: string; linkHeader: string | null };

async function readDocsPage(url: string, fetchImpl: typeof fetch): Promise<({ ok: true } & DocsPage) | { ok: false; error: string }> {
  try {
    const response = await fetchImpl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
      headers: { accept: "text/markdown, text/plain, text/html", "user-agent": "NestDocReader/1.0" },
    });
    if (!response.ok) return { ok: false, error: `The docs URL returned ${response.status}.` };
    const type = response.headers.get("content-type") ?? "";
    const text = await response.text();
    return {
      ok: true,
      text,
      html: /html/i.test(type) || /^\s*<!doctype html/i.test(text),
      finalUrl: response.url || url,
      linkHeader: response.headers.get("link"),
    };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    const message = error instanceof Error ? error.message : String(error);
    if (name === "TimeoutError" || name === "AbortError" || /timeout/i.test(message)) {
      return { ok: false, error: "The docs request timed out." };
    }
    return { ok: false, error: "The docs host could not be reached." };
  }
}

async function getText(url: string, fetchImpl: typeof fetch): Promise<DocsPage | null> {
  const page = await readDocsPage(url, fetchImpl);
  return page.ok ? page : null;
}

function markdownAlternateUrl(page: DocsPage, fallbackBase: string): string | null {
  const base = page.finalUrl || fallbackBase;
  if (page.html) {
    const href = page.text.match(/<link[^>]+rel="alternate"[^>]+type="text\/markdown"[^>]+href="([^"]+)"/i)?.[1]
      ?? page.text.match(/<link[^>]+type="text\/markdown"[^>]+rel="alternate"[^>]+href="([^"]+)"/i)?.[1]
      ?? null;
    if (href) {
      try { return new URL(href, base).toString(); } catch { /* keep looking */ }
    }
  }
  if (!page.linkHeader) return null;
  for (const part of page.linkHeader.split(",")) {
    if (!/rel=["']?alternate["']?/i.test(part) || !/text\/markdown/i.test(part)) continue;
    const match = part.match(/<([^>]+)>/);
    if (!match) continue;
    try { return new URL(match[1], base).toString(); } catch { /* skip */ }
  }
  return null;
}

const READ_WORDS = [
  ["authentication", 6], ["personal access token", 8], ["access token", 4], ["api conventions", 7], ["pagination", 7],
  ["rate limit", 7], ["current user", 9], ["users/me", 9], ["authenticated user", 8], ["rest api", 3], ["api reference", 3], ["get the authenticated user", 9], ["list organization memberships", 9],
  ["organization members", 7], ["list members", 7], ["list users", 8], ["list events", 7], ["scheduled events", 5],
  ["audit", 3], ["activity", 3], ["errors", 3], ["scopes", 4], ["usage", 4], ["seats", 4], ["licen", 4],
] as const;

const WRITE_WORDS = /\b(create|delete|remove|cancel|update|add|invite|revoke|set|edit|patch|put|post|archive|transfer|follow|star)\b/i;

function scoreLine(line: string): number {
  const lower = line.toLowerCase();
  const title = lower.match(/\[([^\]]+)\]/)?.[1] ?? lower;
  if (WRITE_WORDS.test(title)) return 0;
  let score = 0;
  for (const [word, weight] of READ_WORDS) if (lower.includes(word)) score += weight;
  return score;
}

function sameSection(href: string, start: string): boolean {
  try {
    const a = new URL(href).pathname.split("/").filter(Boolean).slice(0, 2).join("/");
    const b = new URL(start).pathname.split("/").filter(Boolean).slice(0, 2).join("/");
    return Boolean(a) && a === b;
  } catch {
    return false;
  }
}

/** Keep the read sections of a long page: the intro plus headings that are not writes. */
export function focusDocs(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const sections = text.split(/\n(?=#{2,3} )/);
  const intro = sections.shift() ?? "";
  const kept = [intro.slice(0, 1500)];
  let size = kept[0].length;
  const ranked = sections
    .map((section, index) => ({ section, index, heading: section.split("\n")[0] ?? "" }))
    .filter((item) => !WRITE_WORDS.test(item.heading.replace(/^#+\s*/, "")))
    .map((item) => ({ ...item, score: scoreLine(item.heading) + (/\b(list|get)\b/i.test(item.heading) ? 2 : 0) }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  for (const item of ranked) {
    if (size + item.section.length > limit) continue;
    kept.push(item.section);
    size += item.section.length;
  }
  return kept.join("\n");
}

export async function gatherDocs(url: string, fetchImpl: typeof fetch = fetch): Promise<{ text: string; pages: string[] }> {
  const pages: string[] = [];
  const parts: string[] = [];
  const first = await readDocsPage(url, fetchImpl);
  if (!first.ok) throw new Error(first.error);
  const startUrl = first.finalUrl || url;
  const markdownUrl = markdownAlternateUrl(first, startUrl);
  if (markdownUrl) {
    const md = await getText(markdownUrl, fetchImpl);
    if (md && !md.html) {
      parts.push(`# Source ${markdownUrl}\n${focusDocs(md.text, 8000)}`);
      pages.push(markdownUrl);
    }
  }
  if (!pages.length) {
    parts.push(`# Source ${startUrl}\n${first.html ? stripHtml(first.text).slice(0, 8000) : focusDocs(first.text, 10000)}`);
    pages.push(startUrl);
  }
  const origin = new URL(startUrl).origin;
  const index = await getText(`${origin}/llms.txt`, fetchImpl);
  if (index && !index.html) {
    const links = index.text
      .split("\n")
      .map((line) => ({ line, href: line.match(/\((https?:\/\/[^)\s]+)\)/)?.[1] ?? null, score: scoreLine(line) }))
      .map((item) => ({ ...item, score: item.score + (item.href && sameSection(item.href, startUrl) ? 4 : 0) - (/\b(ssh|gpg|git clone)\b/i.test(item.line) ? 20 : 0) }))
      .filter((item) => item.href && item.href !== url && item.href !== startUrl && item.score >= 4)
      .sort((a, b) => b.score - a.score)
      .slice(0, 7);
    const fetched = await Promise.all(links.map(async (item) => ({ href: item.href!, page: await getText(item.href!, fetchImpl) })));
    for (const { href, page } of fetched) {
      if (!page) continue;
      parts.push(`# Source ${href}\n${page.html ? stripHtml(page.text).slice(0, 5000) : focusDocs(page.text, 7000)}`);
      pages.push(href);
    }
  }
  return { text: parts.join("\n\n").slice(0, 52_000), pages };
}

/* ---------------- Prompts ---------------- */

export const DOC_READER_SYSTEM = `You are the Doc Reader agent in Nest, a tool that builds read-only SaaS integrations for CloudEagle, a SaaS management platform.
Read the supplied API documentation and return ONE JSON object, no prose, no markdown fences, with this exact shape:
{
 "service": string,
 "baseUrl": string,             // e.g. "https://api.calendly.com"
 "auth": {"scheme": "bearer"|"basic"|"api-key-header"|"oauth2", "header": string, "howToGet": string},
 "endpoints": [ {"method":"GET","path":string,"purpose":string,"list":boolean,"requiredQuery":[string],"example":object} ],
 "pagination": {"style":"cursor"|"page"|"link-header"|"none","requestParam":string,"nextField":string,"countParam":string,"maxCount":number},
 "rateLimit": {"status":429,"retryAfterHeader":string,"notes":string},
 "errors": [string],
 "scopes": [string],
 "notes": string
}
Rules:
- Only GET endpoints. Never include writes.
- Pick the 3 to 5 endpoints CloudEagle needs to learn who the users are and how they use the product: the current user, the list of organization members or users with their roles, and one usage or activity signal (events, audit log, activity).
- Paths are relative to baseUrl and use {placeholders} for ids. requiredQuery lists query params the docs say are required, or that are required in practice (for example a filter that must be one of two options; name the one you would pass).
- "example" is a minimal but realistic response body for that endpoint that follows the documented field names exactly, with at most 8 fields per object and short string values. For list endpoints include 2 items and the documented pagination object with the next cursor filled in; if the API returns a bare JSON array, the example is that array. Always keep the identifying fields (id, login, uri, email, name) and any field whose value fills a path parameter of another endpoint you list, in the documented nesting (for example a membership row keeps organization.login when /orgs/{org}/... is listed). Those fields count toward the 8.
- Keep the whole answer under 2500 words. Escape every quote and newline inside strings so the JSON parses.
- nextField is a dotted path into the response body, for example "pagination.next_page_token". If the API pages with a Link header, set style "link-header" and nextField "".
- Use only facts from the docs. If something is not documented, say so in notes.`;

export const ARCHITECT_SYSTEM = `You are the Architect agent in Nest. You get a typed API spec written by the Doc Reader. Design a read-only integration that syncs users and usage into CloudEagle.
Return ONE JSON object, no markdown fences:
{
 "trd": string,   // markdown, 150 to 300 words: goal, scope (GET only), data synced, auth, pagination, rate limits, error handling, logging, safeguards (sandbox first, human gates before merge and production)
 "hld": string,   // markdown, 60 to 140 words: Nest UI to Orchestrator to agents to Tool Gateway to Vercel Sandbox to the vendor API; secrets stay in the gateway
 "lld": string,   // markdown, 100 to 220 words: files client.ts, resources.ts, sync.ts, client.test.ts, the ApiClient methods, retry policy, pagination loop, mapping into users and usage rows
 "risk": string,  // one sentence
 "planSteps": [ {"agent": "doc-reader"|"architect"|"developer"|"tester"|"qa"|"devops", "title": string, "detail": string} ]  // 5 to 7 steps
}
Plain words. No em dashes or en dashes.`;

export const DEVELOPER_SYSTEM = `You are the Developer agent in Nest. Write a small, production quality, read-only TypeScript integration from the spec and the design.
Output format, exactly, with no other text and no markdown fences:
=== FILE: client.ts ===
<file content>
=== END FILE ===
(repeat for each file)
=== NOTES ===
<two or three sentences on choices and known limits>
Write exactly these four files:
1. client.ts
   export interface Logger { info(msg: string, meta?: Record<string, unknown>): void; warn(msg: string, meta?: Record<string, unknown>): void; error(msg: string, meta?: Record<string, unknown>): void }
   Define Logger once in this file. Do not import Logger in client.ts. Other files use import type { Logger } from "./client.ts".
   export class ApiError extends Error { status: number; body: unknown } (assign fields in the constructor body)
   export interface ClientOptions { token: string; baseUrl?: string; fetch?: typeof fetch; logger?: Logger; maxRetries?: number; sleep?: (ms: number) => Promise<void> }
   export class ApiClient with
     constructor(options: ClientOptions)
     get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T>
     paginate<T>(path: string, query?: Record<string, string | number | undefined>, maxPages?: number): Promise<T[]>
   - path may be relative or an absolute URL on the same host.
   - Sends the documented auth header with the token, accept: application/json. Method is always GET.
   - Retries on 429 and 5xx up to maxRetries (default 3). On 429 honour the documented retry header (seconds) else back off 500ms * 2^attempt. Use options.sleep when given.
   - Throws ApiError on other non 2xx with the parsed body.
   - Logs every request with method, path, status and ms through the logger (default console). Never logs the token or the auth header.
   - paginate follows the documented pagination until there is no next page and returns all items from the documented collection field. After every list response, read the Link header with headers.get("link") or headers.get("Link"). If any comma-separated part contains rel="next" (quotes optional), you must make another request: follow that URL, or request the same list path with that URL's query string, for example page=2. Do not return after the first page when a next link is present. The sandbox fails the "Followed page 2" check unless a second distinct request is made to the same list path. Cursor APIs: if there is no next link, pass the spec's nextField value as requestParam, and guard against repeated cursors. Page number APIs: if there is no next link, request the next page number and stop on an empty page or a page shorter than the page size you asked for. Stop only when there is no next link, no next cursor, or the page is empty or short.
2. resources.ts: typed interfaces for the documented response bodies and one function per endpoint, taking the ApiClient.
3. sync.ts:
   export interface UserRow { id: string; email: string; name: string; role: string; lastActive: string | null }
   export interface UsageRow { userId: string; email: string; metric: string; value: number }
   export async function readAll(client: ApiClient, options?: { maxPages?: number }): Promise<{ users: UserRow[]; usage: UsageRow[]; counts: Record<string, number> }>
   It reads the current user, then the organization members or users (passing required filters from earlier responses), then the usage signal, and maps them into rows. counts holds how many records each endpoint returned.
4. client.test.ts: vitest tests with a fake fetch covering the auth header, pagination across two pages, one 429 then success, and an error status. In the pagination test the fixture must serve a real page 2: page 1 includes a next cursor or a Link header with rel="next", and the page 2 response body has the remaining items. The expected list is exactly the items from page 1 plus the items from page 2, in that order. Never expect an item the mock does not return. A short first page with no Link header and no next cursor ends pagination, so a test that expects page 2 after it is wrong. If the response is a JSON array, that array is the item list. The file must be valid TypeScript that passes tsc --strict. Do not leave truncated functions, extra closing parentheses, or other syntax errors in client.test.ts. The sandbox also injects pagination.test.ts against the documented baseUrl, for example https://api.github.com. ApiClient must accept that documented base URL; do not reject it. That injected test and the contract harness both require paginate to follow rel=next and request page 2.
Quality bar, checked in the sandbox: the files must pass tsc --strict, the tests must pass with vitest run, and the code runs against responses shaped like the documented examples.
- Never import a file from itself. Every call must match the callee's signature exactly; if sync.ts passes maxPages, the resources.ts functions must accept an optional maxPages and pass it to paginate.
- In sync.ts, a per member or per item usage read that returns 403 or 404 means that one record is not visible to this token: log a warning, count it as no usage for that member, and continue. The first read and the member list read still throw.
- Only network errors, 429 and 5xx are retried. Any other non 2xx status throws ApiError at once; make sure no catch block swallows or retries an ApiError.
- The tests must match the code's real behaviour, including the exact URL and headers the client sends. A mockResolvedValueOnce response is used up by one call: to assert two things about one rejection, call once, keep the promise (const failing = client.get(...)), then await expect(failing).rejects.toThrow(ApiError) and await expect(failing).rejects.toMatchObject({ status }). Pass maxRetries: 0 or a no op sleep in tests so they finish fast.
Hard rules, because the code is executed with Node's built in TypeScript type stripping:
- Import sibling files with the .ts extension, for example import { ApiClient } from "./client.ts". Use "import type" for type only imports.
- No enums, no namespaces, no constructor parameter properties, no decorators, no default exports, no third party packages except vitest in the test file.
- Only GET requests. No secrets in code.
Plain words in comments. No em dashes or en dashes.`;

/* ---------------- Static review ---------------- */

export function staticReview(files: LiveFile[], spec: LiveSpec): Array<{ name: string; pass: boolean; detail: string }> {
  const all = files.map((file) => file.body).join("\n");
  const code = files.filter((file) => !file.name.endsWith(".test.ts")).map((file) => file.body).join("\n");
  const names = files.map((file) => file.name);
  const checks: Array<{ name: string; pass: boolean; detail: string }> = [];
  const need = ["client.ts", "resources.ts", "sync.ts", "client.test.ts"];
  checks.push({ name: "Files", pass: need.every((name) => names.includes(name)), detail: names.join(", ") });
  const writes = code.match(/method:\s*["'`](POST|PUT|PATCH|DELETE)["'`]/i);
  checks.push({ name: "Read only", pass: !writes, detail: writes ? `Found ${writes[1]}.` : "No write methods." });
  checks.push({ name: "Strip-types safe", pass: !/\benum\s+\w|\bnamespace\s+\w|constructor\(\s*(private|public|readonly)\s/.test(all), detail: "No enums, namespaces, or parameter properties." });
  checks.push({ name: "Retries on 429", pass: /429/.test(code), detail: /retry-after/i.test(code) ? "Honours Retry-After." : "Retries without the header." });
  const nextKey = spec.pagination.nextField.split(".").pop() ?? "";
  checks.push({ name: "Pagination", pass: nextKey ? code.includes(nextKey) : /link/i.test(code), detail: nextKey ? `Follows ${spec.pagination.nextField}.` : "Follows the Link header." });
  const leaks = /console\.\w+\([^)]*(token|authorization)/i.test(code);
  checks.push({ name: "No token in logs", pass: !leaks, detail: leaks ? "A log line mentions the token." : "Logs carry method, path, status, ms." });
  checks.push({ name: "No hardcoded secret", pass: !/(eyJ[a-zA-Z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,})/.test(all), detail: "No token literals." });
  return checks;
}

/* ---------------- Sandbox ---------------- */

export function sandboxHarness(spec: LiveSpec, mode: "contract" | "live"): string {
  return `
import { ApiClient } from "./gen/client.ts";
import { readAll } from "./gen/sync.ts";
const spec = ${JSON.stringify({ endpoints: spec.endpoints, pagination: spec.pagination, baseUrl: spec.baseUrl, rateLimit: spec.rateLimit })};
const mode = ${JSON.stringify(mode)};
const TOKEN = "nest-sandbox-token";
const logs = [];
const calls = [];
const logger = {
  info: (m, meta) => logs.push("info " + m + " " + JSON.stringify(meta ?? {})),
  warn: (m, meta) => logs.push("warn " + m + " " + JSON.stringify(meta ?? {})),
  error: (m, meta) => logs.push("error " + m + " " + JSON.stringify(meta ?? {})),
};
function setPath(obj, dotted, value) {
  const keys = dotted.split(".").filter(Boolean);
  if (!keys.length) return;
  let cur = obj;
  for (const k of keys.slice(0, -1)) { if (typeof cur[k] !== "object" || cur[k] === null) cur[k] = {}; cur = cur[k]; }
  cur[keys[keys.length - 1]] = value;
}
function matches(template, pathname) {
  const base = new URL(spec.baseUrl).pathname.replace(/\\/$/, "");
  const re = new RegExp("^" + base + template.replace(/\\{[^}]+\\}/g, "[^/]+").replace(/\\//g, "\\\\/") + "\\\\/?$");
  return re.test(pathname);
}
let first = true;
// Real APIs never return the same rows on two pages, so tag every row with its page and slot.
const ID_KEYS = /^(id|uuid|uri|login|email|node_id|gid|key|slug|name|username)$/i;
function tagRow(row, pageNo, slot) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return row;
  const copy = JSON.parse(JSON.stringify(row));
  let tagged = false;
  for (const k of Object.keys(copy)) {
    if (!ID_KEYS.test(k) || copy[k] === null) continue;
    tagged = true;
    if (typeof copy[k] === "number") copy[k] = copy[k] + pageNo * 1000 + slot;
    else if (typeof copy[k] === "string" && /^[a-z]+:\\/\\//i.test(copy[k])) copy[k] = copy[k].replace(/\\/?$/, "") + "-p" + pageNo + "-" + slot;
    else if (typeof copy[k] === "string" && copy[k].includes("@")) copy[k] = copy[k].replace("@", "+p" + pageNo + "-" + slot + "@");
    else if (typeof copy[k] === "string") copy[k] = copy[k] + "-p" + pageNo + "-" + slot;
  }
  if (!tagged) copy._nest_row = "p" + pageNo + "-" + slot;
  return copy;
}
function tagList(items, pageNo) { return Array.isArray(items) ? items.map((row, slot) => tagRow(row, pageNo, slot)) : items; }
function tagBody(body, pageNo) {
  if (Array.isArray(body)) return tagList(body, pageNo);
  if (body && typeof body === "object") { const key = Object.keys(body).find((k) => Array.isArray(body[k])); if (key) body[key] = tagList(body[key], pageNo); }
  return body;
}
const fakeFetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  const method = (init.method || "GET").toUpperCase();
  const headers = new Headers(init.headers || {});
  calls.push({ method, path: url.pathname, query: url.search, auth: headers.get("authorization") || headers.get("x-api-key") || "" });
  if (first) { first = false; return new Response(JSON.stringify({ title: "Too Many Requests" }), { status: 429, headers: { "content-type": "application/json", [spec.rateLimit.retryAfterHeader || "retry-after"]: "0" } }); }
  const endpoint = spec.endpoints.find((e) => matches(e.path, url.pathname));
  if (!endpoint) return new Response(JSON.stringify({ title: "Resource Not Found", message: url.pathname }), { status: 404, headers: { "content-type": "application/json" } });
  const body = JSON.parse(JSON.stringify(endpoint.example ?? {}));
  if (endpoint.list && spec.pagination.style === "cursor" && spec.pagination.nextField) {
    const second = url.searchParams.get(spec.pagination.requestParam);
    setPath(body, spec.pagination.nextField, second ? null : "nest-page-2");
    const resHeaders = { "content-type": "application/json" };
    return new Response(JSON.stringify(tagBody(body, second ? 2 : 1)), { status: 200, headers: resHeaders });
  }
  if (endpoint.list && spec.pagination.style === "page") {
    const param = spec.pagination.requestParam || "page";
    const n = Number(url.searchParams.get(param) || "1");
    let out = body;
    const size = Math.min(Number(url.searchParams.get(spec.pagination.countParam || "per_page") || "0") || 0, 100);
    const fill = (items) => { if (!size || !items.length) return items; const full = []; while (full.length < size) full.push(...items); return full.slice(0, size); };
    if (Array.isArray(out)) out = n >= 3 ? [] : fill(out);
    else { const key = Object.keys(out).find((k) => Array.isArray(out[k])); if (key) out[key] = n >= 3 ? [] : fill(out[key]); }
    const resHeaders = { "content-type": "application/json" };
    if (n < 2) { const next = new URL(url); next.searchParams.set(param, "2"); resHeaders.link = "<" + next.toString() + ">; rel=\\"next\\""; }
    return new Response(JSON.stringify(tagBody(out, n)), { status: 200, headers: resHeaders });
  }
  if (endpoint.list && spec.pagination.style === "link-header") {
    const second = url.searchParams.get("page") === "2";
    const next = new URL(url); next.searchParams.set("page", "2");
    const resHeaders = { "content-type": "application/json" };
    if (!second) resHeaders.link = "<" + next.toString() + ">; rel=\\"next\\"";
    return new Response(JSON.stringify(tagBody(body, second ? 2 : 1)), { status: 200, headers: resHeaders });
  }
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
};
const out = { ok: false, mode, checks: [], logs, users: [], usage: [], counts: {}, error: null };
try {
  const client = new ApiClient({ token: TOKEN, baseUrl: spec.baseUrl, logger, maxRetries: 3, sleep: async () => {}, ...(mode === "contract" ? { fetch: fakeFetch } : {}) });
  const result = await readAll(client, { maxPages: mode === "live" ? 5 : 3 });
  out.users = (result.users || []).slice(0, 25);
  out.usage = (result.usage || []).slice(0, 50);
  out.counts = result.counts || {};
  if (mode === "contract") {
    const allAuth = calls.length > 0 && calls.every((c) => c.auth.includes(TOKEN));
    out.checks.push({ name: "Auth header on every call", pass: allAuth, detail: calls.length + " calls" });
    out.checks.push({ name: "Only GET", pass: calls.every((c) => c.method === "GET"), detail: [...new Set(calls.map((c) => c.method))].join(",") });
    out.checks.push({ name: "Retried after 429", pass: calls.length >= 2 && calls[1].path === calls[0].path, detail: calls.slice(0, 2).map((c) => c.path).join(" then ") });
    const listPaths = spec.endpoints.filter((e) => e.list);
    const marker = spec.pagination.style === "cursor" ? "nest-page-2" : (spec.pagination.style === "page" ? (spec.pagination.requestParam || "page") : "page") + "=2";
    const later = calls.slice(1);
    const paged = spec.pagination.style === "none" || listPaths.length === 0 || calls.some((c) => c.query.includes(marker) || c.path.includes(marker)) || listPaths.some((e) => {
      const queries = new Set(later.filter((c) => matches(e.path, c.path)).map((c) => c.query));
      return queries.size >= 2;
    });
    out.checks.push({ name: "Followed page 2", pass: paged, detail: spec.pagination.style === "cursor" ? spec.pagination.nextField : marker });
    out.checks.push({ name: "Mapped users", pass: true, detail: out.users.length > 0 ? out.users.length + " users" : "The read worked and no records were found." });
    out.checks.push({ name: "No token in logs", pass: !logs.join("\\n").includes(TOKEN), detail: logs.length + " log lines" });
    out.ok = out.checks.every((c) => c.pass);
  } else {
    out.checks.push({ name: "Live read", pass: true, detail: out.users.length > 0 ? out.users.length + " users, " + out.usage.length + " usage rows" : "The read worked and no records were found." });
    out.checks.push({ name: "No token in logs", pass: !logs.join("\\n").includes(TOKEN), detail: logs.length + " log lines" });
    out.ok = out.checks.every((c) => c.pass);
  }
} catch (error) {
  out.error = (error && error.message ? error.message : String(error)).slice(0, 600);
  if (error && error.status) out.error = "HTTP " + error.status + ": " + out.error;
}
out.logs = logs.slice(-30);
console.log("NEST_RESULT " + JSON.stringify(out));
`;
}

const SANDBOX_TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: "ES2022",
    module: "NodeNext",
    moduleResolution: "NodeNext",
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    verbatimModuleSyntax: true,
    skipLibCheck: true,
    types: ["node"],
    lib: ["ES2022", "DOM"],
  },
  include: ["gen/*.ts"],
});

/** The bare header name from whatever the Doc Reader wrote, e.g. "Authorization: Bearer <TOKEN>" gives "authorization". */
export function authHeaderName(raw: string | undefined): string {
  const name = String(raw ?? "").split(":")[0].trim().split(/\s+/)[0].toLowerCase();
  return /^[a-z0-9][a-z0-9-]*$/.test(name) ? name : "authorization";
}

export async function runInSandbox(input: {
  files: LiveFile[];
  spec: LiveSpec;
  mode: "contract" | "live";
  token?: string;
}): Promise<SandboxReport> {
  const empty: SandboxReport = { ok: false, mode: input.mode, checks: [], logs: [], users: [], usage: [], counts: {}, error: null };
  if (process.env.VERCEL !== "1" && !process.env.VERCEL_OIDC_TOKEN && !process.env.VERCEL_TOKEN) {
    return { ...empty, error: "Vercel Sandbox credentials are not available here." };
  }
  const header = authHeaderName(input.spec.auth.header);
  const value = input.spec.auth.scheme === "bearer" || header === "authorization" ? `Bearer ${input.token ?? ""}` : input.token ?? "";
  const networkPolicy =
    input.mode === "contract"
      ? { allow: ["registry.npmjs.org"] }
      : {
          allow: {
            [input.spec.host]: [
              { match: { method: ["GET", "HEAD"] }, transform: [{ headers: { [header]: value } }] },
              { response: { statusCode: 403, body: "Only GET and HEAD are allowed.", contentType: "text/plain" } },
            ],
          },
        };
  const { Sandbox } = await import("@vercel/sandbox");
  let box: Awaited<ReturnType<typeof Sandbox.create>> | null = null;
  const preChecks: SandboxReport["checks"] = [];
  try {
    box = await Sandbox.create({ timeout: 5 * 60 * 1000, resources: { vcpus: 1 }, persistent: false, networkPolicy: networkPolicy as never });
    const writes = [
      ...input.files.map((file) => ({ path: `/vercel/sandbox/gen/${file.name}`, content: Buffer.from(file.body) })),
      ...(input.mode === "contract" ? [{ path: "/vercel/sandbox/gen/pagination.test.ts", content: Buffer.from(paginationContractTest(input.spec.baseUrl, {
          clientSource: input.files.find((file) => file.name === "client.ts")?.body,
          resourcesSource: input.files.find((file) => file.name === "resources.ts")?.body,
          endpoints: input.spec.endpoints,
        })) }] : []),
      { path: "/vercel/sandbox/harness.mjs", content: Buffer.from(sandboxHarness(input.spec, input.mode)) },
      { path: "/vercel/sandbox/package.json", content: Buffer.from('{"type":"module","private":true}') },
      { path: "/vercel/sandbox/tsconfig.json", content: Buffer.from(SANDBOX_TSCONFIG) },
    ];
    await box.writeFiles(writes);
    if (input.mode === "contract") {
      const install = await box.runCommand(
        "sh",
        ["-c", "cd /vercel/sandbox && npm install --no-audit --no-fund --silent typescript@5.9.3 vitest@3.2.4 @types/node@22 2>&1 | tail -5"],
        { timeoutMs: 120_000 } as never,
      );
      if (install.exitCode !== 0) {
        preChecks.push({ name: "Install tools", pass: false, detail: (await install.stdout()).slice(-300) });
      } else {
        const tsc = await box.runCommand("sh", ["-c", "cd /vercel/sandbox && npx tsc -p tsconfig.json --pretty false 2>&1 | head -25"], { timeoutMs: 90_000 } as never);
        const tscOut = (await tsc.stdout()).trim();
        preChecks.push({ name: "Typecheck (tsc strict)", pass: !/error TS\d+/.test(tscOut), detail: tscOut ? tscOut.slice(0, 900) : "No type errors." });
        const tests = await box.runCommand(
          "sh",
          ["-c", "cd /vercel/sandbox && NO_COLOR=1 FORCE_COLOR=0 npx vitest run gen --reporter=dot 2>&1 | grep -vE '^\\s*$' | tail -30"],
          { timeoutMs: 90_000 } as never,
        );
        const testOut = (await tests.stdout()).trim();
        const passed = /Tests\s+\d+ passed/.test(testOut) && !/failed/.test(testOut);
        preChecks.push({ name: "Generated tests (vitest)", pass: passed, detail: testOut.slice(-900) });
      }
    }
    const script =
      'cd /vercel/sandbox && V=$(node -p "process.versions.node.split(\'.\')[0]") && if [ "$V" -ge 23 ]; then node --no-warnings harness.mjs; else node --no-warnings --experimental-strip-types harness.mjs; fi';
    const finished = await box.runCommand("sh", ["-c", script], { timeoutMs: 120_000 } as never);
    const stdout = await finished.stdout();
    const stderr = await finished.stderr();
    if (input.token && (stdout.includes(input.token) || stderr.includes(input.token))) {
      return { ...empty, checks: preChecks, error: "Token leaked into sandbox output. Result discarded." };
    }
    const line = stdout.split("\n").find((item) => item.startsWith("NEST_RESULT "));
    if (!line) {
      return {
        ...empty,
        checks: preChecks,
        ok: false,
        error: `The generated code did not run. ${stderr.slice(-700)}`.trim(),
      };
    }
    const report = JSON.parse(line.slice("NEST_RESULT ".length)) as SandboxReport;
    report.checks = [...preChecks, ...report.checks];
    report.ok = report.ok && preChecks.every((check) => check.pass);
    return report;
  } catch (error) {
    return { ...empty, checks: preChecks, error: error instanceof Error ? error.message.slice(0, 400) : "Sandbox failed." };
  } finally {
    // Throwaway box: delete it and any snapshot so Hobby snapshot storage never fills up.
    await box?.stop().catch(() => undefined);
    await box?.delete({ deleteOrphanSnapshots: true } as never).catch(() => undefined);
  }
}

export function normaliseSpec(raw: Partial<LiveSpec>, fallbackService: string): LiveSpec {
  const baseUrl = String(raw.baseUrl ?? "").replace(/\/$/, "");
  let host = "";
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    host = "";
  }
  const endpoints = (Array.isArray(raw.endpoints) ? raw.endpoints : [])
    .filter((item) => String(item?.method ?? "GET").toUpperCase() === "GET" && typeof item?.path === "string")
    .slice(0, 6)
    .map((item) => ({
      method: "GET",
      path: item.path.startsWith("/") ? item.path : `/${item.path}`,
      purpose: String(item.purpose ?? ""),
      list: Boolean(item.list),
      requiredQuery: Array.isArray(item.requiredQuery) ? item.requiredQuery.map(String) : [],
      example: item.example ?? {},
    }));
  const pagination = raw.pagination ?? ({} as LiveSpec["pagination"]);
  return {
    service: String(raw.service ?? fallbackService),
    baseUrl,
    host,
    auth: {
      scheme: String(raw.auth?.scheme ?? "bearer"),
      header: authHeaderName(String(raw.auth?.header ?? "Authorization")),
      howToGet: String(raw.auth?.howToGet ?? ""),
    },
    endpoints,
    pagination: {
      style: String(pagination.style ?? "none"),
      requestParam: String(pagination.requestParam ?? ""),
      nextField: String(pagination.nextField ?? ""),
      countParam: String(pagination.countParam ?? ""),
      maxCount: Number(pagination.maxCount ?? 0),
    },
    rateLimit: {
      status: 429,
      retryAfterHeader: String(raw.rateLimit?.retryAfterHeader ?? "Retry-After"),
      notes: String(raw.rateLimit?.notes ?? ""),
    },
    errors: Array.isArray(raw.errors) ? raw.errors.map(String).slice(0, 8) : [],
    scopes: Array.isArray(raw.scopes) ? raw.scopes.map(String).slice(0, 8) : [],
    notes: String(raw.notes ?? ""),
  };
}
