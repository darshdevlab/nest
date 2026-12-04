"use client";

import { useEffect, useMemo, useState } from "react";
import { RichEmpty } from "@/components/rich-empty";
import { SelectField } from "@/components/select-field";
import { Card } from "@/components/ui/card";
import { useSimulation } from "@/components/simulation-context";
import { api } from "@/lib/api";
import { auditEventWhen, formatStamp } from "@/lib/format";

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
  app?: string;
}

function clock(value: string): string {
  return formatStamp(value) || value;
}

function duration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

interface Integration {
  id: string;
  app: string;
  name?: string;
}

interface EventRow {
  id: string;
  agent: string;
  decision: string;
  hash: string;
  createdAt?: string;
  costUsd?: number;
  model?: string | null;
}

export function AuditView() {
  const [lines, setLines] = useState<SpendLine[]>([]);
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [period, setPeriod] = useState<"7" | "30" | "all">("30");
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [runCap, setRunCap] = useState(2.5);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const { revision } = useSimulation();

  useEffect(() => {
    setLoaded(false);
    Promise.all([
      api<SpendLine[]>("/api/spend"),
      api<Integration[]>("/api/integrations"),
      api<EventRow[]>("/api/audit"),
      api<{ runCapUsd: number }>("/api/budgets"),
    ])
      .then(([spend, apps, audit, budgets]) => {
        setLines(spend);
        setIntegrations(apps);
        setEvents(audit);
        setRunCap(budgets.runCapUsd);
        setError(null);
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoaded(true));
  }, [revision]);

  useEffect(() => {
    setNow(Date.now());
  }, [period]);

  const filtered = useMemo(() => {
    if (period === "all" || now === null) return lines;
    const cutoff = now - Number(period) * 24 * 60 * 60 * 1000;
    return lines.filter((line) => new Date(line.createdAt).getTime() >= cutoff);
  }, [lines, period, now]);
  const total = filtered.reduce((sum, line) => sum + line.costUsd, 0);
  const names = new Map(integrations.map((row) => [row.id, row.name || row.app]));
  const grouped = new Map<string, SpendLine[]>();
  for (const line of filtered) {
    const app = names.get(line.integrationId) || line.app || "Integration";
    grouped.set(app, [...(grouped.get(app) ?? []), line]);
  }
  const byIntegration = [...grouped.entries()].map(([app, lines]) => {
    const runs = new Map<string, SpendLine[]>();
    for (const line of lines) runs.set(line.runId, [...(runs.get(line.runId) ?? []), line]);
    return {
      app,
      cost: lines.reduce((sum, line) => sum + line.costUsd, 0),
      runs: [...runs.entries()].map(([runId, runLines]) => ({
        runId,
        startedAt: [...runLines].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]?.createdAt ?? "",
        cost: runLines.reduce((sum, line) => sum + line.costUsd, 0),
        lines: runLines,
      })),
    };
  });

  return (
    <div className="flex w-full flex-col gap-4" data-tour="tour-audit">
      <Card className="gap-3 rounded-2xl border border-border p-5 ring-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">Total spend</p>
            <p className="text-3xl font-semibold" data-testid="spend-total">
              {loaded ? `$${total.toFixed(2)}` : <span className="inline-block h-9 w-24 animate-pulse rounded-lg bg-muted align-middle" />}
            </p>
          </div>
          <label className="text-sm">
            Period
            <SelectField className="ml-2" value={period} onChange={(event) => setPeriod(event.target.value as "7" | "30" | "all")} aria-label="Period">
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="all">All</option>
            </SelectField>
          </label>
        </div>
        <p className="text-sm text-muted-foreground" data-testid="cost-meter">
          {loaded ? `Per-run cap $${runCap.toFixed(2)}. Change it in Settings.` : "Loading spend and the audit log."}
        </p>
      </Card>
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {!loaded ? (
        <div className="flex flex-col gap-3" aria-busy="true" data-testid="audit-loading">
          <div className="h-48 animate-pulse rounded-2xl bg-muted" />
          <div className="h-64 animate-pulse rounded-2xl bg-muted" />
        </div>
      ) : null}
      {loaded && byIntegration.length === 0 ? <RichEmpty title="No spend yet" body="A line appears only after a model call is billed. Local steps are not charged." preview={["Agent", "Time", "Amount"]} showPlatform /> : null}
      {byIntegration.map((row) => (
        <article key={row.app} className="rounded-2xl border border-border bg-card p-4">
          <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen(open === row.app ? null : row.app)}>
            <span className="font-semibold">{row.app}</span>
            <span>${row.cost.toFixed(2)}</span>
          </button>
          {open === row.app
            ? row.runs.map((run) => (
                <section key={run.runId} className="mt-4" data-testid="spend-run">
                  <p className="text-sm font-semibold">
                    Run {run.runId.slice(0, 8)} · Started {clock(run.startedAt)} · ${run.cost.toFixed(2)}
                  </p>
                  <table className="mt-2 w-full text-left text-sm" data-testid="spend-drill">
                    <thead className="text-muted-foreground">
                      <tr>
                        <th className="py-1 font-medium">Agent</th>
                        <th className="font-medium">Start</th>
                        <th className="font-medium">Duration</th>
                        <th className="font-medium">Tokens</th>
                        <th className="font-medium">Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {run.lines.map((line) => (
                        <tr key={line.id} className="border-t border-border">
                          <td className="py-2">{line.agent}</td>
                          <td>{clock(line.createdAt)}</td>
                          <td>{duration(line.durationMs)}</td>
                          <td>
                            {line.tokensIn} in · {line.tokensOut} out
                          </td>
                          <td>${line.costUsd.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))
            : null}
        </article>
      ))}
      {loaded ? <section>
        <h2 className="mb-2 text-sm font-semibold">Hashed audit log</h2>
        {events.length === 0 ? (
          <RichEmpty title="No audit events" body="Each line will show the time, the actor, the action, and the amount." preview={["Time", "Actor", "Action"]} showPlatform={byIntegration.length > 0} />
        ) : (
          <ul className="flex flex-col gap-2">
            {events.map((event) => (
              <li key={event.id} className="rounded-xl border border-border bg-card px-4 py-3 text-sm">
                <span className="font-medium">{event.agent}</span> · {event.decision}
                <span className="mt-1 block text-xs text-muted-foreground" data-testid="audit-event-time">{auditEventWhen(event.createdAt)} · {Number(event.costUsd ?? 0) > 0 ? `$${Number(event.costUsd).toFixed(4)} model cost` : "No model cost"}{event.model ? ` · ${event.model}` : ""}</span>
                <span className="mt-1 block truncate text-xs text-muted-foreground">Hash {event.hash.slice(0, 12)}</span>
              </li>
            ))}
          </ul>
        )}
      </section> : null}
    </div>
  );
}
