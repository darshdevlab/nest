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

export function ArmyView() {
  const [agents, setAgents] = useState<
    Array<{ id: string; name: string; model: string; responsibility: string; tools: string; fallbacks: string[] }>
  >([]);
  useEffect(() => {
    api<typeof agents>("/api/agents")
      .then(setAgents)
      .catch(() => setAgents([]));
  }, []);
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-4">
      <p className="text-sm text-muted-foreground">AI: simulated until key added. This roster is configuration, not a live call.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {agents.map((agent) => (
          <Card key={agent.id} className="rounded-2xl border border-border bg-card px-4 py-4 ring-0">
            <div className="flex items-center gap-2">
              {agent.name === "Monitor" ? <Radar className="size-4 text-primary" /> : agent.name === "Developer" ? <Wrench className="size-4 text-primary" /> : agent.name === "QA" ? <Shield className="size-4 text-primary" /> : <Bot className="size-4 text-primary" />}
              <h2 className="text-base font-semibold text-foreground">{agent.name}</h2>
            </div>
            <p className="text-xs text-primary">{agent.model}</p>
            <p className="mt-2 text-sm text-muted-foreground">{agent.responsibility}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              Tools: {agent.tools === "none" ? "none" : "Tool Gateway"} · fallback {agent.fallbacks[0]}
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
