"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AgentPortrait } from "@/components/agent-portrait";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { useIntegrationList } from "@/components/use-integrations";
import { api } from "@/lib/api";
import { CALENDLY_RUN_ESTIMATE } from "@nest/agents/roster";

const kinds: Record<string, string> = {
  approval: "Run needs approval",
  plan: "Plan ready",
  pr: "PR ready",
  merged: "Merged",
  promoted: "Promoted",
  sync: "Sync failed",
  token: "Token expiring",
  spend: "Spend cap",
  rollback: "Rollback",
  info: "Info",
};

export function AlertsView() {
  const [alerts, setAlerts] = useState<Array<{ id: string; level: string; kind?: string; read?: boolean; message: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Array<{ id: string; level: string; kind?: string; read?: boolean; message: string }>>("/api/alerts")
      .then(setAlerts)
      .catch((reason: Error) => setError(reason.message));
  }, []);

  async function markRead() {
    const next = await api<typeof alerts>("/api/alerts/read", { method: "POST", body: "{}" });
    setAlerts(next);
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Runs write alerts for approvals, plans, pull requests, syncs, tokens, and the spend cap.</p>
        {alerts && alerts.some((alert) => alert.read === false) ? (
          <button type="button" className="text-sm font-semibold text-primary" data-testid="mark-alerts-read" onClick={() => void markRead()}>
            Mark all read
          </button>
        ) : null}
      </div>
      {error ? <p className="text-sm text-error-text" data-testid="alerts-error">{error}</p> : null}
      {alerts === null && !error ? <p className="text-sm text-muted-foreground">Loading alerts.</p> : null}
      {alerts && alerts.length === 0 ? (
        <EmptyState title="No alerts" body="Nothing has been flagged for this account." />
      ) : null}
      {alerts?.map((alert) => (
        <Card key={alert.id} className="rounded-[12px] border border-border px-4 py-3 ring-0" data-testid="alert-row">
          <p className="text-xs font-semibold text-muted-foreground uppercase">
            {kinds[alert.kind ?? "info"] ?? alert.kind} · {alert.level}
            {alert.read === false ? " · Unread" : ""}
          </p>
          <p className="text-sm break-words text-foreground">{alert.message}</p>
        </Card>
      ))}
    </div>
  );
}

const order = ["Orchestrator", "Doc Reader", "Architect", "Developer", "Tester", "QA", "DevOps", "Monitor"];

export function ArmyView() {
  const [agents, setAgents] = useState<
    Array<{ id: string; name: string; model: string; responsibility: string; tools: string; fallbacks: string[] }>
  >([]);
  useEffect(() => {
    api<typeof agents>("/api/agents")
      .then(setAgents)
      .catch(() => setAgents([]));
  }, []);
  const roster = [...agents].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return (
    <div className="flex w-full flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Eight roles, one run. Open a card to see the model, why it was chosen, memory, and lessons.
      </p>
      <p className="text-sm font-medium text-foreground" data-testid="run-cost-estimate">
        {CALENDLY_RUN_ESTIMATE}
      </p>
      <ol className="flex flex-wrap gap-2" data-tour="timeline">
        {order.map((name, index) => (
          <li key={name} className="rounded-full bg-tint px-3 py-1 text-sm font-medium text-foreground">
            {index + 1}. {name}
          </li>
        ))}
      </ol>
      <ul className="grid gap-2 md:grid-cols-2" data-tour="guardrails">
        {[
          ["Egress allowlist", "Only the spec host can be called."],
          ["GET only", "Write calls never leave the sandbox."],
          ["Secret isolation", "Tokens stay in the Tool Gateway."],
          ["Spend cap $1", "Crossing $1 asks a person."],
          ["Risk threshold", "A non read-only spec asks a person."],
          ["Sandbox before production", "Nothing is promoted first."],
          ["Human review", "Optional, or required when a gate fails."],
        ].map(([name, why]) => (
          <li key={name} className="rounded-xl border border-border bg-card px-3 py-3 text-sm text-foreground">
            <span className="font-semibold">{name}.</span> <span className="text-muted-foreground">{why}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 md:grid-cols-2" data-tour="army">
        {roster.map((agent) => (
          <Card key={agent.id} className="rounded-2xl border border-border bg-card px-4 py-4 ring-0">
            <Link href={`/army/${agent.id}`} className="block">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <AgentPortrait agentId={agent.id} size="card" />
                <h2 className="truncate text-base font-semibold text-foreground">{agent.name}</h2>
              </div>
              <span className="rounded-full bg-tint px-2 py-1 text-xs font-semibold text-primary">Ready</span>
            </div>
            <p className="text-xs text-primary">{agent.model}</p>
            <p className="mt-2 text-sm text-muted-foreground">{agent.responsibility}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              Tools: {agent.tools === "none" ? "none" : "Tool Gateway"}. Fallback: {agent.fallbacks[0]}
            </p>
            </Link>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function InfraView() {
  const { rows, error } = useIntegrationList();
  return (
    <div className="grid w-full gap-4 xl:grid-cols-2" data-testid="infra-page">
      <Card className="rounded-2xl border border-border p-4 ring-0">
        <h2 className="font-semibold">Pipelines</h2>
        <p className="mt-2 text-sm text-muted-foreground">Existing CloudEagle ETL and sync jobs stay in place. A new integration adds a read-only sync beside them.</p>
      </Card>
      <Card className="rounded-2xl border border-border p-4 ring-0">
        <h2 className="font-semibold">Vercel</h2>
        <p className="mt-2 text-sm text-muted-foreground">Functions on the Nest project. Sandbox limit is 1 vCPU, 2048 MB, 10 minutes. Egress allowlist is api.calendly.com. Calls are GET or HEAD.</p>
      </Card>
      <Card className="rounded-2xl border border-border p-4 ring-0" data-testid="infra-neon">
        <h2 className="font-semibold">Neon</h2>
        <p className="mt-2 text-sm text-muted-foreground">Project darsh-ops. Branches include production and the nest preview branch. The app database is nest.</p>
      </Card>
      <Card className="rounded-2xl border border-border p-4 ring-0">
        <h2 className="font-semibold">Sandboxes</h2>
        <p className="mt-2 text-sm text-muted-foreground">No sandbox is running right now. A build shows the id, integration, stage, start time, CPU, memory, and egress allowlist here.</p>
      </Card>
      <Card className="rounded-2xl border border-border p-4 ring-0 xl:col-span-2">
        <h2 className="font-semibold">Integrations</h2>
        {error ? <p className="mt-2 text-sm text-error-text">{error}</p> : null}
        {rows === null && !error ? <div className="mt-3 h-16 animate-pulse rounded-xl bg-muted" /> : null}
        {rows && rows.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No integration is building yet.</p> : null}
        <ul className="mt-3 grid gap-2 md:grid-cols-2">
          {rows?.map((row) => (
            <li key={row.id} className="rounded-xl border border-border px-3 py-3 text-sm" data-testid="infra-status">
              <span className="font-semibold">{row.app}</span>
              <span className="mt-1 block text-muted-foreground">{row.status}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
