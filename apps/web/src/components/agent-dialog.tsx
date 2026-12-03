"use client";

import { useEffect, useState } from "react";
import { AgentPortrait } from "@/components/agent-portrait";
import { SelectField } from "@/components/select-field";
import { AgentHarness, ROLE_LABEL, type HarnessInfo, type HarnessProfile } from "@/components/agent-harness";
import { api } from "@/lib/api";

interface Profile {
  profile?: HarnessProfile | null;
  memories: Array<{ id: string; body: string; integrationId: string | null }>;
  lessons: Array<{ id: string; problem: string; fix: string; integrationId: string | null }>;
  decisions: Array<{ id: string; decision: string; reason: string; integrationId: string | null }>;
}

export function AgentDialog({
  agent,
  onClose,
}: {
  agent: { id: string; name: string; model: string; why?: string; fit?: string; responsibility: string };
  onClose: () => void;
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [integrations, setIntegrations] = useState<Array<{ id: string; app: string; name?: string }>>([]);
  const [tab, setTab] = useState<"overall" | "integration">("overall");
  const [integrationId, setIntegrationId] = useState("");
  const [harness, setHarness] = useState<HarnessInfo | null>(null);

  useEffect(() => {
    api<Profile>(`/api/agents/${agent.id}`).then(setProfile).catch(() => setProfile({ memories: [], lessons: [], decisions: [] }));
    api<HarnessInfo>("/api/agents/harness").then(setHarness).catch(() => setHarness(null));
    api<Array<{ id: string; app: string; name?: string }>>("/api/integrations").then(setIntegrations).catch(() => setIntegrations([]));
  }, [agent.id]);

  const match = (id: string | null) => tab === "overall" || id === integrationId;
  const memories = (profile?.memories ?? []).filter((row) => match(row.integrationId));
  const lessons = (profile?.lessons ?? []).filter((row) => match(row.integrationId));
  const decisions = (profile?.decisions ?? []).filter((row) => match(row.integrationId));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142033]/50 p-4" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={agent.name}
        data-testid="agent-modal"
        className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-card p-5 text-foreground shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AgentPortrait agentId={agent.id} size="card" />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">{agent.name}</h2>
              <p className="truncate text-sm text-muted-foreground">{agent.model}</p>
              {profile?.profile ? <p className="truncate text-xs text-primary">{ROLE_LABEL[profile.profile.liveRole]}</p> : null}
            </div>
          </div>
          <button type="button" className="rounded-full bg-[#142033] px-3 py-1.5 text-sm font-semibold text-white" onClick={onClose} data-testid="agent-close">
            Close
          </button>
        </div>
        <div className="mt-4">
          {profile?.profile && harness ? (
            <AgentHarness profile={profile.profile} guardrails={harness.guardrails} mcp={harness.mcp} modelTools={harness.modelTools} />
          ) : (
            <section>
              <h3 className="text-sm font-semibold">Model and why</h3>
              <p className="mt-1 text-sm leading-6">{agent.why}</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{agent.fit}</p>
            </section>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className={`rounded-full px-3 py-1 text-sm font-semibold ${tab === "overall" ? "bg-primary text-white" : "bg-tint"}`} onClick={() => setTab("overall")}>
            Overall
          </button>
          <button type="button" className={`rounded-full px-3 py-1 text-sm font-semibold ${tab === "integration" ? "bg-primary text-white" : "bg-tint"}`} onClick={() => setTab("integration")}>
            Per integration
          </button>
          {tab === "integration" ? (
            <SelectField aria-label="Integration" value={integrationId} onChange={(event) => setIntegrationId(event.target.value)} data-testid="agent-integration">
              <option value="">Choose an integration</option>
              {integrations.map((row) => (
                <option key={row.id} value={row.id}>{row.name || row.app}</option>
              ))}
            </SelectField>
          ) : null}
        </div>
        <section className="mt-4">
          <h3 className="text-sm font-semibold">Memory</h3>
          {memories.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No memory yet.</p> : memories.map((row) => <p key={row.id} className="mt-1 text-sm">{row.body}</p>)}
        </section>
        <section className="mt-4">
          <h3 className="text-sm font-semibold">Decisions</h3>
          {decisions.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No decisions yet.</p> : decisions.map((row) => <p key={row.id} className="mt-1 text-sm">{row.decision}. {row.reason}</p>)}
        </section>
        <section className="mt-4">
          <h3 className="text-sm font-semibold">Lessons</h3>
          {lessons.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">No lessons yet.</p> : lessons.map((row) => <p key={row.id} className="mt-1 text-sm">{row.problem} {row.fix}</p>)}
        </section>
      </div>
    </div>
  );
}
