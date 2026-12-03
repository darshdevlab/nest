"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AgentPortrait } from "@/components/agent-portrait";
import { api } from "@/lib/api";

interface Agent {
  id: string;
  name: string;
  model: string;
  fallbacks: string[];
  responsibility: string;
  why: string;
  fit: string;
  budgetUsd: number;
  tools: string;
}

interface Memory {
  id: string;
  body: string;
  integrationId: string | null;
  createdAt: string;
}

interface Lesson {
  id: string;
  problem: string;
  fix: string;
  rule: string;
}

interface Decision {
  id: string;
  decision: string;
  reason: string;
  runId: string | null;
}

export function AgentProfile({ id }: { id: string }) {
  const [agent, setAgent] = useState<Agent | null>(null);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);

  useEffect(() => {
    api<Agent[]>("/api/agents").then((rows) => setAgent(rows.find((item) => item.id === id) ?? null));
    api<{ memories: Memory[]; lessons: Lesson[]; decisions: Decision[] }>(`/api/agents/${id}`).then((body) => {
      setMemories(body.memories);
      setLessons(body.lessons);
      setDecisions(body.decisions);
    });
  }, [id]);

  if (!agent) return <div className="h-40 animate-pulse rounded-2xl bg-muted" />;

  return (
    <div className="flex w-full flex-col gap-4" data-testid="agent-profile">
      <Link href="/army" className="text-sm font-semibold text-primary">
        Back to Agent Army
      </Link>
      <div className="flex items-center gap-4">
        <AgentPortrait agentId={agent.id} size="card" />
        <div>
          <h2 className="text-2xl font-semibold">{agent.name}</h2>
          <p className="text-sm text-muted-foreground">{agent.responsibility}</p>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-4">
          <h3 className="font-semibold">Model</h3>
          <p className="mt-2 text-sm">{agent.model}</p>
          <p className="mt-2 text-sm text-muted-foreground">{agent.why}</p>
          <p className="mt-2 text-sm text-muted-foreground">{agent.fit}</p>
          <p className="mt-2 text-sm">About ${agent.budgetUsd.toFixed(2)} of the per-run cap.</p>
          <p className="mt-2 text-sm text-muted-foreground">Free fallback: {agent.fallbacks.at(-1)}</p>
          <p className="mt-2 text-sm">Tools: {agent.tools === "none" ? "none" : "Tool Gateway"}</p>
        </section>
        <section className="rounded-2xl border border-border bg-card p-4">
          <h3 className="font-semibold">Memory</h3>
          <p className="mt-2 text-sm text-muted-foreground">Stored in Neon tables agent_memories, agent_lessons, and agent_decisions. Kept with the account.</p>
          {memories.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No memories yet.</p> : null}
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {memories.slice(-6).map((memory) => (
              <li key={memory.id}>{memory.body}</li>
            ))}
          </ul>
        </section>
        <section className="rounded-2xl border border-border bg-card p-4" data-testid="agent-lessons">
          <h3 className="font-semibold">Lessons</h3>
          {lessons.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Lessons appear after a miss, a reject, or a correction.</p> : null}
          <ul className="mt-3 flex flex-col gap-3 text-sm">
            {lessons.map((lesson) => (
              <li key={lesson.id}>
                <p>{lesson.rule}</p>
                <p className="text-muted-foreground">{lesson.problem} {lesson.fix}</p>
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-2xl border border-border bg-card p-4">
          <h3 className="font-semibold">Decisions</h3>
          {decisions.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Decisions show up as the agent works.</p> : null}
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {decisions.map((decision) => (
              <li key={decision.id}>
                {decision.decision}. {decision.reason}
                {decision.runId ? <span className="block text-xs text-muted-foreground">Run {decision.runId.slice(0, 8)}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
