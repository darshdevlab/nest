"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

export function AlertsView() {
  const [alerts, setAlerts] = useState<Array<{ id: string; level: string; message: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ alerts: Array<{ id: string; level: string; message: string }> }>("/api/alerts")
      .then((body) => setAlerts(body.alerts))
      .catch((reason: Error) => setError(reason.message));
  }, []);
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-3">
      <p className="text-sm text-muted-foreground">Monitor watches sync health and the budget warning.</p>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {alerts.length === 0 ? <p className="text-sm text-muted-foreground">No alerts.</p> : null}
      {alerts.map((alert) => (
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
    api<{ agents: typeof agents }>("/api/agents")
      .then((body) => setAgents(body.agents))
      .catch(() => setAgents([]));
  }, []);
  return (
    <div className="grid w-full max-w-[1040px] gap-3 md:grid-cols-2">
      {agents.map((agent) => (
        <Card key={agent.id} className="rounded-[12px] border border-border px-4 py-4 ring-0">
          <h2 className="text-base font-semibold text-foreground">{agent.name}</h2>
          <p className="text-xs text-primary">{agent.model}</p>
          <p className="mt-2 text-sm text-muted-foreground">{agent.responsibility}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            Tools: {agent.tools === "none" ? "none" : "Tool Gateway"} · fallback {agent.fallbacks[0]}
          </p>
        </Card>
      ))}
    </div>
  );
}

export function InfraView() {
  const [rows, setRows] = useState<Array<{ id: string; app: string; host: string }>>([]);
  useEffect(() => {
    api<{ integrations: Array<{ id: string; app: string; host: string }> }>("/api/integrations")
      .then((body) => setRows(body.integrations))
      .catch(() => setRows([]));
  }, []);
  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Sandbox egress is deny-all except the registered API host. The proxy is GET-only.
      </p>
      {rows.map((row) => (
        <Card key={row.id} className="rounded-[12px] border border-border px-4 py-3 ring-0">
          <p className="text-sm font-semibold text-foreground">{row.app}</p>
          <p className="text-sm text-muted-foreground">{row.host}</p>
        </Card>
      ))}
    </div>
  );
}
