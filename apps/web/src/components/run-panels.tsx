"use client";

import { useMemo, useState } from "react";
import { AgentPortrait } from "@/components/agent-portrait";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export interface FlowFile {
  name: string;
  body: string;
}

export interface FlowProduct {
  approval: "auto" | "ask";
  gate: "plan" | "merge" | "promote" | "done";
  source: { kind: string; label: string; text: string };
  trd: string;
  planSteps: Array<{ agent: string; title: string; detail: string }>;
  endpoints: Array<{ method: string; path: string }>;
  auth: string;
  pagination: string;
  fields: string[];
  risk: string;
  pr: {
    title: string;
    number: number;
    branch: string;
    status: "open" | "merged";
    checks: Array<{ name: string; status: string }>;
    files: Array<{ name: string; patch: string }>;
  };
  monitor: {
    lastSync: string | null;
    successRate: number;
    latencyP95: number;
    recordsSynced: number;
    errorRate: number;
    nextSync: string;
    history: Array<{ at: string; status: string; latencyMs: number; records: number }>;
    series: number[];
  };
  rows: Array<{ id: string; user: string; licence: string; role: string; lastActive: string; logins: number; events: number }>;
  samples: Array<{ name: string; body: string }>;
  sandboxLogs: string[];
}

export function DataTable({
  rows,
}: {
  rows: Array<{ id: string; user: string; licence: string; role: string; lastActive: string; logins: number; events: number }>;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const filtered = rows.filter((row) => `${row.user} ${row.role} ${row.licence}`.toLowerCase().includes(query.trim().toLowerCase()));
  const size = 4;
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const visible = filtered.slice(page * size, page * size + size);
  return (
    <div className="flex flex-col gap-3" data-testid="data-table">
      <input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(0);
        }}
        placeholder="Search users"
        aria-label="Search users"
        className="h-10 rounded-lg border border-border bg-card px-3 text-sm"
      />
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No synced rows yet. Rows appear after promotion.</p> : null}
      {rows.length > 0 && filtered.length === 0 ? <p className="text-sm text-muted-foreground">No users match that search.</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-2 font-semibold">User</th>
              <th className="px-2 py-2 font-semibold">Seat</th>
              <th className="px-2 py-2 font-semibold">Role</th>
              <th className="px-2 py-2 font-semibold">Last active</th>
              <th className="px-2 py-2 font-semibold">Logins</th>
              <th className="px-2 py-2 font-semibold">Events</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} className="border-t border-border" data-testid="record-user">
                <td className="max-w-48 truncate px-2 py-2">{row.user}</td>
                <td className="px-2 py-2">{row.licence}</td>
                <td className="px-2 py-2">{row.role}</td>
                <td className="px-2 py-2">{row.lastActive.slice(0, 10)}</td>
                <td className="px-2 py-2">{row.logins}</td>
                <td className="px-2 py-2">{row.events}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length > size ? (
        <div className="flex items-center gap-2 text-sm">
          <Button type="button" variant="outline" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>
            Previous
          </Button>
          <span className="text-muted-foreground">
            Page {page + 1} of {pages}
          </span>
          <Button type="button" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage((value) => value + 1)}>
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Markdown({ text }: { text: string }) {
  const blocks = text.trim().split(/\n\n+/);
  return (
    <div className="flex flex-col gap-3 text-sm break-words" data-testid="trd">
      {blocks.map((block) => {
        if (block.startsWith("# ")) return <h3 key={block} className="text-lg font-semibold">{block.slice(2)}</h3>;
        if (block.startsWith("## ")) return <h4 key={block} className="text-base font-semibold">{block.slice(3)}</h4>;
        if (block.startsWith("- ")) {
          return (
            <ul key={block} className="list-disc pl-5 text-muted-foreground">
              {block.split("\n").map((line) => (
                <li key={line}>{line.replace(/^- /, "")}</li>
              ))}
            </ul>
          );
        }
        return <p key={block} className="text-muted-foreground">{block}</p>;
      })}
    </div>
  );
}

