"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { AgentDialog } from "@/components/agent-dialog";
import { AgentPortrait } from "@/components/agent-portrait";
import { InfraGraph } from "@/components/infra-graph";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { useSimulation } from "@/components/simulation-context";
import { api } from "@/lib/api";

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
  const { simulation } = useSimulation();
  useEffect(() => {
    setAlerts(null);
    api<Array<{ id: string; level: string; kind?: string; read?: boolean; message: string }>>("/api/alerts")
      .then(setAlerts)
      .catch((reason: Error) => setError(reason.message));
  }, [simulation]);

  async function markRead() {
    const next = await api<typeof alerts>("/api/alerts/read", { method: "POST", body: "{}" });
    setAlerts(next);
  }

  return (
    <div className="flex w-full flex-col gap-3" data-tour="tour-alerts">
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
          <p className="text-sm break-words text-foreground">
            {alert.message.split(/(https:\/\/[^\s]+)/g).map((part, index) =>
              part.startsWith("https://") ? (
                <a key={index} className="font-semibold text-primary" href={part}>
                  {part}
                </a>
              ) : (
                <span key={index}>{part}</span>
              ),
            )}
          </p>
        </Card>
      ))}
    </div>
  );
}

const order = ["Orchestrator", "Doc Reader", "Architect", "Developer", "Tester", "QA", "DevOps", "Monitor"];

