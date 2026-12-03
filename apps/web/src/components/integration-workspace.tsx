"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { AgentPortrait } from "@/components/agent-portrait";
import { DocumentList } from "@/components/document-sheet";
import { InfraGraph } from "@/components/infra-graph";
import { useSimulation } from "@/components/simulation-context";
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
  createdAt?: string;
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
  hld?: string;
  lld?: string;
  docApproval?: { trd: string; hld: string; lld: string } | null;
  commits?: Array<{ id: string; url: string | null; agent: string; reason: string; at: string }>;
  pr: {
    title: string;
    number: number;
    branch: string;
    status: "open" | "merged";
    url?: string | null;
    mergeSha?: string | null;
    ciUrl?: string | null;
    checks: Array<{ name: string; status: string }>;
    files: Array<{ name: string; patch: string }>;
  };
}

interface Detail {
  integration: { id: string; app: string; name?: string; status: string; docsUrl: string };
  versions: Array<{ id: string; tag: string; active: boolean }>;
  product: ProductState | null;
  code: { files?: ProductFile[] } | null;
  runId: string | null;
  runs: Array<{ id: string; state: string }>;
  chats: ChatMessage[];
  alerts?: Array<{ id: string; message: string }>;
}

function parseCard(body: string): Record<string, unknown> | null {
  if (!body.startsWith("{")) return null;
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const AGENT_NAMES: Record<string, string> = {
  orchestrator: "Orchestrator",
  "doc-reader": "Doc Reader",
  architect: "Architect",
  developer: "Developer",
  tester: "Tester",
  qa: "QA",
  devops: "DevOps",
  monitor: "Monitor",
};

function prStage(gate: string | undefined, status: string | undefined) {
  if (gate === "done") return "Live";
  if (status === "merged" || gate === "promote") return "Merged";
  if (gate === "merge") return "Open";
  return "Closed";
}

function PullHistory({ gate, status }: { gate?: string; status?: string }) {
  const order = ["Open", "Closed", "Merged", "Live"];
  const current = prStage(gate, status);
  const index = order.indexOf(current);
  return (
    <ol className="mt-2 flex flex-wrap gap-1.5" data-testid="pr-history">
      {order.map((name, item) => (
        <li
          key={name}
          className={
            item <= index
              ? "rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-primary"
              : "rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground"
          }
        >
          {name}
        </li>
      ))}
    </ol>
  );
}

export function IntegrationWorkspace({ id }: { id: string }) {
  const toast = useToast();
  const router = useRouter();
  const { simulation, ready } = useSimulation();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [panel, setPanel] = useState(true);
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [optimistic, setOptimistic] = useState<ChatMessage[]>([]);
  const scroller = useRef<HTMLDivElement>(null);

  async function load() {
    const next = await api<Detail>(`/api/integrations/${id}`);
    setDetail(next);
    setError(null);
  }

  useEffect(() => {
    if (!ready) return;
    let stop = false;
    setDetail(null);
    load().catch((reason: Error) => {
      if (!stop) setError(reason.message);
    });
    const timer = window.setInterval(() => {
      load().catch((reason: Error) => {
        if (!stop) {
          setDetail(null);
          setError(reason.message);
        }
      });
    }, 1500);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [id, ready, simulation]);

  const run = detail?.runs.find((item) => item.id === detail.runId) ?? detail?.runs.at(-1) ?? null;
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

  async function saveCredential(fields: Array<{ id: string; label: string; value: string }>) {
    if (!run) return;
    setPending("credential");
    try {
      await api(`/api/runs/${run.id}/credential`, { method: "POST", body: JSON.stringify({ fields }) });
      await load();
      toast(fields.length > 1 ? "Credentials saved" : "App key saved");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Could not save the key.");
    } finally {
      setPending(null);
    }
  }

  const product = detail?.product ?? null;
  const integrationName = detail?.integration.name?.trim() || detail?.integration.app || "Integration";

  function openDelete() {
    setMenu(false);
    setTypedName("");
    setConfirmDelete(true);
  }

  async function removeIntegration() {
    if (!detail || typedName.trim() !== integrationName) return;
    setDeleting(true);
    try {
      await api(`/api/integrations/${detail.integration.id}`, {
        method: "DELETE",
        body: JSON.stringify({ name: typedName.trim() }),
      });
      router.push("/integrations");
    } catch (reason) {
      setDeleting(false);
      toast(reason instanceof Error ? reason.message : "Could not delete the integration.");
    }
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] min-w-0 flex-col" data-testid="integration-workspace">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground" data-testid="thread-title">
            {integrationName}
          </p>
          {detail && integrationName !== detail.integration.app ? (
            <p className="truncate text-xs text-muted-foreground">{detail.integration.app}</p>
          ) : null}
          <p className="text-xs text-muted-foreground" data-testid="run-state">
            {run ? runLabel(run.state) : "Loading"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Button
              type="button"
              variant="outline"
              aria-label="Integration actions"
              data-testid="integration-menu"
              onClick={() => setMenu((open) => !open)}
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </Button>
            {menu ? (
              <div className="absolute right-0 z-20 mt-2 w-52 rounded-xl border border-border bg-card p-1 shadow-lg">
                <button
                  type="button"
                  data-testid="delete-integration"
                  className="w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-error-text hover:bg-tint"
                  onClick={openDelete}
                >
                  Delete integration
                </button>
              </div>
            ) : null}
          </div>
          <Button type="button" variant="outline" onClick={() => setPanel((open) => !open)}>
            {panel ? "Hide documents" : "Documents"}
          </Button>
        </div>
      </div>
      {error ? <p className="px-4 py-2 text-sm text-error-text">{error}</p> : null}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={scroller} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 md:px-6" data-testid="run-chat">
            {!detail && !error ? <p className="text-sm text-muted-foreground">Opening the chat.</p> : null}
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
          <aside className="hidden w-[380px] shrink-0 flex-col overflow-hidden border-l border-border lg:flex">
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Integration</p>
              <h2 className="text-sm font-semibold" data-testid="side-integration-name">{integrationName}</h2>
              {detail && integrationName !== detail.integration.app ? (
                <p className="text-xs text-muted-foreground">{detail.integration.app}</p>
              ) : null}
            </div>
            <div>
              <h2 className="text-sm font-semibold">Documents</h2>
              <div className="mt-3">
                <DocumentList
                  docs={[
                    { id: "trd", title: "Requirements", body: product?.trd, approvedBy: product?.docApproval?.trd },
                    { id: "hld", title: "High-level design", body: product?.hld, approvedBy: product?.docApproval?.hld },
                    { id: "lld", title: "Low-level design", body: product?.lld, approvedBy: product?.docApproval?.lld },
                    { id: "api", title: product?.source.label?.endsWith(".md") ? product.source.label : "API docs", body: product?.source.text, href: detail?.integration.docsUrl },
                  ].filter((doc) => doc.href || doc.body)}
                />
              </div>
            </div>
            <div>
              <h2 className="font-sans text-sm font-semibold tracking-normal text-foreground" data-testid="versions-heading">
                Versions
              </h2>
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
            <div data-testid="pull-request">
              <h2 className="text-sm font-semibold">Pull request</h2>
              {product?.pr.url ? (
                <a className="mt-2 block truncate text-sm font-semibold text-primary" href={product.pr.url} data-testid="pr-link">
                  {product.pr.title} #{product.pr.number}
                  {product.pr.url.includes("nest-integrations-demo") ? <span className="ml-2 rounded-full bg-tint px-2 py-0.5 text-xs font-semibold">Sample</span> : null}
                </a>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">No pull request link yet.</p>
              )}
              {product?.pr.ciUrl ? (
                <a className="mt-1 block truncate text-sm text-primary" href={product.pr.ciUrl} data-testid="ci-link">
                  CI items-empty
                </a>
              ) : null}
              {product?.pr.mergeSha ? (
                <a className="mt-1 block truncate text-sm text-primary" href={`https://github.com/nest-integrations-demo/integrations/commit/${product.pr.mergeSha}`} data-testid="merge-link">
                  Merge {product.pr.mergeSha.slice(0, 7)}
                </a>
              ) : null}
              <PullHistory gate={product?.gate} status={product?.pr.status} />
              <h3 className="mt-3 text-sm font-semibold">Commits</h3>
              {(product?.commits ?? []).length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">Commits appear with the pull request.</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2 text-sm">
                  {product?.commits?.map((commit) => (
                    <li key={commit.id}>
                      {commit.url ? (
                        <a className="font-semibold text-primary" href={commit.url}>{commit.id.slice(0, 7)}</a>
                      ) : (
                        <span className="font-semibold">{commit.id.slice(0, 7)}</span>
                      )}
                      <span className="text-muted-foreground"> · {commit.agent}: {commit.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h2 className="text-sm font-semibold">Notifications</h2>
              {(detail?.alerts ?? []).length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">No notifications for this integration.</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {detail?.alerts?.map((alert) => (
                    <li key={alert.id} className="break-words"><LinkedText text={alert.message} /></li>
                  ))}
                </ul>
              )}
            </div>
            </div>
            <div className="shrink-0 border-t border-border px-4 py-3">
              <h2 className="text-sm font-semibold">Infra</h2>
              <div className="mt-2 h-[220px] w-full">
                <InfraGraph
                  accent={simulation ? "#6d4cff" : "#2145ff"}
                  integration={integrationName}
                  status={detail?.integration.status}
                  moving={detail?.integration.status === "Live" || Boolean(run && run.state !== "MONITOR")}
                  active={detail?.integration.status === "Live" ? "integration" : "workflow"}
                />
              </div>
            </div>
            <div className="shrink-0 border-t border-border px-4 py-3">
              <button
                type="button"
                data-testid="delete-integration-panel"
                className="text-sm font-semibold text-error-text"
                onClick={openDelete}
              >
                Delete integration
              </button>
            </div>
          </aside>
        ) : null}
      </div>
      {confirmDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142033]/50 p-4" role="presentation">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-integration-title"
            data-testid="delete-dialog"
            className="w-full max-w-md rounded-2xl bg-card p-5 text-foreground shadow-xl"
          >
            <h2 id="delete-integration-title" className="text-lg font-semibold">
              Delete {integrationName}
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              This removes the stored keys, runs, and docs for this integration in Nest. The GitHub repo and pull request history are not deleted.
            </p>
            <label className="mt-4 flex flex-col gap-2 text-sm">
              <span>Type {integrationName} to confirm</span>
              <input
                className="h-10 rounded-lg border border-border bg-card px-3"
                data-testid="delete-confirm-name"
                value={typedName}
                onChange={(event) => setTypedName(event.target.value)}
                autoComplete="off"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                data-testid="delete-confirm"
                disabled={deleting || typedName.trim() !== integrationName}
                onClick={() => void removeIntegration()}
              >
                {deleting ? "Deleting" : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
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
  onCredential: (fields: Array<{ id: string; label: string; value: string }>) => Promise<void>;
  onAct: (action: string) => Promise<void>;
}) {
  if (message.role === "user") {
    return (
      <div className="ml-auto max-w-[80%] rounded-2xl bg-primary px-4 py-3 text-sm text-white">
        {message.body}
      </div>
    );
  }
  const cardKind = message.kind === "credential" || message.kind === "plan" || message.kind === "uat" || message.kind === "pr" || message.kind === "budget" || message.kind === "lesson";
  if (!cardKind && message.role === "agent" && (message.kind === "activity" || message.kind === "handoff" || (message.agent && message.agent !== "orchestrator"))) {
    const when = message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    return (
      <article className="flex gap-3 rounded-2xl border border-border bg-card px-4 py-3">
        <AgentPortrait agentId={message.agent ?? "orchestrator"} size="step" />
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {AGENT_NAMES[message.agent ?? ""] ?? message.agent} {when ? <span className="font-normal text-muted-foreground">{when}</span> : null}
          </p>
          <p className="text-xs font-semibold text-primary">
            {message.agent === "orchestrator" ? "Handoff from the Orchestrator" : "Handoff to the Orchestrator"}
          </p>
          <p className="text-sm text-muted-foreground">{message.body}</p>
        </div>
      </article>
    );
  }
  if (message.kind === "credential") {
    return <CredentialCard message={message} pending={pending} onCredential={onCredential} />;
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
    const card = parseCard(message.body) as (ProductState["pr"] & { gate?: string; sample?: boolean; commits?: ProductState["commits"]; ciUrl?: string | null }) | null;
    if (!card) return null;
    const commits = card.commits?.length ? card.commits : product?.commits ?? [];
    return (
      <article className="rounded-2xl border border-border bg-card p-4" data-testid="pr-card">
        <p className="text-sm font-semibold">Pull request {card.sample ? <span className="ml-1 rounded-full bg-tint px-2 py-0.5 text-xs text-primary">Sample</span> : null}</p>
        {card.url ? (
          <a className="mt-1 block truncate text-sm font-semibold text-primary" href={card.url} data-testid="chat-pr-link">
            {card.title} #{card.number}
          </a>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">No pull request link yet.</p>
        )}
        {card.ciUrl ? (
          <a className="mt-1 block truncate text-sm text-primary" href={card.ciUrl} data-testid="chat-ci-link">
            CI items-empty
          </a>
        ) : null}
        <PullHistory gate={card.gate} status={card.status} />
        {commits.length ? (
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {commits.map((commit) => (
              <li key={commit.id}>
                {commit.url ? (
                  <a className="font-semibold text-primary" href={commit.url}>{commit.id.slice(0, 7)}</a>
                ) : (
                  <span className="font-semibold">{commit.id.slice(0, 7)}</span>
                )}
                <span className="text-muted-foreground"> · {commit.agent}: {commit.reason}</span>
              </li>
            ))}
          </ul>
        ) : null}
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
  const when = message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <div className="flex max-w-[85%] gap-3">
      <AgentPortrait agentId="orchestrator" size="step" />
      <div className="min-w-0">
        <p className="text-xs font-semibold text-muted-foreground">Orchestrator{when ? ` · ${when}` : ""} · To you</p>
        <p className="rounded-2xl bg-muted px-4 py-3 text-sm text-foreground">{message.body}</p>
      </div>
    </div>
  );
}

interface CredentialSpec {
  host: string;
  fields: Array<{ id: string; label: string; hint: string }>;
}

function parseCredential(body: string): CredentialSpec {
  try {
    const parsed = JSON.parse(body) as { host?: unknown; fields?: unknown };
    if (parsed && Array.isArray(parsed.fields) && parsed.fields.length) {
      const fields = parsed.fields.flatMap((field) => {
        if (!field || typeof field !== "object") return [];
        const row = field as { id?: unknown; label?: unknown; hint?: unknown };
        const label = String(row.label ?? "Credential");
        const id = String(row.id ?? label);
        return [{ id, label, hint: String(row.hint ?? "Masked. Stored encrypted. Never shown again.") }];
      });
      if (fields.length) return { host: String(parsed.host ?? ""), fields };
    }
  } catch {
    /* plain text cards stay a single token field */
  }
  return {
    host: "",
    fields: [{ id: "token", label: body.trim() || "API token", hint: "Masked. Stored encrypted. Never shown again." }],
  };
}

function minimumLength(field: { id: string; label: string }) {
  return /key|token|secret/i.test(`${field.id} ${field.label}`) ? 8 : 2;
}

function CredentialCard({
  message,
  pending,
  onCredential,
}: {
  message: ChatMessage;
  pending: string | null;
  onCredential: (fields: Array<{ id: string; label: string; value: string }>) => Promise<void>;
}) {
  const spec = parseCredential(message.body);
  const [values, setValues] = useState<Record<string, string>>({});
  const [extras, setExtras] = useState<Array<{ id: string; label: string }>>([]);
  const [hints, setHints] = useState<Record<string, string>>({});
  useEffect(() => {
    api<Array<{ host: string; hint: string }>>("/api/secrets")
      .then((rows) => {
        const next: Record<string, string> = {};
        for (const field of spec.fields) {
          const row = rows.find((item) => item.host === `${spec.host}#${field.id}` || (field.id === "token" && item.host === spec.host));
          if (row) next[field.id] = row.hint;
        }
        setHints(next);
      })
      .catch(() => undefined);
  }, [message.body, spec.host]);
  const ready =
    spec.fields.every((field) => (values[field.id] ?? "").trim().length >= minimumLength(field)) &&
    extras.every((extra) => {
      const value = (values[extra.id] ?? "").trim();
      return value.length === 0 || value.length >= minimumLength({ id: extra.id, label: extra.label || "Additional key" });
    });
  return (
    <form
      className="max-w-md rounded-2xl border border-border bg-card p-4"
      data-testid="credential-card"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = [
          ...spec.fields.map((field) => ({ id: field.id, label: field.label, value: values[field.id] ?? "" })),
          ...extras
            .map((extra) => ({ id: extra.id, label: extra.label.trim() || "Additional key", value: values[extra.id] ?? "" }))
            .filter((field) => field.value.trim()),
        ];
        setValues({});
        void onCredential(fields);
      }}
    >
      <p className="text-sm font-semibold">{spec.fields.length > 1 ? "Credentials" : spec.fields[0]?.label ?? "API token"}</p>
      <div className="mt-3 flex flex-col gap-3">
        {spec.fields.map((field, index) => (
          <label key={field.id} className="flex flex-col gap-1">
            {spec.fields.length > 1 ? <span className="text-sm font-semibold">{field.label}</span> : null}
            <span className="text-xs text-muted-foreground">{field.hint}</span>
            {hints[field.id] ? <span className="text-xs text-muted-foreground" data-testid={`credential-hint-${field.id}`}>On file {hints[field.id]}</span> : null}
            <input
              type="password"
              autoComplete="off"
              data-testid={index === 0 ? "credential-input" : `credential-input-${field.id}`}
              aria-label={field.label}
              value={values[field.id] ?? ""}
              onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))}
              className="h-11 w-full rounded-xl border border-border px-3 text-sm"
            />
          </label>
        ))}
        {extras.map((extra, index) => (
          <div key={extra.id} className="flex flex-col gap-1">
            <input
              aria-label="Credential label"
              data-testid={`credential-extra-label-${index}`}
              value={extra.label}
              onChange={(event) => setExtras((current) => current.map((row) => (row.id === extra.id ? { ...row, label: event.target.value } : row)))}
              className="h-9 w-full rounded-xl border border-border px-3 text-sm"
            />
            <input
              type="password"
              autoComplete="off"
              aria-label={extra.label || "Additional key"}
              data-testid={`credential-extra-${index}`}
              value={values[extra.id] ?? ""}
              onChange={(event) => setValues((current) => ({ ...current, [extra.id]: event.target.value }))}
              className="h-11 w-full rounded-xl border border-border px-3 text-sm"
            />
          </div>
        ))}
      </div>
      <button
        type="button"
        className="mt-3 text-sm font-semibold text-primary"
        data-testid="credential-add"
        onClick={() => setExtras((current) => [...current, { id: `extra-${current.length + 1}`, label: "Additional key" }])}
      >
        Add another key
      </button>
      <Button type="submit" className="mt-3" data-testid="credential-save" disabled={pending === "credential" || !ready}>
        {pending === "credential" ? "Saving" : spec.fields.length > 1 ? "Save credentials" : "Save token"}
      </Button>
    </form>
  );
}

function LinkedText({ text }: { text: string }) {
  const parts = text.split(/(https:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, index) =>
        part.startsWith("https://") ? (
          <a key={index} className="font-semibold text-primary" href={part}>
            {part}
          </a>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}
