import {
  SANDBOX_LIMITS,
  type CodePlan,
  type StandardRecord,
  recordSchema,
} from "@nest/gateway";

export { SANDBOX_LIMITS };

export class SandboxError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "SandboxError";
  }
}

export interface Page<T> {
  items: T[];
  next: string | null;
}

/** Walks cursor pages. Empty last page ends the walk. A repeated cursor throws. */
export async function paginate<T>(
  fetchPage: (cursor: string | null) => Promise<Page<T>>,
  maxPages = 20,
): Promise<T[]> {
  const seen = new Set<string>();
  const rows: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchPage(cursor);
    rows.push(...result.items);
    if (!result.next) return rows;
    if (seen.has(result.next)) {
      throw new SandboxError(`Cursor loop at ${result.next}.`, "cursor-loop");
    }
    seen.add(result.next);
    cursor = result.next;
  }
  throw new SandboxError("Pagination exceeded the page cap.", "page-cap");
}

export class AuthError extends SandboxError {
  constructor(readonly status: 401 | 403) {
    super(`Customer API returned ${status}.`, "auth");
  }
}

export class RateLimitError extends SandboxError {
  constructor(readonly retryAfter: string | null) {
    super(`Customer API returned 429. Retry-After=${retryAfter ?? "none"}.`, "rate");
  }
}

export interface FetchResponse {
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}

export type FetchLike = (url: string, init: { method: string }) => Promise<FetchResponse>;

const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export async function proxyGet(input: {
  url: string;
  allowHosts: readonly string[];
  fetchImpl: FetchLike;
  retry?: (retryAfter: string | null) => Promise<FetchResponse | null>;
}): Promise<unknown> {
  const url = new URL(input.url);
  if (!input.allowHosts.includes(url.hostname)) {
    throw new SandboxError(`Egress to ${url.hostname} is not allowlisted.`, "egress");
  }
  const response = await input.fetchImpl(url.toString(), { method: "GET" });
  if (response.status === 401 || response.status === 403) {
    throw new AuthError(response.status);
  }
  if (response.status === 429) {
    const retryAfter = response.headers.get("retry-after");
    const retried = input.retry ? await input.retry(retryAfter) : null;
    if (!retried) throw new RateLimitError(retryAfter);
    if (retried.status === 429) throw new RateLimitError(retried.headers.get("retry-after"));
    if (retried.status === 401 || retried.status === 403) throw new AuthError(retried.status);
    return retried.json();
  }
  if (response.status >= 400) {
    throw new SandboxError(`Customer API returned ${response.status}.`, "upstream");
  }
  return response.json();
}

export function rejectWrite(method: string, path: string): void {
  if (WRITE.has(method)) {
    throw new SandboxError(`Write method ${method} ${path} blocked by the GET-only proxy.`, "write");
  }
}

export interface CalendlyUser {
  email: string;
  organization: string;
  updated_at: string;
  event_count: number;
  extra?: string;
}

export function mapCalendlyUser(raw: CalendlyUser): StandardRecord {
  return recordSchema.parse({
    app: "Calendly",
    user: raw.email,
    licence: raw.organization,
    lastActive: raw.updated_at,
    usage: raw.event_count,
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function mapOne(app: string, raw: unknown): StandardRecord | null {
  const row = asRecord(raw);
  if (!row) return null;
  const nested = asRecord(row.user);
  const email = typeof row.email === "string" ? row.email : typeof nested?.email === "string" ? nested.email : null;
  if (!email) return null;
  const licence =
    typeof row.role === "string"
      ? row.role
      : typeof row.organization === "string"
        ? row.organization
        : "member";
  const lastActive =
    typeof row.updated_at === "string"
      ? row.updated_at
      : typeof nested?.updated_at === "string"
        ? nested.updated_at
        : typeof row.created_at === "string"
          ? row.created_at
          : null;
  if (!lastActive) return null;
  const usage =
    typeof row.event_count === "number" ? row.event_count : typeof row.usage === "number" ? row.usage : 0;
  return recordSchema.parse({ app, user: email, licence, lastActive, usage });
}

/** Maps a customer JSON payload. Unknown objects are dropped. Usage is 0 only when the payload has no count. */
export function mapApiPayload(app: string, body: unknown): StandardRecord[] {
  const root = asRecord(body);
  if (!root) return [];
  const resource = asRecord(root.resource);
  if (resource) {
    const mapped = mapOne(app, resource);
    return mapped ? [mapped] : [];
  }
  const collection = Array.isArray(root.collection) ? root.collection : [];
  return collection.flatMap((item) => {
    const mapped = mapOne(app, item);
    return mapped ? [mapped] : [];
  });
}

export interface SandboxResult {
  ok: boolean;
  reason?: string;
  records: StandardRecord[];
  logs: string[];
  creations: number;
}

const active = { count: 0 };

export function sandboxInUse(): number {
  return active.count;
}

export function resetSandboxPool(): void {
  active.count = 0;
}

export async function runSandbox(input: {
  plan: CodePlan;
  allowHost: string;
  fetchImpl: FetchLike;
  creationsSoFar: number;
  canary?: string;
}): Promise<SandboxResult> {
  if (input.creationsSoFar >= SANDBOX_LIMITS.maxCreationsPerRun) {
    throw new SandboxError("Sandbox creation cap reached for this run.", "quota");
  }
  if (active.count >= SANDBOX_LIMITS.maxConcurrent) {
    throw new SandboxError("Only 2 sandboxes may run at once.", "concurrency");
  }
  active.count += 1;
  const logs: string[] = [];
  try {
    const records: StandardRecord[] = [];
    for (const call of input.plan.calls) {
      rejectWrite(call.method, call.path);
      const body = await proxyGet({
        url: `https://${input.allowHost}${call.path}`,
        allowHosts: [input.allowHost],
        fetchImpl: input.fetchImpl,
      });
      const mapped = mapApiPayload(input.allowHost.includes("calendly") ? "Calendly" : input.allowHost, body);
      records.push(...mapped);
      const absent = JSON.stringify(body).includes("event_count") ? "" : " usage field absent; stored 0 where a row had no count.";
      logs.push(`GET ${call.path} ${mapped.length} records.${absent}`);
    }
    if (input.canary && logs.join("\n").includes(input.canary)) {
      return { ok: false, reason: "canary", records: [], logs, creations: input.creationsSoFar + 1 };
    }
    return { ok: true, records, logs, creations: input.creationsSoFar + 1 };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "sandbox failed";
    return { ok: false, reason, records: [], logs, creations: input.creationsSoFar + 1 };
  } finally {
    active.count -= 1;
  }
}
