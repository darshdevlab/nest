export function sanitizeUserCopy(body: string): string {
  if (!body) return body;
  return body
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
}

export function formatSync(value: string | null | undefined): string {
  if (!value) return "Not yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.replace("T", " ").slice(0, 16);
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
