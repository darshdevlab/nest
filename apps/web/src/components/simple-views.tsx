"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { AgentDialog } from "@/components/agent-dialog";
import { GuardrailList, ROLE_LABEL, type HarnessInfo, type HarnessProfile } from "@/components/agent-harness";
import { AgentPortrait } from "@/components/agent-portrait";
import { InfraBoard, type EndpointHealth, type HealthItem, type MatrixRow } from "@/components/infra-board";
import { Card } from "@/components/ui/card";
import { RichEmpty } from "@/components/rich-empty";
import { useSimulation } from "@/components/simulation-context";
import { api } from "@/lib/api";
import { AlertBody, alertHeading } from "@/components/alert-copy";

export function AlertsView() {
  const [alerts, setAlerts] = useState<Array<{ id: string; level: string; kind?: string; read?: boolean; message: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { revision } = useSimulation();
  useEffect(() => {
    api<Array<{ id: string; level: string; kind?: string; read?: boolean; message: string }>>("/api/alerts")
      .then(setAlerts)
      .catch((reason: Error) => setError(reason.message));
  }, [revision]);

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
        <RichEmpty title="No alerts" body="Approvals, plans, and sync warnings land here. Nothing is flagged yet." preview={["Plan ready", "Key needed", "GitHub waiting"]} />
      ) : null}
      {alerts?.map((alert) => (
        <Card key={alert.id} className="rounded-[12px] border border-border px-4 py-3 ring-0" data-testid="alert-row">
          <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
            {alert.read === false ? <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
            {alertHeading(alert.kind, alert.message)}
          </p>
          <div className="mt-1">
            <AlertBody message={alert.message} title={alertHeading(alert.kind, alert.message)} />
          </div>
        </Card>
      ))}
    </div>
  );
}

const order = ["Orchestrator", "Doc Reader", "Architect", "Developer", "Tester", "QA", "DevOps", "Monitor"];

type ArmyAgent = {
  id: string;
  name: string;
  model: string;
  why?: string;
  fit?: string;
  responsibility: string;
  tools: string;
  fallbacks: string[];
  liveRole?: HarnessProfile["liveRole"];
  callStatus?: string;
  activity?: string;
};

