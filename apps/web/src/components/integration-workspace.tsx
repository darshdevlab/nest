"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, MoreHorizontal, Plus, X } from "lucide-react";
import { AgentPortrait } from "@/components/agent-portrait";
import { DocumentList } from "@/components/document-sheet";
import { InfraGraph } from "@/components/infra-graph";
import { useSimulation } from "@/components/simulation-context";
import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { AlertBody, alertHeading, CopyWithLinks, displayTitle } from "@/components/alert-copy";
import { api } from "@/lib/api";
import { sanitizeUserCopy } from "@/lib/format";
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
  integration: { id: string; app: string; name?: string; status: string; docsUrl: string; host?: string };
  versions: Array<{ id: string; tag: string; active: boolean }>;
  product: ProductState | null;
  code: { files?: ProductFile[] } | null;
  runId: string | null;
  runs: Array<{ id: string; state: string }>;
  chats: ChatMessage[];
  alerts?: Array<{ id: string; message: string; kind?: string; read?: boolean }>;
  credentials?: Array<{ id: string; label: string; endpoints?: string[] }>;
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

function repoHref(url?: string | null) {
  const match = url?.match(/https:\/\/github\.com\/[^/]+\/[^/]+/);
  return match?.[0] ?? "";
}

function repoLabel(url?: string | null) {
  return repoHref(url).replace("https://github.com/", "");
}

function StatusBadge({ status }: { status?: string }) {
  const label = status === "merged" ? "Merged" : status === "closed" ? "Closed" : "Open";
  return <span className="rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-primary">{label}</span>;
}

