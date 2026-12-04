"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, MoreHorizontal } from "lucide-react";
import { ChatStream } from "@/components/agent-activity";
import { AgentPortrait } from "@/components/agent-portrait";
import { ArchitectureFlow } from "@/components/architecture-flow";
import { DocumentList } from "@/components/document-sheet";
import { activityFor, IntegrationPipeline, phaseFor, type HealthItem } from "@/components/infra-board";
import { IntegrateNewButton } from "@/components/integrate-new-button";
import { WorkspaceCanvas } from "@/components/workspace-canvas";
import { useSimulation } from "@/components/simulation-context";
import { useToast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { AlertBody, alertHeading, CopyWithLinks, displayTitle } from "@/components/alert-copy";
import { ApiError, api } from "@/lib/api";
import { usePoll } from "@/lib/use-poll";
import { formatClock, sanitizeUserCopy, visibleDiff } from "@/lib/format";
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
  auth?: string;
  pagination?: string;
  risk?: string;
  endpoints?: Array<{ method: string; path: string }>;
  monitor?: { lastSync: string | null; recordsSynced: number; nextSync: string };
  sandboxLogs?: string[];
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
  integration: { id: string; app: string; name?: string; status: string; docsUrl: string; host?: string; lastSync?: string | null };
  versions: Array<{ id: string; tag: string; active: boolean }>;
  product: ProductState | null;
  code: { files?: ProductFile[] } | null;
  runId: string | null;
  runs: Array<{ id: string; state: string }>;
  chats: ChatMessage[];
  alerts?: Array<{ id: string; message: string; kind?: string; read?: boolean }>;
  credentials?: Array<{ id: string; label: string; endpoints?: string[] }>;
  savedCredential?: boolean;
  reusableKey?: { sourceName: string; hint: string } | null;
}