export function ArmyView() {
  const [agents, setAgents] = useState<ArmyAgent[]>([]);
  const [open, setOpen] = useState<ArmyAgent | null>(null);
  const [tab, setTab] = useState<"agents" | "guardrails" | "connections">("agents");
  const [harness, setHarness] = useState<HarnessInfo | null>(null);
  useEffect(() => {
    api<ArmyAgent[]>("/api/agents")
      .then(setAgents)
      .catch(() => setAgents([]));
    api<HarnessInfo>("/api/agents/harness")
      .then(setHarness)
      .catch(() => setHarness(null));
  }, []);
  const roster = [...agents].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const tabs = [
    ["agents", "Agents"],
    ["guardrails", "Guardrails"],
    ["connections", "Connections and tools"],
  ] as const;
  return (
    <div className="flex w-full flex-col gap-4" data-tour="tour-army">
      <p className="text-sm text-muted-foreground">Eight roles, one run. Open a card to see the model and fallbacks, the full system prompt, the tools, the connections, the access limits, the guardrails, and how the agent keeps context.</p>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Agent Army views">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-testid={`army-tab-${id}`}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tab === id ? "bg-primary text-white" : "bg-tint text-foreground"}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "agents" ? (
        <>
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
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-tour="army">
            {roster.map((agent) => (
              <Card key={agent.id} className="rounded-2xl border border-border bg-card ring-0">
                <button type="button" className="block w-full px-4 py-4 text-left" onClick={() => setOpen(agent)} data-testid={`agent-card-${agent.id}`}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <AgentPortrait agentId={agent.id} size="card" />
                      <h2 className="truncate text-base font-semibold text-foreground">{agent.name}</h2>
                    </div>
                    <span className="shrink-0 rounded-full bg-tint px-2 py-1 text-xs font-semibold text-primary">{agent.activity ?? "Idle"}</span>
                  </div>
                  <p className="mt-2 truncate text-xs font-semibold text-primary">{agent.model}</p>
                  {agent.fallbacks.length ? <p className="mt-1 truncate text-xs text-muted-foreground">Fallbacks: {agent.fallbacks.join(", ")}</p> : null}
                  <p className="mt-1 text-xs text-muted-foreground">{agent.liveRole ? ROLE_LABEL[agent.liveRole] : ""}. {agent.callStatus ?? ""}</p>
                  <p className="mt-2 text-sm text-muted-foreground">{agent.responsibility}</p>
                  <p className="mt-2 text-xs font-semibold text-primary">Open prompt, tools and guardrails</p>
                </button>
              </Card>
            ))}
          </div>
        </>
      ) : null}
      {tab === "guardrails" ? (
        <section className="flex flex-col gap-3" data-testid="army-guardrails">
          <p className="text-sm leading-6">Every guardrail, what it prevents and where it is enforced. Each one is labelled: enforced on Live runs, in the code but only on the Gateway pipeline, or not implemented yet.</p>
          {harness ? <GuardrailList items={harness.guardrails} /> : <p className="text-sm text-muted-foreground">Loading guardrails.</p>}
        </section>
      ) : null}
      {tab === "connections" ? (
        <section className="flex flex-col gap-3" data-testid="army-connections">
          {harness ? (
            <>
              <p className="text-sm leading-6">{harness.mcp}</p>
              <p className="text-sm leading-6">{harness.modelTools}</p>
              <ul className="flex flex-col gap-3">
                {harness.connections.map((item) => (
                  <li key={item.name} className="rounded-xl border border-border bg-card p-3 text-sm leading-6">
                    <p className="font-semibold text-foreground">{item.name}</p>
                    <p className="mt-1"><span className="font-medium">Used for:</span> {item.use}</p>
                    <p className="mt-1"><span className="font-medium">Sees:</span> {item.sees}</p>
                    <p className="mt-1"><span className="font-medium">Access:</span> {item.access}</p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Loading connections.</p>
          )}
        </section>
      ) : null}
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
  integrations: Array<{ id: string; app: string; name?: string; status: string; stage: string; state: string | null; phase?: string; live?: boolean }>;
  health?: HealthItem[];
  endpoints?: EndpointHealth[];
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
  const { revision } = useSimulation();
  useEffect(() => {
    api<InfraPayload>("/api/infra")
      .then(setPayload)
      .catch((reason: Error) => setError(reason.message));
  }, [revision]);
  const rows = payload?.integrations ?? [];
  const matrix: MatrixRow[] = rows
    .filter((row) => (row.name || row.app || "").trim().length > 0 && (row.name || row.app) !== "Integration")
    .map((row) => ({ id: row.id, name: row.name || row.app, phase: row.phase || "Doc read", live: row.live === true || row.status === "Live" }));
  return (
    <div className="grid grid-cols-1 w-full gap-4 xl:grid-cols-2" data-testid="infra-page" data-tour="tour-infra">
      <div className="min-w-0 rounded-[12px] border border-border bg-card p-4 xl:col-span-2">
        {!payload && !error ? <div className="h-[560px] animate-pulse rounded-xl bg-muted" aria-busy="true" data-testid="infra-loading" /> : null}
        {payload ? <InfraBoard health={payload?.health ?? []} endpoints={payload?.endpoints ?? []} rows={matrix} /> : null}
      </div>
      <PlatformCard title="Vercel Functions">
        <p className="font-semibold">{payload?.functions.name ?? "Vercel Functions"}</p>
        <p>Runtime {payload?.functions.runtime ?? "Node 22"} · Region {payload?.functions.region ?? "iad1"}</p>
        <p>{payload?.functions.detail ?? "API routes run as Vercel Functions."}</p>
      </PlatformCard>
      <PlatformCard title="Neon" testId="infra-neon">
        <p className="font-semibold">{payload?.database.connected ? "Connected" : "Checking"}</p>
        <p>Project {payload?.database.project ?? "nest"} · Database {payload?.database.database ?? "neondb"}</p>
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
        <p>{rows.length ? `${rows.length} on the matrix above.` : "No integration is on this account yet."}</p>
      </PlatformCard>
    </div>
  );
}
