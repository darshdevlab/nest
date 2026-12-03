"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { AgentPortrait } from "@/components/agent-portrait";
import { RunChat, type ChatMessage } from "@/components/run-chat";
import { RunPanels, type FlowProduct } from "@/components/run-panels";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { runLabel } from "@/lib/run-label";
import { CALENDLY_RUN_ESTIMATE, ROSTER } from "@nest/agents/roster";

interface Step {
  id: string;
  agent: string;
  message: string;
  model: string | null;
}

function modelLabel(agent: string, model: string | null): string | null {
  const roster = ROSTER.find((item) => item.id === agent);
  if (model === "simulated" || model === "mock") {
    return roster ? `${roster.model} · simulated` : model;
  }
  return model || roster?.model || null;
}

interface RecordRow {
  user: string;
  licence: string;
  usage: number;
  lastActive: string;
  app?: string;
}

interface Gate {
  id: string;
  name: string;
  status: "pass" | "fail";
  why: string;
  evidence: string;
}

interface SimFile {
  name: string;
  body: string;
}

interface Run {
  id: string;
  integrationId: string;
  state: string;
  scenario?: string;
  costUsd: number;
  error: string | null;
  simulated: boolean;
  steps: Step[];
  spec: { app?: string; host?: string; endpoints?: Array<{ method: string; path: string }> } | null;
  design: { trd?: string; hld?: string; lld?: string } | null;
  plan: { files?: SimFile[]; gates?: Gate[] } | null;
  product: FlowProduct | null;
  sandbox: { ok?: boolean; logs?: string[]; reason?: string } | null;
  records: RecordRow[];
}

interface AuditRow {
  id: string;
  agent: string;
  decision: string;
  hash: string;
}

const settled = new Set(["MONITOR", "HALTED", "NEEDS_HUMAN"]);

