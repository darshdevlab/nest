export interface CredentialField {
  id: string;
  label: string;
  hint: string;
}

const STOP = new Set(["a", "an", "the", "your", "this", "each", "its", "our", "my"]);

const RULES: Array<{ id: string; label: string; pattern: RegExp; hint: string }> = [
  {
    id: "api-key",
    label: "API key",
    pattern: /\bapi[ _-]?key\b/i,
    hint: "The docs ask for an API key. Nest stores it encrypted and never repeats it in the chat.",
  },
  {
    id: "api-secret",
    label: "API secret",
    pattern: /\b(api[ _-]?secret|secret key)\b/i,
    hint: "The docs ask for a secret. Nest stores it encrypted and never repeats it in the chat.",
  },
  {
    id: "client-id",
    label: "Client ID",
    pattern: /\bclient[ _-]?id\b/i,
    hint: "The docs ask for a client id. Nest stores it encrypted and never repeats it in the chat.",
  },
  {
    id: "client-secret",
    label: "Client secret",
    pattern: /\bclient[ _-]?secret\b/i,
    hint: "The docs ask for a client secret. Nest stores it encrypted and never repeats it in the chat.",
  },
  {
    id: "workspace-id",
    label: "Workspace ID",
    pattern: /\bworkspace[ _-]?id\b/i,
    hint: "The docs ask for a workspace id. Nest stores it encrypted and never repeats it in the chat.",
  },
  {
    id: "base-url",
    label: "Base URL",
    pattern: /\b(base[ _-]?url|subdomain)\b/i,
    hint: "The docs ask for a base URL or subdomain. Nest stores it encrypted and never repeats it in the chat.",
  },
  {
    id: "token",
    label: "Personal access token",
    pattern: /\b(personal access token|bearer token|access token)\b/i,
    hint: "The docs ask for a token on the Authorization header. Nest stores it encrypted and never repeats it in the chat.",
  },
];

function namedApiKeys(text: string): CredentialField[] {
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
    fields.push({
      id,
      label,
      hint: `The docs ask for the ${label}. Nest stores it encrypted and never repeats it in the chat.`,
    });
  }
  return fields.length >= 2 ? fields : [];
}

export function credentialFieldsFromDocs(text: string): CredentialField[] {
  const named = namedApiKeys(text);
  const fields: CredentialField[] = [];
  for (const rule of RULES) {
    if (rule.id === "api-key" && named.length) {
      fields.push(...named);
      continue;
    }
    if (rule.pattern.test(text)) fields.push({ id: rule.id, label: rule.label, hint: rule.hint });
  }
  if (!fields.length) {
    fields.push({
      id: "token",
      label: "API token",
      hint: "Masked. Stored encrypted. Never shown again.",
    });
  }
  return fields;
}

export function credentialCardBody(host: string, fields: CredentialField[]): string {
  return JSON.stringify({ host, fields });
}
