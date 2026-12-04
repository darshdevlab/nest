export interface CredentialField {
  id: string;
  label: string;
  hint: string;
  endpoints: string[];
  purpose: string;
}

const HINT = "Stored encrypted. Nest never repeats the full value.";
const STOP = new Set(["a", "an", "the", "your", "this", "each", "its", "our", "my"]);

function readEndpoints(text: string): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  const pattern = /\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(?:https?:\/\/[^/\s]+)?(\/[A-Za-z0-9_./{}-]*)/gi;
  for (const match of text.matchAll(pattern)) {
    const path = (match[2] ?? "").replace(/[.,;]+$/, "");
    if (!path || path === "/") continue;
    const label = `${(match[1] ?? "GET").toUpperCase()} ${path}`;
    if (seen.has(label)) continue;
    seen.add(label);
    list.push(label);
  }
  return list;
}

function serviceName(text: string): string | null {
  const match = text.match(/\b([A-Z][A-Za-z0-9]*(?:[ \t]+[A-Z][A-Za-z0-9]*){0,2}) API\b/);
  if (!match) return null;
  const name = match[1]?.trim() ?? "";
  if (!name || /^(GET|POST|PUT|PATCH|DELETE|HEAD)$/i.test(name)) return null;
  return name;
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "key";
}

function endpointSpecificKeys(text: string): CredentialField[] {
  const fields: CredentialField[] = [];
  const seen = new Set<string>();
  const explicit = /\b(GET|POST|PUT|PATCH|DELETE|HEAD)\s+(?:https?:\/\/[^/\s]+)?(\/[A-Za-z0-9_./{}-]*)\s+API key\b/gi;
  for (const match of text.matchAll(explicit)) {
    const endpoint = `${(match[1] ?? "GET").toUpperCase()} ${(match[2] ?? "").replace(/[.,;]+$/, "")}`;
    const id = `api-key-${slug(endpoint)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    fields.push({ id, label: `${endpoint} API key`, hint: HINT, purpose: "", endpoints: [endpoint] });
  }
  if (fields.length) return fields;
  if (/\b(each endpoint|own key|separate key|per endpoint)\b/i.test(text)) {
    return readEndpoints(text).map((endpoint) => ({
      id: `api-key-${slug(endpoint)}`,
      label: `${endpoint} API key`,
      hint: HINT,
      purpose: "",
      endpoints: [endpoint],
    }));
  }
  return [];
}

function namedApiKeys(text: string, endpoints: string[]): CredentialField[] {
  const seen = new Set<string>();
  const fields: CredentialField[] = [];
  for (const match of text.matchAll(/\b([A-Za-z][A-Za-z0-9]*(?:[ _-][A-Za-z][A-Za-z0-9]*){0,3}) API key\b/gi)) {
    const raw = (match[1] ?? "").trim();
    const words = raw.split(/[ _-]+/).filter(Boolean);
    if (words.some((word) => STOP.has(word.toLowerCase()))) continue;
    const label = `${words.join(" ")} API key`;
    const id = `api-key-${words.map((word) => word.toLowerCase()).join("-")}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const sentence = text.slice(Math.max(0, (match.index ?? 0) - 80), (match.index ?? 0) + match[0].length + 80);
    const local = readEndpoints(sentence);
    fields.push({ id, label, hint: HINT, purpose: "", endpoints: local.length ? local : endpoints });
  }
  return fields.length >= 2 ? fields : [];
}