function ciRunLabel(checks?: Array<{ name: string; status: string }>) {
  if (!checks?.length) return "View CI run";
  const parts = checks.map((check) => {
    const word = check.status === "pass" ? "passed" : check.status === "fail" ? "failed" : "pending";
    return `${check.name} ${word}`;
  });
  return `View CI run: ${parts.join(", ")}`;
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
      {!pr?.url ? (
        <p className="mt-1 text-sm text-muted-foreground">
          {hasRun && product && !["brief", "credential", "plan"].includes(product.gate)
            ? "Waiting for GitHub access to open the pull request. If a token is already saved in Settings, press Continue."
            : "A pull request appears when the run opens one on GitHub."}
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-2 text-sm">
          {repoHref(pr.url) ? (
            <a className="font-semibold text-primary" href={repoHref(pr.url)}>{repoLabel(pr.url)}</a>
          ) : (
            <p className="text-muted-foreground">The repository link appears with the pull request.</p>
          )}
          <p className="text-muted-foreground">Branch {pr.branch}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{displayTitle(pr.title)}{pr.number ? ` #${pr.number}` : ""}</span>
            {pr.url ? (
              <a className="font-semibold text-primary" href={pr.url} data-testid="pr-link">View on GitHub</a>
            ) : null}
            <StatusBadge status={pr.status} />
          </div>
          {pr.mergeSha && /^[a-f0-9]{7,40}$/i.test(pr.mergeSha) && repoHref(pr.url) ? (
            <a className="font-mono text-xs font-semibold text-primary" href={`${repoHref(pr.url)}/commit/${pr.mergeSha}`} data-testid="merge-link">
              Merge {pr.mergeSha.slice(0, 7)}
            </a>
          ) : null}
          {pr.ciUrl ? (
            <a className="inline-flex min-h-8 w-fit max-w-full items-center rounded-lg border border-border px-3 py-1 text-left text-sm font-semibold text-primary" href={pr.ciUrl} data-testid="ci-link">
              {ciRunLabel(pr.checks)}
            </a>
          ) : (
            <p className="text-muted-foreground">CI appears when checks finish.</p>
          )}
          <PullHistory gate={product?.gate} status={pr.status} checks={pr.checks} />
          {pr.files?.length ? (
            <ul className="flex flex-col gap-2" data-testid="pr-files">
              {pr.files.map((file) => (
                <li key={file.name}>
                  <p className="font-mono text-xs font-semibold">{file.name}</p>
                  {file.patch ? <pre className="mt-1 overflow-x-auto rounded-lg bg-muted p-2 text-xs">{visibleDiff(file.patch)}</pre> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Files appear with the pull request.</p>
          )}
          {(product?.commits ?? []).length ? (
            <ul className="flex flex-col gap-2">
              {(product?.commits ?? []).map((commit) => (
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

function prStage(gate: string | undefined, status: string | undefined, checks?: Array<{ status: string }>) {
  if (gate === "done") return "Live";
  if (status === "merged" || gate === "promote") return "Merged";
  if (checks?.length && checks.every((check) => check.status === "pass")) return "CI passed";
  return "Opened";
}

function PullHistory({ gate, status, checks }: { gate?: string; status?: string; checks?: Array<{ status: string }> }) {
  const order = ["Opened", "CI passed", "Merged", "Live"];
  const current = prStage(gate, status, checks);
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

function mergeChats(prior: ChatMessage[], next: ChatMessage[]) {
  const seen = new Set(prior.map((message) => message.id));
  return [...prior, ...next.filter((message) => message.id && !seen.has(message.id))].slice(-200);
}

export function IntegrationWorkspace({ id }: { id: string }) {
  const toast = useToast();
  const router = useRouter();
  const { ready, revision } = useSimulation();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [health, setHealth] = useState<HealthItem[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [optimistic, setOptimistic] = useState<ChatMessage[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const loadGen = useRef(0);
  const detailRef = useRef<Detail | null>(null);
  const etagRef = useRef<string | null>(null);

  async function load() {
    const gen = ++loadGen.current;
    const since = detailRef.current?.chats.at(-1)?.createdAt ?? "";
    const params = new URLSearchParams();
    if (since) params.set("since", since);
    const query = params.size ? `?${params}` : "";
    const response = await fetch(`/api/integrations/${id}${query}`, {
      credentials: "include",
      headers: {
        "content-type": "application/json",
        ...(etagRef.current ? { "if-none-match": etagRef.current } : {}),
      },
    });
    if (gen !== loadGen.current) return detailRef.current;
    if (response.status === 304) return detailRef.current;
    const body = (await response.json().catch(() => ({}))) as Detail & { error?: string; quiet?: boolean };
    if (!response.ok) throw new ApiError(body.error ?? "Request failed.", response.status);
    etagRef.current = response.headers.get("etag");
    const prior = detailRef.current;
    const merged: Detail = body.quiet && prior
      ? {
          ...prior,
          integration: body.integration,
          runs: body.runs,
          runId: body.runId,
          alerts: body.alerts ?? prior.alerts,
          chats: mergeChats(prior.chats, body.chats),
          savedCredential: body.savedCredential ?? prior.savedCredential,
          reusableKey: body.reusableKey !== undefined ? body.reusableKey : prior.reusableKey,
        }
      : {
          ...body,
          chats: since && prior ? mergeChats(prior.chats, body.chats) : body.chats,
          code: body.code ?? prior?.code ?? null,
          product: body.product ?? prior?.product ?? null,
          credentials: body.credentials?.length ? body.credentials : prior?.credentials,
        };
    detailRef.current = merged;
    setDetail(merged);
    setError(null);
    return merged;
  }

  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    api<{ health?: HealthItem[] }>("/api/infra")
      .then((body) => {
        if (body.health?.length) setHealth(body.health);
      })
      .catch(() => undefined);
  }, [revision]);

  useEffect(() => {
    detailRef.current = null;
    etagRef.current = null;
  }, [id, revision]);

  const runState = detail?.runs.find((item) => item.id === detail.runId)?.state ?? detail?.runs.at(-1)?.state ?? "";
  const settledRun = ["MONITOR", "HALTED", "NEEDS_HUMAN", "NEEDS_GITHUB", "NEEDS_TOKEN"].includes(runState);
  usePoll(
    () =>
      load().catch((reason: Error) => {
        if (/not found/i.test(reason.message)) {
          router.replace("/integrations");
          return null;
        }
        setError(reason.message);
        return null;
      }),
    settledRun ? 60_000 : 3_000,
    // While a pull request waits on CI, keep checking often so the merge shows up without a refresh.
    { enabled: ready, resetKey: `${id}:${revision}`, maxMs: runState === "MERGE" ? 10_000 : 60_000 },
  );

  const run = detail?.runs.find((item) => item.id === detail.runId) ?? detail?.runs.at(-1) ?? null;
  const messages = useMemo(() => {
    const hasPullRequest = Boolean(detail?.product?.pr?.url);
    const server = (detail?.chats ?? []).flatMap((message) => {
      if (!hasPullRequest && (message.kind === "uat" || message.kind === "pr" || /ava\.patel|Sandbox UAT|success rate 98%|p95 140/.test(message.body))) return [];
      if (!hasPullRequest && message.role === "agent" && /version \d+ is live|merge approved|in production|promoted|approve production|approve the merge|checks passed/i.test(message.body)) return [];
      if (!hasPullRequest && /\bGITHUB_TOKEN\b/.test(message.body)) {
        return [{ ...message, body: "Waiting for GitHub access to open the pull request. Ask your admin to connect GitHub in Settings." }];
      }
      return [message];
    });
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
      const hosts = new Set([host]);
      const tokenMatch = host.match(/^int:([^:]+):(api-key|token|personal-access-token)$/);
      if (tokenMatch?.[1]) {
        for (const alias of tokenHosts(tokenMatch[1])) hosts.add(alias);
      }
      const [base, id] = host.split("#");
      if ((id === "api-key" || id === "token" || id === "personal-access-token") && base) {
        hosts.add(base);
      }
      for (const item of hosts) {
        await api(`/api/secrets?host=${encodeURIComponent(item)}`, { method: "DELETE" });
      }
      await load();
      toast("Key removed");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Could not remove the key.");
    } finally {
      setPending(null);
    }
  }

  async function reuseTestKey() {
    setPending("reuse-key");
    try {
      await api(`/api/integrations/${id}/reuse-key`, { method: "POST", body: JSON.stringify({}) });
      await load();
      toast("Test key reused");
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : "Could not reuse the Test key.");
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
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="integration-workspace">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground" data-testid="thread-title">
            {integrationName}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {detail && integrationName !== detail.integration.app ? <span>{detail.integration.app} · </span> : null}
            <span data-testid="run-state">
              {run ? (!product?.pr?.url && ["MONITOR", "G2", "MERGE", "ACTIVATE", "NEEDS_GITHUB"].includes(run.state) ? "Waiting for GitHub access to open the pull request" : runLabel(run.state)) : "Loading"}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative" ref={menuRef}>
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
          <IntegrateNewButton />
        </div>
      </div>
      {error ? <p className="px-4 py-2 text-sm text-error-text">{error}</p> : null}
      <WorkspaceCanvas
        chat={(
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div ref={scroller} className="nest-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4" data-testid="run-chat">
            {!detail && !error ? <p className="text-sm text-muted-foreground">Opening the chat.</p> : null}
            <ChatStream
              messages={messages}
              render={(message, index) => {
                if (retiredCredentialAsk(message.body, messages.slice(index + 1).map((item) => item.body))) return null;
                return (
                  <MessageCard message={message} product={product} pending={pending} integrationId={id} integrationName={integrationName} onCredential={saveCredential} onRemoveCredential={removeCredential} onAct={act} />
                );
              }}
            />
            {product?.gate === "brief" ? (
              <Button type="button" data-testid="ready-to-build" disabled={pending !== null} onClick={() => void act("ready")}>
                {pending === "ready" ? "Starting" : "Ready to build"}
              </Button>
            ) : null}
            {product?.gate === "credential" && (detail?.savedCredential || detail?.reusableKey) ? (
              <Button type="button" data-testid="continue-token" disabled={pending !== null} onClick={() => void act("ready")}>
                {pending === "ready" ? "Continuing" : "Continue"}
              </Button>
            ) : null}
            {product?.gate === "github" && !product?.pr?.url ? (
              <Button type="button" data-testid="continue-github" disabled={pending !== null} onClick={() => void act("ready")}>
                {pending === "ready" ? "Continuing" : "Continue"}
              </Button>
            ) : null}
            {product?.gate === "plan" && run?.state === "G1" ? (
              <div className="flex flex-col gap-2">
                <Button type="button" data-testid="approve-plan" disabled={pending !== null} onClick={() => void act("approve-plan")}>
                  {pending === "approve-plan" ? "Approving" : "Approve plan"}
                </Button>
                <input
                  className="h-11 w-full rounded-lg border border-border bg-card px-3 text-sm"
                  data-testid="change-note"
                  placeholder="What should change?"
                  id="change-note"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  data-testid="request-changes"
                  disabled={pending !== null}
                  onClick={() => void act("request-changes", (document.getElementById("change-note") as HTMLInputElement | null)?.value ?? "")}
                >
                  Request changes
                </Button>
              </div>
            ) : null}
            {product?.gate === "merge" && product?.pr?.status !== "merged" ? (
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
        )}
        architecture={(
          product && !["brief", "credential", "plan"].includes(product.gate) ? (
            <ArchitectureFlow
              name={integrationName}
              auth={sanitizeUserCopy(product.auth ?? "")}
              pagination={sanitizeUserCopy(product.pagination ?? "")}
              risk={sanitizeUserCopy(product.risk ?? "")}
              endpoints={product.endpoints ?? []}
            />
          ) : (
            <div data-testid="architecture-panel" className="rounded-2xl border border-dashed border-border px-4 py-8 text-sm text-muted-foreground">
              Architecture appears after you approve the plan.
            </div>
          )
        )}
        documents={(
          <div>
            <DocumentList
              inline
              docs={[
                { id: "trd", title: "Requirements", body: product?.trd, approvedBy: product?.docApproval?.trd },
                { id: "hld", title: "High-level design", body: product && product.docApproval ? product.hld : undefined, approvedBy: product?.docApproval?.hld },
                { id: "lld", title: "Low-level design", body: product && product.docApproval ? product.lld : undefined, approvedBy: product?.docApproval?.lld },
                { id: "api", title: product?.source.label?.endsWith(".md") ? product.source.label : "API docs", body: product?.source.text, href: detail?.integration.docsUrl },
              ].filter((doc) => doc.href || doc.body)}
            />
            <h2 className="mt-4 font-sans text-sm font-semibold" data-testid="versions-heading">Versions</h2>
            {detail?.versions.length ? (
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {detail.versions.map((version) => (
                  <li key={version.id}>{version.tag} · {version.active ? "active" : "inactive"}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Versions appear after production.</p>
            )}
          </div>
        )}
        github={(
          <div className="flex flex-col gap-4">
            <p className="text-xs text-muted-foreground" data-testid="side-integration-name">{integrationName}</p>
            <GithubPanel product={product} hasRun={Boolean(run)} />
            <div>
              <h2 className="text-sm font-semibold">Notifications</h2>
              {(detail?.alerts ?? []).filter((alert) => product?.pr?.url || (alert.kind !== "merged" && alert.kind !== "promoted" && alert.kind !== "pr" && !/merged|promoted|in production|pull request ready/i.test(alert.message))).length === 0 ? (
                <p className="mt-1 text-sm text-muted-foreground">No notifications for this integration.</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-3 text-sm">
                  {detail?.alerts?.filter((alert) => product?.pr?.url || (alert.kind !== "merged" && alert.kind !== "promoted" && alert.kind !== "pr" && !/merged|promoted|in production|pull request ready/i.test(alert.message))).map((alert) => {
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
        )}
        infra={(
          <IntegrationPipeline
            name={integrationName}
            phase={phaseFor(detail?.integration.status, run?.state, Boolean(product?.pr?.url))}
            activity={activityFor(phaseFor(detail?.integration.status, run?.state, Boolean(product?.pr?.url)), product?.pr?.url ? product.sandboxLogs ?? [] : [], run?.state)}
            health={healthForRun(health, run?.state, product)}
            rowsSoFar={product?.pr?.url ? product.monitor?.recordsSynced ?? 0 : 0}
            lastSync={product?.pr?.url ? product.monitor?.lastSync ?? detail?.integration.lastSync ?? null : null}
            nextSync={product?.monitor?.nextSync && product.monitor.nextSync !== "In 15 minutes" ? product.monitor.nextSync : "Every hour"}
          />
        )}
        keys={(
          <SideCredentials
            integrationId={id}
            name={integrationName}
            host={detail?.integration.host || ""}
            fields={detail?.credentials ?? []}
            pending={pending === "credential" || pending === "reuse-key"}
            reusableKey={detail?.reusableKey ?? null}
            onSave={saveCredential}
            onRemove={removeCredential}
            onReuse={reuseTestKey}
          />
        )}
      />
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
  return /Paste (?:it|each one) in the card\./i.test(text) || text === "The key is saved. I will not repeat it.";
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
  integrationId,
  integrationName,
  onCredential,
  onRemoveCredential,
  onAct,
}: {
  message: ChatMessage;
  product: ProductState | null;
  pending: string | null;
  integrationId: string;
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
    const when = messageClock(message.createdAt);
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
    return <CredentialCard message={message} pending={pending} integrationId={integrationId} integrationName={integrationName} onCredential={onCredential} onRemoveCredential={onRemoveCredential} />;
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
    const snapshot = parseCard(message.body) as (ProductState["pr"] & { gate?: string; sample?: boolean; commits?: ProductState["commits"]; ciUrl?: string | null }) | null;
    if (!snapshot) return null;
    // A PR card is a snapshot from when it was posted. Show the pull request's current state so an
    // earlier card never says checks are pending after the PR has merged.
    const latest = product?.pr;
    const same = latest && ((snapshot.number && latest.number === snapshot.number) || (snapshot.url && latest.url === snapshot.url));
    const card = same
      ? { ...snapshot, status: latest.status, checks: latest.checks?.length ? latest.checks : snapshot.checks, ciUrl: latest.ciUrl ?? snapshot.ciUrl, gate: product?.gate ?? snapshot.gate }
      : snapshot;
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
          <a className="mt-2 inline-flex min-h-8 max-w-full items-center rounded-lg border border-border px-3 py-1 text-left text-sm font-semibold text-primary" href={card.ciUrl} data-testid="chat-ci-link">
            {ciRunLabel(card.checks)}
          </a>
        ) : null}
        {card.files?.length ? (
          <ul className="mt-2 flex flex-col gap-0.5 rounded-lg bg-muted px-2 py-1.5 text-sm" data-testid="chat-pr-files">
            {card.files.map((file) => (
              <li key={file.name} className="truncate font-mono text-xs text-muted-foreground" title={file.name}>{file.name}</li>
            ))}
          </ul>
        ) : null}
        <PullHistory gate={card.gate} status={card.status} checks={card.checks} />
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
  const when = messageClock(message.createdAt);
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
  purpose?: string;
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
        const row = field as { id?: unknown; label?: unknown; purpose?: unknown; endpoints?: unknown };
        const label = sanitizeUserCopy(String(row.label ?? "API key")) || "API key";
        const id = String(row.id ?? label);
        const purpose = sanitizeUserCopy(String(row.purpose ?? ""));
        const endpoints = Array.isArray(row.endpoints) ? row.endpoints.map((item) => String(item)) : [];
        return [{ id, label, purpose, endpoints }];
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

function secretHost(integrationId: string, id: string) {
  return `int:${integrationId}:${id}`;
}

const TOKEN_FIELD_IDS = ["api-key", "token", "personal-access-token"] as const;

function isTokenFieldId(id: string) {
  return (TOKEN_FIELD_IDS as readonly string[]).includes(id);
}

function tokenHosts(integrationId: string) {
  return TOKEN_FIELD_IDS.map((fieldId) => secretHost(integrationId, fieldId));
}

function matchesSecret(integrationId: string, id: string, rowHost: string) {
  if (rowHost === secretHost(integrationId, id)) return true;
  if (isTokenFieldId(id)) return tokenHosts(integrationId).includes(rowHost);
  return false;
}

function messageClock(iso?: string) {
  return formatClock(iso);
}

function healthForRun(items: HealthItem[], state: string | undefined, product: ProductState | null) {
  const logs = product?.sandboxLogs ?? [];
  const evidence = logs.length > 0 || Boolean(product?.pr?.url && (state === "MONITOR" || product.gate === "done"));
  if (evidence) return items;
  return items.map((item) =>
    item.source === "derived"
      ? { ...item, status: "unknown" as const, checkedAt: null, latencyMs: null, lastError: null, detail: "No run events yet." }
      : item,
  );
}

function maskHint(hint: string) {
  const tail = hint.replace(/^•+/, "");
  return tail ? `•••• ${tail}` : "••••";
}

function SideCredentials({
  integrationId,
  name,
  host,
  fields,
  pending,
  reusableKey,
  onSave,
  onRemove,
  onReuse,
}: {
  integrationId: string;
  name: string;
  host: string;
  fields: CredentialFieldView[];
  pending: boolean;
  reusableKey: { sourceName: string; hint: string } | null;
  onSave: (fields: Array<{ id: string; label: string; value: string }>) => Promise<void>;
  onRemove: (host: string) => Promise<void>;
  onReuse: () => Promise<void>;
}) {
  const [hints, setHints] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const signature = `${integrationId}|${host}|${fields.map((field) => field.id).join(",")}`;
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
          const row = rows.find((item) => matchesSecret(integrationId, field.id, item.host));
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
      <h2 className="text-sm font-semibold">API keys for {name}</h2>
      <ul className="mt-2 flex flex-col gap-3">
        {fields.map((field) => {
          const saved = Boolean(hints[field.id]);
          return (
            <li key={field.id} className="rounded-[12px] border border-border p-3">
              <p className="text-sm font-semibold [overflow-wrap:anywhere]">{sanitizeUserCopy(field.label)}</p>
              {field.purpose ? <p className="text-xs text-muted-foreground">{field.purpose}</p> : null}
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
              ) : loaded && saved ? (
                <div className="mt-2 flex gap-2">
                  <button type="button" className="text-sm font-semibold text-primary" onClick={() => { setReplacing(field.id); setValue(""); }}>
                    Replace
                  </button>
                  <button type="button" className="text-sm font-semibold text-error-text" onClick={() => void onRemove(secretHost(integrationId, field.id))}>
                    Remove
                  </button>
                </div>
              ) : loaded ? (
                <div className="mt-2 flex flex-col gap-2">
                {reusableKey ? (
                  <Button
                    type="button"
                    data-testid={`reuse-test-key-${field.id}`}
                    disabled={Boolean(pending)}
                    onClick={() => void onReuse()}
                  >
                    Use the key already saved on the Test integration
                  </Button>
                ) : null}
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const next = drafts[field.id] ?? "";
                    if (next.trim().length < minimumLength(field)) return;
                    void onSave([{ id: field.id, label: field.label, value: next }]).then(() => {
                      setDrafts((current) => ({ ...current, [field.id]: "" }));
                    });
                  }}
                >
                  <input
                    type="password"
                    autoComplete="off"
                    aria-label={field.label}
                    placeholder={pastePlaceholder(field.label)}
                    value={drafts[field.id] ?? ""}
                    onChange={(event) => setDrafts((current) => ({ ...current, [field.id]: event.target.value }))}
                    className="h-10 min-w-0 rounded-lg border border-border px-3 font-mono text-sm"
                  />
                  <Button type="submit" disabled={Boolean(pending) || (drafts[field.id] ?? "").trim().length < minimumLength(field)} className={solidSave}>
                    Save
                  </Button>
                </form>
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
  integrationId,
  integrationName,
  onCredential,
  onRemoveCredential,
}: {
  message: ChatMessage;
  pending: string | null;
  integrationId: string;
  integrationName: string;
  onCredential: (fields: Array<{ id: string; label: string; value: string }>) => Promise<void>;
  onRemoveCredential: (host: string) => Promise<void>;
}) {
  const spec = parseCredential(message.body);
  const [values, setValues] = useState<Record<string, string>>({});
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
          const row = rows.find((item) => matchesSecret(integrationId, field.id, item.host));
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
  }, [message.body, integrationId, pending]);
  const editing = (id: string) => !hints[id] || replacing[id];
  const drafting = known && spec.fields.some((field) => editing(field.id));
  const ready =
    spec.fields.every((field) => !editing(field.id) || (values[field.id] ?? "").trim().length >= minimumLength(field)) &&
    spec.fields.some((field) => editing(field.id));
  const saving = pending === "credential";
  return (
    <form
      className="flex max-w-md flex-col gap-2 rounded-[12px] border border-border bg-card p-4"
      data-testid="credential-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready || saving) return;
        const fields = spec.fields.filter((field) => editing(field.id)).map((field) => ({ id: field.id, label: field.label, value: values[field.id] ?? "" }));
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
            <label className="text-sm font-semibold [overflow-wrap:anywhere]" htmlFor={`credential-${field.id}`}>{field.label}</label>
            {field.purpose ? <p className="text-xs text-muted-foreground">{field.purpose}</p> : null}
            {field.endpoints?.length ? <p className="text-xs text-muted-foreground">{field.endpoints.join(", ")}</p> : null}
            {!known ? null : hints[field.id] && !replacing[field.id] ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-muted px-2 py-1 font-mono text-sm" data-testid={`credential-hint-${field.id}`}>{maskHint(hints[field.id] ?? "")}</span>
                <button type="button" className="text-sm font-semibold text-primary" onClick={() => setReplacing((current) => ({ ...current, [field.id]: true }))}>Replace</button>
                <button type="button" className="text-sm font-semibold text-error-text" onClick={() => void onRemoveCredential(secretHost(integrationId, field.id))}>Remove</button>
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
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {drafting ? (
          <Button type="submit" data-testid="credential-save" disabled={saving || !ready} className={solidSave}>
            {saving ? "Saving" : "Save"}
          </Button>
        ) : null}
      </div>
    </form>
  );
}


