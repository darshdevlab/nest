export function sanitizeUserCopy(body: string): string {
  if (!body) return body;
  return body
    .replace(/Auth is a personal access token on Authorization: Bearer\.?/gi, "Auth is a bearer token on Authorization.")
    .replace(/Calendly personal access token/gi, "Calendly API key")
    .replace(/needs a personal access token/gi, "needs an API key")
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
    // House style: no em or en dashes in anything Nest shows, including quoted docs and model output.
    .replace(/(\d)\s*[\u2013\u2014]\s*(\d)/g, "$1 to $2")
    .replace(/\s*[\u2013\u2014]\s*/g, " - ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\s+([.,])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\.\s*\./g, ".")
    .trim();
}

const IST = "Asia/Kolkata";

export function formatWhen(value: string | null | undefined, options: Intl.DateTimeFormatOptions): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone: IST, ...options }).format(date);
}

export function formatClock(value: string | null | undefined): string {
  return formatWhen(value, { hour: "numeric", minute: "2-digit" });
}

const STAMP: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

export function formatStamp(value: string | null | undefined): string {
  return formatWhen(value, STAMP);
}

export function auditEventWhen(value: string | null | undefined): string {
  if (!value) return "Time not recorded";
  return formatStamp(value) || value;
}

export function formatSync(value: string | null | undefined): string {
  if (!value) return "Not yet";
  const formatted = formatWhen(value, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return formatted || value.replace("T", " ").slice(0, 16);
}

export function visibleDiff(patch: string): string {
  return patch
    .replace(/Demo API sample/g, "Demo API")
    .replace(/Nest Test mode sample/g, "Demo API client")
    .replace(/This sample writes nothing/g, "This client writes nothing")
    .replace(/\bTest mode\b/g, "")
    .replace(/\bin test mode\b/gi, "")
    .replace(/\bsample\b/gi, "")
    .replace(/\bdummy\b/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/ +([.,])/g, "$1");
}