export function credentialFieldsFromDocs(text: string): CredentialField[] {
  const endpoints = readEndpoints(text);
  const named = namedApiKeys(text, endpoints);
  if (named.length) return withPurpose(named);

  const tokenAuth = docsUseTokenAuth(text);
  const globalToken = tokenAuth.pat || tokenAuth.bearer || tokenAuth.apiKey;
  // A PAT or bearer token covers every GET read. Only ask for a key per endpoint when that is the only method in the docs.
  const perEndpoint = globalToken ? [] : endpointSpecificKeys(text);
  if (perEndpoint.length) return withPurpose(perEndpoint);

  const fields: CredentialField[] = [];
  const add = (id: string, label: string) => {
    if (fields.some((field) => field.id === id)) return;
    fields.push({ id, label, hint: HINT, purpose: "", endpoints });
  };

  if (tokenAuth.pat) add("personal-access-token", "Personal access token");
  else if (tokenAuth.apiKey) add("api-key", "API key");
  else if (tokenAuth.bearer) add("token", "API key");

  if (tokenAuth.apiKey && /\b(api[ _-]?secret|secret key)\b/i.test(text)) add("api-secret", "API secret");

  // Client ID and client secret are for OAuth. Do not ask for them when the docs also describe a PAT, bearer token, or API key.
  if (!globalToken && /\bclient[ _-]?id\b/i.test(text) && /\bclient[ _-]?secret\b/i.test(text)) {
    add("client-id", "Client ID");
    add("client-secret", "Client secret");
  }

  if (/\bworkspace[ _-]?id\b/i.test(text)) add("workspace-id", "Workspace ID");
  if (/\b(base[ _-]?url|subdomain)\b/i.test(text)) add("base-url", "Base URL");
  if (/\bregion\b/i.test(text)) add("region", "Region");

  const service = serviceName(text);
  const keyed = fields.map((field) => {
    if (field.id !== "token" && field.id !== "api-key") return field;
    if (service) return { ...field, id: "api-key", label: `${service} API key`, endpoints: field.endpoints.length ? field.endpoints : endpoints };
    if (endpoints.length === 1) return { ...field, id: "api-key", label: `${endpoints[0]} API key`, endpoints };
    return { ...field, id: "api-key", label: "API key", endpoints };
  });
  const seen = new Set<string>();
  const unique = keyed.filter((field) => {
    if (seen.has(field.id)) return false;
    seen.add(field.id);
    return true;
  });
  if (unique.length) return withPurpose(unique);
  const label = service ? `${service} API key` : endpoints.length === 1 ? `${endpoints[0]} API key` : "API key";
  return withPurpose([{ id: "api-key", label, hint: HINT, purpose: "", endpoints }]);
}

function docsUseTokenAuth(text: string) {
  return {
    pat: /\bpersonal access token\b/i.test(text),
    bearer: /\b(?<!personal )access token\b|\bbearer token\b/i.test(text),
    apiKey: /\bapi[ _-]?key\b/i.test(text),
  };
}

function readPurpose(id: string, endpoints: string[]): string {
  if (id === "client-id") return "used to identify the OAuth client";
  if (id === "client-secret") return "used to authenticate the OAuth client";
  if (id === "base-url") return "used to address this API";
  if (id === "region") return "used to choose the API region";
  if (id === "workspace-id") return "used to select the workspace";
  if (id === "api-secret") return "used to sign requests to this API";
  const nouns: string[] = [];
  for (const endpoint of endpoints) {
    const path = endpoint.replace(/^(GET|POST|PUT|PATCH|DELETE|HEAD)\s+/i, "");
    if (/membership/i.test(path)) nouns.push("memberships");
    else if (/users/i.test(path)) nouns.push("users");
    else if (/event/i.test(path)) nouns.push("events");
    else {
      const bit = path.split("/").filter(Boolean).pop()?.replace(/[{}]/g, "") ?? "";
      if (bit && bit.toLowerCase() !== "me") nouns.push(bit.replace(/[_-]+/g, " "));
    }
  }
  const unique = [...new Set(nouns)];
  if (!unique.length) return "used to call this API";
  if (unique.length === 1) return `used to read ${unique[0]}`;
  return `used to read ${unique.slice(0, -1).join(", ")} and ${unique.at(-1)}`;
}

function withPurpose(fields: CredentialField[]): CredentialField[] {
  return fields.map((field) => ({ ...field, purpose: readPurpose(field.id, field.endpoints) }));
}

export function integrationSecretHost(integrationId: string, fieldId: string) {
  return `int:${integrationId}:${fieldId}`;
}

/** Bearer-style credentials are interchangeable: a saved API key, bearer token, or PAT all count. */
export const TOKEN_FIELD_IDS = ["api-key", "token", "personal-access-token"] as const;

