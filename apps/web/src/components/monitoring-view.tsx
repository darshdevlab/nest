"use client";

import { useState } from "react";
import { RichEmpty } from "@/components/rich-empty";
import { useSimulation } from "@/components/simulation-context";
import { api } from "@/lib/api";
import { formatSync } from "@/lib/format";
import { usePoll } from "@/lib/use-poll";

interface Monitor {
  lastSync: string | null;
  successRate: number | null;
  latencyP95: number | null;
  recordsSynced: number;
  errorRate: number | null;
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
  const { revision } = useSimulation();

  usePoll(async () => {
    try {
      const next = await api<Row[]>("/api/monitoring");
      setRows(next);
      setError(null);
      return next;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Monitoring failed.");
      return null;
    }
  }, 30_000, { enabled: true, resetKey: revision });

  return (
    <div className="flex w-full flex-col gap-4" data-testid="monitoring-page" data-tour="tour-monitoring">
      {error ? <p className="text-sm text-error-text">{error}</p> : null}
      {rows === null && !error ? <div className="h-32 animate-pulse rounded-2xl bg-muted" /> : null}
      {rows && rows.length === 0 ? (
        <RichEmpty
          title="No integrations to watch"
          body="Platform health stays here. Add an integration and its sync, latency, and errors will fill the rows below."
          preview={["Integration health", "Success rate", "Latency", "Row count"]}
        />
      ) : null}
      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-2">
        {rows?.map((row) => (
          <article key={row.integration.id} className="flex h-full flex-col rounded-2xl border border-border bg-card p-4" data-testid="monitoring">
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
              <dl className="mt-3 grid flex-1 grid-cols-2 content-start gap-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">Last sync</dt>
                  <dd>{formatSync(row.monitor.lastSync)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Success rate</dt>
                  <dd>{row.monitor.successRate === null ? "Not measured" : `${Math.round(row.monitor.successRate * 100)}%`}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Latency p95</dt>
                  <dd>{!row.monitor.latencyP95 ? "Not measured" : `${row.monitor.latencyP95} ms`}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Records</dt>
                  <dd>{row.monitor.recordsSynced}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Error rate</dt>
                  <dd>{row.monitor.errorRate === null ? "Not measured" : `${Math.round(row.monitor.errorRate * 100)}%`}</dd>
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
                    {item.status} · {item.latencyMs ? `${item.latencyMs} ms` : "latency not measured"} · {item.records} {item.records === 1 ? "row" : "rows"}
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