function highlight(body: string): string {
  return body
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/(\/\/.*$)/gm, '<span class="text-muted-foreground">$1</span>')
    .replace(/\b(export|function|const|return|async|await|if|throw|new)\b/g, '<span class="text-primary">$1</span>')
    .replace(/(&quot;.*?&quot;|&#39;.*?&#39;|".*?")/g, '<span class="text-amber-700 dark:text-amber-200">$1</span>');
}

export function RunPanels({
  product,
  files,
  simulated,
  onProduct,
}: {
  product: FlowProduct;
  files: FlowFile[];
  simulated: boolean;
  onProduct: (action: "approve-plan" | "request-changes" | "approve-merge" | "approve-promote" | "reject", note?: string) => void;
}) {
  const [fileName, setFileName] = useState(files[0]?.name ?? "");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const file = useMemo(() => files.find((item) => item.name === fileName) ?? files[0], [files, fileName]);
  const showBuild = product.gate !== "plan";
  const showData = product.gate === "done";
  const max = Math.max(1, ...product.monitor.series);

  async function copy() {
    if (!file) return;
    await navigator.clipboard.writeText(file.body);
    setCopied(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <Card className="gap-4 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="plan-review">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">Plan review</h3>
          {simulated ? <span className="text-xs font-semibold text-amber-700 dark:text-amber-200">Simulated</span> : null}
        </div>
        <ol className="flex flex-col gap-3">
          {product.planSteps.map((step, index) => (
            <li key={step.title} className="flex items-start gap-3">
              <AgentPortrait agentId={step.agent} size="step" />
              <span>
                <span className="text-sm font-semibold">{index + 1}. {step.title}</span>
                <span className="block text-sm text-muted-foreground">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl bg-tint/60 px-3 py-3 text-sm">
            <p className="font-semibold">Endpoints</p>
            {product.endpoints.map((endpoint) => (
              <p key={endpoint.path} className="text-muted-foreground">{endpoint.method} {endpoint.path}</p>
            ))}
          </div>
          <div className="rounded-xl bg-tint/60 px-3 py-3 text-sm">
            <p className="font-semibold">Auth</p>
            <p className="text-muted-foreground">{product.auth}</p>
            <p className="mt-2 font-semibold">Pagination</p>
            <p className="text-muted-foreground">{product.pagination}</p>
          </div>
          <div className="rounded-xl bg-tint/60 px-3 py-3 text-sm">
            <p className="font-semibold">Data fields</p>
            <p className="break-words text-muted-foreground">{product.fields.join(", ")}</p>
          </div>
          <div className="rounded-xl bg-tint/60 px-3 py-3 text-sm">
            <p className="font-semibold">Risk</p>
            <p className="text-muted-foreground">{product.risk}</p>
          </div>
        </div>
        {product.gate === "plan" && product.approval === "ask" ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <Button type="button" data-testid="approve-plan" onClick={() => onProduct("approve-plan")}>
                Approve plan
              </Button>
              <Button type="button" variant="outline" data-testid="reject-plan" onClick={() => onProduct("reject")}>
                Reject
              </Button>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="What should change?"
                aria-label="Request changes"
                data-testid="change-note"
                className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-sm"
              />
              <Button type="button" variant="outline" data-testid="request-changes" onClick={() => onProduct("request-changes", note)}>
                Request changes
              </Button>
            </div>
          </div>
        ) : null}
      </Card>

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">TRD</h3>
        <Markdown text={product.trd} />
      </Card>

      {showBuild ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="code-viewer">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Generated code</h3>
            <Button type="button" variant="outline" data-testid="code-copy" onClick={() => void copy()}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <div className="flex gap-2 overflow-x-auto" role="tablist">
            {files.map((item) => (
              <button
                key={item.name}
                type="button"
                role="tab"
                aria-selected={item.name === file?.name}
                data-testid="code-file"
                onClick={() => {
                  setFileName(item.name);
                  setCopied(false);
                }}
                className={`shrink-0 rounded-lg px-3 py-1 text-xs font-semibold ${item.name === file?.name ? "bg-tint text-primary" : "text-muted-foreground"}`}
              >
                {item.name}
              </button>
            ))}
          </div>
          <pre className="overflow-x-auto text-xs leading-5" dangerouslySetInnerHTML={{ __html: highlight(file?.body ?? "") }} />
        </Card>
      ) : null}

      {showBuild ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="sandbox-logs">
          <h3 className="text-base font-semibold">Sandbox</h3>
          {simulated ? <p className="text-xs font-semibold text-amber-700 dark:text-amber-200">Simulated</p> : null}
          <pre className="overflow-x-auto text-xs text-muted-foreground">{product.sandboxLogs.join("\n")}</pre>
          {product.samples.map((sample) => (
            <div key={sample.name}>
              <p className="text-xs font-semibold">{sample.name}</p>
              <pre className="overflow-x-auto text-xs break-words whitespace-pre-wrap text-muted-foreground">{sample.body}</pre>
            </div>
          ))}
        </Card>
      ) : null}

      {showBuild ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="pull-request">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Pull request</h3>
            {simulated ? <span className="text-xs font-semibold text-amber-700 dark:text-amber-200">Simulated</span> : null}
          </div>
          <p className="text-sm font-semibold">{product.pr.title}</p>
          <p className="text-sm text-muted-foreground">
            #{product.pr.number} · {product.pr.branch} · {product.pr.status === "merged" ? "Merged" : "Open"}
          </p>
          <ul className="text-sm">
            {product.pr.checks.map((check) => (
              <li key={check.name}>{check.name}: {check.status === "pass" ? "Passed" : "Failed"}</li>
            ))}
          </ul>
          {product.pr.files.map((item) => (
            <div key={item.name}>
              <p className="text-xs font-semibold text-primary">{item.name}</p>
              <pre className="overflow-x-auto text-xs text-muted-foreground">{item.patch}</pre>
            </div>
          ))}
          {product.gate === "merge" ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" data-testid="merge-pr" onClick={() => onProduct("approve-merge")}>
                Merge
              </Button>
              <Button type="button" variant="outline" onClick={() => onProduct("reject")}>
                Reject
              </Button>
            </div>
          ) : null}
          {product.gate === "promote" ? (
            <Button type="button" data-testid="promote-run" onClick={() => onProduct("approve-promote")}>
              Promote to production
            </Button>
          ) : null}
        </Card>
      ) : null}

      {showData ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
          <h3 className="text-base font-semibold">Synced data</h3>
          {simulated ? <p className="text-xs font-semibold text-amber-700 dark:text-amber-200">Simulated</p> : null}
          <DataTable rows={product.rows} />
        </Card>
      ) : null}

      {showData ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="monitoring">
          <h3 className="text-base font-semibold">Monitoring</h3>
          <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
            <div><dt className="text-muted-foreground">Last sync</dt><dd>{product.monitor.lastSync ? product.monitor.lastSync.slice(0, 16).replace("T", " ") : "Not synced"}</dd></div>
            <div><dt className="text-muted-foreground">Success rate</dt><dd>{Math.round(product.monitor.successRate * 100)}%</dd></div>
            <div><dt className="text-muted-foreground">Latency p95</dt><dd>{product.monitor.latencyP95} ms</dd></div>
            <div><dt className="text-muted-foreground">Records synced</dt><dd>{product.monitor.recordsSynced}</dd></div>
            <div><dt className="text-muted-foreground">Error rate</dt><dd>{Math.round(product.monitor.errorRate * 100)}%</dd></div>
            <div><dt className="text-muted-foreground">Next sync</dt><dd>{product.monitor.nextSync}</dd></div>
          </dl>
          <div className="flex h-24 items-end gap-2" data-testid="sync-chart" aria-label="Latency chart">
            {product.monitor.series.map((value, index) => (
              <div key={`${value}-${index}`} className="flex flex-1 flex-col items-center gap-1">
                <div className="w-full rounded-t bg-primary" style={{ height: `${Math.max(8, (value / max) * 80)}px` }} />
                <span className="text-[10px] text-muted-foreground">{value}</span>
              </div>
            ))}
          </div>
          <ul className="text-sm">
            {product.monitor.history.map((item) => (
              <li key={item.at} className="text-muted-foreground">
                {item.at.slice(0, 16).replace("T", " ")} · {item.status === "ok" ? "Succeeded" : "Failed"} · {item.latencyMs} ms · {item.records} rows
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
