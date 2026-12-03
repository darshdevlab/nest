"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable, type FlowProduct } from "@/components/run-panels";
import { runLabel } from "@/lib/run-label";
import { api } from "@/lib/api";
import { sanitizeUserCopy } from "@/lib/format";
import type { IntegrationStatus } from "@/lib/integrations";
import { lastActiveLabel } from "@/lib/last-active";

interface Detail {
  integration: { id: string; app: string; name?: string; status: IntegrationStatus; lastSync: string | null };
  versions: Array<{ id: string; tag: string; active: boolean }>;
  records: Array<{ id: string; user: string; licence: string; lastActive: string; usage: number }>;
  runs: Array<{ id: string; state: string; scenario: string | null }>;
  product: FlowProduct | null;
  code: { files?: Array<{ name: string; body: string }> } | null;
  chats: Array<{ id: string; role: string; agent: string | null; body: string }>;
}

const tabs = ["Overview", "Docs", "Code", "Data", "Monitoring", "Runs", "Chat history"] as const;

export function IntegrationDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof tabs)[number]>("Overview");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setDetail(null);
    setError(null);
    api<Detail>(`/api/integrations/${id}`)
      .then((next) => {
        if (live) setDetail(next);
      })
      .catch((reason: Error) => {
        if (live) setError(reason.message);
      });
    return () => {
      live = false;
    };
  }, [id, tick]);

  useEffect(() => {
    if (tab !== "Code") return;
    let live = true;
    api<Detail>(`/api/integrations/${id}?code=1`)
      .then((next) => {
        if (!live) return;
        setDetail((current) => (current ? { ...current, code: next.code } : next));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, tab, tick]);

  async function rollback() {
    await api(`/api/integrations/${id}/rollback`, { method: "POST" });
    setTick((value) => value + 1);
  }

  if (error) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-error-text" data-testid="integration-error">{error}</p>
        <Button type="button" variant="outline" onClick={() => setTick((value) => value + 1)}>
          Try again
        </Button>
      </div>
    );
  }
  if (!detail) return <p className="text-sm text-muted-foreground" data-testid="integration-loading">Loading the integration.</p>;

  const product = detail.product;
  const files = detail.code?.files ?? [];

  return (
    <div className="flex w-full max-w-[1040px] min-w-0 flex-col gap-4" data-testid="integration-detail">
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold break-words">{detail.integration.name || detail.integration.app}</h2>
            {detail.integration.name && detail.integration.name !== detail.integration.app ? (
              <p className="text-sm text-muted-foreground">{detail.integration.app}</p>
            ) : null}
          </div>
          <StatusBadge status={detail.integration.status} />
        </div>
        <p className="text-sm text-muted-foreground">Last sync: {detail.integration.lastSync ?? "Not yet"}</p>
        <div className="flex gap-2 overflow-x-auto" role="tablist" aria-label="Integration">
          {tabs.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              data-testid={`tab-${name.toLowerCase().replace(" ", "-")}`}
              onClick={() => setTab(name)}
              className={`shrink-0 rounded-lg px-3 py-1 text-sm font-semibold ${tab === name ? "bg-tint text-primary" : "text-muted-foreground"}`}
            >
              {name}
            </button>
          ))}
        </div>
      </Card>

      {tab === "Overview" ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
          {detail.versions.length === 0 ? <p className="text-sm text-muted-foreground">No versions yet.</p> : null}
          {detail.versions.map((version) => (
            <p key={version.id} className="text-sm text-foreground">
              {version.tag} · {version.active ? "Active" : "Inactive"}
            </p>
          ))}
          {detail.versions.length > 1 ? (
            <Button type="button" variant="outline" onClick={() => void rollback()}>
              Roll back to the previous version
            </Button>
          ) : null}
        </Card>
      ) : null}

      {tab === "Docs" ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="docs-tab">
          {product ? (
            <>
              <p className="text-sm font-semibold break-words">Source · {product.source.label}</p>
              <pre className="overflow-x-auto text-sm break-words whitespace-pre-wrap text-muted-foreground">{sanitizeUserCopy(product.source.text)}</pre>
              <p className="text-sm font-semibold">TRD</p>
              <pre className="overflow-x-auto text-sm break-words whitespace-pre-wrap text-muted-foreground">{sanitizeUserCopy(product.trd)}</pre>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No documentation is stored for this integration.</p>
          )}
        </Card>
      ) : null}

      {tab === "Code" ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
          {files.length === 0 ? <p className="text-sm text-muted-foreground">No generated files yet.</p> : null}
          {files.map((file) => (
            <div key={file.name}>
              <p className="text-xs font-semibold text-primary">{file.name}</p>
              <pre className="overflow-x-auto text-xs text-muted-foreground">{file.body}</pre>
            </div>
          ))}
        </Card>
      ) : null}

      {tab === "Data" ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
          {product && product.rows.length > 0 ? (
            <DataTable rows={product.rows} />
          ) : detail.records.length === 0 ? (
            <p className="text-sm text-muted-foreground">No synced rows yet.</p>
          ) : (
            detail.records.map((row) => (
              <p key={row.id} className="text-sm" data-testid="record-user">
                {row.user} · {row.licence} · {lastActiveLabel(row.lastActive, true)} · {row.usage} logins
              </p>
            ))
          )}
        </Card>
      ) : null}

      {tab === "Monitoring" ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="monitoring">
          {product && product.gate === "done" ? (
            <>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-muted-foreground">Success rate</dt><dd>{Math.round(product.monitor.successRate * 100)}%</dd></div>
                <div><dt className="text-muted-foreground">Latency p95</dt><dd>{product.monitor.latencyP95} ms</dd></div>
                <div><dt className="text-muted-foreground">Records synced</dt><dd>{product.monitor.recordsSynced}</dd></div>
                <div><dt className="text-muted-foreground">Error rate</dt><dd>{Math.round(product.monitor.errorRate * 100)}%</dd></div>
                <div><dt className="text-muted-foreground">Next sync</dt><dd>{product.monitor.nextSync}</dd></div>
              </dl>
              <ul className="text-sm text-muted-foreground">
                {product.monitor.history.map((item) => (
                  <li key={item.at}>{item.at.slice(0, 16).replace("T", " ")} · {item.status === "ok" ? "Succeeded" : "Failed"}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Monitoring starts after the first promotion.</p>
          )}
        </Card>
      ) : null}

      {tab === "Runs" ? (
        <Card className="gap-2 rounded-[12px] border border-border px-4 py-4 ring-0">
          {detail.runs.length === 0 ? <p className="text-sm text-muted-foreground">No runs yet.</p> : null}
          {detail.runs.map((run) => (
            <Link key={run.id} href={`/runs/${run.id}`} className="block text-sm font-semibold text-primary">
              {runLabel(run.state)}
            </Link>
          ))}
        </Card>
      ) : null}

      {tab === "Chat history" ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="chat-history">
          {detail.chats.length === 0 ? <p className="text-sm text-muted-foreground">No chat messages yet.</p> : null}
          {detail.chats.map((message) => (
            <p key={message.id} className="text-sm break-words text-foreground">
              <span className="font-semibold">{message.role === "user" ? "You" : message.agent ?? "Nest"}.</span> {message.body}
            </p>
          ))}
        </Card>
      ) : null}
    </div>
  );
}
