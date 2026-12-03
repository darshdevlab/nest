"use client";

import { useEffect, useState } from "react";
import { Bot, Radar, Shield, Wrench } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { api } from "@/lib/api";

export function AlertsView() {
  const [alerts, setAlerts] = useState<Array<{ id: string; level: string; message: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Array<{ id: string; level: string; message: string }>>("/api/alerts")
      .then(setAlerts)
      .catch((reason: Error) => setError(reason.message));
  }, []);
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-3">
      <p className="text-sm text-muted-foreground">Alerts are written when a run warns or a pointer rolls back.</p>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {alerts && alerts.length === 0 ? (
        <EmptyState title="No alerts" body="Nothing has been flagged for this account." />
      ) : null}
      {alerts?.map((alert) => (
        <Card key={alert.id} className="rounded-[12px] border border-border px-4 py-3 ring-0">
          <p className="text-xs font-semibold text-muted-foreground uppercase">{alert.level}</p>
          <p className="text-sm text-foreground">{alert.message}</p>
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
    <div className="flex w-full max-w-[1040px] flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Eight roles, one run. With no model key, or with simulation on, they still walk the same path and mark every line simulated.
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
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {agent.name === "Monitor" ? <Radar className="size-4 text-primary" /> : agent.name === "Developer" ? <Wrench className="size-4 text-primary" /> : agent.name === "QA" ? <Shield className="size-4 text-primary" /> : <Bot className="size-4 text-primary" />}
                <h2 className="text-base font-semibold text-foreground">{agent.name}</h2>
              </div>
              <span className="rounded-full bg-tint px-2 py-1 text-xs font-semibold text-primary">Ready</span>
            </div>
            <p className="text-xs text-primary">{agent.model}</p>
            <p className="mt-2 text-sm text-muted-foreground">{agent.responsibility}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              Tools: {agent.tools === "none" ? "none" : "Tool Gateway"}. Fallback: {agent.fallbacks[0]}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function InfraView() {
  const [rows, setRows] = useState<Array<{ id: string; app: string; host: string }> | null>(null);
  useEffect(() => {
    api<Array<{ id: string; app: string; host: string }>>("/api/integrations")
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Sandbox limits are 1 vCPU, 2048 MB, 10 minutes, 2 concurrent, and 5 creations per run. Egress is deny-all except the spec host. Calls are GET or HEAD.
      </p>
      {rows && rows.length === 0 ? (
        <EmptyState title="No connected hosts" body="A host is registered when you start an integration from its docs." />
      ) : null}
      {rows?.map((row) => (
        <Card key={row.id} className="rounded-[12px] border border-border px-4 py-3 ring-0">
          <p className="text-sm font-semibold text-foreground">{row.app}</p>
          <p className="text-sm text-muted-foreground">{row.host}</p>
        </Card>
      ))}
    </div>
  );
}
