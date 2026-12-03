"use client";

import type { ReactNode } from "react";
import { Bot, Box, Database, GitPullRequest, Globe, Server, Shield } from "lucide-react";

interface Endpoint {
  method: string;
  path: string;
}

const NODES: Array<{ name: string; role: string; icon: ReactNode }> = [
  { name: "Source API", role: "The vendor the docs describe", icon: <Globe className="size-4" aria-hidden="true" /> },
  { name: "Tool Gateway", role: "Holds auth and policy", icon: <Shield className="size-4" aria-hidden="true" /> },
  { name: "Sandbox", role: "Runs the read tests", icon: <Box className="size-4" aria-hidden="true" /> },
  { name: "Nest", role: "Orchestrator and agents", icon: <Bot className="size-4" aria-hidden="true" /> },
  { name: "GitHub PR", role: "Review the generated client", icon: <GitPullRequest className="size-4" aria-hidden="true" /> },
  { name: "Vercel Functions", role: "Runs the sync", icon: <Server className="size-4" aria-hidden="true" /> },
  { name: "Neon", role: "CloudEagle data", icon: <Database className="size-4" aria-hidden="true" /> },
];

function MarkdownBlock({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  return (
    <div className="flex flex-col gap-2 text-sm leading-6">
      {blocks.map((block) => {
        if (block.startsWith("# ")) return <h3 key={block} className="text-base font-semibold">{block.replace(/^#\s+/, "")}</h3>;
        if (block.startsWith("## ")) return <h4 key={block} className="text-sm font-semibold">{block.replace(/^##\s+/, "")}</h4>;
        const lines = block.split("\n").map((line) => line.replace(/^#+\s+/, ""));
        if (lines.every((line) => /^[-*]\s+/.test(line))) {
          return (
            <ul key={block} className="list-disc pl-5">
              {lines.map((line) => <li key={line}>{line.replace(/^[-*]\s+/, "")}</li>)}
            </ul>
          );
        }
        return <p key={block}>{lines.join(" ")}</p>;
      })}
    </div>
  );
}

export function ArchitectureFlow({
  name,
  auth,
  pagination,
  risk,
  endpoints,
  notes,
}: {
  name: string;
  auth: string;
  pagination: string;
  risk: string;
  endpoints: Endpoint[];
  notes?: string;
}) {
  const source = name && name !== "Integration" ? name : "Source API";
  return (
    <div className="flex flex-col gap-4" data-testid="architecture-panel">
      <h2 className="text-sm font-semibold">Architecture for {name}</h2>
      <ol className="flex flex-col gap-2 xl:flex-row xl:items-stretch xl:gap-0">
        {NODES.map((node, index) => (
          <li key={node.name} className="flex min-w-0 flex-1 flex-col xl:flex-row xl:items-center">
            <article className="flex min-w-0 flex-1 flex-col gap-1 rounded-2xl border border-border bg-card px-3 py-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-tint text-primary">{node.icon}</span>
              <p className="text-sm font-semibold">{index === 0 ? source : node.name}</p>
              <p className="text-xs leading-5 text-muted-foreground">{node.role}</p>
              <p className="text-xs font-semibold text-primary">In the path</p>
            </article>
            {index < NODES.length - 1 ? (
              <span className="mx-auto my-1 h-4 w-px bg-border xl:mx-1 xl:h-px xl:w-4" aria-hidden="true" />
            ) : null}
          </li>
        ))}
      </ol>
      <div className="grid gap-3 sm:grid-cols-2">
        <article className="rounded-2xl border border-border bg-card p-3">
          <h3 className="text-sm font-semibold">Auth</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{auth || "Bearer token held in the Tool Gateway."}</p>
        </article>
        <article className="rounded-2xl border border-border bg-card p-3">
          <h3 className="text-sm font-semibold">Pagination</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{pagination || "Cursor pages, 20 per page."}</p>
        </article>
        <article className="rounded-2xl border border-border bg-card p-3">
          <h3 className="text-sm font-semibold">Safety</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{risk || "Read only. No POST, PUT, PATCH, or DELETE."}</p>
        </article>
        <article className="rounded-2xl border border-border bg-card p-3">
          <h3 className="text-sm font-semibold">Endpoints</h3>
          {endpoints.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">Endpoints appear after the plan.</p> : (
            <ul className="mt-2 flex flex-col gap-1">
              {endpoints.map((endpoint) => (
                <li key={`${endpoint.method} ${endpoint.path}`} className="flex items-center gap-2 text-sm">
                  <span className="rounded-md bg-tint px-1.5 py-0.5 font-mono text-xs font-semibold text-primary">{endpoint.method}</span>
                  <span className="font-mono text-xs">{endpoint.path}</span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
      {notes ? <MarkdownBlock text={notes} /> : null}
    </div>
  );
}