function GithubPanel({ product, hasRun }: { product: ProductState | null; hasRun: boolean }) {
  const pr = product?.pr;
  return (
    <div data-testid="pull-request">
      <h2 className="text-sm font-semibold">GitHub</h2>
      {!hasRun || !pr ? (
        <p className="mt-1 text-sm text-muted-foreground">A pull request appears when a run starts.</p>
      ) : (
        <div className="mt-2 flex flex-col gap-2 text-sm">
          {repoHref(pr.url) ? (
            <a className="font-semibold text-primary" href={repoHref(pr.url)}>{repoLabel(pr.url)}</a>
          ) : (
            <p className="text-muted-foreground">The repository link appears with the pull request.</p>
          )}
          <p className="text-muted-foreground">Branch {pr.branch}</p>
          <div className="flex flex-wrap items-center gap-2">
            {pr.url ? (
              <a className="font-semibold text-primary" href={pr.url} data-testid="pr-link">{displayTitle(pr.title)}{pr.number ? ` #${pr.number}` : ""}</a>
            ) : (
              <span className="font-semibold">{displayTitle(pr.title)}{pr.number ? ` #${pr.number}` : ""}</span>
            )}
            <StatusBadge status={pr.status} />
          </div>
          {pr.mergeSha && /^[a-f0-9]{7,40}$/i.test(pr.mergeSha) && repoHref(pr.url) ? (
            <a className="font-mono text-xs font-semibold text-primary" href={`${repoHref(pr.url)}/commit/${pr.mergeSha}`} data-testid="merge-link">
              Merge {pr.mergeSha.slice(0, 7)}
            </a>
          ) : null}
          {pr.ciUrl ? (
            <a className="inline-flex h-8 w-fit items-center rounded-lg border border-border px-3 text-sm font-semibold text-primary" href={pr.ciUrl} data-testid="ci-link">
              View CI run{pr.checks?.[0]?.status === "pass" ? " · Passed" : ""}
            </a>
          ) : (
            <p className="text-muted-foreground">CI appears when checks finish.</p>
          )}
          <PullHistory gate={product?.gate} status={pr.status} />
          {(product.commits ?? []).length ? (
            <ul className="flex flex-col gap-2">
              {(product.commits ?? []).map((commit) => (
                <li key={commit.id} className="flex flex-wrap items-center gap-2">
                  {commit.url ? (
                    <a className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-primary" href={commit.url}>{commit.id.slice(0, 7)}</a>
                  ) : (
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold">{commit.id.slice(0, 7)}</span>
                  )}
                  <AgentPortrait agentId={commit.agent} size="step" />
                  <span className="font-medium">{AGENT_NAMES[commit.agent] ?? commit.agent}</span>
                  <span className="text-muted-foreground">{commit.reason}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  );
}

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
  const { simulation, ready, revision } = useSimulation();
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
  }, [id, ready, revision]);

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

  async function removeCredential(host: string) {
    setPending("credential");
    try {
      await api(`/api/secrets?host=${encodeURIComponent(host)}`, { method: "DELETE" });
      const [base, id] = host.split("#");
      if ((id === "api-key" || id === "token") && base) {
        await api(`/api/secrets?host=${encodeURIComponent(base)}`, { method: "DELETE" });
      }
      await load();
      toast("Key removed");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Could not remove the key.");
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
            {messages.map((message, index) => {
              if (retiredCredentialAsk(message.body, messages.slice(index + 1).map((item) => item.body))) return null;
              return (
                <MessageCard key={message.id} message={message} product={product} pending={pending} integrationName={integrationName} onCredential={saveCredential} onRemoveCredential={removeCredential} onAct={act} />
              );
            })}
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
            <SideCredentials
              host={detail?.integration.host || "api.calendly.com"}
              fields={detail?.credentials ?? []}
              pending={pending === "credential"}
              onSave={saveCredential}
              onRemove={removeCredential}
            />
            <GithubPanel product={product} hasRun={Boolean(run)} />
            <div>
              <h2 className="text-sm font-semibold">Notifications</h2>
              {(detail?.alerts ?? []).length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">No notifications for this integration.</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-3 text-sm">
                  {detail?.alerts?.map((alert) => {
                    const title = alertHeading(alert.kind, alert.message);
                    return (
                      <li key={alert.id}>
                        <p className="flex items-center gap-2 font-semibold">
                          {alert.read === false ? <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
                          {title}
                        </p>
                        <AlertBody message={alert.message} title={title} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            </div>
            <div className="shrink-0 border-t border-border px-4 py-3">
              <h2 className="text-sm font-semibold">Infra</h2>
              <div className="mt-2 w-full overflow-x-hidden">
                <InfraGraph
                  dense
                  accent={simulation ? "#6d4cff" : "#2145ff"}
                  integration={detail ? integrationName : null}
                  status={detail?.integration.status ?? null}
                  active={detail ? (detail.integration.status === "Live" ? "integration" : "workflow") : null}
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

function retiredCredentialAsk(body: string, later: string[]) {
  const saved = later.some((item) => /Token saved|I will not repeat|The key is saved/i.test(item));
  if (!saved) return false;
  const text = sanitizeUserCopy(body);
  return /is missing .+\. Paste (?:it|each one) in the card\./i.test(text) || /needs an API key\. Paste it in the card/i.test(text) || text === "The key is saved. I will not repeat it.";
}

function displayPlanDetail(detail: string, integrationName: string) {
  const cleaned = sanitizeUserCopy(detail);
  const slug = integrationName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "integration";
  const branch = `nest/${slug}-read`;
  if (integrationName && integrationName !== "Integration" && /nest\/[a-z0-9-]+-read/.test(cleaned) && !cleaned.includes(branch)) {
    return `Read ${integrationName} users and memberships on ${branch}. Merge when the gates pass.`;
  }
  return cleaned;
}

function pastePlaceholder(label: string) {
  return /key|token|secret/i.test(label) ? `Paste ${label}` : "Paste value";
}

function MessageCard({
  message,
  product,
  pending,
  integrationName,
  onCredential,
  onRemoveCredential,
  onAct,
}: {
  message: ChatMessage;
  product: ProductState | null;
  pending: string | null;
  integrationName: string;
  onCredential: (fields: Array<{ id: string; label: string; value: string }>) => Promise<void>;
  onRemoveCredential: (host: string) => Promise<void>;
  onAct: (action: string) => Promise<void>;
}) {
  if (message.role === "user") {
    return (
      <div className="ml-auto max-w-[80%] rounded-2xl bg-primary px-4 py-3 text-sm text-white">
        <CopyWithLinks text={message.body} className="text-sm text-white" />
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
          <CopyWithLinks text={message.body} className="text-sm text-muted-foreground" />
        </div>
      </article>
    );
  }
  if (message.kind === "credential") {
    return <CredentialCard message={message} pending={pending} integrationName={integrationName} onCredential={onCredential} onRemoveCredential={onRemoveCredential} />;
  }
  if (message.kind === "plan" && product) {
    return (
      <article className="rounded-2xl border border-border bg-card p-4" data-testid="plan-card">
        <p className="text-sm font-semibold">Plan</p>
        <ul className="mt-2 flex flex-col gap-1 text-sm text-muted-foreground">
          {product.planSteps.map((step) => (
            <li key={step.title}>
              {sanitizeUserCopy(step.title)}. {displayPlanDetail(step.detail, integrationName)}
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
      <article className="rounded-[12px] border border-border bg-card p-4" data-testid="pr-card">
        <div className="flex flex-wrap items-center gap-2">
          {card.url ? (
            <a className="text-sm font-semibold text-primary" href={card.url} data-testid="chat-pr-link">
              {displayTitle(card.title ?? "")}{card.number ? ` #${card.number}` : ""}
            </a>
          ) : (
            <p className="text-sm font-semibold">{displayTitle(card.title ?? "")}{card.number ? ` #${card.number}` : ""}</p>
          )}
          <StatusBadge status={card.status} />
        </div>
        {card.ciUrl ? (
          <a className="mt-2 inline-flex h-8 items-center rounded-lg border border-border px-3 text-sm font-semibold text-primary" href={card.ciUrl} data-testid="chat-ci-link">
            View CI run
          </a>
        ) : null}
        <PullHistory gate={card.gate} status={card.status} />
        {commits.length ? (
          <ul className="mt-3 flex flex-col gap-2">
            {commits.map((commit) => (
              <li key={commit.id} className="flex flex-wrap items-center gap-2 text-sm">
                {commit.url ? (
                  <a className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-primary" href={commit.url}>{commit.id.slice(0, 7)}</a>
                ) : (
                  <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold">{commit.id.slice(0, 7)}</span>
                )}
                <AgentPortrait agentId={commit.agent} size="step" />
                <span className="font-medium">{AGENT_NAMES[commit.agent] ?? commit.agent}</span>
                <span className="text-muted-foreground">{commit.reason}</span>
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
    return <CopyWithLinks text={message.body} className="text-sm text-primary" />;
  }
  const when = message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <div className="flex max-w-[85%] gap-3">
      <AgentPortrait agentId="orchestrator" size="step" />
      <div className="min-w-0">
        <p className="text-xs font-semibold text-muted-foreground">Orchestrator{when ? ` · ${when}` : ""} · To you</p>
        <div className="rounded-2xl bg-muted px-4 py-3">
          <CopyWithLinks text={message.body} className="text-sm text-foreground" />
        </div>
      </div>
    </div>
  );
}

interface CredentialFieldView {
  id: string;
  label: string;
  endpoints?: string[];
}

interface CredentialSpec {
  host: string;
  fields: CredentialFieldView[];
}

function parseCredential(body: string): CredentialSpec {
  try {
    const parsed = JSON.parse(body) as { host?: unknown; fields?: unknown };
    if (parsed && Array.isArray(parsed.fields) && parsed.fields.length) {
      const fields = parsed.fields.flatMap((field) => {
        if (!field || typeof field !== "object") return [];
        const row = field as { id?: unknown; label?: unknown; endpoints?: unknown };
        const label = sanitizeUserCopy(String(row.label ?? "API key")) || "API key";
        const id = String(row.id ?? label);
        const endpoints = Array.isArray(row.endpoints) ? row.endpoints.map((item) => String(item)) : [];
        return [{ id, label, endpoints }];
      });
      if (fields.length) return { host: String(parsed.host ?? ""), fields };
    }
  } catch {
    /* plain text cards stay a single token field */
  }
  return {
    host: "",
    fields: [{ id: "api-key", label: sanitizeUserCopy(body.trim()) || "API key", endpoints: [] }],
  };
}

function minimumLength(field: { id: string; label: string }) {
  return /key|token|secret/i.test(`${field.id} ${field.label}`) ? 8 : 2;
}

const solidSave = "bg-primary text-primary-foreground disabled:bg-primary disabled:text-primary-foreground disabled:opacity-100";

function secretHost(host: string, id: string) {
  return `${host}#${id}`;
}

function matchesSecret(host: string, id: string, rowHost: string) {
  return rowHost === secretHost(host, id) || ((id === "token" || id === "api-key") && rowHost === host);
}

function maskHint(hint: string) {
  const tail = hint.replace(/^•+/, "");
  return tail ? `•••• ${tail}` : "••••";
}

function SideCredentials({
  host,
  fields,
  pending,
  onSave,
  onRemove,
}: {
  host: string;
  fields: CredentialFieldView[];
  pending: boolean;
  onSave: (fields: Array<{ id: string; label: string; value: string }>) => Promise<void>;
  onRemove: (host: string) => Promise<void>;
}) {
  const [hints, setHints] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const signature = `${host}|${fields.map((field) => field.id).join(",")}`;
  useEffect(() => {
    setLoaded(false);
    setHints({});
  }, [signature]);
  useEffect(() => {
    if (!fields.length) return;
    let stop = false;
    api<Array<{ host: string; hint: string }>>("/api/secrets")
      .then((rows) => {
        if (stop) return;
        const next: Record<string, string> = {};
        for (const field of fields) {
          const row = rows.find((item) => matchesSecret(host, field.id, item.host));
          if (row) next[field.id] = row.hint;
        }
        setHints(next);
      })
      .catch(() => {
        if (!stop) setHints({});
      })
      .finally(() => {
        if (!stop) setLoaded(true);
      });
    return () => {
      stop = true;
    };
  }, [signature, pending]);
  if (!fields.length) return null;
  return (
    <div data-testid="side-credentials">
      <h2 className="text-sm font-semibold">Credentials</h2>
      <ul className="mt-2 flex flex-col gap-3">
        {fields.map((field) => {
          const saved = Boolean(hints[field.id]);
          return (
            <li key={field.id} className="rounded-[12px] border border-border p-3">
              <p className="text-sm font-semibold">{sanitizeUserCopy(field.label)}</p>
              {field.endpoints?.length ? <p className="text-xs text-muted-foreground">{field.endpoints.join(", ")}</p> : null}
              {loaded ? (
                <p className="mt-1 flex items-center gap-2 text-xs">
                  <span className={saved ? "font-semibold text-success-text" : "font-semibold text-warning-text"}>{saved ? "Saved" : "Missing"}</span>
                  {saved ? <span className="font-mono" data-testid={`side-hint-${field.id}`}>{maskHint(hints[field.id] ?? "")}</span> : null}
                </p>
              ) : null}
              {replacing === field.id ? (
                <form
                  className="mt-2 flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (value.trim().length < minimumLength(field)) return;
                    void onSave([{ id: field.id, label: field.label, value }]).then(() => {
                      setReplacing(null);
                      setValue("");
                    });
                  }}
                >
                  <input
                    type="password"
                    autoComplete="off"
                    aria-label={`Replace ${field.label}`}
                    placeholder={pastePlaceholder(field.label)}
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    className="h-10 min-w-0 rounded-lg border border-border px-3 font-mono text-sm"
                  />
                  <div className="flex gap-2">
                    <Button type="submit" disabled={Boolean(pending) || value.trim().length < minimumLength(field)} className={solidSave}>
                      Save
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setReplacing(null);
                        setValue("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : loaded ? (
                <div className="mt-2 flex gap-2">
                  <button type="button" className="text-sm font-semibold text-primary" onClick={() => { setReplacing(field.id); setValue(""); }}>
                    Replace
                  </button>
                  {saved ? (
                    <button type="button" className="text-sm font-semibold text-error-text" onClick={() => void onRemove(secretHost(host, field.id))}>
                      Remove
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CredentialCard({
  message,
  pending,
  integrationName,
  onCredential,
  onRemoveCredential,
}: {
  message: ChatMessage;
  pending: string | null;
  integrationName: string;
  onCredential: (fields: Array<{ id: string; label: string; value: string }>) => Promise<void>;
  onRemoveCredential: (host: string) => Promise<void>;
}) {
  const spec = parseCredential(message.body);
  const [values, setValues] = useState<Record<string, string>>({});
  const [extras, setExtras] = useState<Array<{ id: string; label: string }>>([]);
  const [hints, setHints] = useState<Record<string, string>>({});
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [replacing, setReplacing] = useState<Record<string, boolean>>({});
  const [known, setKnown] = useState(false);
  useEffect(() => {
    let stop = false;
    setKnown(false);
    api<Array<{ host: string; hint: string }>>("/api/secrets")
      .then((rows) => {
        if (stop) return;
        const next: Record<string, string> = {};
        for (const field of spec.fields) {
          const row = rows.find((item) => matchesSecret(spec.host, field.id, item.host));
          if (row) next[field.id] = row.hint;
        }
        setHints(next);
      })
      .catch(() => {
        if (!stop) setHints({});
      })
      .finally(() => {
        if (!stop) setKnown(true);
      });
    return () => {
      stop = true;
    };
  }, [message.body, spec.host, pending]);
  const editing = (id: string) => !hints[id] || replacing[id];
  const drafting = known && (spec.fields.some((field) => editing(field.id)) || extras.length > 0);
  const ready =
    spec.fields.every((field) => !editing(field.id) || (values[field.id] ?? "").trim().length >= minimumLength(field)) &&
    extras.every((extra) => {
      const value = (values[extra.id] ?? "").trim();
      return value.length === 0 || value.length >= minimumLength({ id: extra.id, label: extra.label || "Additional key" });
    }) &&
    (spec.fields.some((field) => editing(field.id)) || extras.some((extra) => (values[extra.id] ?? "").trim()));
  const saving = pending === "credential";
  return (
    <form
      className="flex max-w-md flex-col gap-2 rounded-[12px] border border-border bg-card p-4"
      data-testid="credential-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || saving) return;
        const fields = [
          ...spec.fields.filter((field) => editing(field.id)).map((field) => ({ id: field.id, label: field.label, value: values[field.id] ?? "" })),
          ...extras
            .map((extra) => ({ id: extra.id, label: extra.label.trim() || "Additional key", value: values[extra.id] ?? "" }))
            .filter((field) => field.value.trim()),
        ];
        setValues({});
        setReplacing({});
        void onCredential(fields);
      }}
    >
      <div className="flex items-center gap-2">
        <Lock className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm font-semibold">API keys for {integrationName}</p>
        <span className="shrink-0 rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-primary">Encrypted</span>
      </div>
      <p className="text-xs text-muted-foreground">Stored encrypted. Nest never repeats the full value.</p>
      <div className="flex flex-col gap-2">
        {spec.fields.map((field, index) => (
          <div key={field.id} className="flex flex-col gap-1">
            <label className="text-sm font-semibold" htmlFor={`credential-${field.id}`}>{field.label}</label>
            {field.endpoints?.length ? <p className="text-xs text-muted-foreground">{field.endpoints.join(", ")}</p> : null}
            {!known ? null : hints[field.id] && !replacing[field.id] ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-muted px-2 py-1 font-mono text-sm" data-testid={`credential-hint-${field.id}`}>{maskHint(hints[field.id] ?? "")}</span>
                <button type="button" className="text-sm font-semibold text-primary" onClick={() => setReplacing((current) => ({ ...current, [field.id]: true }))}>Replace</button>
                <button type="button" className="text-sm font-semibold text-error-text" onClick={() => void onRemoveCredential(secretHost(spec.host, field.id))}>Remove</button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="relative">
                  <input
                    id={`credential-${field.id}`}
                    type={shown[field.id] ? "text" : "password"}
                    autoComplete="off"
                    placeholder={pastePlaceholder(field.label)}
                    data-testid={index === 0 ? "credential-input" : `credential-input-${field.id}`}
                    aria-label={field.label}
                    value={values[field.id] ?? ""}
                    onChange={(event) => {
                      setValues((current) => ({ ...current, [field.id]: event.target.value }));
                    }}
                    className="h-10 w-full rounded-lg border border-border bg-card pr-10 pl-3 font-mono text-sm outline-none focus:ring-2 focus:ring-primary"
                  />
                  <button
                    type="button"
                    className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                    aria-label={shown[field.id] ? "Hide token" : "Show token"}
                    onClick={() => setShown((current) => ({ ...current, [field.id]: !current[field.id] }))}
                  >
                    {shown[field.id] ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {replacing[field.id] ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-fit"
                    onClick={() => {
                      setReplacing((current) => ({ ...current, [field.id]: false }));
                      setValues((current) => ({ ...current, [field.id]: "" }));
                    }}
                  >
                    Cancel
                  </Button>
                ) : null}
              </div>
            )}
          </div>
        ))}
        {extras.map((extra, index) => (
          <div key={extra.id} className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <input
                aria-label="Credential label"
                data-testid={`credential-extra-label-${index}`}
                value={extra.label}
                onChange={(event) => setExtras((current) => current.map((row) => (row.id === extra.id ? { ...row, label: event.target.value } : row)))}
                className="h-10 min-w-0 flex-1 rounded-lg border border-border px-3 text-sm"
              />
              <button type="button" aria-label="Remove key" className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted" onClick={() => setExtras((current) => current.filter((row) => row.id !== extra.id))}>
                <X className="size-4" />
              </button>
            </div>
            <input
              type="password"
              autoComplete="off"
              placeholder={pastePlaceholder(extra.label || "Additional key")}
              aria-label={extra.label || "Additional key"}
              data-testid={`credential-extra-${index}`}
              value={values[extra.id] ?? ""}
              onChange={(event) => setValues((current) => ({ ...current, [extra.id]: event.target.value }))}
              className="h-10 w-full rounded-lg border border-border px-3 font-mono text-sm"
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          data-testid="credential-add"
          onClick={() => setExtras((current) => [...current, { id: `extra-${current.length + 1}`, label: "Additional key" }])}
        >
          <Plus className="size-4" />
          Add another key
        </Button>
        {drafting ? (
          <Button type="submit" data-testid="credential-save" disabled={saving || !ready} className={solidSave}>
            {saving ? "Saving" : "Save"}
          </Button>
        ) : null}
      </div>
    </form>
  );
}


