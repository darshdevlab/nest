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
      <p className="break-words text-sm leading-6 text-foreground [overflow-wrap:anywhere]">
        <RichText text={item.body} />
      </p>
      {item.lesson ? (
        <p className="w-fit max-w-full rounded-full bg-tint px-2 py-1 text-xs font-semibold text-primary" data-testid="lesson-chip">
          <RichText text={item.lesson.replace(/^[^:]+:\s*/, "Learned: ")} />
        </p>
      ) : null}
    </li>
  );
}

function AgentTimeline({ items, animate }: { items: Step[]; animate: boolean }) {
  const reduce = useReducedMotion();
  const play = animate && !reduce;
  const [index, setIndex] = useState(play ? 0 : items.length);
  const [phase, setPhase] = useState(0);
  const [chars, setChars] = useState(play ? 0 : 10_000);
  const [handoff, setHandoff] = useState<string | null>(null);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (!play) {
      setIndex(items.length);
      return;
    }
    if (index >= items.length) return;
    if (handoff) {
      const timer = window.setTimeout(() => setHandoff(null), 700);
      return () => window.clearTimeout(timer);
    }
    const agent = items[index]?.agent ?? "orchestrator";
    const phases = PHASES[agent] ?? ["Working"];
    if (phase < phases.length) {
      const timer = window.setTimeout(() => setPhase((value) => value + 1), 1100);
      return () => window.clearTimeout(timer);
    }
    const text = items[index]?.body ?? "";
    if (chars < text.length) {
      const timer = window.setTimeout(() => setChars((value) => Math.min(text.length, value + 3)), 28);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      const next = items[index + 1];
      if (next && next.agent !== items[index]?.agent) setHandoff(agentName(next.agent));
      setIndex((value) => value + 1);
      setPhase(0);
      setChars(0);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [play, index, phase, chars, handoff, items]);

  const current = items[Math.min(index, Math.max(items.length - 1, 0))];
  const agent = current?.agent ?? "orchestrator";
  const phases = PHASES[agent] ?? ["Working"];
  const phaseText = phases[Math.min(phase, phases.length - 1)] ?? "Working";
  const active = play && index < items.length;
  const shown = items.map((item, itemIndex) => {
    if (!active || itemIndex !== index) return item;
    return { ...item, body: item.body.slice(0, chars) };
  });

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="agent-activity">
      <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left" onClick={() => setOpen((value) => !value)} data-testid="agents-working" aria-expanded={open}>
        <span className="text-sm font-semibold">Agents working</span>
        <span className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
          {items.length}
          <ChevronDown className={`size-4 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </span>
      </button>
      {active ? (
        <p className="px-3 pb-2 text-sm font-semibold text-primary" data-testid="agent-now">
          {agentName(agent)}: {handoff ? `Handing off to ${handoff}` : phaseText}
        </p>
      ) : null}
      {handoff ? <p className="agent-handoff px-3 pb-2 text-xs font-semibold text-muted-foreground" data-testid="agent-handoff">Handing off to {handoff}</p> : null}
      {open ? (
        <ol>
          {shown.map((item, itemIndex) => {
            const live = active && itemIndex === index;
            if (!live && itemIndex > index) return null;
            return <StepRow key={item.id} item={item} live={live} phaseText={phaseText} />;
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
  const [limit, setLimit] = useState(reduce ? messages.length : 0);
  useEffect(() => {
    if (reduce) {
      setLimit(messages.length);
      return;
    }
    if (limit >= messages.length) return;
    const timer = window.setTimeout(() => setLimit((value) => Math.min(messages.length, value + 1)), 1800);
    return () => window.clearTimeout(timer);
  }, [reduce, limit, messages.length]);
  const visible = messages.slice(0, reduce ? messages.length : Math.max(limit, messages.length ? 1 : 0));
  const known = useRef(new Set<string>());
  known.current = new Set(visible.slice(0, -1).map((message) => message.id));

  const nodes: ReactNode[] = [];
  let buffer: Step[] = [];
  const flush = (key: string) => {
    if (!buffer.length) return;
    const animate = !reduce && buffer.some((item) => !known.current.has(item.id));
    nodes.push(<AgentTimeline key={key} items={buffer} animate={animate} />);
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
