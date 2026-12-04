"use client";

import type { ReactNode } from "react";

export interface HarnessTool {
  name: string;
  does: string;
  access: "read" | "write";
  kind: "model-tool" | "server-step" | "gateway-allowlist";
  note: string;
}

export interface HarnessGuardrail {
  id: string;
  name: string;
  prevents: string;
  enforcedBy: string;
  where: string;
  status: "live" | "pipeline" | "none";
}

export interface HarnessConnection {
  name: string;
  use: string;
  sees: string;
  access: string;
}

export interface HarnessProfile {
  id: string;
  name: string;
  liveRole: "model" | "code" | "model-and-code";
  summary: string;
  model: string;
  liveChain: string[];
  rosterFallbacks: string[];
  escalation: string | null;
  why: string;
  fit: string;
  budgetUsd: number;
  runsIn: string[];
  prompt: { kind: "system" | "none"; text: string; source: string; note: string };
  tools: HarnessTool[];
  connections: string[];
  canDo: string[];
  cannotDo: string[];
  rules: string[];
  context: { receives: string; keeps: string; memory: string };
  decisions: string[];
  guardrails: string[];
}

export interface HarnessInfo {
  guardrails: HarnessGuardrail[];
  connections: HarnessConnection[];
  mcp: string;
  modelTools: string;
}

export const ROLE_LABEL: Record<HarnessProfile["liveRole"], string> = {
  model: "Model on Live",
  "model-and-code": "Model for chat, code for the rest",
  code: "Plain code on Live",
};

export const STATUS_LABEL: Record<HarnessGuardrail["status"], string> = {
  live: "Enforced on Live runs",
  pipeline: "In code, Gateway pipeline only",
  none: "Not implemented",
};

const KIND_LABEL: Record<HarnessTool["kind"], string> = {
  "model-tool": "Model tool",
  "server-step": "Server step",
  "gateway-allowlist": "Gateway allowlist",
};

export function StatusPill({ status }: { status: HarnessGuardrail["status"] }) {
  const tone = status === "live" ? "bg-[#e3f4ea] text-[#14663a]" : status === "pipeline" ? "bg-tint text-primary" : "bg-[#fdecec] text-[#9b1c1c]";
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{STATUS_LABEL[status]}</span>;
}

function Block({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4" data-testid={testId}>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <div className="mt-2 text-sm leading-6">{children}</div>
    </section>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export function GuardrailList({ items, onlyIds }: { items: HarnessGuardrail[]; onlyIds?: string[] }) {
  const rows = onlyIds ? items.filter((item) => onlyIds.includes(item.id)) : items;
  return (
    <ul className="flex flex-col gap-3" data-testid="guardrail-list">
      {rows.map((item) => (
        <li key={item.id} className="rounded-xl border border-border p-3 text-sm leading-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-foreground">{item.name}</p>
            <StatusPill status={item.status} />
          </div>
          <p className="mt-1"><span className="font-medium">Prevents:</span> {item.prevents}</p>
          <p className="mt-1"><span className="font-medium">How:</span> {item.enforcedBy}</p>
          <p className="mt-1 text-xs text-muted-foreground">Where: {item.where}</p>
        </li>
      ))}
    </ul>
  );
}

export function AgentHarness({ profile, guardrails, mcp, modelTools }: { profile: HarnessProfile; guardrails: HarnessGuardrail[]; mcp: string; modelTools: string }) {
  return (
    <div className="flex flex-col gap-3" data-testid="agent-harness">
      <p className="text-sm leading-6">{profile.summary}</p>
      <Block title="Model and why" testId="harness-model">
        <p><span className="font-medium">Primary:</span> {profile.model}</p>
        {profile.liveChain.length > 1 ? <p className="mt-1"><span className="font-medium">Live chain, in order:</span> {profile.liveChain.join(", then ")}</p> : null}
        {profile.escalation ? <p className="mt-1"><span className="font-medium">Repair escalation:</span> from the second repair, {profile.escalation} goes first.</p> : null}
        {profile.rosterFallbacks.length ? <p className="mt-1 text-muted-foreground">Roster fallbacks: {profile.rosterFallbacks.join(", ")}. Free models are skipped on Live runs.</p> : null}
        <p className="mt-2">{profile.why}</p>
        <p className="mt-1 text-muted-foreground">{profile.fit}</p>
        <p className="mt-1">Plan budget about ${profile.budgetUsd.toFixed(2)} of a Calendly run. {ROLE_LABEL[profile.liveRole]}.</p>
      </Block>
      <Block title="Where it runs" testId="harness-runs">
        <List items={profile.runsIn} />
      </Block>
      <Block title="System prompt, verbatim from the code" testId="harness-prompt">
        {profile.prompt.kind === "system" ? (
          <>
            <p className="text-xs text-muted-foreground">Source: {profile.prompt.source}</p>
            <pre className="mt-2 max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#142033] p-3 text-xs leading-5 text-white" tabIndex={0}>{profile.prompt.text}</pre>
            <p className="mt-2 text-muted-foreground">{profile.prompt.note}</p>
          </>
        ) : (
          <p>{profile.prompt.note}</p>
        )}
      </Block>
      <Block title="Tools" testId="harness-tools">
        <p className="mb-2 text-muted-foreground">{modelTools}</p>
        <ul className="flex flex-col gap-2">
          {profile.tools.map((tool) => (
            <li key={tool.name} className="rounded-xl border border-border p-3">
              <p className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                <code className="text-xs">{tool.name}</code>
                <span className="rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-primary">{KIND_LABEL[tool.kind]}</span>
                <span className="rounded-full bg-tint px-2 py-0.5 text-xs font-semibold text-primary">{tool.access === "write" ? "Write" : "Read"}</span>
              </p>
              <p className="mt-1">{tool.does}</p>
              <p className="mt-1 text-xs text-muted-foreground">{tool.note}</p>
            </li>
          ))}
        </ul>
      </Block>
      <Block title="Connections and MCP" testId="harness-connections">
        <p>{mcp}</p>
        <List items={profile.connections} />
      </Block>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Block title="Access: can do"><List items={profile.canDo} /></Block>
        <Block title="Access: cannot do"><List items={profile.cannotDo} /></Block>
      </div>
      <Block title="Rules it follows"><List items={profile.rules} /></Block>
      <Block title="Context and memory" testId="harness-context">
        <p><span className="font-medium">Receives:</span> {profile.context.receives}</p>
        <p className="mt-1"><span className="font-medium">Keeps:</span> {profile.context.keeps}</p>
        <p className="mt-1"><span className="font-medium">Memory:</span> {profile.context.memory}</p>
      </Block>
      <Block title="How it decides"><List items={profile.decisions} /></Block>
      <Block title="Guardrails that apply" testId="harness-guardrails">
        <GuardrailList items={guardrails} onlyIds={profile.guardrails} />
      </Block>
    </div>
  );
}
