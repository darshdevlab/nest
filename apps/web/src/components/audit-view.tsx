"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api<{ events: EventRow[] }>("/api/audit"),
      api<{ halt: boolean }>("/api/system/flags"),
      api<{ spentUsd: number }>("/api/cost"),
    ])
      .then(([audit, flags, cost]) => {
        if (cancelled) return;
        setEvents(audit.events);
        setHalt(flags.halt);
        setSpent(cost.spentUsd);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function toggle() {
    const body = await api<{ halt: boolean }>("/api/system/halt", {
      method: "POST",
      body: JSON.stringify({ halt: !halt }),
    });
    setHalt(body.halt);
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-6">
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h2 className="text-sm font-semibold text-foreground">Cost meter</h2>
        <p className="text-2xl font-semibold text-foreground" data-testid="spend">
          ${spent.toFixed(4)} <span className="text-base font-medium text-muted-foreground">of $5.00 per run</span>
        </p>
        <div className="h-2 overflow-hidden rounded-full bg-tint">
          <div className="h-full bg-primary" style={{ width: `${Math.min(100, (spent / 5) * 100)}%` }} />
        </div>
      </Card>
      <Card className="flex-row items-center justify-between gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Kill switch</h2>
          <p className="text-sm text-muted-foreground">{halt ? "Halted. Agents will not continue." : "Off."}</p>
        </div>
        <Button type="button" variant={halt ? "outline" : "default"} onClick={toggle} data-testid="kill-switch">
          {halt ? "Resume" : "Halt"}
        </Button>
      </Card>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      <Card className="gap-2 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h2 className="text-sm font-semibold">Audit trail</h2>
        <ul className="flex max-h-[480px] flex-col gap-2 overflow-auto text-sm">
          {events.map((event) => (
            <li key={event.id} className="border-b border-border pb-2">
              <span className="font-medium">{event.agent}</span> · {event.decision}
              <span className="block truncate text-xs text-muted-foreground">{event.hash}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
