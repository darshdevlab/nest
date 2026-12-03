"use client";

import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { CALENDLY_RUN_ESTIMATE } from "@nest/agents/roster";

interface EventRow {
  id: string;
  agent: string;
  decision: string;
  hash: string;
  costUsd: number;
}

export function AuditView() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [halt, setHalt] = useState(false);
  const [spent, setSpent] = useState(0);
  const [simulated, setSimulated] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api<EventRow[]>("/api/audit"),
      api<{ halt: boolean }>("/api/system/halt"),
      api<{ spentUsd: number; simulated: boolean }>("/api/cost"),
    ])
      .then(([audit, flags, cost]) => {
        if (cancelled) return;
        setEvents(audit);
        setHalt(flags.halt);
        setSpent(cost.spentUsd);
        setSimulated(cost.simulated);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle() {
    const next = await api<{ halt: boolean }>("/api/system/halt", {
      method: "POST",
      body: JSON.stringify({ halt: !halt }),
    });
    setHalt(next.halt);
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-6" data-tour="audit">
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <p className="text-sm text-muted-foreground" data-testid="cost-meter">
          {simulated ? "Simulated model cost " : "Model cost "}
          ${spent.toFixed(4)} of $5.00
        </p>
        <p className="text-sm text-muted-foreground" data-testid="run-cost-estimate">
          {CALENDLY_RUN_ESTIMATE}
        </p>
        <div className="h-2 overflow-hidden rounded-full bg-tint">
          <div className="h-full bg-primary" style={{ width: `${Math.min(100, (spent / 5) * 100)}%` }} />
        </div>
        <Button type="button" variant={halt ? "destructive" : "outline"} data-testid="kill-switch" onClick={() => void toggle()}>
          {halt ? "Kill switch on" : "Kill switch off"}
        </Button>
      </Card>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {events.length === 0 ? (
        <EmptyState title="No audit events" body="Events appear as agents run. The chain is append-only." />
      ) : (
        <ul className="flex flex-col gap-2">
          {events.map((event) => (
            <li key={event.id} className="rounded-[12px] border border-border bg-card px-4 py-3 text-sm">
              <span className="font-medium">{event.agent}</span> · {event.decision}
              <span className="mt-1 block text-xs text-muted-foreground">{event.hash}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
