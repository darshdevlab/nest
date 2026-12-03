import { sanitizeUserCopy } from "@/lib/format";

export interface AlertLink {
  label: string;
  href: string;
}

export interface AlertCopy {
  title: string | null;
  body: string;
  links: AlertLink[];
}

const URLS = /https:\/\/[^\s)]+/g;

export const alertKindTitle: Record<string, string> = {
  approval: "Run needs approval",
  plan: "Plan ready",
  pr: "Pull request ready",
  merged: "Pull request merged",
  promoted: "Promoted",
  sync: "Sync failed",
  token: "Token expiring",
  spend: "Spend cap",
  rollback: "Rollback",
  deleted: "Integration deleted",
  halted: "Run stopped",
  info: "Notice",
};

export function alertHeading(kind: string | undefined, message: string) {
  const fallback = alertKindTitle[kind ?? "info"] ?? "Notice";
  return parseAlertCopy(message, fallback).title ?? fallback;
}

export function displayTitle(title: string) {
  return sanitizeUserCopy(title);
}

export function parseAlertCopy(message: string, fallbackTitle: string): AlertCopy {
  const trimmed = message.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { title?: unknown; body?: unknown; links?: unknown };
      const links = Array.isArray(parsed.links)
        ? parsed.links.flatMap((link) => {
            if (!link || typeof link !== "object") return [];
            const row = link as { label?: unknown; href?: unknown };
            const href = String(row.href ?? "");
            const label = sanitizeUserCopy(String(row.label ?? "Open")) || "Open";
            if (!href.startsWith("https://")) return [];
            return [{ label, href }];
          })
        : [];
      if (typeof parsed.body === "string") {
        return {
          title: sanitizeUserCopy(typeof parsed.title === "string" ? parsed.title : fallbackTitle) || fallbackTitle,
          body: sanitizeUserCopy(parsed.body),
          links,
        };
      }
    } catch {
      /* plain text below */
    }
  }
  const links: AlertLink[] = [];
  const body = message
    .replace(URLS, (url) => {
      const clean = url.replace(/[.,]$/, "");
      links.push({ label: clean.includes("/actions/") ? "View CI run" : clean.includes("/commit/") ? "View commit" : "View PR", href: clean });
      return "";
    })
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,])/g, "$1")
    .trim();
  return { title: sanitizeUserCopy(fallbackTitle) || fallbackTitle, body: sanitizeUserCopy(body), links };
}

export function CopyWithLinks({ text, className }: { text: string; className?: string }) {
  const copy = parseAlertCopy(text, "");
  return (
    <div className="flex flex-col gap-2">
      {copy.body ? <p className={className}>{copy.body}</p> : null}
      {copy.links.length ? (
        <div className="flex flex-wrap gap-2">
          {copy.links.map((link) => (
            <a key={link.href + link.label} className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-sm font-semibold text-primary" href={link.href}>
              {link.label}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function AlertBody({ message, title }: { message: string; title: string }) {
  const copy = parseAlertCopy(message, title);
  return (
    <div className="flex flex-col gap-2">
      {copy.body ? <p className="text-sm break-words text-foreground">{copy.body}</p> : null}
      {copy.links.length ? (
        <div className="flex flex-wrap gap-2">
          {copy.links.map((link) => (
            <a key={link.href + link.label} className="inline-flex h-8 items-center rounded-lg border border-border px-3 text-sm font-semibold text-primary" href={link.href}>
              {link.label}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
