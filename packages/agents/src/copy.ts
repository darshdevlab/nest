const PRESERVE = new Set(["href", "url", "ciUrl", "sha", "id", "mergeSha", "number"]);

export function sanitizeUserCopy(body: string): string {
  if (!body) return body;
  const next = body
    .replace(/Auth is a personal access token on Authorization: Bearer\.?/gi, "Auth is a bearer token on Authorization.")
    .replace(/\ba personal access token\b/gi, "an API key")
    .replace(/\bpersonal access tokens\b/gi, "API keys")
    .replace(/\bpersonal access token\b/gi, "API key")
    .replace(/\s*Test mode does not open a GitHub pull request\.?/gi, "")
    .replace(/\s*No GitHub pull request in test mode\.?/gi, "")
    .replace(/\s*does not open a GitHub pull request\.?/gi, "")
    .replace(/\bTest mode only\b\.?/gi, "")
    .replace(/\bin test mode\b/gi, "")
    .replace(/\btest mode\b/gi, "")
    .replace(/\s*\(sample\)/gi, "")
    .replace(/\bsample pull request\b/gi, "pull request")
    .replace(/\bsample\b/gi, "")
    .replace(/\bdummy\b/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\s+([.,])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\.\s*\./g, ".")
    .trim();
  return next;
}

export function sanitizeStoredText(body: string): string {
  const trimmed = body.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return sanitizeUserCopy(body);
  try {
    const parsed: unknown = JSON.parse(body);
    let changed = false;
    const walk = (value: unknown, key?: string): unknown => {
      if (typeof value === "string") {
        if (key && PRESERVE.has(key)) return value;
        const next = sanitizeUserCopy(value);
        if (next !== value) changed = true;
        return next;
      }
      if (Array.isArray(value)) return value.map((item) => walk(item));
      if (value && typeof value === "object") {
        const next: Record<string, unknown> = {};
        for (const [child, item] of Object.entries(value as Record<string, unknown>)) {
          next[child] = walk(item, child);
        }
        return next;
      }
      return value;
    };
    const next = walk(parsed);
    return changed ? JSON.stringify(next) : body;
  } catch {
    return sanitizeUserCopy(body);
  }
}
