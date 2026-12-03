"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { AgentPortrait } from "@/components/agent-portrait";

interface WorkMessage {
  id: string;
  role: "user" | "agent";
  agent: string | null;
  body: string;
  kind?: string;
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

function isWork(message: WorkMessage) {
  return message.role === "agent" && (message.kind === "activity" || message.kind === "handoff");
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

function AgentTimeline({ items, animate }: { items: WorkMessage[]; animate: boolean }) {
  const reduce = useReducedMotion();
  const play = animate && !reduce;
  const [index, setIndex] = useState(play ? 0 : items.length);
  const [phase, setPhase] = useState(0);
  const [chars, setChars] = useState(play ? 0 : 10_000);
  const [handoff, setHandoff] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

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
      if (next && next.agent !== items[index]?.agent) setHandoff(NAMES[next.agent ?? ""] ?? next.agent ?? "the next agent");
      setIndex((value) => value + 1);
      setPhase(0);
      setChars(0);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [play, index, phase, chars, handoff, items]);

  const current = items[Math.min(index, items.length - 1)];
  const agent = current?.agent ?? "orchestrator";
  const phases = PHASES[agent] ?? ["Working"];
  const phaseText = phases[Math.min(phase, phases.length - 1)] ?? "Working";
  const active = play && index < items.length;

  return (
    <div className="flex flex-col gap-2" data-testid="agent-activity">
      {active ? (
        <p className="text-sm font-semibold text-primary" data-testid="agent-now">
          {NAMES[agent] ?? agent}: {handoff ? `Handing off to ${handoff}` : phaseText}
        </p>
      ) : null}
      {handoff ? (
        <p className="agent-handoff text-xs font-semibold text-muted-foreground" data-testid="agent-handoff">
          Handing off to {handoff}
        </p>
      ) : null}
      <ol className="flex flex-col gap-2">
        {items.map((item, itemIndex) => {
          const done = itemIndex < index;
          const live = active && itemIndex === index;
          const name = NAMES[item.agent ?? ""] ?? item.agent ?? "Agent";
          if (done && open !== item.id) {
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 text-left text-sm text-muted-foreground"
                  onClick={() => setOpen(item.id)}
                >
                  <Check className="size-4 text-primary" aria-hidden="true" data-testid="agent-check" />
                  <span className="font-semibold text-foreground">{name}</span>
                  <span className="text-xs font-semibold text-primary">
                    {item.agent === "orchestrator" ? "Handoff from the Orchestrator" : "Handoff to the Orchestrator"}
                  </span>
                  <span className="truncate">{item.body}</span>
                </button>
              </li>
            );
          }
          if (!done && !live) return null;
          const shown = live ? item.body.slice(0, chars) : item.body;
          return (
            <li key={item.id} className={live ? "agent-handoff" : undefined}>
              <article className="flex gap-3 rounded-2xl border border-border bg-card px-4 py-3">
                <span className={live ? "agent-thinking" : undefined} data-testid={live ? "agent-thinking" : undefined}>
                  <AgentPortrait agentId={item.agent ?? "orchestrator"} size="step" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {name}
                    {live ? <span className="agent-dots ml-2" aria-hidden="true"><i /><i /><i /></span> : null}
                  </p>
                  {live ? <p className="text-xs font-semibold text-primary">{phaseText}</p> : null}
                  <p className="text-sm text-muted-foreground">{shown}</p>
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function ChatStream({
  messages,
  render,
}: {
  messages: WorkMessage[];
  render: (message: WorkMessage, index: number) => ReactNode;
}) {
  const known = useRef(new Set<string>());
  const booted = useRef(false);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (booted.current || messages.length === 0) return;
    for (const message of messages) known.current.add(message.id);
    booted.current = true;
    setTick((value) => value + 1);
  }, [messages]);

  const nodes: ReactNode[] = [];
  let buffer: WorkMessage[] = [];
  const flush = (key: string) => {
    if (!buffer.length) return;
    const animate = buffer.some((item) => !known.current.has(item.id));
    nodes.push(<AgentTimeline key={key} items={buffer} animate={animate} />);
    buffer = [];
  };
  messages.forEach((message, index) => {
    if (isWork(message)) {
      buffer.push(message);
      return;
    }
    flush(`work-${message.id}`);
    nodes.push(<div key={message.id}>{render(message, index)}</div>);
  });
  flush("work-end");
  return <>{nodes}</>;
}
