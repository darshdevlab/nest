
import { ApiClient } from "./gen/client.ts";
import { readAll } from "./gen/sync.ts";
const spec = {"endpoints":[{"list":true,"path":"/user/memberships/orgs","method":"GET","example":[{"state":"active"},{"state":"pending"}],"purpose":"Lists all organization memberships of the authenticated user (the 'current user' view of org membership). Response schema is not in the supplied pages; the example shows only the documented state field.","requiredQuery":[]},{"list":true,"path":"/orgs/{org}/members","method":"GET","example":[{"id":1,"url":"https://api.github.com/users/octocat","type":"User","login":"octocat","html_url":"https://github.com/octocat","site_admin":false},{"id":2,"url":"https://api.github.com/users/hubot","type":"User","login":"hubot","html_url":"https://github.com/hubot","site_admin":false}],"purpose":"Lists users who are members of the organization. If the caller is also a member, both concealed and public members are returned. Pass the org name as {org}; it is case-insensitive.","requiredQuery":[]},{"list":true,"path":"/orgs/{org}/invitations","method":"GET","example":[{"id":101,"role":"direct_member","email":"new.hire@example.com","login":null,"failed_at":null,"created_at":"2025-01-10T09:00:00Z","team_count":2,"invitation_source":"member"},{"id":102,"role":"admin","email":null,"login":"janedoe","failed_at":null,"created_at":"2025-02-03T14:30:00Z","team_count":0,"invitation_source":"scim"}],"purpose":"Lists pending organization invitations. Each item has a role field (one of direct_member, admin, billing_manager, hiring_manager) and a login that is null for non-GitHub invitees. The caller must be an organization owner. Filters role and invitation_source are optional and default to all.","requiredQuery":[]},{"list":true,"path":"/users/{username}/events/orgs/{org}","method":"GET","example":[{"type":"PushEvent","created_at":"2025-03-01T12:00:00Z"},{"type":"IssuesEvent","created_at":"2025-03-02T08:15:00Z"}],"purpose":"Lists events for a user limited to one organization. This is the only activity or usage signal from the supplied pages, and it appears only in the fine-grained permissions table (read access, no additional permissions). Response schema is not in the supplied pages, so the example fields are unverified.","requiredQuery":[]}],"pagination":{"style":"page","maxCount":100,"nextField":"","countParam":"per_page","requestParam":"page"},"baseUrl":"https://api.github.com","rateLimit":{"notes":"The supplied pages link to rate limit docs but do not describe the 429 response or any retry header. Authenticated requests get a higher limit than unauthenticated ones, per the authentication page. The retry header is not documented in the supplied pages.","status":429,"retryAfterHeader":""}};
const mode = "contract";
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
  const base = new URL(spec.baseUrl).pathname.replace(/\/$/, "");
  const re = new RegExp("^" + base + template.replace(/\{[^}]+\}/g, "[^/]+").replace(/\//g, "\\/") + "\\/?$");
  return re.test(pathname);
}
let first = true;
// Real APIs never return the same rows on two pages, so tag every row with its page and slot.
const ID_KEYS = /^(id|uuid|uri|login|email|node_id|gid|key|slug|name|username)$/i;
function tagRow(row, pageNo, slot) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return row;
  const copy = JSON.parse(JSON.stringify(row));
  for (const k of Object.keys(copy)) {
    if (!ID_KEYS.test(k)) continue;
    if (typeof copy[k] === "number") copy[k] = copy[k] + pageNo * 1000 + slot;
    else if (typeof copy[k] === "string" && /^[a-z]+:\/\//i.test(copy[k])) copy[k] = copy[k].replace(/\/?$/, "") + "-p" + pageNo + "-" + slot;
    else if (typeof copy[k] === "string" && copy[k].includes("@")) copy[k] = copy[k].replace("@", "+p" + pageNo + "-" + slot + "@");
    else if (typeof copy[k] === "string") copy[k] = copy[k] + "-p" + pageNo + "-" + slot;
  }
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
    if (n < 2) { const next = new URL(url); next.searchParams.set(param, "2"); resHeaders.link = "<" + next.toString() + ">; rel=\"next\""; }
    return new Response(JSON.stringify(tagBody(out, n)), { status: 200, headers: resHeaders });
  }
  if (endpoint.list && spec.pagination.style === "link-header") {
    const second = url.searchParams.get("page") === "2";
    const next = new URL(url); next.searchParams.set("page", "2");
    const resHeaders = { "content-type": "application/json" };
    if (!second) resHeaders.link = "<" + next.toString() + ">; rel=\"next\"";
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
    const paged = spec.pagination.style === "none" || listPaths.length === 0 || calls.some((c) => c.query.includes(marker));
    out.checks.push({ name: "Followed page 2", pass: paged, detail: spec.pagination.style === "cursor" ? spec.pagination.nextField : marker });
    out.checks.push({ name: "Mapped users", pass: out.users.length > 0, detail: out.users.length + " users" });
    out.checks.push({ name: "No token in logs", pass: !logs.join("\n").includes(TOKEN), detail: logs.length + " log lines" });
    out.ok = out.checks.every((c) => c.pass);
  } else {
    out.checks.push({ name: "Live read", pass: out.users.length > 0, detail: out.users.length + " users, " + out.usage.length + " usage rows" });
    out.checks.push({ name: "No token in logs", pass: !logs.join("\n").includes(TOKEN), detail: logs.length + " log lines" });
    out.ok = out.checks.every((c) => c.pass);
  }
} catch (error) {
  out.error = (error && error.message ? error.message : String(error)).slice(0, 600);
  if (error && error.status) out.error = "HTTP " + error.status + ": " + out.error;
}
out.logs = logs.slice(-30);
console.log("NEST_RESULT " + JSON.stringify(out));
