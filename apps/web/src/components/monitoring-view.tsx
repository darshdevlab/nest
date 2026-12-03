"use client";

import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { useSimulation } from "@/components/simulation-context";
import { api } from "@/lib/api";

interface Monitor {
  lastSync: string | null;
  successRate: number;
  latencyP95: number;
  recordsSynced: number;
  errorRate: number;
  nextSync: string;
  history: Array<{ at: string; status: string; latencyMs: number; records: number }>;
}

interface Row {
  integration: { id: string; app: string; name?: string; status: string };
  monitor: Monitor | null;
  state: string | null;
}

export function MonitoringView() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { simulation } = useSimulation();

  useEffect(() => {
    setRows(null);
    const load = () => {
      api<Row[]>("/api/monitoring")
        .then(setRows)
        .catch((reason: Error) => setError(reason.message));
    };
    load();
    const timer = window.setInterval(load, 2000);
    return () => window.clearInterval(timer);
  }, [simulation]);

  return (
    <div className="flex w-full flex-col gap-4" data-testid="monitoring-page" data-tour="tour-monitoring">
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {rows === null && !error ? <div className="h-32 animate-pulse rounded-2xl bg-muted" /> : null}
      {rows && rows.length === 0 ? <EmptyState title="No integrations to watch" body="Start an integration and its health shows up here." /> : null}
      <div className="grid gap-4 xl:grid-cols-2">
        {rows?.map((row) => (
          <article key={row.integration.id} className="rounded-2xl border border-border bg-card p-4" data-testid="monitoring">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-semibold">{row.integration.name || row.integration.app}</h2>
                {row.integration.name && row.integration.name !== row.integration.app ? (
                  <p className="text-xs text-muted-foreground">{row.integration.app}</p>
                ) : null}
              </div>
              <span className="text-xs font-semibold text-muted-foreground">{row.integration.status}</span>
            </div>
            {row.monitor ? (
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">Last sync</dt>
                  <dd>{row.monitor.lastSync ? row.monitor.lastSync.slice(0, 16).replace("T", " ") : "Not yet"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Success rate</dt>
                  <dd>{Math.round(row.monitor.successRate * 100)}%</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Latency p95</dt>
                  <dd>{row.monitor.latencyP95} ms</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Records</dt>
                  <dd>{row.monitor.recordsSynced}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Error rate</dt>
                  <dd>{Math.round(row.monitor.errorRate * 100)}%</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Next sync</dt>
                  <dd>{row.monitor.nextSync}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">No sync yet.</p>
            )}
            {row.monitor && row.monitor.history.length > 0 ? (
              <ul className="mt-3 flex flex-col gap-1 text-xs text-muted-foreground">
                {row.monitor.history.map((item) => (
                  <li key={item.at}>
                    {item.status} · {item.latencyMs} ms · {item.records} rows
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}