export function ArmyView() {
  const [agents, setAgents] = useState<
    Array<{ id: string; name: string; model: string; why?: string; fit?: string; responsibility: string; tools: string; fallbacks: string[] }>
  >([]);
  const [open, setOpen] = useState<(typeof agents)[number] | null>(null);
  useEffect(() => {
    api<typeof agents>("/api/agents")
      .then(setAgents)
      .catch(() => setAgents([]));
  }, []);
  const roster = [...agents].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return (
    <div className="flex w-full flex-col gap-4" data-tour="tour-army">
      <p className="text-sm text-muted-foreground">Eight roles, one run. Open a card to see the model, context, memory, and lessons.</p>
      <ol className="flex flex-wrap gap-2" data-tour="timeline">
        {order.map((name, index) => (
          <li key={name}>
            <button
              type="button"
              className="rounded-full bg-tint px-3 py-1 text-sm font-medium text-foreground"
              onClick={() => {
                const match = roster.find((agent) => agent.name === name);
                if (match) setOpen(match);
              }}
            >
              {index + 1}. {name}
            </button>
          </li>
        ))}
      </ol>
      <div className="grid gap-3 md:grid-cols-2" data-tour="army">
        {roster.map((agent) => (
          <Card key={agent.id} className="rounded-2xl border border-border bg-card ring-0">
            <button type="button" className="block w-full px-4 py-4 text-left" onClick={() => setOpen(agent)} data-testid={`agent-card-${agent.id}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <AgentPortrait agentId={agent.id} size="card" />
                  <h2 className="truncate text-base font-semibold text-foreground">{agent.name}</h2>
                </div>
                <span className="shrink-0 rounded-full bg-tint px-2 py-1 text-xs font-semibold text-primary">Ready</span>
              </div>
              <p className="mt-2 truncate text-xs text-primary">{agent.model}</p>
              <p className="mt-2 text-sm text-muted-foreground">{agent.responsibility}</p>
            </button>
          </Card>
        ))}
      </div>
      {open ? <AgentDialog agent={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

interface InfraPayload {
  functions: { name: string; runtime: string; region: string; detail: string };
  database: { name: string; project: string; database: string; driver: string; connected: boolean; detail: string };
  workflow: { name: string; mode: string; detail: string };
  sandboxes: Array<{ id: string; name: string; status: string; cpu: string; memory: string; egress: string; calls: string }>;
  pipelines: Array<{ name: string; status: string; detail: string }>;
  integrations: Array<{ id: string; app: string; name?: string; status: string; stage: string; state: string | null }>;
}

function PlatformCard({ title, testId, children }: { title: string; testId?: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#1c2433] bg-white text-[#142033]" data-testid={testId}>
      <h2 className="bg-[#142033] px-4 py-2.5 text-sm font-semibold text-white">{title}</h2>
      <div className="px-4 py-3 text-sm leading-6 text-[#142033]">{children}</div>
    </section>
  );
}

export function InfraView() {
  const [payload, setPayload] = useState<InfraPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { simulation } = useSimulation();
  useEffect(() => {
    setPayload(null);
    api<InfraPayload>("/api/infra")
      .then(setPayload)
      .catch((reason: Error) => setError(reason.message));
  }, [simulation]);
  return (
    <div className="grid w-full gap-4 xl:grid-cols-2" data-testid="infra-page" data-tour="tour-infra">
      <div className="xl:col-span-2">
        <div className="h-[360px] w-full">
        <InfraGraph
          accent={simulation ? "#6d4cff" : "#2145ff"}
          moving={Boolean(payload?.integrations.some((row) => row.status === "Live" || row.stage === "Running" || row.stage === "Sandbox"))}
          active={payload?.integrations[0] ? "integration" : payload ? "functions" : null}
          integration={payload?.integrations[0]?.name || payload?.integrations[0]?.app || null}
          status={payload?.integrations[0]?.status ?? null}
        />
        </div>
      </div>
      <PlatformCard title="Vercel Functions">
        <p className="font-semibold">{payload?.functions.name ?? "Vercel Functions"}</p>
        <p>Runtime {payload?.functions.runtime ?? "Node 22"} · Region {payload?.functions.region ?? "iad1"}</p>
        <p>{payload?.functions.detail ?? "API routes run as Vercel Functions."}</p>
      </PlatformCard>
      <PlatformCard title="Neon" testId="infra-neon">
        <p className="font-semibold">{payload?.database.connected ? "Connected" : "Checking"}</p>
        <p>Project {payload?.database.project ?? "darsh-ops"} · Database {payload?.database.driver === "neon" ? payload.database.database : "nest"}</p>
        <p>
          {payload?.database.driver === "pglite"
            ? "This process uses a local database. The preview connects to Neon, database nest."
            : (payload?.database.detail ?? "Accounts, runs, spend, memory, and lessons live here.")}
        </p>
      </PlatformCard>
      <PlatformCard title="Vercel Workflow">
        <p className="font-semibold">{payload?.workflow.mode === "inline" ? "Inline runner" : "Workflow hooks"}</p>
        <p>{payload?.workflow.detail ?? "Approval gates use Vercel Workflow."}</p>
      </PlatformCard>
      <PlatformCard title="Sandboxes">
        <ul className="flex flex-col gap-2">
          {(payload?.sandboxes ?? [{ id: "sandbox-capacity", name: "Vercel Sandbox", status: "Idle", cpu: "1 vCPU", memory: "2048 MB", egress: "Customer host", calls: "GET or HEAD" }]).map((row) => (
            <li key={row.id} className="rounded-lg border border-[#1c2433]/15 px-3 py-2">
              <span className="font-semibold">{row.name}</span> · {row.status}
              <span className="mt-1 block">
                {row.cpu} · {row.memory} · {row.egress} · {row.calls}
              </span>
            </li>
          ))}
        </ul>
      </PlatformCard>
      <PlatformCard title="Pipelines">
        <ul className="flex flex-col gap-2">
          {(payload?.pipelines ?? [
            { name: "CloudEagle ETL", status: "In place", detail: "Existing sync jobs stay beside Nest." },
            { name: "Nest read sync", status: "Ready", detail: "One read-only sync for each integration." },
          ]).map((row) => (
            <li key={row.name}>
              <span className="font-semibold">{row.name}</span> · {row.status}. {row.detail}
            </li>
          ))}
        </ul>
      </PlatformCard>
      <PlatformCard title="Integrations">
        {error ? <p className="text-[#9b2c2c]">{error}</p> : null}
        {payload && payload.integrations.length === 0 ? <p>No integration is in production, running, or a sandbox yet.</p> : null}
        <ul className="flex flex-col gap-2">
          {payload?.integrations.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 rounded-lg border border-[#1c2433]/15 px-3 py-2" data-testid="infra-status">
              <span className="font-semibold">{row.name || row.app}</span>
              <span className="rounded-full bg-[#142033] px-2 py-0.5 text-xs font-semibold text-white">{row.stage}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs">Each integration is Production, Running, or Sandbox.</p>
      </PlatformCard>
    </div>
  );
}
