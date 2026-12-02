"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

interface Step {
  id: string;
  agent: string;
  message: string;
  model: string | null;
}

interface Run {
  id: string;
  integrationId: string;
  state: string;
  scenario: string;
  costUsd: number;
  error: string | null;
  steps: Step[];
  sandbox: { ok?: boolean; logs?: string[]; reason?: string } | null;
  records: Array<{ user: string; licence: string; usage: number; lastActive: string }>;
}

const paused = new Set(["G1", "G2", "HALTED", "MONITOR", "NEEDS_HUMAN"]);

export function RunView({ id }: { id: string }) {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    async function tick() {
      try {
        const body = await api<{ run: Run }>(`/api/runs/${id}/advance`, { method: "POST", body: "{}" });
        if (stop) return;
        setRun(body.run);
        if (!paused.has(body.run.state)) void tick();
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
      const body = await api<{ run: Run }>(`/api/runs/${id}/approve`, {
        method: "POST",
        body: JSON.stringify({ gate, decision }),
      });
      setRun(body.run);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Approval failed.");
    }
  }

  if (!run) {
    return <p className="text-sm text-muted-foreground">{error ?? "Agents are working."}</p>;
  }

  return (
    <div className="flex w-full max-w-[1040px] flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Run</p>
          <h2 className="text-2xl leading-8 font-semibold text-foreground" data-testid="run-state">
            {run.state}
          </h2>
          <p className="text-sm text-muted-foreground">Scenario {run.scenario}</p>
        </div>
        <p className="text-sm font-medium text-foreground" data-testid="cost-meter">
          ${run.costUsd.toFixed(4)} of $5.00
        </p>
      </div>

      {run.error ? (
        <p className="text-sm text-error-text" role="alert">
          {run.error}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-error-text" role="alert">
          {error}
        </p>
      ) : null}

      <Card className="gap-0 rounded-[12px] border border-border px-4 py-4 ring-0">
        <h3 className="text-sm font-semibold text-foreground">Timeline</h3>
        <ol className="mt-3 flex flex-col gap-3">
          {run.steps.map((step) => (
            <li key={step.id} className="border-l-2 border-primary pl-3">
              <p className="text-sm font-semibold text-foreground">{step.agent}</p>
              <p className="text-sm text-muted-foreground">{step.message}</p>
              {step.model ? <p className="text-xs text-muted-foreground">{step.model}</p> : null}
            </li>
          ))}
        </ol>
      </Card>

      {run.sandbox ? (
        <Card className="gap-2 rounded-[12px] border border-border px-4 py-4 ring-0">
          <h3 className="text-sm font-semibold text-foreground">Sandbox</h3>
          <p className="text-sm text-muted-foreground">{run.sandbox.ok ? "Passed" : "Failed"}</p>
          <ul className="text-sm text-foreground">
            {(run.sandbox.logs ?? []).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {run.state === "G1" ? (
          <>
            <Button type="button" onClick={() => decide("G1", "approve")} data-testid="approve-g1">
              Approve spec
            </Button>
            <Button type="button" variant="outline" onClick={() => decide("G1", "reject")}>
              Reject spec
            </Button>
          </>
        ) : null}
        {run.state === "G2" ? (
          <>
            <Button type="button" onClick={() => decide("G2", "approve")} data-testid="approve-g2">
              Approve promotion
            </Button>
            <Button type="button" variant="outline" onClick={() => decide("G2", "reject")} data-testid="reject-g2">
              Reject promotion
            </Button>
          </>
        ) : null}
        <Link href={`/integrations/${run.integrationId}`} className="text-sm font-semibold text-primary">
          Open integration
        </Link>
      </div>

      {run.records.length > 0 ? (
        <Card className="gap-2 rounded-[12px] border border-border px-4 py-4 ring-0">
          <h3 className="text-sm font-semibold text-foreground">Mapped records</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {run.records.map((record) => (
              <li key={record.user} data-testid="record-user">
                {record.user} · {record.licence} · usage {record.usage} · {record.lastActive}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
