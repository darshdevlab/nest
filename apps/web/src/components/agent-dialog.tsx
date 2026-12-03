"use client";

import { useEffect, useState } from "react";
import { AgentPortrait } from "@/components/agent-portrait";
import { SelectField } from "@/components/select-field";
import { api } from "@/lib/api";

const context: Record<string, { reads: string; infra: string; approves: string; criteria: string }> = {
  orchestrator: {
    reads: "The chat, the plan, spend, and each agent's handoff.",
    infra: "Calls OpenRouter through the Tool Gateway and starts Workflow when a gate needs a person.",
    approves: "Nothing on its own. It asks you when the review policy or the spend cap says so.",
    criteria: "The brief is complete, spend is under the cap, and the last agent handed work back.",
  },
  "doc-reader": {
    reads: "The docs URL, pasted text, or uploaded file.",
    infra: "Reads through the Tool Gateway. It does not call the vendor API.",
    approves: "Nothing. It reports auth, endpoints, and pagination to the Orchestrator.",
    criteria: "The source names a host, a method, and how pages continue.",
  },
  architect: {
    reads: "The Doc Reader notes and the brief.",
    infra: "Writes the TRD, HLD, and LLD that the rest of the run follows.",
    approves: "The TRD, HLD, and LLD before development starts.",
    criteria: "Read only, GET only, a named host, pagination, and a person in the loop when review is on.",
  },
  developer: {
    reads: "The approved TRD, HLD, and LLD.",
    infra: "Writes the client. Live calls go through the Sandbox and the Tool Gateway.",
    approves: "Nothing. It hands the client to the Tester.",
    criteria: "Typed client, auth from the gateway, pagination, retries, and redacted logs.",
  },
  tester: {
    reads: "The client and the sandbox result.",
    infra: "Runs GET calls in the Vercel Sandbox.",
    approves: "Nothing. It reports pass or fail to the Orchestrator.",
    criteria: "Page 1 and page 2 both return, and the rows match the spec.",
  },
  qa: {
    reads: "The diff and the sandbox proof.",
    infra: "Reviews before GitHub sees a pull request.",
    approves: "The diff, when it is read only and has no secret.",
    criteria: "No write calls, no secret in the patch, pagination present.",
  },
  devops: {
    reads: "The QA result and the GitHub token on the server.",
    infra: "Opens the pull request on GitHub and records the commit.",
    approves: "The release step after you approve the merge.",
    criteria: "A real GitHub URL, green checks, and your approval.",
  },
  monitor: {
    reads: "Sync history in Neon.",
    infra: "Reads Neon after Vercel Functions run the sync.",
    approves: "Nothing. It reports health to the Orchestrator.",
    criteria: "The last sync succeeded and the error rate stayed low.",
  },
};

interface Profile {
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
  const notes = context[agent.id] ?? context.orchestrator;

  useEffect(() => {
    api<Profile>(`/api/agents/${agent.id}`).then(setProfile).catch(() => setProfile({ memories: [], lessons: [], decisions: [] }));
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
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-card p-5 text-foreground shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AgentPortrait agentId={agent.id} size="card" />
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold">{agent.name}</h2>
              <p className="truncate text-sm text-muted-foreground">{agent.model}</p>
            </div>
          </div>
          <button type="button" className="rounded-full bg-[#142033] px-3 py-1.5 text-sm font-semibold text-white" onClick={onClose} data-testid="agent-close">
            Close
          </button>
        </div>
        <section className="mt-4">
          <h3 className="text-sm font-semibold">Model and why</h3>
          <p className="mt-1 text-sm leading-6">{agent.why}</p>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{agent.fit}</p>
        </section>
        <section className="mt-4">
          <h3 className="text-sm font-semibold">Context</h3>
          <p className="mt-1 text-sm leading-6">Reads: {notes.reads}</p>
          <p className="mt-1 text-sm leading-6">Infra: {notes.infra}</p>
          <p className="mt-1 text-sm leading-6">Can approve: {notes.approves}</p>
          <p className="mt-1 text-sm leading-6">Criteria: {notes.criteria}</p>
        </section>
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
