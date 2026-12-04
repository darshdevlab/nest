"use client";

import { useEffect, useState } from "react";
import { AlertBody, alertHeading } from "@/components/alert-copy";
import { IntegrateNewButton } from "@/components/integrate-new-button";
import { api } from "@/lib/api";

export function RichEmpty({
  title,
  body,
  preview,
  showPlatform = true,
}: {
  title: string;
  body: string;
  preview: string[];
  showPlatform?: boolean;
}) {
  const [health, setHealth] = useState<Array<{ id: string; name: string; status: string; latencyMs: number | null }>>([]);
  const [spend, setSpend] = useState<string>("$0.00");
  const [alerts, setAlerts] = useState<Array<{ id: string; kind?: string; message: string }>>([]);

  useEffect(() => {
    if (!showPlatform) return;
    api<{ health?: Array<{ id: string; name: string; status: string; latencyMs: number | null }> }>("/api/infra")
      .then((body) => setHealth(body.health ?? []))
      .catch(() => setHealth([]));
    api<Array<{ costUsd: number }>>("/api/spend")
      .then((lines) => {
        const total = lines.reduce((sum, line) => sum + line.costUsd, 0);
        setSpend(`$${total.toFixed(2)}`);
      })
      .catch(() => setSpend("$0.00"));
    api<Array<{ id: string; kind?: string; message: string }>>("/api/alerts")
      .then((rows) => setAlerts(rows.slice(0, 3)))
      .catch(() => setAlerts([]));
  }, [showPlatform]);

  return (
    <div className="flex flex-col gap-4" data-testid="empty-state">
      {showPlatform ? <section className="rounded-2xl border border-border bg-card p-4" data-testid="platform-health">
        <h2 className="text-sm font-semibold">Platform health</h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {health.map((item) => (
            <li key={item.id} className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-xs font-semibold">
              <span className={`size-2 rounded-full ${item.status === "up" ? "bg-[#12b76a]" : item.status === "down" ? "bg-[#f04438]" : "bg-[#f79009]"}`} />
              {item.name}
              <span className="font-medium text-muted-foreground">{item.latencyMs === null ? "not measured" : `${item.latencyMs} ms`}</span>
            </li>
          ))}
        </ul>
      </section> : null}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <article className="rounded-2xl border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">Spend this month</p>
          <p className="text-2xl font-semibold">{spend}</p>
        </article>
        <article className="rounded-2xl border border-border bg-card p-4">
          <p className="text-sm font-semibold">Recent alerts</p>
          {alerts.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No alerts yet.</p> : (
            <ul className="mt-2 flex flex-col gap-1 text-sm text-muted-foreground">
              {alerts.map((alert) => {
                const title = alertHeading(alert.kind, alert.message);
                return (
                  <li key={alert.id}>
                    <p className="font-semibold text-foreground">{title}</p>
                    <AlertBody message={alert.message} title={title} />
                  </li>
                );
              })}
            </ul>
          )}
        </article>
      </section>
      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 max-w-xl text-sm leading-6 text-muted-foreground">{body}</p>
        <div className="mt-4">
          <IntegrateNewButton />
        </div>
        <ul className="mt-4 flex flex-col gap-2 opacity-40">
          {preview.map((row) => (
            <li key={row} className="rounded-xl border border-dashed border-border px-3 py-3 text-sm">{row}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
