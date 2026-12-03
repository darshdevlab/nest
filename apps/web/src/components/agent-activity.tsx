"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check, ChevronDown } from "lucide-react";
import { AgentPortrait } from "@/components/agent-portrait";

interface WorkMessage {
  id: string;
  role: "user" | "agent";
  agent: string | null;
  body: string;
  kind?: string;
}

interface Step extends WorkMessage {
  lesson?: string;
}

const NAMES: Record<string, string> = {
  orchestrator: "Orchestrator",
  "doc-reader": "Doc Reader",
  architect: "Architect",
  developer: "Developer",
  tester: "Tester",
  qa: "QA",
  devops: "DevOps",
  monitor: "Monitor",
};

const PHASES: Record<string, string[]> = {
  "doc-reader": ["Reading the auth section", "Listing the endpoints"],
  architect: ["Writing the plan", "Checking the read-only risk"],
  developer: ["Writing pagination", "Writing the typed client"],
  tester: ["Running the sandbox", "Checking page 2"],
  qa: ["Reviewing the diff", "Checking for secrets"],
  devops: ["Opening the pull request", "Waiting on CI"],
  monitor: ["Watching the sync", "Checking latency"],
  orchestrator: ["Handing off", "Checking the next step"],
};

const CARDS = new Set(["credential", "plan", "uat", "pr", "budget"]);
const TOKEN = /(`[^`]+`|\bnext_page_token\b|\bpage_token\b|\b[A-Za-z0-9_.-]+\.(?:ts|tsx|js|yml|yaml|json|md)\b)/g;
const TOKEN_TEST = /^(`[^`]+`|next_page_token|page_token|[A-Za-z0-9_.-]+\.(?:ts|tsx|js|yml|yaml|json|md))$/;

function agentName(id: string | null) {
  if (!id) return "Agent";
  return NAMES[id] ?? id;
}

function isStep(message: WorkMessage) {
  return message.role === "agent" && Boolean(message.agent) && message.agent !== "orchestrator" && !CARDS.has(message.kind ?? "");
}

function lessonAgent(body: string) {
  const name = body.match(/^([A-Za-z][A-Za-z ]+?) learned:/)?.[1];
  if (!name) return null;
  return Object.entries(NAMES).find(([, label]) => label === name)?.[0] ?? null;
}

function useReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduce(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
  return reduce;
}

function RichText({ text }: { text: string }) {
  const parts = text.split(TOKEN);
  return (
    <>
      {parts.map((part, index) =>
        TOKEN_TEST.test(part) ? (
          <code key={`${part}-${index}`} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.92em] text-foreground">
            {part.replace(/^`|`$/g, "")}
          </code>
        ) : (
          <span key={`${part}-${index}`}>{part}</span>
        ),
      )}
    </>
  );
}

function StepRow({ item, live, phaseText }: { item: Step; live: boolean; phaseText: string }) {
  const name = agentName(item.agent);
  return (
    <li className="flex min-w-0 flex-col gap-1 border-t border-border px-3 py-3 first:border-t-0">
      <div className="flex flex-nowrap items-center gap-2 overflow-x-auto">
        <span className={`shrink-0 ${live ? "agent-thinking" : ""}`} data-testid={live ? "agent-thinking" : undefined}>
          <AgentPortrait agentId={item.agent ?? "orchestrator"} size="step" />
        </span>
        <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-foreground">{name}</span>
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-primary">
          <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
          to Orchestrator
        </span>
        <span className="sr-only">{item.agent === "orchestrator" ? "Handoff from the Orchestrator" : "Handoff to the Orchestrator"}</span>
        {!live ? <Check className="ml-auto size-4 shrink-0 text-primary" aria-hidden="true" data-testid="agent-check" /> : <span className="agent-dots ml-auto shrink-0" aria-hidden="true"><i /><i /><i /></span>}
      </div>
      {live ? <p className="text-xs font-semibold text-primary">{phaseText}</p> : null}
      {item.body ? (
        <p className="break-words text-sm leading-6 text-foreground [overflow-wrap:anywhere]">
          <RichText text={item.body} />
        </p>
      ) : null}
      {item.lesson ? (
        <p className="w-fit max-w-full rounded-full bg-tint px-2 py-1 text-xs font-semibold text-primary" data-testid="lesson-chip">
          <RichText text={item.lesson.replace(/^[^:]+:\s*/, "Learned: ")} />
        </p>
      ) : null}
    </li>
  );
}

