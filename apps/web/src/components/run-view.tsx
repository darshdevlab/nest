"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

interface Step {
  id: string;
  agent: string;
  message: string;
  model: string | null;
}

interface RecordRow {
  user: string;
  licence: string;
  usage: number;
  lastActive: string;
  app?: string;
}

interface Run {
  id: string;
  integrationId: string;
  state: string;
  costUsd: number;
  error: string | null;
  simulated: boolean;
  steps: Step[];
  spec: { app?: string; host?: string; endpoints?: Array<{ method: string; path: string }> } | null;
  design: { trd?: string; hld?: string; lld?: string } | null;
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
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const body = await api<{ run: Run; audit: AuditRow[] }>(`/api/runs/${id}`);
        if (stop) return;
        setRun(body.run);
        setAudit(body.audit);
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

  async function decide(gate: "G1" | "G2", decision: "approve" | "reject") {
    setError(null);
    try {
      const next = await api<Run>(`/api/runs/${id}/approve`, {
        method: "POST",
        body: JSON.stringify({ gate, decision }),
      });
      setRun(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Approval failed.");
    }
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
    <div className="flex w-full max-w-[1040px] flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Run</p>
          <h2 className="text-2xl leading-8 font-semibold text-foreground" data-testid="run-state">
            {run.state}
          </h2>
          {run.simulated ? (
            <p className="text-sm text-muted-foreground">AI: simulated until key added</p>
          ) : null}
        </div>
        <p className="text-sm font-medium text-foreground" data-testid="cost-meter">
          {run.simulated ? "Simulated model cost " : "Model cost "}
          ${run.costUsd.toFixed(4)} of $5.00
        </p>
      </div>
      {run.error ? (
        <p className="text-sm text-error-text" role="alert">
          {run.error}
        </p>
      ) : null}
      {error ? <p className="text-sm text-error-text">{error}</p> : null}

      {run.state === "G1" ? (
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

      {run.state === "G2" ? (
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

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">Timeline</h3>
        {run.steps.length === 0 ? <p className="text-sm text-muted-foreground">No steps yet.</p> : null}
        <ol className="flex flex-col gap-2">
          {run.steps.map((step, index) => (
            <motion.li
              key={step.id}
              className="flex gap-3 text-sm text-foreground"
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: Math.min(index * 0.04, 0.4) }}
            >
              <span className="mt-1 size-2 shrink-0 rounded-full bg-primary" />
              <span>
                <span className="font-medium">{step.agent}</span>
                {step.model ? <span className="text-muted-foreground"> · {step.model}</span> : null}
                <span className="text-muted-foreground"> — {step.message}</span>
              </span>
            </motion.li>
          ))}
        </ol>
      </Card>

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">Sandbox</h3>
        {run.sandbox?.logs?.length ? (
          <pre className="overflow-x-auto text-xs text-muted-foreground">{run.sandbox.logs.join("\n")}</pre>
        ) : (
          <p className="text-sm text-muted-foreground">No sandbox result yet.</p>
        )}
      </Card>

      <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-base font-semibold">QA report</h3>
        <p className="text-sm text-muted-foreground">{qa?.message ?? "QA has not reviewed this run."}</p>
      </Card>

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
  );
}
