export interface CredentialField {
  id: string;
  label: string;
  hint: string;
  endpoints: string[];
}

const HINT = "Stored encrypted. Nest never repeats the full value.";
const STOP = new Set(["a", "an", "the", "your", "this", "each", "its", "our", "my"]);

const RULES: Array<{ id: string; label: string; pattern: RegExp }> = [
  { id: "api-key", label: "API key", pattern: /\bapi[ _-]?key\b/i },
  { id: "api-secret", label: "API secret", pattern: /\b(api[ _-]?secret|secret key)\b/i },
  { id: "client-id", label: "Client ID", pattern: /\bclient[ _-]?id\b/i },
  { id: "client-secret", label: "Client secret", pattern: /\bclient[ _-]?secret\b/i },
  { id: "workspace-id", label: "Workspace ID", pattern: /\bworkspace[ _-]?id\b/i },
  { id: "base-url", label: "Base URL", pattern: /\b(base[ _-]?url|subdomain)\b/i },
  { id: "token", label: "API key", pattern: /\b(personal access token|bearer token|access token)\b/i },
];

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
    fields.push({ id, label: `${endpoint} API key`, hint: HINT, endpoints: [endpoint] });
  }
  if (fields.length) return fields;
  if (/\b(each endpoint|own key|separate key|per endpoint)\b/i.test(text)) {
    return readEndpoints(text).map((endpoint) => ({
      id: `api-key-${slug(endpoint)}`,
      label: `${endpoint} API key`,
      hint: HINT,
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
    fields.push({ id, label, hint: HINT, endpoints: local.length ? local : endpoints });
  }
  return fields.length >= 2 ? fields : [];
}

export function credentialFieldsFromDocs(text: string): CredentialField[] {
  const endpoints = readEndpoints(text);
  const perEndpoint = endpointSpecificKeys(text);
  const named = namedApiKeys(text, endpoints);
  const fields: CredentialField[] = [...perEndpoint];
  if (named.length) fields.push(...named);
  for (const rule of RULES) {
    if ((rule.id === "api-key" || rule.id === "token") && (named.length || perEndpoint.length)) continue;
    if (!rule.pattern.test(text)) continue;
    if (fields.some((field) => field.id === rule.id)) continue;
    fields.push({ id: rule.id, label: rule.label, hint: HINT, endpoints });
  }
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
  if (unique.length) return unique;
  const label = service ? `${service} API key` : endpoints.length === 1 ? `${endpoints[0]} API key` : "API key";
  return [{ id: "api-key", label, hint: HINT, endpoints }];
}

export function credentialCardBody(host: string, fields: CredentialField[]): string {
  return JSON.stringify({ host, fields });
}
