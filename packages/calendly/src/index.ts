export const CALENDLY_HOST = "api.calendly.com";

export const CALENDLY_READS = [
  { method: "GET" as const, path: "/users/me" },
  { method: "GET" as const, path: "/organization_memberships" },
] as const;

export const CALENDLY_CLIENT_SOURCE = `const host = "api.calendly.com";
async function calendlyGet(path, token) {
  const url = new URL(path, "https://" + host);
  if (url.hostname !== host) throw new Error("Refusing a non-Calendly host.");
  const response = await fetch(url, { method: "GET", headers: { Authorization: "Bearer " + token, Accept: "application/json" } });
  if (!response.ok) throw new Error("Customer API returned " + response.status + ".");
  return response.json();
}
export async function readCalendly(token) {
  const me = await calendlyGet("/users/me", token);
  const memberships = await calendlyGet("/organization_memberships", token);
  return { me, memberships };
}
`;

export class CalendlyError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export async function calendlyGet(path: string, token: string, fetchImpl: FetchLike): Promise<unknown> {
  const url = new URL(path, `https://${CALENDLY_HOST}`);
  if (url.hostname !== CALENDLY_HOST) throw new CalendlyError("Refusing a non-Calendly host.", 0);
  const response = await fetchImpl(url.toString(), {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const text = await response.text();
  if (!response.ok) throw new CalendlyError(`Customer API returned ${response.status}.`, response.status);
  return JSON.parse(text) as unknown;
}

export async function readCalendly(token: string, fetchImpl: FetchLike): Promise<{ bodies: unknown[]; logs: string[] }> {
  const bodies: unknown[] = [];
  const logs: string[] = [];
  for (const call of CALENDLY_READS) {
    let path: string = call.path;
    for (let page = 0; page < 20; page += 1) {
      const body = await calendlyGet(path, token, fetchImpl);
      bodies.push(body);
      logs.push(`200 GET ${path}`);
      const next = nextPage(body);
      if (!next) break;
      const nextUrl = new URL(next, `https://${CALENDLY_HOST}`);
      if (nextUrl.hostname !== CALENDLY_HOST) throw new CalendlyError("Pagination left Calendly.", 0);
      path = `${nextUrl.pathname}${nextUrl.search}`;
    }
  }
  return { bodies, logs };
}

function nextPage(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const pagination = (body as { pagination?: { next_page?: string; next_page_token?: string } }).pagination;
  if (!pagination) return null;
  if (typeof pagination.next_page === "string" && pagination.next_page) return pagination.next_page;
  if (typeof pagination.next_page_token === "string" && pagination.next_page_token) {
    return `/organization_memberships?page_token=${encodeURIComponent(pagination.next_page_token)}`;
  }
  return null;
}