function AgentTimeline({ items, liveIndex }: { items: Step[]; liveIndex: number | null }) {
  const reduce = useReducedMotion();
  const liveId = liveIndex === null ? null : items[liveIndex]?.id ?? null;
  const [ready, setReady] = useState(liveId === null || reduce);

  useEffect(() => {
    if (liveId === null || reduce) {
      setReady(true);
      return;
    }
    setReady(false);
    const timer = window.setTimeout(() => setReady(true), 1200);
    return () => window.clearTimeout(timer);
  }, [liveId, reduce]);

  const [open, setOpen] = useState(true);
  const current = liveIndex === null ? null : items[liveIndex];
  const phaseText = (PHASES[current?.agent ?? "orchestrator"] ?? ["Working"])[0] ?? "Working";
  const active = liveIndex !== null && !ready && !reduce;

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="agent-activity">
      <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left" onClick={() => setOpen((value) => !value)} data-testid="agents-working" aria-expanded={open}>
        <span className="text-sm font-semibold">Agents working</span>
        <span className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          {items.length}
          <ChevronDown className={`size-4 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </span>
      </button>
      {active && current ? (
        <p className="px-3 pb-2 text-sm font-semibold text-primary" data-testid="agent-now">
          {agentName(current.agent)}: {phaseText}
        </p>
      ) : null}
      {open ? (
        <ol>
          {items.map((item, itemIndex) => {
            const live = active && itemIndex === liveIndex;
            return <StepRow key={item.id} item={live ? { ...item, body: "", lesson: undefined } : item} live={live} phaseText={phaseText} />;
          })}
        </ol>
      ) : null}
    </section>
  );
}

export function ChatStream({
  messages,
  render,
}: {
  messages: WorkMessage[];
  render: (message: WorkMessage, index: number) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const history = useRef<Set<string> | null>(null);
  const [shown, setShown] = useState<string[]>([]);
  const ids = messages.map((message) => message.id);
  if (history.current === null && ids.length > 0) history.current = new Set(ids);
  const nextId = history.current ? ids.find((id) => !history.current?.has(id) && !shown.includes(id)) ?? null : null;
  const signature = ids.join("\n");
  useEffect(() => {
    if (!signature || !history.current) return;
    if (reduce) {
      const every = signature.split("\n");
      setShown((current) => (current.length === every.length && every.every((id, index) => current[index] === id) ? current : every));
      return;
    }
    if (!nextId) return;
    const timer = window.setTimeout(() => {
      setShown((current) => (current.includes(nextId) ? current : [...current, nextId]));
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [signature, nextId, reduce]);
  const visible = messages.filter((message) => Boolean(history.current?.has(message.id) || shown.includes(message.id)));

  const nodes: ReactNode[] = [];
  let buffer: Step[] = [];
  const flush = (key: string) => {
    if (!buffer.length) return;
    const fresh = buffer.findIndex((item) => !history.current?.has(item.id));
    nodes.push(<AgentTimeline key={key} items={buffer} liveIndex={!reduce && fresh >= 0 ? buffer.length - 1 : null} />);
    buffer = [];
  };
  visible.forEach((message, index) => {
    if (message.kind === "lesson" && buffer.length) {
      const owner = lessonAgent(message.body);
      const target = [...buffer].reverse().find((item) => !owner || item.agent === owner) ?? buffer.at(-1);
      if (target) target.lesson = message.body;
      return;
    }
    if (isStep(message)) {
      buffer.push({ ...message });
      return;
    }
    flush(`work-${message.id}`);
    nodes.push(<div key={message.id}>{render(message, index)}</div>);
  });
  flush("work-end");
  return <>{nodes}</>;
}
