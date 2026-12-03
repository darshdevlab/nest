"use client";

import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { CALENDLY_RUN_ESTIMATE } from "@nest/agents/roster";

interface SpendLine {
  id: string;
  integrationId: string;
  runId: string;
  agent: string;
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  createdAt: string;
}

interface Integration {
  id: string;
  app: string;
}

interface EventRow {
  id: string;
  agent: string;
  decision: string;
  hash: string;
}

export function AuditView() {
  const [lines, setLines] = useState<SpendLine[]>([]);
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [period, setPeriod] = useState<"7" | "30" | "all">("30");
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [spentCap, setSpentCap] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<SpendLine[]>("/api/spend"),
      api<Integration[]>("/api/integrations"),
      api<EventRow[]>("/api/audit"),
      api<{ spentUsd: number }>("/api/cost"),
    ])
      .then(([spend, apps, audit, cost]) => {
        setLines(spend);
        setIntegrations(apps);
        setEvents(audit);
        setSpentCap(cost.spentUsd);
      })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  useEffect(() => {
    setNow(Date.now());
  }, [period]);

  const filtered = useMemo(() => {
    if (period === "all" || now === null) return lines;
    const cutoff = now - Number(period) * 24 * 60 * 60 * 1000;
    return lines.filter((line) => new Date(line.createdAt).getTime() >= cutoff);
  }, [lines, period, now]);
  const total = filtered.reduce((sum, line) => sum + line.costUsd, 0);
  const byIntegration = integrations
    .map((integration) => ({
      integration,
      cost: filtered.filter((line) => line.integrationId === integration.id).reduce((sum, line) => sum + line.costUsd, 0),
      lines: filtered.filter((line) => line.integrationId === integration.id),
    }))
    .filter((row) => row.lines.length > 0);

  return (
    <div className="flex w-full flex-col gap-4" data-tour="audit">
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">Total spend</p>
            <p className="text-3xl font-semibold" data-testid="spend-total">
              ${total.toFixed(2)}
            </p>
          </div>
          <label className="text-sm">
            Period
            <select className="ml-2 h-10 rounded-lg border border-border bg-card px-3" value={period} onChange={(event) => setPeriod(event.target.value as "7" | "30" | "all")}>
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="all">All</option>
            </select>
          </label>
        </div>
        <p className="text-sm text-muted-foreground" data-testid="cost-meter">
          Gateway cap ${spentCap.toFixed(2)} of $5.00
        </p>
        <p className="text-sm text-muted-foreground" data-testid="run-cost-estimate">
          {CALENDLY_RUN_ESTIMATE}
        </p>
      </Card>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {byIntegration.length === 0 ? <EmptyState title="No spend yet" body="Runs write a line per agent, including test mode." /> : null}
      {byIntegration.map((row) => (
        <article key={row.integration.id} className="rounded-2xl border border-border bg-card p-4">
          <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen(open === row.integration.id ? null : row.integration.id)}>
            <span className="font-semibold">{row.integration.app}</span>
            <span>${row.cost.toFixed(2)}</span>
          </button>
          {open === row.integration.id ? (
            <table className="mt-3 w-full text-left text-sm" data-testid="spend-drill">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 font-medium">Agent</th>
                  <th className="font-medium">Duration</th>
                  <th className="font-medium">Tokens</th>
                  <th className="font-medium">Cost</th>
                </tr>
              </thead>
              <tbody>
                {row.lines.map((line) => (
                  <tr key={line.id} className="border-t border-border">
                    <td className="py-2">{line.agent}</td>
                    <td>{Math.round(line.durationMs / 100) / 10}s</td>
                    <td>
                      {line.tokensIn + line.tokensOut}
                    </td>
                    <td>${line.costUsd.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </article>
      ))}
      <section>
        <h2 className="mb-2 text-sm font-semibold">Hashed audit log</h2>
        {events.length === 0 ? (
          <EmptyState title="No audit events" body="Events appear as agents run. The chain is append-only." />
        ) : (
          <ul className="flex flex-col gap-2">
            {events.map((event) => (
              <li key={event.id} className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
                <span className="font-medium">{event.agent}</span> · {event.decision}
                <span className="mt-1 block text-xs text-muted-foreground">{event.hash}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
