"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AgentPortrait } from "@/components/agent-portrait";
import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { runLabel } from "@/lib/run-label";

interface ChatMessage {
  id: string;
  role: "user" | "agent";
  agent: string | null;
  body: string;
  kind?: string;
}

interface ProductFile {
  name: string;
  patch?: string;
  body?: string;
}

interface ProductState {
  gate: string;
  trd: string;
  planSteps: Array<{ agent: string; title: string; detail: string }>;
  source: { label: string; text: string };
  pr: {
    title: string;
    number: number;
    branch: string;
    status: "open" | "merged";
    url?: string | null;
    mergeSha?: string | null;
    checks: Array<{ name: string; status: string }>;
    files: Array<{ name: string; patch: string }>;
  };
}

interface Detail {
  integration: { id: string; app: string; status: string; docsUrl: string };
  versions: Array<{ id: string; tag: string; active: boolean }>;
  product: ProductState | null;
  code: { files?: ProductFile[] } | null;
  runs: Array<{ id: string; state: string }>;
  chats: ChatMessage[];
}

function parseCard(body: string): Record<string, unknown> | null {
  if (!body.startsWith("{")) return null;
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function downloadPdf(title: string, text: string) {
  const lines = text.split("\n").slice(0, 42).map((line) => line.replace(/[()\\]/g, " ").slice(0, 90));
  const stream = lines.map((line, index) => `BT /F1 11 Tf 48 ${760 - index * 16} Td (${line || " "}) Tj ET`).join("\n");
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
    "2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj\n",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj\n`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xref = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const blob = new Blob([body], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${title}.pdf`;
  link.click();
  URL.revokeObjectURL(url);
}

export function IntegrationWorkspace({ id }: { id: string }) {
  const toast = useToast();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [panel, setPanel] = useState(true);
  const [page, setPage] = useState(0);
  const [optimistic, setOptimistic] = useState<ChatMessage[]>([]);
  const scroller = useRef<HTMLDivElement>(null);

  async function load() {
    const next = await api<Detail>(`/api/integrations/${id}`);
    setDetail(next);
    setError(null);
  }

  useEffect(() => {
    let stop = false;
    load().catch((reason: Error) => {
      if (!stop) setError(reason.message);
    });
    const timer = window.setInterval(() => {
      load().catch(() => undefined);
    }, 1500);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [id]);

  const run = detail?.runs.at(-1) ?? null;
  const messages = useMemo(() => {
    const server = detail?.chats ?? [];
    const extra = optimistic.filter((item) => !server.some((message) => message.body === item.body && message.role === "user"));
    return [...server, ...extra];
  }, [detail, optimistic]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [messages.length]);

  async function act(action: string, note = "") {
    if (!run) return;
    setPending(action);
    try {
      await api(`/api/runs/${run.id}/product`, { method: "POST", body: JSON.stringify({ action, note }) });
      await load();
      toast("Updated");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Could not update the run.");
    } finally {
      setPending(null);
    }
  }

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || !run) return;
    const local: ChatMessage = { id: `local-${Date.now()}`, role: "user", agent: null, body: text, kind: "text" };
    setOptimistic((items) => [...items, local]);
    setDraft("");
    setPending("send");
    try {
      await api(`/api/runs/${run.id}/chat`, { method: "POST", body: JSON.stringify({ text }) });
      await load();
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Could not send.");
    } finally {
      setPending(null);
    }
  }

  async function saveCredential(token: string) {
    if (!run) return;
    setPending("credential");
    try {
      await api(`/api/runs/${run.id}/credential`, { method: "POST", body: JSON.stringify({ token }) });
      await load();
      toast("App key saved");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Could not save the key.");
    } finally {
      setPending(null);
    }
  }

  const product = detail?.product ?? null;
  const docs = product?.trd ?? "";
  const pages = docs ? docs.split("\n\n") : [];

  return (
    <div className="flex h-[calc(100vh-4rem)] min-w-0 flex-col" data-testid="integration-workspace">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">{detail?.integration.app ?? "Integration"}</p>
          <p className="text-xs text-muted-foreground" data-testid="run-state">
            {run ? runLabel(run.state) : "Loading"}
          </p>
        </div>
        <Button type="button" variant="outline" onClick={() => setPanel((open) => !open)}>
          {panel ? "Hide documents" : "Documents"}
        </Button>
      </div>
      {error ? <p className="px-4 py-2 text-sm text-error-text">{error}</p> : null}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 md:px-6" data-testid="run-chat">
            {!detail ? (
              <div className="flex flex-col gap-3" data-testid="chat-skeleton">
                <div className="h-16 animate-pulse rounded-2xl bg-muted" />
                <div className="h-16 w-2/3 animate-pulse rounded-2xl bg-muted" />
              </div>
            ) : null}
            {messages.map((message) => (
              <MessageCard key={message.id} message={message} product={product} pending={pending} onCredential={saveCredential} onAct={act} />
            ))}
            {product?.gate === "brief" ? (
              <Button type="button" data-testid="ready-to-build" disabled={pending !== null} onClick={() => void act("ready")}>
                {pending === "ready" ? "Starting" : "Ready to build"}
              </Button>
            ) : null}
            {product?.gate === "plan" && run?.state === "G1" ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" data-testid="approve-plan" disabled={pending !== null} onClick={() => void act("approve-plan")}>
                  {pending === "approve-plan" ? "Approving" : "Approve plan"}
                </Button>
                <input
                  className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-sm"
                  data-testid="change-note"
                  placeholder="What should change?"
                  id="change-note"
                />
                <Button
                  type="button"
                  variant="outline"
                  data-testid="request-changes"
                  disabled={pending !== null}
                  onClick={() => void act("request-changes", (document.getElementById("change-note") as HTMLInputElement | null)?.value ?? "")}
                >
                  Request changes
                </Button>
              </div>
            ) : null}
            {product?.gate === "merge" ? (
              <Button type="button" data-testid="merge-pr" disabled={pending !== null} onClick={() => void act("approve-merge")}>
                {pending === "approve-merge" ? "Merging" : "Approve merge"}
              </Button>
            ) : null}
            {product?.gate === "promote" ? (
              <Button type="button" data-testid="promote-run" disabled={pending !== null} onClick={() => void act("approve-promote")}>
                {pending === "approve-promote" ? "Publishing" : "Approve production"}
              </Button>
            ) : null}
          </div>
          <form className="flex gap-2 border-t border-border px-4 py-3 md:px-6" onSubmit={(event) => void send(event)}>
            <label className="sr-only" htmlFor="chat-input">
              Message the orchestrator
            </label>
            <input
              id="chat-input"
              data-testid="chat-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder="Message the orchestrator"
              className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-primary"
            />
            <Button type="submit" data-testid="chat-send" disabled={pending === "send" || !draft.trim()}>
              {pending === "send" ? "Sending" : "Send"}
            </Button>
          </form>
        </div>
        {panel ? (
          <aside className="hidden w-[380px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-border px-4 py-4 lg:flex" data-testid="docs-panel">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Documents</h2>
                <button type="button" className="text-xs font-semibold text-primary" onClick={() => downloadPdf("calendly-trd", product?.trd || "No document yet.")}>
                  Download PDF
                </button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{product?.source.label ?? "No source yet"}</p>
              <div className="mt-2 flex max-h-64 flex-col gap-2 overflow-auto" data-testid="trd">
                {(pages.length ? pages : ["The TRD appears after the plan is ready."]).map((sheet, index) => (
                  <pre
                    key={index}
                    className={`whitespace-pre-wrap rounded-xl bg-card p-3 text-xs shadow-sm ${index === page ? "ring-2 ring-primary" : "bg-muted"}`}
                  >
                    {sheet}
                  </pre>
                ))}
              </div>
              {pages.length > 1 ? (
                <div className="mt-2 flex items-center justify-between text-xs">
                  <button type="button" className="font-semibold text-primary" onClick={() => setPage((value) => Math.max(0, value - 1))}>
                    Previous
                  </button>
                  <span>
                    {page + 1} / {pages.length}
                  </span>
                  <button type="button" className="font-semibold text-primary" onClick={() => setPage((value) => Math.min(pages.length - 1, value + 1))}>
                    Next
                  </button>
                </div>
              ) : null}
            </div>
            <div>
              <h2 className="text-sm font-semibold">Versions</h2>
              {detail?.versions.length ? (
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {detail.versions.map((version) => (
                    <li key={version.id}>
                      {version.tag} · {version.active ? "active" : "inactive"}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">Versions appear after production.</p>
              )}
            </div>
            {product && product.gate !== "brief" ? (
              <div data-testid="pull-request">
                <h2 className="text-sm font-semibold">Pull request</h2>
                <p className="mt-1 text-sm">
                  #{product.pr.number} · {product.pr.status === "merged" ? "Merged" : "Open"}
                </p>
                <p className="text-xs text-muted-foreground">{product.pr.branch}</p>
                {product.pr.url ? (
                  <a className="text-xs font-semibold text-primary" href={product.pr.url}>
                    {product.pr.url}
                  </a>
                ) : null}
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function MessageCard({
  message,
  product,
  pending,
  onCredential,
  onAct,
}: {
  message: ChatMessage;
  product: ProductState | null;
  pending: string | null;
  onCredential: (token: string) => Promise<void>;
  onAct: (action: string) => Promise<void>;
}) {
  const [token, setToken] = useState("");
  if (message.role === "user") {
    return (
      <div className="ml-auto max-w-[80%] rounded-2xl bg-primary px-4 py-3 text-sm text-white">
        {message.body}
      </div>
    );
  }
  if (message.kind === "activity" || (message.agent && message.agent !== "orchestrator" && message.kind !== "text")) {
    return (
      <article className="flex gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <AgentPortrait agentId={message.agent ?? "orchestrator"} size="step" />
        <div>
          <p className="text-sm font-semibold capitalize">{message.agent}</p>
          <p className="text-sm text-muted-foreground">{message.body}</p>
        </div>
      </article>
    );
  }
  if (message.kind === "credential") {
    return (
      <form
        className="max-w-md rounded-2xl border border-border bg-card p-4"
        data-testid="credential-card"
        onSubmit={(event) => {
          event.preventDefault();
          const value = token;
          setToken("");
          void onCredential(value);
        }}
      >
        <p className="text-sm font-semibold">Calendly personal access token</p>
        <p className="mt-1 text-xs text-muted-foreground">Masked. Stored encrypted. Never shown again.</p>
        <input
          type="password"
          autoComplete="off"
          data-testid="credential-input"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          className="mt-3 h-11 w-full rounded-xl border border-border px-3 text-sm"
          aria-label="Calendly personal access token"
        />
        <Button type="submit" className="mt-3" data-testid="credential-save" disabled={pending === "credential" || token.trim().length < 8}>
          {pending === "credential" ? "Saving" : "Save token"}
        </Button>
      </form>
    );
  }
  if (message.kind === "plan" && product) {
    return (
      <article className="rounded-2xl border border-border bg-card p-4" data-testid="plan-card">
        <p className="text-sm font-semibold">Plan</p>
        <ul className="mt-2 flex flex-col gap-1 text-sm text-muted-foreground">
          {product.planSteps.map((step) => (
            <li key={step.title}>
              {step.title}. {step.detail}
            </li>
          ))}
        </ul>
      </article>
    );
  }
  if (message.kind === "uat") {
    const card = parseCard(message.body);
    const rows = Array.isArray(card?.rows) ? (card.rows as Array<{ user: string; role: string }>) : [];
    const checks = Array.isArray(card?.checks) ? (card.checks as Array<{ name: string; pass: boolean }>) : [];
    return (
      <article className="rounded-2xl border border-border bg-card p-4" data-testid="uat-proof">
        <p className="text-sm font-semibold">UAT proof</p>
        <p className="mt-1 text-sm text-muted-foreground">{String(card?.request ?? "")}</p>
        <p className="text-sm text-muted-foreground">{String(card?.response ?? "")}</p>
        <p className="text-sm">Records: {String(card?.records ?? "")}</p>
        <ul className="mt-2 text-sm">
          {checks.map((check) => (
            <li key={check.name}>
              {check.pass ? "Pass" : "Fail"} · {check.name}
            </li>
          ))}
        </ul>
        <table className="mt-2 w-full text-left text-xs">
          <tbody>
            {rows.map((row) => (
              <tr key={row.user}>
                <td className="py-1">{row.user}</td>
                <td>{row.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    );
  }
  if (message.kind === "pr") {
    const card = parseCard(message.body) as ProductState["pr"] | null;
    if (!card) return null;
    return (
      <article className="rounded-2xl border border-border bg-card p-4" data-testid="pr-card">
        <p className="text-sm font-semibold">
          #{card.number} {card.title}
        </p>
        <p className="text-xs text-muted-foreground">
          {card.branch} · {card.status === "merged" ? "Merged" : "Open"}
          {card.mergeSha ? ` · ${card.mergeSha}` : ""}
        </p>
        <ul className="mt-2 text-sm">
          {card.checks.map((check) => (
            <li key={check.name}>
              {check.status} · {check.name}
            </li>
          ))}
        </ul>
        <pre className="mt-2 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-xs">{card.files.map((file) => file.patch).join("\n")}</pre>
      </article>
    );
  }
  if (message.kind === "budget") {
    const card = parseCard(message.body);
    return (
      <article className="rounded-2xl border border-border bg-card p-4" data-testid="budget-hold">
        <p className="text-sm font-semibold">Over the plan</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {String(card?.agent ?? "An agent")} spent ${String(card?.actualUsd ?? "")} against a plan of ${String(card?.plannedUsd ?? "")}. Extra ${String(card?.extraUsd ?? "")}. {String(card?.reason ?? "")}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" data-testid="resume-budget" disabled={pending !== null} onClick={() => void onAct("resume-budget")}>
            Resume (accept cost)
          </Button>
          <Button type="button" variant="outline" data-testid="reduce-budget" disabled={pending !== null} onClick={() => void onAct("reduce-budget")}>
            Ask how to reduce
          </Button>
        </div>
      </article>
    );
  }
  if (message.kind === "lesson") {
    return <p className="text-sm text-primary">{message.body}</p>;
  }
  return (
    <div className="flex max-w-[85%] gap-3">
      <AgentPortrait agentId="orchestrator" size="step" />
      <p className="rounded-2xl bg-muted px-4 py-3 text-sm text-foreground">{message.body}</p>
    </div>
  );
}
