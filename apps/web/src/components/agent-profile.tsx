"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AgentPortrait } from "@/components/agent-portrait";
import { AgentHarness, type HarnessInfo, type HarnessProfile } from "@/components/agent-harness";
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
  const [profile, setProfile] = useState<HarnessProfile | null>(null);
  const [harness, setHarness] = useState<HarnessInfo | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let live = true;
    setLoaded(false);
    void Promise.allSettled([
      api<Agent[]>("/api/agents"),
      api<HarnessInfo>("/api/agents/harness"),
      api<{ memories: Memory[]; lessons: Lesson[]; decisions: Decision[]; profile?: HarnessProfile | null }>(`/api/agents/${id}`),
    ]).then(([agents, info, body]) => {
      if (!live) return;
      if (agents.status === "fulfilled") setAgent(agents.value.find((item) => item.id === id) ?? null);
      setHarness(info.status === "fulfilled" ? info.value : null);
      if (body.status === "fulfilled") {
        setProfile(body.value.profile ?? null);
        setMemories(body.value.memories);
        setLessons(body.value.lessons);
        setDecisions(body.value.decisions);
      }
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [id]);

  if (loaded && !agent) return <p className="text-sm text-muted-foreground">This agent could not be loaded.</p>;
  if (!agent || !loaded) return <div className="h-40 animate-pulse rounded-2xl bg-muted" />;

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
      {profile && harness ? <AgentHarness profile={profile} guardrails={harness.guardrails} mcp={harness.mcp} modelTools={harness.modelTools} /> : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