export function isTokenFieldId(id: string) {
  return (TOKEN_FIELD_IDS as readonly string[]).includes(id);
}

export function integrationTokenHosts(integrationId: string) {
  return TOKEN_FIELD_IDS.map((fieldId) => integrationSecretHost(integrationId, fieldId));
}

export function missingCredentialFields(
  fields: CredentialField[],
  secrets: Array<{ host: string }>,
  integrationId: string,
) {
  const hosts = new Set(secrets.map((secret) => secret.host));
  const hasToken = integrationTokenHosts(integrationId).some((host) => hosts.has(host));
  return fields.filter((field) => {
    if (isTokenFieldId(field.id)) return !hasToken;
    return !hosts.has(integrationSecretHost(integrationId, field.id));
  });
}


export function credentialCardBody(host: string, fields: CredentialField[]): string {
  return JSON.stringify({ host, fields });
}

export interface VendorIntegrationRef {
  id: string;
  app: string;
  name: string;
  host: string;
  docsUrl: string;
  sample?: boolean;
}

export interface ReusableVendorSecret {
  sourceIntegrationId: string;
  sourceName: string;
  fieldId: string;
  host: string;
  hint: string;
}

function bareName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+(test|live|prod|production)$/i, "")
    .replace(/[^a-z0-9]+/g, "");
}

function isGenericHost(host: string) {
  const value = host.trim().toLowerCase();
  return !value || value.endsWith(".api") || value === "example.com" || value === "localhost";
}

function docsVendorKey(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    if (!host || host.endsWith("example.com")) return "";
    if (host.endsWith("github.com")) return "github";
    if (host.endsWith("calendly.com")) return "calendly";
    return host;
  } catch {
    return "";
  }
}

export function sameVendor(left: VendorIntegrationRef, right: VendorIntegrationRef) {
  if (left.id === right.id) return false;
  if (left.sample || right.sample) return false;
  const keys = (row: VendorIntegrationRef) => {
    const list: string[] = [];
    const app = bareName(row.app);
    const name = bareName(row.name);
    if (app && app !== "api") list.push(`app:${app}`);
    if (name && name !== "api") list.push(`name:${name}`);
    if (row.host && !isGenericHost(row.host)) list.push(`host:${row.host.toLowerCase()}`);
    const docs = docsVendorKey(row.docsUrl);
    if (docs) list.push(`docs:${docs}`);
    return list;
  };
  const other = new Set(keys(right));
  return keys(left).some((key) => other.has(key));
}

/** A token already saved on this user's Test integration for the same vendor, if any. */
export function reusableVendorSecret(
  current: VendorIntegrationRef,
  integrations: VendorIntegrationRef[],
  secrets: Array<{ host: string; hint: string }>,
  testIntegrationIds: Iterable<string>,
): ReusableVendorSecret | null {
  const tests = new Set(testIntegrationIds);
  const siblings = integrations.filter((row) => tests.has(row.id) && sameVendor(current, row));
  for (const sibling of siblings) {
    for (const fieldId of TOKEN_FIELD_IDS) {
      const host = integrationSecretHost(sibling.id, fieldId);
      const secret = secrets.find((item) => item.host === host);
      if (secret?.hint) {
        return {
          sourceIntegrationId: sibling.id,
          sourceName: sibling.name.trim() || sibling.app,
          fieldId,
          host,
          hint: secret.hint,
        };
      }
    }
  }
  return null;
}

/** Integrations that only have Test (simulated) runs, so their keys can be reused on Live. */
export function testOnlyIntegrationIds(runs: Array<{ integrationId: string; simulated: boolean }>) {
  const seen = new Map<string, { test: boolean; live: boolean }>();
  for (const run of runs) {
    const row = seen.get(run.integrationId) ?? { test: false, live: false };
    if (run.simulated) row.test = true;
    else row.live = true;
    seen.set(run.integrationId, row);
  }
  return [...seen.entries()].filter(([, flags]) => flags.test && !flags.live).map(([id]) => id);
}