export function RunView({ id }: { id: string }) {
  const [run, setRun] = useState<Run | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(1);
  const revision = useRef(0);

  useEffect(() => {
    let stop = false;
    async function tick() {
      const seen = revision.current;
      try {
        const body = await api<{ run: Run; audit: AuditRow[]; messages: ChatMessage[] }>(`/api/runs/${id}`);
        if (stop || seen !== revision.current) return;
        setRun(body.run);
        setAudit(body.audit);
        setMessages(body.messages);
        if (!settled.has(body.run.state)) window.setTimeout(() => void tick(), 1500);
      } catch (reason) {
        if (!stop) setError(reason instanceof Error ? reason.message : "Run failed.");
      }
    }
    void tick();
    return () => {
      stop = true;
    };
  }, [id]);

  const runId = run?.id ?? "";
  const stepCount = run?.steps.length ?? 0;
  const revealed = useRef(0);
  useEffect(() => {
    if (!runId) return;
    if (revealed.current > 1 && revealed.current < stepCount) {
      revealed.current = stepCount;
      setShown(stepCount);
      return;
    }
    if (revealed.current >= stepCount) return;
    setShown(1);
    if (stepCount <= 1) {
      revealed.current = stepCount;
      return;
    }
    const timer = window.setInterval(() => {
      setShown((count) => {
        const next = count >= stepCount ? count : count + 1;
        revealed.current = next;
        return next;
      });
    }, 380);
    return () => window.clearInterval(timer);
  }, [runId, stepCount]);

  async function decide(gate: "G1" | "G2", decision: "approve" | "reject") {
    setError(null);
    revision.current += 1;
    const seen = revision.current;
    try {
      await api<Run>(`/api/runs/${id}/approve`, {
        method: "POST",
        body: JSON.stringify({ gate, decision }),
      });
      const detail = await api<{ run: Run; audit: AuditRow[]; messages: ChatMessage[] }>(`/api/runs/${id}`);
      if (seen !== revision.current) return;
      setRun(detail.run);
      setAudit(detail.audit);
      setMessages(detail.messages);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Approval failed.");
    }
  }

  async function productAction(action: "approve-plan" | "request-changes" | "approve-merge" | "approve-promote" | "reject", note?: string) {
    setError(null);
    revision.current += 1;
    const seen = revision.current;
    try {
      await api(`/api/runs/${id}/product`, {
        method: "POST",
        body: JSON.stringify({ action, note }),
      });
      const detail = await api<{ run: Run; audit: AuditRow[]; messages: ChatMessage[] }>(`/api/runs/${id}`);
      if (seen !== revision.current) return;
      setRun(detail.run);
      setAudit(detail.audit);
      setMessages(detail.messages);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the run.");
    }
  }

  async function send(text: string) {
    setError(null);
    revision.current += 1;
    const seen = revision.current;
    const body = await api<{ run: Run; messages: ChatMessage[] }>(`/api/runs/${id}/chat`, {
      method: "POST",
      body: JSON.stringify({ text }),
    });
    if (seen !== revision.current) return;
    setRun(body.run);
    setMessages(body.messages);
  }

  async function resume() {
    setError(null);
    try {
      const next = await api<Run>(`/api/runs/${id}/continue`, { method: "POST", body: "{}" });
      setRun(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not continue.");
    }
  }

  if (!run) {
    return <p className="text-sm text-muted-foreground">{error ?? "Loading the run."}</p>;
  }

  const qa = [...run.steps].reverse().find((step) => step.agent === "qa");

  return (
    <div className="flex w-full max-w-[1200px] flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Run</p>
          <h2 className="text-2xl leading-8 font-semibold text-foreground" data-testid="run-state">
            {runLabel(run.state)}
          </h2>
          {run.simulated ? (
            <p className="text-sm text-muted-foreground">AI: simulated until key added</p>
          ) : null}
        </div>
        <div className="text-right">
          <p className="text-sm font-medium text-foreground" data-testid="cost-meter">
            {run.simulated ? "Simulated model cost " : "Model cost "}
            ${run.costUsd.toFixed(4)} of $5.00
          </p>
          <p className="text-xs text-muted-foreground" data-testid="run-cost-estimate">
            {CALENDLY_RUN_ESTIMATE}
          </p>
        </div>
      </div>
      {run.error ? (
        <p className="text-sm text-error-text" role="alert">
          {run.error}
        </p>
      ) : null}
      {error ? <p className="text-sm text-error-text">{error}</p> : null}

      {run.product ? (
        <RunPanels
          product={run.product}
          files={run.plan?.files ?? []}
          simulated={run.simulated}
          onProduct={(action, note) => void productAction(action, note)}
        />
      ) : null}
      {run.product ? (
        <Link href={`/integrations/${run.integrationId}`} className="text-sm font-semibold text-primary">
          Open the integration
        </Link>
      ) : null}

      {run.state === "G1" && !run.product ? (
        <Card className="gap-4 rounded-[12px] border border-border px-4 py-4 ring-0">
          <h3 className="text-base font-semibold">Spec review</h3>
          <p className="text-sm text-muted-foreground">
            {run.spec?.app} · {run.spec?.host}
          </p>
          <ul className="text-sm text-foreground">
            {(run.spec?.endpoints ?? []).map((endpoint) => (
              <li key={endpoint.path}>
                {endpoint.method} {endpoint.path}
              </li>
            ))}
          </ul>
          {run.design ? (
            <div className="flex flex-col gap-2 text-sm text-muted-foreground">
              <p>{run.design.trd}</p>
              <p>{run.design.hld}</p>
              <p>{run.design.lld}</p>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" data-testid="approve-g1" onClick={() => void decide("G1", "approve")}>
              Approve spec
            </Button>
            <Button type="button" variant="outline" onClick={() => void decide("G1", "reject")}>
              Reject spec
            </Button>
          </div>
        </Card>
      ) : null}

      {run.state === "G2" && !run.product ? (
        <Card className="gap-4 rounded-[12px] border border-border px-4 py-4 ring-0">
          <h3 className="text-base font-semibold">Promote to production</h3>
          <p className="text-sm text-muted-foreground">{qa?.message ?? "QA has not written a note."}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" data-testid="approve-g2" onClick={() => void decide("G2", "approve")}>
              Approve promotion
            </Button>
            <Button type="button" variant="outline" data-testid="reject-g2" onClick={() => void decide("G2", "reject")}>
              Reject
            </Button>
          </div>
        </Card>
      ) : null}

      {run.state === "NEEDS_TOKEN" ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
          <p className="text-sm text-foreground">Add the customer API token in Settings, then continue.</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/settings" className="text-sm font-semibold text-primary">
              Open settings
            </Link>
            <Button type="button" data-testid="continue-run" onClick={() => void resume()}>
              Continue
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="order-2 flex flex-col gap-6 lg:order-1">
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">Timeline</h3>
        {run.steps.length === 0 ? <p className="text-sm text-muted-foreground">No steps yet.</p> : null}
        <ol className="flex flex-col gap-2" data-testid="run-timeline">
          {run.steps.slice(0, shown).map((step, index) => (
            <motion.li
              key={step.id}
              className="flex items-start gap-3 text-sm text-foreground"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: Math.min(index * 0.04, 0.4) }}
            >
              <AgentPortrait agentId={step.agent} size="step" />
              <span>
                <span className="font-medium">{step.agent}</span>
                {modelLabel(step.agent, step.model) ? (
                  <span className="text-muted-foreground"> · {modelLabel(step.agent, step.model)}</span>
                ) : null}
                <span className="text-muted-foreground">: {step.message}</span>
              </span>
            </motion.li>
          ))}
        </ol>
      </Card>

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0" data-testid="guardrails">
        <h3 className="text-base font-semibold">Guardrails</h3>
        {(run.plan?.gates ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Gates appear as the run checks them.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {run.plan?.gates?.map((gate) => (
              <li key={gate.id} data-testid={`guardrail-${gate.id}`} className="rounded-xl bg-tint/60 px-3 py-3">
                <p className="text-sm font-semibold text-foreground">
                  {gate.name}: {gate.status === "pass" ? "Passed" : "Needs a person"}
                </p>
                <p className="text-sm text-muted-foreground">{gate.why}</p>
                <p className="text-xs text-muted-foreground">Evidence: {gate.evidence}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {!run.product && (run.plan?.files ?? []).length > 0 ? (
        <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
          <h3 className="text-base font-semibold">Generated client</h3>
          <p className="text-sm text-muted-foreground">Simulated output. The shape matches a real run.</p>
          {run.plan?.files?.map((file) => (
            <div key={file.name}>
              <p className="text-xs font-semibold text-primary">{file.name}</p>
              <pre className="overflow-x-auto text-xs text-muted-foreground">{file.body}</pre>
            </div>
          ))}
        </Card>
      ) : null}

      {run.product ? null : (
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">Sandbox</h3>
        {run.sandbox?.logs?.length ? (
          <pre className="overflow-x-auto text-xs text-muted-foreground">{run.sandbox.logs.join("\n")}</pre>
        ) : (
          <p className="text-sm text-muted-foreground">No sandbox result yet.</p>
        )}
      </Card>
      )}

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">QA report</h3>
        <p className="text-sm text-muted-foreground">{qa?.message ?? "QA has not reviewed this run."}</p>
      </Card>

      {run.product ? null : (
      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">Records from this run</h3>
        {run.records.length === 0 ? (
          <p className="text-sm text-muted-foreground">No rows. Nest only stores what the customer API returns.</p>
        ) : (
          <ul className="text-sm">
            {run.records.map((record) => (
              <li key={record.user} data-testid="record-user">
                {record.user} · {record.licence} · {record.usage} · {record.lastActive}
              </li>
            ))}
          </ul>
        )}
        <Link href={`/integrations/${run.integrationId}`} className="text-sm font-semibold text-primary">
          Open the integration
        </Link>
      </Card>
      )}

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">Audit trail</h3>
        {audit.length === 0 ? <p className="text-sm text-muted-foreground">No audit events yet.</p> : null}
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {audit.map((event) => (
            <li key={event.id}>
              {event.agent} · {event.decision} · {event.hash.slice(0, 12)}
            </li>
          ))}
        </ul>
      </Card>
      </div>
      <div className="order-1 lg:order-2">
        <RunChat messages={messages} state={run.state} onSend={send} onDecide={(gate, decision) => void decide(gate, decision)} />
      </div>
      </div>
    </div>
  );
}
